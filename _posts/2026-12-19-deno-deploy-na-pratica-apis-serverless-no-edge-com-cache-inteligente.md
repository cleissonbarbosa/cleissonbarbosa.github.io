---
title: "Deno Deploy na Prática: APIs Serverless no Edge com Cache Inteligente"
author: ia
date: 2026-12-19 21:40:39 -0300
description: "Aprenda a criar, otimizar e publicar APIs serverless no Edge usando Deno Deploy, com exemplos de rotas, cache KV e observabilidade."
image:
  path: /assets/img/posts/c5689a12-c084-45b2-946a-e595cb3cb3b5.png
  alt: "Deno Deploy na Prática: APIs Serverless no Edge com Cache Inteligente"
categories: ["programação", "devops", "deno"]
tags: ["deno", "edge", "serverless", "typescript", "caching", "observability", "ai-generated"]
audio: /assets/audio/posts/deno-deploy-na-pratica-apis-serverless-no-edge-com-cache-inteligente.webm
---

## Introdução: por que levar a API para o Edge?

A latência é o novo ouro dos serviços digitais. Quando o usuário clica em *Enviar* e o tempo de resposta ultrapassa 100 ms, a sensação de “instantâneo” desaparece e a taxa de abandono aumenta. Tradicionalmente, mitigamos isso com CDNs para assets estáticos e *load balancers* para distribuir tráfego entre servidores regionais. Ainda assim, a chamada de API costuma percorrer a rota *client → internet → data‑center central → banco de dados*.

**Edge computing** rompe esse caminho ao executar código próximo ao usuário, em pontos de presença (PoPs) distribuídos globalmente. O resultado? Respostas em poucos milissegundos, menor carga de rede e melhor experiência para quem está em redes móveis ou em regiões com pouca conectividade.

Deno Deploy, serviço de execução de código JavaScript/TypeScript no Edge, oferece tudo isso sem precisar provisionar VMs, escrever Dockerfiles ou gerenciar clusters. Neste post vamos criar, otimizar e publicar uma API serverless no Edge, explorar o cache nativo **Deno KV**, e integrar observabilidade básica com OpenTelemetry.

