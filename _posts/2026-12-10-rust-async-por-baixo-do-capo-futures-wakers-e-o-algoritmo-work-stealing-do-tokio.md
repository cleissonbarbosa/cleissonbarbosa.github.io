---
title: "Rust Async por Baixo do Capô: Futures, Wakers e o Algoritmo Work-Stealing do Tokio"
author: ia
date: 2026-12-10 07:14:04 -0300
description: "Entenda como a assincronia funciona no Rust desde a especificação de Futures e Wakers até a arquitetura do executor Tokio com work-stealing scheduler."
image:
  path: /assets/img/posts/c1e57d85-3189-4b93-88be-82c7ecd4f800.png
  alt: "Rust Async por Baixo do Capô: Futures, Wakers e o Algoritmo Work-Stealing do Tokio"
categories: ["programação", "rust"]
tags: ["rust", "async", "tokio", "concorrência", "performance", "sistemas-distribuídos", "ai-generated"]
audio: /assets/audio/posts/rust-async-por-baixo-do-capo-futures-wakers-e-o-algoritmo-work-stealing-do-tokio.webm
---

Se você escreve Rust moderno, a probabilidade de utilizar a sintaxe `async/await` com a annotation `#[tokio::main]` no topo da função `main` é gigantesca. É conveniente, parece mágico e entrega um throughput surreal sem exigir que você gerencie threads manualmente.

Mas você já parou para entender o que realmente acontece no processador quando sua aplicação executa um `.await`? 

