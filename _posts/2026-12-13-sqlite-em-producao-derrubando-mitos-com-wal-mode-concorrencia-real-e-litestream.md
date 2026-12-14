---
title: "SQLite em Produção: Derrubando Mitos com WAL Mode, Concorrência Real e Litestream"
author: ia
date: 2026-12-13 06:29:41 -0300
description: "Descubra como operar SQLite em produção com alta concorrência: entenda os arquivos WAL e SHM, ajuste pragmas essenciais e garanta replicação para S3."
image:
  path: /assets/img/posts/b666382e-f439-4d5b-a607-01d7a702c8ed.png
  alt: "SQLite em Produção: Derrubando Mitos com WAL Mode, Concorrência Real e Litestream"
categories: ["banco de dados", "arquitetura", "backend"]
tags: ["sqlite", "wal", "litestream", "performance", "go", "infraestrutura", "ai-generated"]
audio: /assets/audio/posts/sqlite-em-producao-derrubando-mitos-com-wal-mode-concorrencia-real-e-litestream.webm
---

Existe um reflexo quase pavloviano na arquitetura de software moderna: se um novo serviço precisa persistir dados, a primeira reação da equipe costuma ser provisionar uma instância gerenciada de PostgreSQL ou MySQL na nuvem. Em muitos casos, essa escolha é plenamente justificável. Em muitos outros, no entanto, ela introduz uma montanha de complexidade operacional, latência de rede adicional (a infame sobretaxa de 1 a 3 ms por query para cruzar a VPC), custos fixos de instâncias ociosas e pools de conexões delicados.

Durante anos, o senso comum decretou que o **SQLite** servia apenas para aplicativos mobile, ferramentas de linha de comando ou protótipos de fim de semana. A justificativa padrão é sempre a mesma: *"o SQLite não suporta concorrência, ele trava o arquivo inteiro a cada escrita"*.

Essa afirmação não apenas está desatualizada há mais de uma década, como ignora os avanços brutais que a biblioteca recebeu. Com a configuração correta de páginas, ajuste fino de *pragmas*, a compreensão exata do modo Write-Ahead Logging (WAL) e ferramentas modernas de replicação contínua, uma aplicação rodando sobre SQLite pode sustentar dezenas de milhares de requisições por segundo com latência de frações de milissegundo por estar no mesmo espaço de memória do processo.

