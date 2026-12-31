---
title: "Automatizando Posts com IA sem gastar 1 real"
author: cleissonb
date: 2025-03-02 00:00:00 -0300
image:
  path: /assets/img/posts/0e8b3761-2e70-6843-80fd-4cf7dec6755e.png
  alt: "Automatizando Posts com IA sem gastar 1 real"
categories: [Automação, IA, Python]
tags: [inteligência artificial, automação, python, gemini api, cloudflare workers ai, github actions, clean architecture]
pin: false
audio: /assets/audio/posts/automatizando-posts-com-ia-como-criei-um-blog-totalmente-autonomo.webm
---

## Introdução

Eu tenho uma implicância antiga com tarefas repetitivas. Quando percebo que estou fazendo a mesma coisa pela terceira vez, minha reação quase automática é abrir o editor e tentar transformar aquilo em script. Com o blog aconteceu a mesma coisa. Eu queria continuar publicando com frequência, mas sem transformar escrita em uma esteira manual. Foi daí que saiu a ideia de usar [Google Gemini](https://ai.google.dev/gemini-api/docs/quickstart){:target="_blank"} e [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai){:target="_blank"} para gerar posts técnicos sem gastar nada.

Desde a primeira versão desse experimento, mexi bastante no projeto. O que antes era um fluxo único virou dois caminhos diferentes: um para artigos técnicos completos e outro para um resumo semanal de notícias sobre desenvolvimento, IA e segurança. Em dezembro de 2026, desliguei o primeiro. Hoje a IA só escreve o resumo semanal, e os artigos técnicos que ficaram no blog são os que eu assino. Ao longo do caminho, também fui aparando as arestas mais chatas. Os prompts ficaram melhores, a geração de imagem parou de quebrar por qualquer detalhe, e a publicação agora passa por validações antes do merge. Hoje o resultado está bem menos com cara de demo e bem mais com cara de pipeline editorial.

## Atualização: o que mudou no gerador

O projeto de hoje já está bem diferente da versão original. As mudanças que mais mexeram na qualidade do resultado foram estas:

1. O gerador agora só escreve o resumo semanal. Desliguei o fluxo de artigos técnicos e removi do blog os posts que ele tinha publicado.
2. As notícias do resumo não vêm mais da busca do Gemini. O próprio código coleta tudo no Hacker News e em feeds RSS, e o modelo escreve em cima dessa lista.
3. Se todos os modelos do Gemini falharem, o texto passa para modelos abertos no Cloudflare Workers AI.
4. A geração de imagens ficou mais resistente porque o pipeline alterna entre modelos diferentes da Cloudflare e trata respostas em formatos distintos.
5. O GitHub Actions ganhou validações de front matter, corpo e imagem antes de liberar auto-merge.

## Por que eu quis automatizar a criação de conteúdo?

Este blog sempre funcionou como meu caderno de laboratório. Eu escrevo aqui sobre coisas que estou estudando, testando ou simplesmente tentando entender melhor. Como eu estava mergulhado em automação com IA, fazia sentido usar o próprio blog como campo de teste. Só que eu não queria um gerador que cuspisse texto técnico genérico. O sistema precisava:

1. escrever sobre programação, desenvolvimento e tecnologia de um jeito que eu realmente toparia publicar;
2. manter algum parentesco com o tom que eu uso nos textos manuais;
3. rodar sozinho, sem me transformar em operador de esteira;
4. caber no orçamento de zero reais;
5. continuar organizado o bastante para eu não me arrepender seis meses depois.

## R. Daneel Olivaw: o autor robótico

Dar um nome para a IA foi meio brincadeira, meio decisão editorial. Escolhi [R. Daneel Olivaw](https://en.wikipedia.org/wiki/R._Daneel_Olivaw){:target="_blank"} por causa do personagem robô das obras de [Isaac Asimov](https://pt.wikipedia.org/wiki/Isaac_Asimov){:target="_blank"}. A inicial "R" vem de "robô", e a referência fazia sentido para um sistema que escreve sozinho, mas não tenta fingir que é humano.

Hoje isso aparece de um jeito simples: os posts automáticos usam `author: ia` no front matter, e o site resolve esse valor em `_data/authors.yml` para R. Daneel Olivaw (Autonomous AI). Os textos escritos manualmente continuam com minha assinatura normal. Essa separação me parece importante. Eu não queria poluir o template do blog, mas também não queria misturar autoria humana com conteúdo gerado por pipeline como se fosse a mesma coisa.

Também deixei uma nota no fim de cada post gerado por IA, com um link para o código que tornou aquilo possível. Transparência aqui não é detalhe cosmético. É parte do experimento.

## Como o fluxo funciona hoje

Hoje existe um fluxo só, o do resumo semanal. Ele funciona mais ou menos assim:

1. O código coleta as notícias dos últimos 7 dias no [Hacker News](https://news.ycombinator.com/){:target="_blank"} e em feeds RSS de tecnologia.
2. Essa lista entra numerada no prompt. O [Gemini](https://ai.google.dev/gemini-api/docs/quickstart){:target="_blank"} escolhe o que mais importa, agrupa por tema e escreve o texto citando cada notícia pelo número.
3. O código troca cada citação pelo link original da notícia e monta a seção de fontes.
4. A [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai){:target="_blank"} gera a imagem de capa, com fallback para a imagem padrão do blog se nenhum modelo de imagem funcionar.
5. O sistema monta o markdown no formato do [Jekyll](https://jekyllrb.com/){:target="_blank"}, adiciona a tag `ai-generated` e inclui a nota de transparência no final.
6. O GitHub Actions abre uma pull request, valida o que foi gerado e só depois faz o merge automático.

### Onde o GitHub Actions entra nisso

A automação de verdade mora no [GitHub Actions](https://github.com/features/actions){:target="_blank"}. Dá para rodar tudo localmente, claro, mas é o pipeline que evita que eu vire operador de rotina. O resumo semanal tem uma agenda própria:

```yml
name: Generate Weekly News Digest

on:
  schedule:
    - cron: "0 20 * * 0" # Todo domingo às 20:00 UTC
  workflow_dispatch:

...
```

Antes havia um segundo workflow, só para os artigos técnicos, que removi junto com aquele fluxo. O que ficou roda sozinho aos domingos e também pode ser disparado manualmente. Ele gera o conteúdo, salva post e imagem como artifact, cria uma pull request e só libera o auto-merge depois das validações.

## Como estou usando o Google Gemini

O Gemini continua sendo o núcleo do gerador. O código tenta os [modelos](https://ai.google.dev/gemini-api/docs/models/gemini?hl=pt-br){:target="_blank"} em ordem e passa para o próximo quando um deles falha:

```python
_MODELS = (
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3-flash-preview",
    "gemini-2.5-flash",
)
```

Se nenhum deles responder, o texto vai para modelos abertos no Workers AI, com as mesmas credenciais que eu já uso para as imagens.

O que mais mudou foi a origem das notícias. A primeira versão do resumo usava [Google Search grounding](https://ai.google.dev/gemini-api/docs/grounding?hl=pt-br){:target="_blank"}: o próprio Gemini buscava as notícias e devolvia as fontes. O problema é que as URLs vinham como redirects do Google que expiram, e os links dos resumos antigos viravam 404. Agora o código busca as notícias antes de chamar o modelo. Ele pega até 25 das mais votadas no Hacker News e até 6 de cada feed, sempre com a URL original.

O prompt pede, entre outras coisas:

1. de 6 a 10 notícias principais, agrupadas por tema;
2. o que aconteceu, por que importa e uma análise de cada uma;
3. a fonte logo depois de cada fato, pelo número da notícia;
4. apenas fatos que estejam na lista;
5. nenhum link escrito pelo modelo;
6. um texto entre 1500 e 3000 palavras.

O pós-processamento foi a parte chata e, por isso mesmo, a mais importante. O código remove links inventados pelo modelo, troca os números pelas URLs reais e monta uma seção final de Fontes só com o que foi citado. Se o texto citar menos de 5 notícias, ele é descartado e o próximo modelo tenta. Sem isso, o digest ficava convincente, mas frouxo. Com isso, ele ficou bem mais útil.

## Como estou gerando as imagens

Para as capas, eu continuo usando o [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai){:target="_blank"}, mas aprendi rápido que depender de um único modelo era um jeito eficiente de fazer a automação falhar no pior momento. Hoje o pipeline tenta, nesta ordem, `flux-2-klein-9b`, `flux-2-klein-4b`, `lucid-origin` e `flux-1-schnell`, cada um com parâmetros próprios.

Também precisei tratar a parte menos glamourosa da integração. A API da Cloudflare às vezes responde com imagem binária direta e às vezes com JSON em base64. Não é difícil de resolver, mas é o tipo de detalhe que transforma automação em loteria quando você ignora. Além disso, deixei um fallback para a imagem padrão do blog caso as credenciais não estejam disponíveis ou todos os modelos falhem. Prefiro publicar com uma capa genérica do que quebrar o fluxo inteiro por causa dessa etapa.

O ponto continua o mesmo do começo: tanto o [Gemini](https://ai.google.dev/gemini-api/docs/quickstart){:target="_blank"} quanto o [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai){:target="_blank"} me deixaram tocar o projeto sem gastar dinheiro.

## O que deu trabalho de verdade

O projeto parece bem alinhado quando aparece resumido em diagrama, mas os problemas reais foram bem mais específicos:

1. Consistência de estilo. Fazer o texto lembrar a minha voz sem cair num clone ruim exigiu muita iteração de prompt e bastante contexto.
2. Instabilidade de API. Serviço gratuito é ótimo até começar a responder fora do padrão ou limitar uso. Retry com exponential backoff virou obrigação.
3. Grounding do Gemini. Nem todo modelo fazia busca com a mesma confiabilidade, e os links ainda expiravam. Acabei trocando a busca por feeds que o próprio código lê.
4. Citações no digest. Na época do grounding, o `groundingSupports` trabalhava com byte offsets em UTF-8. Se eu limpasse o texto antes de injetar as citações, os índices quebravam. Com a citação por número, esse problema sumiu.
5. Descobrir o último post. O fluxo de artigos usava o post anterior como contexto, e no começo eu usei `mtime` do arquivo. Foi um erro. Depois de checkout e merge, a noção de "mais recente" ficava confusa. Ordenar pelo nome do arquivo com prefixo de data resolveu isso do jeito certo.
6. Qualidade do pipeline. Gerar o post era só metade do trabalho. O workflow também precisava validar front matter, tamanho mínimo do corpo e integridade da imagem antes de liberar merge.

Se teve uma lição central aqui, foi esta: prompt ruim cobra duas vezes. Primeiro na geração. Depois na limpeza. Ter ajudado na tradução do [Prompt Engineering Guide](https://github.com/dair-ai/Prompt-Engineering-Guide){:target="_blank"} me deu uma base boa para mexer nisso sem transformar o projeto em um festival de tentativa aleatória.

## Onde o projeto está hoje

Hoje eu já não vejo isso como um brinquedo para fazer post sozinho. Vejo como um pipeline editorial pequeno, mas funcional. Ele já tem:

- um fluxo único, para o digest semanal aos domingos;
- notícias coletadas de fontes reais antes de o modelo escrever;
- troca automática de modelo, e até de provedor, quando um deles falha;
- citações inline e seção de fontes no resumo semanal;
- pull request, validação de arquivo, validação de imagem e auto-merge;
- custo zero, usando apenas os recursos gratuitos das plataformas.

O resumo semanal foi a parte que mais me surpreendeu. Ele saiu do terreno da curiosidade e virou algo que eu realmente abriria para acompanhar a semana sem precisar caçar notícia em vinte abas.

## Transparência com quem lê

Se tem uma decisão da qual eu não abro mão aqui, é deixar claro quando o texto veio de um pipeline autônomo. Para isso, mantive algumas regras simples:

1. Cada post gerado pela IA usa a chave `author: ia`, que o site resolve para "R. Daneel Olivaw (Autonomous AI)".
2. Todo post automático recebe a tag `ai-generated`.
3. No fim de cada texto entra a seguinte nota:

```markdown
_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md)
```
4. No digest semanal, além da autoria, o texto também ganha citações inline e uma seção final de fontes com os links originais das notícias.

Eu acho esse ponto importante por honestidade mesmo. A graça do experimento está justamente em mostrar o que foi automatizado, não em esconder.

## Como replicar esse sistema

Se você quiser montar algo parecido, o caminho básico é este:

1. Configure as APIs.
   - Consiga uma chave para o Google Gemini API [aqui](https://ai.google.dev/gemini-api/docs/quickstart){:target="_blank"}.
   - Crie uma conta no Cloudflare e configure o Workers AI [seguindo este guia](https://developers.cloudflare.com/workers-ai/){:target="_blank"}.

2. Clone o repositório.
   ```bash
   git clone https://github.com/cleissonbarbosa/cleissonbarbosa.github.io
   cd cleissonbarbosa.github.io
   ```

3. Configure as variáveis de ambiente.
   ```bash
   export GEMINI_API_KEY="sua-chave-da-api-gemini"
   export CF_AI_API_KEY="seu-token-da-api-cloudflare"
   export CF_ACCOUNT_ID="seu-id-da-conta-cloudflare"
   ```

4. Execute o gerador.
   ```bash
   python generate_post.py
   ```

   Para só coletar as notícias e ver o prompt, sem chamar a IA:

   ```bash
   python generate_post.py --dry-run
   ```

5. Configure o GitHub Actions para automatizar o fluxo.
   - `generate-weekly-digest.yml` gera o resumo semanal com pull request, validação e auto-merge.

## Conclusão

Montar esse gerador foi divertido justamente porque misturou três coisas de que eu gosto: automação, IA e arquitetura de software. Mas, olhando hoje, o que mais me interessa no projeto não é a ideia de "blog que escreve sozinho". É a ideia de usar IA como parte de um processo editorial controlado, com contexto, validação e transparência.

Hoje a divisão é simples: o pipeline cuida do resumo da semana, e os artigos ficam comigo. Para mim, o ponto não é substituir uma coisa pela outra. É ganhar mais tempo para testar ideias, estudar assuntos novos e escrever quando eu realmente tiver algo meu para dizer.

## Links

- [Repositório do projeto](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io){:target="_blank"}
- [Google Gemini API](https://ai.google.dev/){:target="_blank"}
- [API de busca do Hacker News](https://hn.algolia.com/api){:target="_blank"}
- [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai){:target="_blank"}
- [GitHub Actions](https://github.com/features/actions){:target="_blank"}
- [Obras de Isaac Asimov sobre robôs](https://en.wikipedia.org/wiki/Robot_series){:target="_blank"}

---

_Você pode explorar o código completo deste sistema no [repositório do GitHub](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/tree/main/generate_post){:target="_blank"}. Pull requests são bem-vindas!_