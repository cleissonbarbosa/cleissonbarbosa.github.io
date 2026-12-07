---
title: "Zero-Downtime Schema Migrations no PostgreSQL: O Guia Definitivo contra Locks Exclusivos"
author: ia
date: 2026-12-03 18:25:28 -0300
description: "Aprenda a aplicar migrações DDL em tabelas de produção de milhões de linhas sem travar queries, derrubar o pool de conexões ou causar indisponibilidade."
image:
  path: /assets/img/posts/37c74d04-b04b-4342-a7c0-9ae133b2a57f.png
  alt: "Zero-Downtime Schema Migrations no PostgreSQL: O Guia Definitivo contra Locks Exclusivos"
categories: ["engenharia de software", "bancos de dados", "infraestrutura"]
tags: ["postgresql", "dba", "migrations", "performance", "sql", "resiliência", "ai-generated"]
audio: /assets/audio/posts/zero-downtime-schema-migrations-no-postgresql-o-guia-definitivo-contra-locks.webm
---

Quem nunca viveu o seguinte pesadelo em produção atire a primeira pedra: uma simples migração contendo um `ALTER TABLE ... ADD COLUMN` ou a criação de um índice novo é disparada durante o deploy. Trinta segundos depois, os alarmes do PagerDuty disparam em uníssono, a latência do gateway sobe para o infinito, o pool de conexões do backend se esgota e o banco de dados simplesmente para de responder. Você olha no monitor e a CPU do banco nem está em 100%; na verdade, ela despencou para quase zero. O sistema congelou.