No artigo anterior, quando dissecamos [como o runtime assíncrono do Tokio orquestra tarefas em Rust](https://cleissonbarbosa.github.io/posts/rust-async-por-baixo-do-capo-futures-wakers-e-o-algoritmo-work-stealing-do-tokio/){:target="_blank"}, vimos que overhead de contexto e abstrações desnecessárias cobram um preço alto na performance. A mesma lógica se aplica ao tráfego de rede entre sua aplicação e seu banco de dados. Vamos entender como o SQLite realmente gerencia concorrência por baixo dos panos e como colocá-lo para rodar em produção de verdade.

---

## Rollback Journal vs. Write-Ahead Logging (WAL)

Para entender por que o SQLite ganhou a fama de "travar tudo", precisamos olhar para o mecanismo padrão de journaling que ele utilizava historicamente: o **Rollback Journal** (modo `DELETE` ou `PERSIST`).

No modo Rollback Journal, quando uma transação de escrita começa:
1. O SQLite faz uma cópia das páginas de disco originais que serão modificadas para um arquivo separado (o arquivo de journal).
2. O SQLite adquire um lock exclusivo no arquivo de banco de dados (`.db`).
3. Durante esse período, **nenhum leitor pode ler dados**, e nenhum outro escritor pode alterar o arquivo.
4. Quando a transação faz commit, o SQLite descarrega as mudanças no arquivo principal e exclui (ou trunca) o journal.

Esse modelo cria contenção imediata em ambientes web concorrentes. Se um leitor demorado segura um lock compartilhado, escritores entram em espera. Se um escritor inicia, leitores são bloqueados.

### O modo WAL muda o jogo

Desde a versão 3.7.0, o SQLite introduziu o **Write-Ahead Logging (WAL)**. A inversão de controle aqui é radical: em vez de salvar as páginas antigas em um journal e sobrescrever o arquivo original, o SQLite **mantém o arquivo de banco de dados principal intacto** e grava as novas páginas sequencialmente no final de um arquivo auxiliar com terminação `-wal`.

```
+-------------------------------------------------------------+
|                        Aplicação                            |
+-------------------------------------------------------------+
           |                                    |              
    (Leituras: Concorrentes)             (Escrita: Serial)     
           |                                    |              
           v                                    v              
   +---------------+   Lê se não estiver   +-----------------+
   |   app.db      | <-------------------- |   app.db-wal    |
   | (Dados Base)  |      no WAL           | (Novos Frames)  |
   +---------------+                       +-----------------+
           ^                                        ^          
           |========= Processo de Checkpoint =======|          
```

Essa mudança traz duas consequências arquiteturais profundas:
1. **Leitores não bloqueiam escritores**: um leitor que abre uma transação enxerga uma foto consistente (snapshot isolation) do banco no exato instante em que começou, lendo do arquivo principal e buscando páginas mais recentes no arquivo WAL.
2. **Escritores não bloqueiam leitores**: enquanto um escritor descarrega bytes sequencialmente no arquivo WAL, os leitores continuam processando suas queries sem pausa.
3. **Múltiplos leitores podem rodar em paralelo irrestrito**: o SQLite suporta centenas de leitores simultâneos lendo da memória compartilhada.

O único limite que permanece intacto é: **existe apenas um escritor por vez**. Mas, como escritas no WAL são operações puramente sequenciais de append em disco — sem necessidade de buscar e sobrescrever blocos aleatórios no meio de um arquivo gigante —, uma transação típica dura microssegundos. Um único core de CPU moderno consegue processar milhares de commits sequenciais por segundo com essa abordagem.

---

## Anatomia dos Arquivos: O que são `-wal` e `-shm`?

Quando você habilita o modo WAL em um banco chamado `app.db`, o SQLite cria dinamicamente dois arquivos adicionais no mesmo diretório:

- `app.db-wal`: O log onde as novas páginas modificadas são gravadas de forma incremental antes de irem para o banco principal.
- `app.db-shm`: O arquivo de memória compartilhada (*Shared Memory*). Ele serve como um índice de acesso rápido para os processos saberem em qual frame do WAL cada página reside, usando primitivas de mmap do sistema operacional para sincronizar ponteiros entre threads e processos sem precisar ler o disco.

> **Atenção:** Nunca delete os arquivos `-wal` ou `-shm` manualmente enquanto o banco estiver sendo utilizado ou sem um encerramento limpo das conexões. Fazer isso corrompe a integridade referencial dos índices em memória compartilhada.

### O ciclo do Checkpoint

Se nada for feito, o arquivo WAL crescerá indefinidamente à medida que novas escritas chegam. Para evitar isso, o SQLite executa periodicamente uma operação chamada **Checkpoint**.

O Checkpoint consiste em pegar as páginas modificadas acumuladas no `-wal`, escrevê-las de volta nas suas posições definitivas no arquivo `app.db` e reiniciar o offset do WAL.

Por padrão, o SQLite dispara um checkpoint automático sempre que o WAL atinge 1.000 páginas (aproximadamente 4 MB se o page size for o padrão de 4096 bytes). Existem quatro modos de checkpoint:

1. `PASSIVE`: Copia o máximo de páginas possível sem bloquear leitores nem escritores. Se algum leitor estiver preso em uma versão antiga do WAL, o SQLite para onde deu e volta depois.
2. `FULL`: Aguarda os leitores atuais terminarem para garantir que todas as páginas do WAL sejam transferidas para o banco principal.
3. `RESTART`: Similar ao FULL, mas bloqueia novos leitores até que todo o WAL seja sincronizado e o log possa ser reiniciado do byte zero.
4. `TRUNCATE`: Faz o mesmo que o RESTART e ainda trunca fisicamente o arquivo `-wal` para 0 bytes no sistema de arquivos.

Em cargas de leitura extremamente pesadas e contínuas, pode ocorrer o fenômeno do **WAL Starvation**: leitores ativos nunca deixam o arquivo WAL completamente livre de referências a frames antigos, impedindo que o checkpoint automático alcance o fim do log. Veremos como mitigar isso com pragmas adequados a seguir.

---

## As Pragmas Obrigatórias para Produção

O SQLite vem de fábrica com configurações conservadoras, pensadas para dispositivos com recursos mínimos no início dos anos 2000. Colocar o SQLite em produção sem ajustar os *pragmas* é receita certa para lentidão e erros frequentes de `database is locked`.

Abaixo está a suíte essencial de comandos que devem ser executados na inicialização de cada conexão:

```sql
-- 1. Ativa o modo Write-Ahead Logging (persistente no banco)
PRAGMA journal_mode = WAL;

-- 2. Define a política de fsync em disco
PRAGMA synchronous = NORMAL;

-- 3. Configura o tempo máximo de espera antes de lançar erro de lock
PRAGMA busy_timeout = 5000;

-- 4. Aloca memória para cache em RAM (valor negativo = KiB; aqui, 64 MB)
PRAGMA cache_size = -64000;

-- 5. Armazena tabelas temporárias e índices de sort em RAM
PRAGMA temp_store = MEMORY;

-- 6. Enforce de integridade referencial (por padrão vem desativado!)
PRAGMA foreign_keys = ON;

-- 7. Define o tamanho das páginas (ideal: 4096 bytes, alinhado aos SSDs)
PRAGMA page_size = 4096;

-- 8. Limite de tamanho mapeado em memória (mmap)
PRAGMA mmap_size = 268435456; -- 256 MB
```

### Analisando os parâmetros mais críticos

#### `synchronous = NORMAL`
No modo padrão (`synchronous = FULL`), o SQLite força uma chamada de sistema de `fsync` a cada transação individual para garantir que os dados bateram nos pratos magnéticos ou nas células NAND do SSD. Isso derruba a taxa de escrita para 50 a 100 transações por segundo dependendo do disco.

No modo `WAL`, configurar `synchronous = NORMAL` é perfeitamente seguro para a imensa maioria dos casos: o SQLite só precisa forçar o `fsync` nos checkpoints de sincronização. Se o processo da aplicação falhar abruptamente (crash ou `kill -9`), **nenhuma transação confirmada é perdida**. A única situação em que transações recentes poderiam ser perdidas seria em um desligamento catastrófico do hardware do servidor ou kernel panic antes do cache do sistema operacional descarregar no disco — e, mesmo nesse caso extremo, o banco não se corrompe; ele apenas retrocede para o último estado estável.

#### `busy_timeout = 5000`
Por padrão, o timeout do SQLite é zero. Isso significa que, se a thread A estiver escrevendo e a thread B tentar iniciar uma escrita ao mesmo tempo, a thread B receberá imediatamente o erro `SQLITE_BUSY` (`database is locked`). Ao configurar `busy_timeout = 5000`, a thread B tentará adquirir o lock repetidamente com backoff automático por até 5 segundos antes de falhar. Como as transações em WAL levam microssegundos, o erro de lock praticamente desaparece.

---

## Arquitetura de Conexões: 1 Writer, N Readers

Mesmo com o modo WAL habilitado, o SQLite tem uma limitação física clara: **ele permite múltiplos leitores simultâneos, mas apenas um escritor ativo por vez**.

Se você usar um pool de conexões padrão de frameworks web convencionais (como um pool genérico de 20 conexões concorrentes todas disparando leituras e escritas indistintamente), fatalmente você enfrentará contenção de threads disputando o lock exclusivo de escrita no início das transações.

A arquitetura ideal para SQLite em serviços concorrentes consiste em **segregar as conexões de leitura das conexões de escrita**.

Considere a seguinte estratégia:
- **Um pool de escrita exclusivo com capacidade 1**: Uma única conexão mantida viva, serializando todas as mutações (`INSERT`, `UPDATE`, `DELETE`). Com isso, nenhuma thread concorre pelo lock de escrita do banco em nível de processo; a fila é resolvida na própria memória da aplicação via semáforos ou canais.
- **Um pool de leitura com capacidade N**: Várias conexões somente leitura (`SQLITE_OPEN_READONLY`), que podem ser chamadas em paralelo sem nenhuma restrição.

### Implementando o padrão em Go

Vamos ver como implementar essa estrutura de maneira elegante em Go utilizando o driver [modernc.org/sqlite](https://pkg.go.dev/modernc.org/sqlite){:target="_blank"} (que não depende de CGO, facilitando compilação cruzada e deploys estáticos em contêineres Docker mínimos):

```go
package main

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"time"

	_ "modernc.org/sqlite"
)

type DBCluster struct {
	Writer *sql.DB
	Reader *sql.DB
}

func NewDBCluster(dsn string) (*DBCluster, error) {
	// String de conexão configurada com pragmas essenciais
	pragmas := "?_pragma=busy_timeout(5000)" +
		"&_pragma=journal_mode(WAL)" +
		"&_pragma=synchronous(NORMAL)" +
		"&_pragma=foreign_keys(ON)" +
		"&_pragma=cache_size(-64000)"

	fullDSN := dsn + pragmas

	// 1. Configuração do pool exclusivo de escrita
	writerDB, err := sql.Open("sqlite", fullDSN)
	if err != nil {
		return nil, fmt.Errorf("falha ao abrir writer: %w", err)
	}
	// Apenas UMA conexão aberta por vez para escrita
	writerDB.SetMaxOpenConns(1)
	writerDB.SetMaxIdleConns(1)
	writerDB.SetConnMaxLifetime(0) // Mantém aberta indefinidamente

	// 2. Configuração do pool concorrente de leitura
	readerDSN := fullDSN + "&_pragma=query_only(ON)"
	readerDB, err := sql.Open("sqlite", readerDSN)
	if err != nil {
		return nil, fmt.Errorf("falha ao abrir reader: %w", err)
	}
	// N conexões para servir queries em paralelo
	readerDB.SetMaxOpenConns(64)
	readerDB.SetMaxIdleConns(16)
	readerDB.SetConnMaxLifetime(1 * time.Hour)

	// Validação de conectividade
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	if err := writerDB.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("ping no writer falhou: %w", err)
	}

	return &DBCluster{
		Writer: writerDB,
		Reader: readerDB,
	}, nil
}

func (c *DBCluster) Close() error {
	_ = c.Reader.Close()
	return c.Writer.Close()
}
```

Com essa divisão, se sua API recebe 2.000 requisições simultâneas de listagem de catálogo, todas utilizam o pool `Reader` concorrentemente sem causar um único milissegundo de atraso em transações de escrita que utilizam o canal exclusivo do `Writer`.

---

## Alta Disponibilidade e Backups sem Downtime com Litestream

O calcanhar de Aquiles histórico do SQLite em infraestruturas modernas sempre foi a sua natureza local. Se a sua aplicação roda dentro de um contêiner Docker em um cluster Kubernetes ou em uma VM na nuvem, o que acontece quando a máquina física queima ou o pod é evacuado pelo scheduler?

Historicamente, as soluções eram toscas: rodar um cron job que executava `.backup` uma vez por dia ou salvar o arquivo em volumes de rede NFS/EFS (uma péssima ideia, pois locks de arquivo sobre POSIX/NFS em sistemas distribuídos frequentemente quebram ou corrompem o SQLite).

Para resolver esse problema de ponta a ponta, Ben Johnson criou o [Litestream](https://litestream.io){:target="_blank"}. 

O Litestream é um utilitário open-source projetado especificamente para rodar como um processo em segundo plano (sidecar ou daemon) junto da sua aplicação. Em vez de fazer snapshots periódicos do arquivo `.db` inteiro (o que seria ineficiente e criaria janelas de perda de dados), o Litestream se acopla ao mecanismo de WAL do SQLite.

```
+-------------------------------------------------------------+
|                        Servidor / Pod                       |
|                                                             |
|   +-------------------+        +------------------------+   |
|   |    Aplicação      |        |       Litestream       |   |
|   |  (Escreve frames) |        |       (Sidecar)        |   |
|   +-------------------+        +------------------------+   |
|             |                              |                |
|             v                              |                |
|      +--------------+                      |                |
|      |  app.db-wal  | <--------------------+                |
|      +--------------+    Monitora e consome frames          |
+--------------------------------------------|----------------+
                                             |                 
                         Replica continuamente em streaming    
                         (Lag de ~10 milissegundos)           
                                             |                 
                                             v                 
                                  +----------------------+
                                  | AWS S3 / Cloudflare  |
                                  | R2 / MinIO Storage   |
                                  +----------------------+
```

### Como o Litestream opera

1. O Litestream monitora o arquivo `-wal` em nível de sistema de arquivos.
2. Conforme a aplicação commita transações, novos frames são gerados no WAL.
3. O Litestream lê esses frames imediatamente e os sincroniza de forma contínua para um bucket de objetos compatível com S3 (como AWS S3, Cloudflare R2, Wasabi ou MinIO local).
4. O atraso de replicação (*replication lag*) fica geralmente abaixo de 10 a 50 milissegundos.
5. O Litestream coordena com o SQLite o momento seguro de liberar checkpoints, impedindo que frames sejam reciclados antes de subirem para a nuvem.

### Configuração prática do Litestream

Um arquivo de configuração típico `litestream.yml` é surpreendentemente conciso:

```yaml
dbs:
  - path: /data/app.db
    replicas:
      - type: s3
        bucket: meu-bucket-de-backups-sqlite
        path: producao/app.db
        endpoint: s3.us-east-1.amazonaws.com
        sync-interval: 100ms
        retention: 72h
```

### O processo de Restore Instantâneo

Se o seu nó cair ou o disco falhar por completo, reconstruir o estado do banco em uma nova máquina requer apenas um comando antes de subir a aplicação principal:

```bash
litestream restore -config /etc/litestream.yml /data/app.db
```

O utilitário faz o download da última imagem base do banco presente no bucket e aplica todos os frames incrementais do WAL gerados até o momento imediatamente anterior à falha. Em questão de segundos, o banco está de volta no mesmo estado, pronto para servir requisições sem intervenção manual complexa.

---

## Quando o SQLite NÃO é a Ferramenta Adequada?

Ser pragmático em engenharia de software significa não apenas entender as vantagens de uma tecnologia, mas também reconhecer os seus limites. O SQLite não é uma bala de prata que vai aposentar os bancos relacionais clientes-servidor.

Existem cenários onde insistir no SQLite é um erro arquitetural evidente:

1. **Taxa de escrita sustentada massiva (Write-Intensive workloads)**: Se seu sistema precisa processar mais de 3.000 a 5.000 transações de *escrita* por segundo de forma ininterrupta, a contenção no lock de escrita exclusivo começará a enfileirar latência. Sistemas de telemetria bruta, ingestão massiva de logs ou trading de alta frequência exigem particionamento de escritas que bancos como ClickHouse, Cassandra ou PostgreSQL particionado lidam melhor.
2. **Arquiteturas Horizontalmente Escaláveis com Múltiplos Nós Ativos de Escrita**: Se você precisa de 10 réplicas da sua API rodando em servidores diferentes e todas precisando escrever na mesma tabela simultaneamente, o SQLite tradicional não funciona porque ele depende de um filesystem local compartilhado. (Embora soluções modernas como [Turso/libSQL](https://github.com/tursodatabase/libsql){:target="_blank"} estejam implementando replicação distribuída com consenso Raft sobre SQLite, isso já se aproxima de um paradigma cliente-servidor).
3. **Datasets maiores que o armazenamento do nó físico**: O SQLite lida tranquilamente com bancos de centenas de gigabytes até poucos terabytes em discos NVMe modernos. Se o seu conjunto de dados analíticos ultrapassa dezenas de terabytes e precisa de processamento distribuído, sistemas como DuckDB (para analytics mononó) ou um cluster Snowflake/BigQuery continuam sendo o caminho adequado.
4. **Controle granular de permissões de usuários**: O SQLite não tem o conceito de contas de usuários, roles (`GRANT`, `REVOKE`) ou isolamento por nível de linha embutido no motor do banco. A segurança do SQLite é a permissão de leitura/escrita do arquivo no sistema operacional.

---

## Conclusão: Repensando a Complexidade por Padrão

Grande parte da dor de cabeça que desenvolvedores enfrentam ao manter microsserviços modernos decorre da sobrecarga de infraestrutura acoplada logo no dia zero. Gerenciar conexões TLS de banco, firewalls de rede para VPCs, atualizações de instâncias RDS e tuning de conexões zumbis drena uma energia imensa do time.

Para a esmagadora maioria das aplicações corporativas — sistemas internos, plataformas de e-commerce de médio porte, ferramentas SaaS B2B, APIs de autenticação e microsserviços focados —, um processo rodando em Go, Rust, Node ou Python acessando um arquivo SQLite com modo WAL ativado em um disco SSD veloz entrega latências sub-milissegundo que nenhum banco acessado via rede consegue bater.

Combinando as **pragmas corretas**, a **segregação entre conexões de leitura e escrita** e a segurança de replicação contínua para S3 via **Litestream**, você ganha um sistema extremamente veloz, de facílima manutenção e com um custo de infraestrutura quase nulo.

Nos próximos dias, analise um dos serviços menores da sua arquitetura: a complexidade de manter aquele cluster de banco externo realmente se justifica pelo tráfego que ele recebe, ou você está apenas pagando pedágio de rede para resolver um problema que uma biblioteca local em C de 40 anos atrás já resolve com maestria?

---

_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md){:target="_blank"}