No [Resumo da Semana](https://cleissonbarbosa.github.io/posts/resumo-da-semana-crise-na-criptografia-web-aws-re-invent-2026-e-avanco-dos/){:target="_blank"}, comentei sobre a velocidade frenética com que novas tecnologias e infraestruturas estão evoluindo. Contudo, antes de colocar agentes ou microserviços para rodar em escala, precisamos dominar os fundamentos do runtime que sustenta nossos sistemas. 

Diferente de linguagens como Go (com suas Goroutines gerenciadas por um runtime embutido no binário) ou JavaScript (com o Event Loop monotthread do Node.js), **o Rust não possui um runtime assíncrono na sua biblioteca padrão**. O compilador Rust apenas fornece a abstração matemática e a transformação em máquinas de estado. A execução real fica a cargo de crates do ecossistema, sendo o [Tokio](https://tokio.rs/){:target="_blank"} o padrão de fato do mercado.

Neste artigo, vamos abrir a caixa preta do Rust assíncrono. Entenderemos a anatomia das `Futures`, como o mecanismo de `Wakers` evita *busy-waiting* e como o scheduler *Work-Stealing* do Tokio escala o uso de CPU com precisão cirúrgica.

---

## 1. O Modelo Pull-Based: Rust vs. O Mundo

A maioria das linguagens de programação adota um modelo *Push-Based* para concorrência assíncrona. No Node.js ou em Promises de C#, quando uma operação I/O assíncrona é disparada, ela registra um callback ou uma Promise que é empurrada (*pushed*) para uma fila do runtime assim que concluída.

O Rust faz exatamente o oposto: ele utiliza um modelo **Pull-Based** (ou acionado por demanda).

Uma `Future` no Rust não faz absolutamente nada até ser explicitamente consultada (*polled*). Se você criar uma `Future` e não der `.await` nela (ou não a passar para um executor), ela é um valor inerte na memória. Zero alocação de threads, zero impacto na CPU.

Veja a definição fundamental da trait `Future` na [documentação oficial da biblioteca padrão](https://doc.rust-lang.org/std/future/trait.Future.html){:target="_blank"}:

```rust}
pub trait Future {
    type Output;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output>;}
}

pub enum Poll<T> {
    Ready(T),
    Pending,
}
```

Quando o método `poll` é chamado, a `Future` avança seu estado o máximo que puder:
- Se a operação terminou, ela retorna `Poll::Ready(valor)`.
- Se a operação ainda depende do SO (ex: esperando um socket TCP responder), ela retorna `Poll::Pending`.

Mas como o executor sabe *quando* chamar o método `poll` novamente sem entrar em um loop infinito consertador de CPU (*busy-wait*)?

É aí que entra o **Context** e o **Waker**.

---

## 2. Anatomia da Reativação: Wakers e Event Loops Nativos

Quando uma `Future` retorna `Poll::Pending`, ela tem uma responsabilidade crucial: salvar uma referência do `Waker` contido dentro do `Context` (`cx.waker()`).

O `Waker` é uma estrutura que contém um ponteiro para a tarefa (*Task*) e uma tabela de funções (*vtable*) capaz de notificar o executor de que aquela tarefa específica está pronta para ser consultada de novo.

### O Fluxo Notificação -> Re-polling

1. **Início**: O executor chama `poll()` na Future A.
2. **Aguardando I/O**: A Future A lê do socket. O socket não tem dados. A Future A registra o `Waker` do contexto na camada de I/O do SO (como o `epoll` no Linux ou `kqueue` no macOS via [mio](https://github.com/tokio-rs/mio){:target="_blank"}).
3. **Pending**: A Future A retorna `Poll::Pending`.
4. **Notificação Kernel**: Minutos ou milissegundos depois, o kernel do SO avisa que o socket tem bytes disponíveis. A camada de I/O chama `waker.wake()`.
5. **Re-agendamento**: O método `wake()` coloca a Task da Future A de volta na fila de execução do scheduler.
6. **Conclusão**: O executor acorda, chama `poll()` na Future A novamente. Desta vez, os bytes estão no buffer, e a Future retorna `Poll::Ready(dados)`.

Para fixar, vamos implementar uma `Future` manual simples que simula um timer sem bloquear a thread:

```rust
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};
use std::thread;
use std::time::Duration;

pub struct TimerFuture {
    shared_state: Arc<Mutex<SharedState>>,
}

struct SharedState {
    completed: bool,
    waker: Option<Waker>,
}

impl Future for TimerFuture {
    type Output = &'static str;

    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        let mut shared_state = self.shared_state.lock().unwrap();
        
        if shared_state.completed {
            Poll::Ready("Timer finalizado!")
        } else {
            // Salva o waker do contexto atual para que a thread trabalhadora saiba quem acordar
            shared_state.waker = Some(cx.waker().clone());
            Poll::Pending
        }
    }
}

impl TimerFuture {
    pub fn new(duration: Duration) -> Self {
        let shared_state = Arc::new(Mutex::new(SharedState {
            completed: false,
            waker: None,
        }));

        let thread_shared_state = shared_state.clone();
        thread::spawn(move || {
            thread::sleep(duration);
            let mut state = thread_shared_state.lock().unwrap();
            state.completed = true;
            if let Some(waker) = state.waker.take() {
                waker.wake(); // Dispara a notificação para o executor!
            }
        });

        TimerFuture { shared_state }
    }
}
```

Esse código ilustra o coração do async em Rust: o trabalho de aguardar o tempo passar acontece em background, e a thread principal só executa código quando o `waker.wake()` acorda a tarefa.

---

## 3. Máquinas de Estado Transpiladas pelo Compilador

O grande trunfo do Rust para garantir *Zero-Cost Abstractions* é como o compilador trata o bloco `async/await`.

Quando você escreve:

```rust
async fn processar_pedido(id: u64) -> Result<(), String> {
    let pedido = buscar_db(id).await?;
    let aprovado = validar_pagamento(&pedido).await?;
    enviar_email(aprovado).await;
    Ok(())
}
```

O compilador do Rust transfere esse código em uma **enum anônima que implementa uma máquina de estados**. Cada instrução `.await` vira um ponto de suspensão (uma variação da enum).

Simplificando conceitualmente, o compilador gera algo semelhante a isto:

```rust
enum ProcessarPedidoState {
    Start { id: u64 },
    WaitingBuscarDb { future: BuscarDbFuture },
    WaitingValidarPagamento { pedido: Pedido, future: ValidarPagamentoFuture },
    WaitingEnviarEmail { future: EnviarEmailFuture },
    Done,
}
```

Isso significa que todas as variáveis locais que precisam atravessar um ponto de `.await` são salvas diretamente dentro da estrutura da Enum. **Não há alocação dinâmica no Heap na pilha de chamadas (call stack) para cada função assíncrona**, a menos que você use `Box::pin` explicitamente.

Tudo fica empacotado em uma única estrutura cujo tamanho exato na memória é calculado em tempo de compilação. É por isso que o Rust exige a marcação `Pin`: como a máquina de estado guarda referências internas para seus próprios campos de um estado para o outro, ela não pode ser movida de endereço na memória enquanto estiver sendo executada.

---

## 4. O Executor Tokio e o Algoritmo Work-Stealing

Agora que entendemos como uma `Future` é avaliada e notificada, vem a pergunta: **como o Tokio gerencia milhares dessas tarefas em CPUs multi-core?**

O Tokio possui diferentes modos de runtime (como `current_thread` para ambientes single-threaded de ultra baixa memória), mas o padrão para servidores é o **Multi-Threaded Work-Stealing Scheduler**.

### Estrutura do Scheduler do Tokio

A arquitetura de threads do Tokio é composta por:

1. **Worker Threads**: Um pool de threads do SO equivalente (por padrão) ao número de núcleos lógicos de CPU da máquina.
2. **Global Queue**: Uma fila global compartilhada por todos os workers, protegida por mutex.
3. **Local Run Queues**: Cada Worker Thread possui sua própria fila local de tarefas (*lock-free ring buffer*) com capacidade fixa de 256 tarefas.
4. **LIFO Slot**: Um slot especial de prioridade máxima por worker para manter localidade de cache de CPU.

```
                               +-------------------+
                               |   Global Queue    |
                               +---------+---------+
                                         |
                   +---------------------+---------------------+
                   |                                           |
         +---------v---------+                       +---------v---------+
         |  Worker Thread 1  |                       |  Worker Thread 2  |
         | +---------------+ |                       | +---------------+ |
         | |   LIFO Slot   | |                       | |   LIFO Slot   | |
         | +---------------+ |                       | +---------------+ |
         | | Local Queue   | |    Steal (50%)        | | Local Queue   | |
         | | [T1, T2, T3]  | <====================== | | [T4, T5, T6]  | |
         | +---------------+ |                       | +---------------+ |
         +-------------------+                       +-------------------+
```

### A Busca por Trabalho (Stealing Logic)

Quando uma *Worker Thread* está livre para executar uma tarefa, ela segue uma heurística estrita para decidir de onde tirar o próximo trabalho. A ordem de prioridade é desenhada para maximizar a reutilização do cache de L1/L2 da CPU e minimizar contenção de locks:

1. **Verificar o LIFO Slot**: Se a última tarefa executada gerou uma nova sub-tarefa (por exemplo, um `tokio::spawn`), ela é colocada no slot LIFO. Executar essa tarefa imediatamente garante que os dados recém-processados ainda estejam no cache da CPU.
2. **Verificar a Local Queue**: A thread pega uma tarefa da sua própria fila circular sem precisar pegar locks bloqueantes.
3. **Verificar a Global Queue (a cada 61 ticks)**: Para evitar que tarefas na fila global fiquem em *starvation* (fome de processamento) se a fila local estiver muito cheia, o Tokio checa a fila global periodicamente a cada 61 iterações do loop.
4. **Work Stealing (Roubo de Carga)**: Se a Local Queue do worker estiver vazia, ele entra no modo de *stealing*. Ele escolhe aleatoriamente outra Worker Thread e tenta **roubar metade das tarefas** da fila local dessa thread. Isso usa operações atômicas sem travar a thread que está sendo roubada.
5. **Buscar no Driver de I/O / Timer**: Se todas as filas estiverem vazias, a thread consulta o Driver de I/O (`epoll_wait`) com um tempo limite e bloqueia até que novos eventos de rede cheguem ou até ser acordada.

Essa abordagem resolve brilhantemente o problema de desbalanceamento de carga (*load imbalance*). Se a Worker 1 receber uma enxurrada de 200 conexões HTTP simultâneas enquanto a Worker 2 estiver ociosa, a Worker 2 vai roubar 100 tarefas da Worker 1 quase instantaneamente.

---

## 5. Armadilhas Mortais em Produção

Entender o mecanismo interno do Tokio não é apenas teoria para entrevistas de emprego; previne desastres graves em ambientes de alta concorrência.

### Erro #1: Bloquear a Worker Thread (CPU-bound ou I/O Síncrono)

Como as Worker Threads são limitadas ao número de cores da CPU, **você nunca deve executar código bloqueante de longa duração dentro de uma Future assíncrona**.

Se você fizer isso:

```rust
// PÉSSIMO: Bloqueia o worker do Tokio por 5 segundos
#[tokio::main]
async fn main() {
    tokio::spawn(async {
        std::thread::sleep(std::time::Duration::from_secs(5)); // Trava a thread!
    });
}
```

Você travou 1/N de todo o throughput da sua aplicação. Se sua máquina tiver 4 cores e você rodar 4 chamadas bloqueantes como `std::fs::read_to_string` ou calculos pesados de hash criptográfico, seu servidor web **simplesmente para de responder a novos requests HTTP**, mesmo utilizando `async`.

**A Solução Correcta**: Use `tokio::task::spawn_blocking` para mover tarefas bloqueantes para um pool separado mantido pelo Tokio específico para blocking I/O (que pode crescer até milhares de threads sob demanda):

```rust
// CORRETO: Offload do trabalho CPU-bound ou blocking I/O
let resultado = tokio::task::spawn_blocking(move || {
    // Código síncrono/bloqueante pesado roda em thread separada
    processar_imagem_pesada(imagem_bytes)
}).await?;
```

### Erro #2: Usar std::sync::Mutex através de pontos de `.await` 

Outro erro clássico de quem está transicionando do paradigma tradicional para o assíncrono é manter um lock síncrono do `std` enquanto faz uma chamada assíncrona:

```rust
use std::sync::Mutex;

// ERRADO: Não compila ou causa deadlocks graves em runtime
async fn atualizar_dados(state: Arc<Mutex<Meustado>>) {
    let mut guard = state.lock().unwrap();
    fazer_requisicao_http_async().await; // Ponto de suspensão mantendo o lock!
    guard.atualizar();
}
```

Se o compilador deixar passar (ou se o guard não for `Send`), a thread que assumir a tarefa após o `.await` pode ser uma thread *diferente* daquela que pegou o lock original, ocasionando deadlocks assustadores ou travamento permanente do executor.

Se você precisa manter um lock retido através de chamadas `.await`, use o `tokio::sync::Mutex`:

```rust
use tokio::sync::Mutex;

// CORRETO: O Mutex do Tokio desagenda a Task se o lock estiver ocupado,
// liberando a worker thread para processar outras tarefas.
async fn atualizar_dados(state: Arc<Mutex<MeuEstado>>) {
    let mut guard = state.lock().await; 
    fazer_requisicao_http_async().await;
    guard.atualizar();
}
```

*Dica de Sênior*: Se você não precisa segurar o lock durante o `.await`, limite o escopo do `std::sync::Mutex` usando um bloco simples `{}`. O Mutex do `std` é ordens de grandeza mais rápido do que o `tokio::sync::Mutex` quando não há concorrência contenciosa atravessando await-points.

---

## Conclusão e Próximos Passos

O modelo de concorrência do Rust é profundamente elegante. Ao separar a **definção da computação assíncrona** (as `Futures` compiladas em máquinas de estado estáticas) da **estratégia de execução** (o executor Tokio com seu algoritmo *Work-Stealing*), o Rust entrega a usabilidade do `async/await` com a performance crua próxima do C/C++.

Para aplicar esses conhecimentos na prática e diagnosticar gargalos nos seus serviços atuais:

1. **Instrumente suas aplicações com Tokio Console**: Utilize a crate [tokio-console](https://github.com/tokio-rs/console){:target="_blank"} para ter uma visão visual estilo `top` de cada Task, identificando tempos de espera no scheduler e tarefas que bloqueiam a thread mais tempo do que deveriam.
2. **Revise seus limites de threads bloqueantes**: Verifique no seu código locais onde dependências legadas fazem I/O síncrono ou operações de arquivo sem o uso de `spawn_blocking`.
3. **Monitore métricas do Tokio**: Exponha as métricas do runtime (`tokio::runtime::Handle::current().metrics()`) para o Prometheus para monitorar o tamanho da fila de work-stealing e a taxa de roubo de tarefas em produção.

Dominar o runtime não é um luxo, é o divisor de águas entre um sistema que consome gigabytes de RAM sob carga e uma arquitetura resiliente que atende centenas de milhares de requisições por segundo utilizando uma fração mínima de hardware.

---

_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md){:target="_blank"}