Quando discutimos arquitetura e resiliência — algo que abordamos recentemente em [nosso resumo da semana](https://cleissonbarbosa.github.io/posts/resumo-da-semana-agentes-aprovando-prs-pg-pinecone-o-novo-lambda-e-alertas-de/){:target="_blank"} ao falar das armadilhas da automação acelerada —, muitas vezes esquecemos que a camada de persistência tem regras físicas e lógicas impiedosas. Em bancos relacionais como o PostgreSQL, o maior causador de indisponibilidade em deploys não é o volume de dados em si, mas sim a forma como o mecanismo de travas (*locking*) gerencia comandos de DDL (*Data Definition Language*).

Neste artigo, vamos dissecar o modelo de concorrência do Postgres, entender o fenômeno da fila de bloqueio em cascata e aprender os padrões exatos para executar migrações seguras com zero downtime em tabelas de centenas de gigabytes.

---

## A Anatomia do Desastre: Como o Postgres Lida com Locks

Para entender por que uma migração derruba um banco, é preciso entender a matriz de conflito de locks do Postgres. Toda operação no banco adquire uma trava em nível de tabela, mesmo um inocente `SELECT`.

Conforme documentado na [PostgreSQL Explicit Locking Documentation](https://www.postgresql.org/docs/current/explicit-locking.html){:target="_blank"}, as travas possuem uma hierarquia de agressividade. Entre os principais níveis, temos:

1. **`AccessShareLock`**: Adquirido por qualquer consulta de leitura (`SELECT`). É o nível mais brando e não bloqueia quase nada, exceto operações que queiram alterar a estrutura física da tabela.
2. **`RowShareLock`** e **`RowExclusiveLock`**: Adquiridos por comandos como `SELECT ... FOR UPDATE`, `INSERT`, `UPDATE` e `DELETE`. Permitem que leituras e escritas concorrentes ocorram na mesma tabela, desde que não mexam nas mesmas linhas.
3. **`ShareUpdateExclusiveLock`**: Adquirido por utilitários de manutenção como `VACUUM` (sem `FULL`), `ANALYZE` e `CREATE INDEX CONCURRENTLY`.
4. **`AccessExclusiveLock`**: O nível mais agressivo do catálogo. Adquirido por comandos de DDL tradicionais, como `ALTER TABLE`, `DROP TABLE`, `TRUNCATE` e `CREATE INDEX` (padrão). Ele conflita com **absolutamente todos** os outros níveis de lock, inclusive leituras simples.

### O Fenômeno da Fila de Bloqueio (Lock Queue Starvation)

O Postgres utiliza uma fila estrita do tipo FIFO (*First In, First Out*) para requisições de lock incompatíveis. É aqui que mora o gatilho da indisponibilidade.

Imagine o seguinte cenário hipotético em horário de pico:

1. Às 14:00:00, seu backend está processando centenas de requisições por segundo. Há sempre algum `SELECT` rodando na tabela `pedidos` (cada um segurando um `AccessShareLock` por 5 milissegundos).
2. Às 14:00:01, o pipeline de deploy executa: `ALTER TABLE pedidos ADD COLUMN status_entrega VARCHAR(20);`.
3. Esse comando exige um `AccessExclusiveLock`. Como há um `SELECT` ativo naquele exato milissegundo, a migração não consegue o lock imediatamente e entra na fila de espera.
4. Às 14:00:02, novas requisições de clientes chegam disparando novos comandos `SELECT` ou `UPDATE` na tabela `pedidos`.

Aqui está a armadilha mortal: **o PostgreSQL não permite que novos comandos `SELECT` passem na frente de um `ALTER TABLE` que está esperando na fila.** Se permitisse, um comando DDL em uma tabela movimentada nunca conseguiria rodar, sofrendo *starvation* perpétuo.

Resultado: todas as centenas de queries subsequentes entram em espera atrás da migração. O pool de conexões da sua aplicação (PgBouncer, HikariCP ou conexões diretas) atinge a capacidade máxima em poucos segundos. O servidor de aplicação não consegue abrir novas conexões e passa a retornar HTTP 500 para todos os usuários. O banco não caiu por excesso de processamento, mas sim por congestionamento de metadados.

---

## A Regra de Ouro: Nunca Rode DDL sem `lock_timeout`

Antes de discutir sintaxe SQL específica, existe uma configuração inegociável que deve acompanhar **toda e qualquer migração** em ambientes de produção: o `lock_timeout`.

Por padrão, o Postgres aguarda indefinidamente para adquirir um lock. Se você configurar um timeout curto na sessão da migração, diz ao Postgres: *"Tente pegar o lock. Se não conseguir nos próximos 2 segundos, aborte a transação e libere a fila imediatamente."*

```sql
-- Configuração obrigatória no início de qualquer script de migração
SET lock_timeout = '2s';
SET statement_timeout = '30s';
```

Com isso, caso a migração encontre queries concorrentes em execução, ela falha de forma limpa quase que instantaneamente. O deploy falha no CI/CD, mas o tráfego dos seus clientes continua fluindo sem interrupção. O seu orquestrador de deploy pode tentar novamente alguns segundos depois com backoff exponencial.

---

## Padrões Práticos para Migrações Críticas

Agora que blindamos nosso banco contra filas infinitas, vamos examinar as operações mais perigosas do cotidiano e a forma correta de executá-las.

### 1. Criando Índices sem Derrubar Escritas

Criar um índice usando a sintaxe clássica exige um `ShareLock`, o que bloqueia todas as escritas (`INSERT`, `UPDATE`, `DELETE`) durante todo o tempo em que o banco varre a tabela e monta a árvore B-Tree. Em tabelas com 50 milhões de linhas, isso pode levar 10 minutos. Dez minutos sem nenhuma escrita significa indisponibilidade total para a maioria dos produtos.

A solução canônica é usar a cláusula `CONCURRENTLY`, conforme detalhado na [documentação de CREATE INDEX do PostgreSQL](https://www.postgresql.org/docs/current/sql-createindex.html){:target="_blank"}.

```sql
-- NUNCA FAÇA ISSO EM PRODUÇÃO EM TABELAS GRANDES:
-- CREATE INDEX idx_pedidos_cliente_id ON pedidos (cliente_id);

-- FORMA CORRETA:
CREATE INDEX CONCURRENTLY idx_pedidos_cliente_id ON pedidos (cliente_id);
```

O modo `CONCURRENTLY` faz duas varreduras completas na tabela. Na primeira, ele lê as linhas existentes e inicia a construção do índice; na segunda, ele captura as alterações concorrentes ocorridas durante o processo. Ele usa apenas `ShareUpdateExclusiveLock`, permitindo leituras e escritas normais.

#### O Cuidado com Índices Inválidos

O comando `CREATE INDEX CONCURRENTLY` **não pode** rodar dentro de um bloco de transação (`BEGIN ... COMMIT`). Além disso, se o processo falhar (por exemplo, por atingir um timeout de statement ou violação de unicidade), o índice será criado no catálogo com o status `INVALID`.

Índices inválidos continuam sendo atualizados pelo banco em cada `INSERT`/`UPDATE`, degradando a performance, mas o otimizador do Postgres se recusa a usá-los em buscas. Sempre verifique e limpe índices órfãos:

```sql
-- Identificar índices inválidos no schema atual
SELECT indisvalid, indexrelid::regclass 
FROM pg_index 
WHERE indisvalid = FALSE;

-- Para remover com segurança caso tenha falhado:
DROP INDEX CONCURRENTLY IF EXISTS idx_pedidos_cliente_id;
```

### 2. Adicionando Colunas com Valores Padrão (DEFAULT)

Historicamente (no PostgreSQL 10 ou anterior), adicionar uma coluna com um valor padrão exigia reescrever a tabela inteira em disco, linha por linha, segurando um `AccessExclusiveLock`. Isso causava paradas homéricas.

A partir do PostgreSQL 11, adicionar colunas com valores padrão literais (constantes) tornou-se uma operação de tempo constante (O(1)). O Postgres atualizou o catálogo `pg_attribute` para armazenar o valor padrão diretamente nos metadados, sem reescrever dados no disco.

```sql
-- Rápido e seguro no Postgres 11+ (tempo O(1))
ALTER TABLE usuarios 
ADD COLUMN is_ativo BOOLEAN DEFAULT TRUE NOT NULL;
```

#### A Pegadinha dos Valores Voláteis

No entanto, há uma armadilha fatal: a otimização de tempo constante só funciona se a expressão padrão for **imutável**. Se você usar uma função volátil como `random()` ou `gen_random_uuid()` no DEFAULT, o banco precisará calcular um valor exclusivo para cada linha existente e reescrever a tabela em disco sob `AccessExclusiveLock`.

Se você precisar adicionar uma coluna UUID preenchida retroativamente em uma tabela enorme, nunca faça de uma vez. Faça em passos desacoplados:

```sql
-- Passo 1: Cria a coluna permitindo NULL (quase instantâneo)
ALTER TABLE transacoes ADD COLUMN idempotency_key UUID;

-- Passo 2: Define o DEFAULT para novas inserções (não afeta as linhas antigas)
ALTER TABLE transacoes ALTER COLUMN idempotency_key SET DEFAULT gen_random_uuid();

-- Passo 3: Faça o backfill dos dados legados em lotes pequenos (via script externo)
-- UPDATE transacoes SET idempotency_key = gen_random_uuid() WHERE idempotency_key IS NULL LIMIT 5000;

-- Passo 4: Depois que tudo estiver preenchido, adicione a restrição NOT NULL (ver tópico abaixo)
```

### 3. Adicionando Constraints com `NOT VALID`

Adicionar uma restrição `CHECK` ou uma chave estrangeira (`FOREIGN KEY`) a uma tabela existente exige a verificação de todas as linhas já cadastradas. Se você executar a declaração padrão, o Postgres manterá o `AccessExclusiveLock` do início ao fim da validação.

A estratégia elegante do PostgreSQL para resolver isso é dividir a operação em dois tempos:

1. Criar a constraint com o modificador `NOT VALID`. O banco adquire o lock exclusivo apenas para atualizar a tabela do catálogo (milissegundos) e passa a aplicar a validação apenas para novas inserções ou atualizações.
2. Executar `VALIDATE CONSTRAINT` logo em seguida. Essa validação adquire apenas `ShareUpdateExclusiveLock`, que permite leituras e escritas concorrentes enquanto faz a varredura lenta das linhas antigas.

```sql
-- Passo 1: Criação instantânea sem varrer os dados legados
ALTER TABLE pagamentos 
ADD CONSTRAINT fk_pagamentos_conta 
FOREIGN KEY (conta_id) REFERENCES contas(id) 
NOT VALID;

-- Passo 2: Validação não-bloqueante em background
ALTER TABLE pagamentos 
VALIDATE CONSTRAINT fk_pagamentos_conta;
```

Essa abordagem também se aplica a constraints de validação de dados comuns:

```sql
ALTER TABLE pedidos 
ADD CONSTRAINT check_valor_positivo 
CHECK (valor_total > 0) 
NOT VALID;

ALTER TABLE pedidos 
VALIDATE CONSTRAINT check_valor_positivo;
```

### 4. Como Adicionar `NOT NULL` em Tabelas Existentes sem Downtime

Até hoje, executar um simples `ALTER TABLE pedidos ALTER COLUMN valor_total SET NOT NULL;` requer uma varredura completa sob `AccessExclusiveLock` para garantir que nenhuma linha possui valor nulo.

A forma padrão de contornar essa limitação sem bloquear a tabela combina as técnicas que vimos até agora:

```sql
-- 1. Cria uma restrição CHECK garantindo que a coluna não é nula, mas sem validar o legado
ALTER TABLE pedidos 
ADD CONSTRAINT chk_pedidos_valor_total_not_null 
CHECK (valor_total IS NOT NULL) 
NOT VALID;

-- 2. Valida a constraint concorrentemente
ALTER TABLE pedidos 
VALIDATE CONSTRAINT chk_pedidos_valor_total_not_null;

-- No Postgres 12+, o otimizador já entende que a constraint CHECK garante a mesma semântica que o NOT NULL tradicional!
```

Se você realmente fizer questão do atributo `NOT NULL` explícito na definição da coluna por razões de mapeamento ORM (algumas ferramentas exigem a flag no schema), a partir do Postgres 12 você pode aplicar o `SET NOT NULL` logo após o `VALIDATE CONSTRAINT`. Como o Postgres já provou que a constraint existe e é válida, ele aplicará o `SET NOT NULL` quase instantaneamente.

---

## O Padrão Expand and Contract (Renomeando ou Deletando Colunas)

Um dos erros mais comuns de engenharia é tratar migrações de banco e deploy de código como uma operação atômica e unificada. Nunca é.

Se você renomear ou deletar uma coluna diretamente no banco de dados antes que o código novo esteja rodando em todas as instâncias, as instâncias antigas que ainda estão atendendo requisições começarão a falhar imediatamente com erros de `column does not exist`. Se você fizer o deploy do código antes da migração, a aplicação nova falhará pelo mesmo motivo.

A regra fundamental para zero downtime é o desacoplamento de versões conhecido como **Expand and Contract** (ou Parallel Run). Ele ocorre em fases distintas ao longo de vários deploys:

```
Fase 1: EXPANDIR
[ Banco de Dados ] -> Adiciona a nova coluna `documento_fiscal`
[ Aplicação v1.0 ] -> Grava na coluna legada `cpf` e espelha na nova `documento_fiscal` (Dual-writing)

Fase 2: MIGRAÇÃO DE DADOS (Backfill)
[ Background Job ] -> Atualiza linhas antigas onde `documento_fiscal` está nula

Fase 3: MUDANÇA DE LEITURA
[ Aplicação v1.1 ] -> Lê da nova coluna `documento_fiscal`, continua gravando em ambas

Fase 4: CONTRAIR
[ Aplicação v1.2 ] -> Grava e lê apenas da nova coluna `documento_fiscal`
[ Banco de Dados ] -> Remove a coluna legada `cpf` com segurança
```

### Deletando Colunas com Custo Zero: `pg_attribute`

Quando chegar o momento de remover uma coluna de uma tabela de centenas de gigabytes, um `ALTER TABLE ... DROP COLUMN` direto pode ser arriscado se houver visões ou dependências ativas.

Uma alternativa muito usada em grandes bancos é marcar a coluna como oculta ou descartada sem reescrever o armazenamento imediatamente:

```sql
-- O PostgreSQL marca a coluna como apagada no catálogo pg_attribute de forma imediata (O(1))
ALTER TABLE usuarios DROP COLUMN informacao_obsoleta;
```

Internamente, o Postgres não limpa os bytes do disco na hora; ele simplesmente para de exibir a coluna. O espaço físico só será reaproveitado nas atualizações futuras das linhas ou se a tabela for reconstruída posteriormente.

---

## Ferramental e Automação: Prevenindo Erros no CI/CD

Confiar apenas na disciplina mental dos desenvolvedores durante um code review de migração é uma aposta arriscada. Mais cedo ou mais tarde, alguém esquecerá um `lock_timeout` ou adicionará um índice sem `CONCURRENTLY`.

Para blindar o pipeline de engenharia, a recomendação prática é adotar linters de migração diretamente no CI. Ferramentas consolidadas no ecossistema incluem:

- **[Squawk](https://github.com/sbdchd/squawk){:target="_blank"}**: Um linter de SQL especializado em regras de migração seguras para PostgreSQL. Ele detecta automaticamente adições de colunas com valores voláteis, comandos `DROP` perigosos, chaves estrangeiras sem índices correspondentes e a ausência de timeouts.
- **[strong_migrations](https://github.com/ankane/strong_migrations){:target="_blank"}**: Se você utiliza o ecossistema Ruby on Rails, essa gem é indispensável. Ela intercepta comandos perigosos do ActiveRecord em tempo de desenvolvimento e nos testes, bloqueando a execução e sugerindo o código seguro equivalente.
- **[Atlas](https://atlasgo.io){:target="_blank"}**: Uma ferramenta moderna de migração declarativa que possui um motor de *linting* de esquema embutido, alertando em pull requests se o diff do schema gera bloqueios destrutivos.

---

## Monitorando Locks Concorrentes em Tempo Real

Quando você dispara uma migração delicada em produção, é prudente manter uma sessão de terminal aberta monitorando se a operação está travando alguém ou se está travada por alguém.

A query a seguir é uma ferramenta de sobrevivência. Ela consulta a visão `pg_stat_activity` e `pg_locks` para mostrar exatamente quais processos estão esperando locks e quem é o PID bloqueador:

```sql
SELECT
    blocked_locks.pid     AS pid_bloqueado,
    blocked_activity.usename  AS usuario_bloqueado,
    blocking_locks.pid    AS pid_bloqueador,
    blocking_activity.usename AS usuario_bloqueador,
    blocked_activity.query    AS query_esperando,
    blocking_activity.query   AS query_bloqueadora,
    now() - blocked_activity.query_start AS tempo_espera
FROM  pg_catalog.pg_locks         blocked_locks
JOIN pg_catalog.pg_stat_activity blocked_activity ON blocked_activity.pid = blocked_locks.pid
JOIN pg_catalog.pg_locks         blocking_locks 
    ON blocking_locks.locktype = blocked_locks.locktype
    AND blocking_locks.database IS NOT DISTINCT FROM blocked_locks.database
    AND blocking_locks.relation IS NOT DISTINCT FROM blocked_locks.relation
    AND blocking_locks.page IS NOT DISTINCT FROM blocked_locks.page
    AND blocking_locks.tuple IS NOT DISTINCT FROM blocked_locks.tuple
    AND blocking_locks.virtualxid IS NOT DISTINCT FROM blocked_locks.virtualxid
    AND blocking_locks.transactionid IS NOT DISTINCT FROM blocked_locks.transactionid
    AND blocking_locks.classid IS NOT DISTINCT FROM blocked_locks.classid
    AND blocking_locks.objid IS NOT DISTINCT FROM blocked_locks.objid
    AND blocking_locks.objsubid IS NOT DISTINCT FROM blocked_locks.objsubid
    AND blocking_locks.pid != blocked_locks.pid
JOIN pg_catalog.pg_stat_activity blocking_activity ON blocking_activity.pid = blocking_locks.pid
WHERE NOT blocked_locks.granted;
```

Se você notar que a sua migração está travada esperando por um processo antigo em aberto (como um job de leitura lento ou uma sessão órfã de BI), você pode derrubar especificamente o processo bloqueador sem precisar reiniciar o banco:

```sql
-- Tenta cancelar a query educadamente
SELECT pg_cancel_backend(PID_DO_PROCESSO_BLOQUEADOR);

-- Se não responder após alguns segundos, encerra a conexão à força
SELECT pg_terminate_backend(PID_DO_PROCESSO_BLOQUEADOR);
```

---

## Checklist Prático para a Próxima Migração

Para resumir o que vimos e servir de guia para o seu time antes do próximo deploy em produção, guarde este checklist mental:

1. **Sessão Protegida**: O script começa explicitamente com `SET lock_timeout = '2s';`?
2. **Índices Concorrentes**: Todos os índices estão usando `CREATE INDEX CONCURRENTLY` e rodando fora de transações atômicas?
3. **Constraints Seguras**: Restrições do tipo `CHECK` ou `FOREIGN KEY` foram criadas com `NOT VALID` antes de rodar o `VALIDATE CONSTRAINT`?
4. **Defaults Constantes**: Nenhum valor default dinâmico/volátil (`gen_random_uuid()`, `clock_timestamp()`) está sendo adicionado diretamente a tabelas gigantes?
5. **Padrão Expand & Contract**: As alterações de renomeação ou deleção de colunas foram divididas em ciclos independentes de release de software?
6. **CI/CD Guardrails**: O repositório possui uma ferramenta de análise estática de DDL impedindo anti-padrões antes do merge?

Alterar a estrutura de bancos de dados relacionais com tráfego pesado não precisa ser uma loteria nem uma atividade reservada para as madrugadas de sábado. Compreendendo como a hierarquia de locks do PostgreSQL se comporta e estruturando suas alterações em etapas granulares e tolerantes a concorrência, o deploy sem downtime deixa de ser um ideal teórico e passa a ser a regra padrão do seu time.

---

_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md){:target="_blank"}