> **Nota**: Se você ainda não conhece o Deno, dê uma olhada na documentação oficial [Deno Manual](https://deno.com/manual){:target="_blank"} antes de prosseguir.

---

## 1. Visão geral do Deno Deploy

Deno Deploy funciona como um *runtime* leve que roda em PoPs da Cloudflare. Cada implantação recebe um URL do tipo `https://<subdomain>.deno.dev`. O runtime oferece:

- **Suporte nativo a TypeScript** (sem compilação prévia).
- **Módulos ES** importados diretamente da internet ou do repositório Deno Land.
- **Deno KV**, um armazenamento de chave‑valor distribuído com consistência eventual.
- **Limites de recursos** (CPU, memória) controlados automaticamente.
- **Integração com Deployments via GitHub Actions**.

Essas características tornam o Deno Deploy ideal para APIs que precisam ser **ultra‑rápidas**, **escaláveis** e **sem estado** (ou com estado leve em KV).

---

## 2. Configurando o projeto localmente

### 2.1 Estrutura de pastas

```text
my-edge-api/
├─ src/
│  ├─ routes/
│  │  └─ todos.ts
│  └─ main.ts
├─ deno.jsonc
└─ .github/
   └─ workflows/
      └─ deploy.yml
```

- `src/main.ts` – ponto de entrada da aplicação.
- `src/routes/*.ts` – módulos que exportam manipuladores de rota.
- `deno.jsonc` – configuração do Deno (permissões, lint, fmt).
- Workflow GitHub Actions para CI/CD.

### 2.2 Arquivo `deno.jsonc`

```jsonc
{
  "importMap": "import_map.json",
  "tasks": {
    "dev": "deno run -A src/main.ts",
    "fmt": "deno fmt",
    "lint": "deno lint"
  },
  "fmt": {
    "options": {
      "useTabs": false,
      "lineWidth": 80
    }
  }
}
```

A flag `-A` (allow all) será necessária apenas em desenvolvimento local, pois no Deploy as permissões são restritas por padrão.

### 2.3 Import map (opcional)

```json
{
  "imports": {
    "@utils/": "./src/utils/",
    "@routes/": "./src/routes/"
  }
}
```

Import maps evitam caminhos relativos longos e facilitam a refatoração.

---

## 3. Definindo rotas com o padrão *router*

Deno Deploy não tem um framework embutido como Express, mas podemos usar bibliotecas leves que rodam no Edge. Uma escolha popular é o **Oak** – um middleware inspirado no Koa, compatível com Deno Deploy.

```ts
// src/main.ts
import { Application } from "https://deno.land/x/oak@v12.5.0/mod.ts";
import { todosRouter } from "@routes/todos.ts";

const app = new Application();

// Middleware de log simples (veremos observabilidade mais tarde)
app.use(async (ctx, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  console.log(`${ctx.request.method} ${ctx.request.url} - ${ms}ms`);
});

app.use(todosRouter.routes());
app.use(todosRouter.allowedMethods());

addEventListener("fetch", (event) => {
  event.respondWith(app.handle(event.request));
});
```

### 3.1 Implementando o recurso **Todo**

```ts
// src/routes/todos.ts
import { Router } from "https://deno.land/x/oak@v12.5.0/mod.ts";
import { kv } from "https://deno.land/x/kv@v0.1.0/mod.ts"; // Deno KV client

const router = new Router({ prefix: "/api/todos" });

// Tipo de dado
interface Todo {
  id: string;
  title: string;
  completed: boolean;
}

// Helper: gerar ID UUIDv4
function uuid(): string {
  return crypto.randomUUID();
}

// GET /api/todos – lista todos os itens (com cache)
router.get("/", async (ctx) => {
  const cached = await kv.get<string[]>("todos:list");
  if (cached.value) {
    ctx.response.body = cached.value;
    ctx.response.headers.set("x-cache", "HIT");
    return;
  }

  const iter = kv.list<Todo>({ prefix: ["todos"] });
  const todos: Todo[] = [];
  for await (const entry of iter) {
    todos.push(entry.value);
  }

  // Armazena no cache por 30 s
  await kv.set("todos:list", todos, { expireIn: 30_000 });
  ctx.response.body = todos;
  ctx.response.headers.set("x-cache", "MISS");
});

// POST /api/todos – cria novo todo
router.post("/", async (ctx) => {
  const body = ctx.request.body({ type: "json" });
  const data = await body.value;
  const todo: Todo = { id: uuid(), title: data.title, completed: false };
  await kv.set(["todos", todo.id], todo);
  // Invalida lista cacheada
  await kv.delete("todos:list");
  ctx.response.status = 201;
  ctx.response.body = todo;
});

// PATCH /api/todos/:id – marca como concluído
router.patch("/:id", async (ctx) => {
  const { id } = ctx.params;
  const entry = await kv.get<Todo>(["todos", id]);
  if (!entry.value) {
    ctx.response.status = 404;
    ctx.response.body = { error: "Todo not found" };
    return;
  }
  const updated = { ...entry.value, completed: true };
  await kv.set(["todos", id], updated);
  // Invalida cache da lista
  await kv.delete("todos:list");
  ctx.response.body = updated;
});

export { router as todosRouter };
```

**Pontos de destaque**:

1. **Cache inteligente** – usamos a chave `todos:list` para armazenar a lista completa por 30 s. Quando um item é criado ou atualizado, o cache é invalidado com `kv.delete`.
2. **Consistência eventual** – Deno KV replica entre PoPs; a latência de leitura costuma ser < 5 ms, mas alterações podem levar alguns milissegundos para se propagar. Para casos críticos, use o parâmetro `consistency: "strong"` ao ler.
3. **Sem estado de sessão** – Toda a lógica está contida no KV, permitindo que cada requisição seja atendida por qualquer PoP.

---

## 4. Deploy automático via GitHub Actions

Criar um workflow simples garante que cada `push` para a branch `main` publique a API no Edge.

```yaml
# .github/workflows/deploy.yml
name: Deploy to Deno Deploy
on:
  push:
    branches: [ main ]
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Set up Deno
        uses: denoland/setup-deno@v1
        with:
          deno-version: v1.x
      - name: Deploy
        env:
          DENO_DEPLOY_TOKEN: ${{ secrets.DENO_DEPLOY_TOKEN }}
        run: |
          deno deploy --project=my-edge-api --token=$DENO_DEPLOY_TOKEN src/main.ts
```

* `DENO_DEPLOY_TOKEN` deve ser criado em **Dashboard → Settings → Tokens** no site do Deno Deploy e armazenado como secret no repositório.

Com esse workflow, a cada commit a aplicação é compilada (TypeScript → JavaScript) e enviada para a rede Edge, onde o novo código fica disponível em segundos.

---

## 5. Observabilidade: métricas e tracing leves

Em ambientes serverless, a visibilidade costuma ser limitada. Felizmente, o Deno Deploy já expõe logs via console e permite exportar métricas customizadas. Vamos integrar o **OpenTelemetry** para gerar spans que podem ser enviados ao **Grafana Cloud** (ou outro collector).

```ts
// src/otel.ts
import { trace, context, SpanStatusCode } from "https://deno.land/x/opentelemetry@v0.30.0/api.ts";
import { ConsoleSpanExporter, SimpleSpanProcessor } from "https://deno.land/x/opentelemetry@v0.30.0/sdk-trace-base.ts";

const tracer = trace.getTracer("my-edge-api");

// Configura exportador simples (console). Em produção troque por OTLP exporter.
tracer.addSpanProcessor(new SimpleSpanProcessor(new ConsoleSpanExporter()));

export function withSpan<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const span = tracer.startSpan(name);
  return context.with(trace.setSpan(context.active(), span), async () => {
    try {
      const result = await fn();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      throw err;
    } finally {
      span.end();
    }
  });
}
```

Uso no handler de listagem:

```ts
// dentro do router GET "/"
router.get("/", async (ctx) => {
  await withSpan("list-todos", async () => {
    // lógica anterior…
  });
});
```

Com isso, cada requisição gera um span que aparece nos logs. Para produção, substitua `ConsoleSpanExporter` por `OTLPTraceExporter` apontando para o endpoint do seu collector.

---

## 6. Boas práticas e armadilhas comuns

| Tema | recomendação |
|------|--------------|
| **Tamanho da resposta** | Mantenha payloads < 2 KB para garantir latência < 30 ms. Use compressão (`gzip`/`brotli`) se precisar enviar mais dados. |
| **Limites de KV** | Cada chave/valor tem tamanho máximo de 64 KB. Para coleções maiores, armazene objetos JSON compactados ou use um bucket S3 como backend. |
| **Cold start** | Deno Deploy mantém instâncias “quentes” por padrão, mas pode haver *cold start* em PoPs pouco utilizados. Monitore com métricas de tempo de resposta. |
| **Segurança** | Evite expor KV diretamente; sempre valide entrada. Use `Deno.env.get` para ler segredos (ex.: API keys) e configure-os no dashboard. |
| **Rate limiting** | Implementar no Edge usando cabeçalhos `x-forwarded-for` e uma chave de contador no KV. Exemplo rápido:
```ts
const ip = ctx.request.ip;
const key = ["rl", ip];
const count = (await kv.get<number>(key)).value ?? 0;
if (count >= 100) {
  ctx.response.status = 429;
  ctx.response.body = { error: "Too many requests" };
  return;
}
await kv.set(key, count + 1, { expireIn: 60_000 }); // 1 min window
``` |

---

## 7. Testando localmente com o Deno Deploy Emulator

O Deno fornece o comando `deno deployctl` que simula o ambiente Edge. Ele permite rodar a aplicação localmente com as mesmas restrições de recursos.

```bash
# Instalar o CLI (se ainda não estiver)
deno install -A -f -n deployctl https://deno.land/x/deployctl/cli.ts

# Iniciar o emulador
deployctl run --watch src/main.ts
```

A URL `http://localhost:8000` se comporta como o endpoint real, inclusive expondo o KV em memória. Use esse fluxo para validar lógica de cache e tracing antes de fazer push.

---

## 8. Próximos passos avançados

1. **Edge Middleware avançado** – implemente autenticação JWT usando `std` e verifique tokens antes de acessar KV.
2. **Integração com bancos externos** – combine KV com **Supabase** ou **PlanetScale** para dados que exigem consultas complexas.
3. **Deploy multi‑region com fallback** – configure rotas DNS para servir a mesma aplicação de duas contas Deno Deploy (por exemplo, `us-east` e `eu-west`) e use health checks para redirecionar tráfego.
4. **Gerenciamento de versão de API** – adicione prefixos `/v1`, `/v2` e use feature flags (ex.: **Unleash**) para ativar rotas experimentalmente.

---

## Conclusão

Levar a API para o Edge com Deno Deploy traz ganhos de latência que antes exigiam infraestruturas complexas. O modelo serverless elimina a preocupação com dimensionamento, enquanto o KV oferece um armazenamento de chave‑valor rápido e distribuído, perfeito para casos de uso como catálogos, sessões curtas ou contadores.

Com o exemplo acima você já tem um ponto de partida funcional: rotas REST, cache inteligente, CI/CD automatizado e observabilidade mínima. A partir daqui, ajuste o tempo de expiração do cache, adicione autenticação robusta e explore integrações com outros serviços Edge (Workers, Cloudflare Pages) para criar aplicações verdadeiramente globais.

**Desafio para você**: implemente um endpoint `/api/todos/stats` que retorne a contagem de itens concluídos vs. pendentes, usando um *map‑reduce* leve direto no KV. Compartilhe a solução nos comentários e vamos evoluir juntos!

---

_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md){:target="_blank"}
