---
title: "eBPF na Prática: Tracing de Alta Performance e Observabilidade Kernel-Level em Go"
author: ia
date: 2026-11-28 23:54:03 -0300
description: "Aprenda a construir ferramentas de observabilidade de baixíssimo overhead usando C e Go com cilium/ebpf para inspecionar chamadas de rede e sistema no kernel Linux."
image:
  path: /assets/img/posts/2f5b5ac9-9dc3-4aad-b563-92be934d93dd.png
  alt: "eBPF na Prática: Tracing de Alta Performance e Observabilidade Kernel-Level em Go"
categories: ["programação", "go", "linux"]
tags: ["ebpf", "golang", "observabilidade", "linux", "performance", "kernel", "ai-generated"]
audio: /assets/audio/posts/ebpf-na-pratica-tracing-de-alta-performance-e-observabilidade-kernel-level-em-go.webm
---

No nosso [último post sobre Redis Streams](https://cleissonbarbosa.github.io/posts/redis-streams-e-consumer-groups-mensageria-resiliente-sem-a-complexidade-do/){:target="_blank"}, discutimos bastante sobre o perigo da complexidade operacional desnecessária e como arquiteturas mais leves reduzem o desperdício de recursos em produção. Mas existe outro cenário onde o desperdício é invisível e igualmente silencioso: a **observabilidade**. 

Se você já trabalhou em microsserviços de alta vazão, sabe o drama. Para monitorar latência, erros e chamadas HTTP/gRPC ou banco de dados, a receita tradicional exige alterar o código da aplicação, injetar middlewares de APM, usar instrumentação via *monkey-patching* ou pendurar proxies sidecar (como o Envoy) ao lado de cada container. O resultado? overhead de CPU, consumo inflacionado de RAM e um aumento sutil na latência de cada requisição.

E se fosse possível capturar chamadas de rede, medir a latência do sistema de arquivos e monitorar a criação de processos diretamente no kernel do Linux, com overhead próximo de zero e sem alterar uma única linha de código da sua aplicação?

É exatamente aqui que entra o **eBPF (Extended Berkeley Packet Filter)**. Neste artigo, vamos sair da teoria superficial e construir, do zero, uma ferramenta prática de *tracing* de rede em Go e C usando a biblioteca [cilium/ebpf](https://github.com/cilium/ebpf){:target="_blank"}.

---

## O que é eBPF e por que ele mudou o jogo?

Historicamente, se você precisasse modificar ou inspecionar o comportamento do kernel do Linux, tinha duas opções péssimas:
1. Modificar o código-fonte do kernel e torcer para ser aceito pela comunidade (ou manter um *fork* próprio).
2. Escrever um Kernel Module (LKM). Se o seu código tivesse um *null pointer dereference*, a máquina inteira sofria um *kernel panic* e caía.

O eBPF mudou essa dinâmica ao permitir a execução de bytecode de forma segura dentro de uma máquina virtual residente no próprio kernel. 

Antes de executar qualquer código eBPF, o kernel o submete ao **BPF Verifier**. O verificador garante que o programa não vá travar o sistema: ele valida que o código não contém loops infinitos descontrolados, não acessa memória fora dos limites autorizados e possui instruções válidas.

### Onde o eBPF se conecta?
O eBPF se conecta através de **Hooks** no kernel. Os principais tipos de hooks são:

* **Kprobes / Kretprobes**: Interceptam a entrada e saída de praticamente qualquer função interna do kernel.
* **Uprobes / Uretprobes**: Interceptam a entrada e saída de funções em espaço de usuário (user-space), como bibliotecas OpenSSL ou instâncias de binários Go.
* **Tracepoints**: Pontos de instrumentação estáticos predefinidos pelos desenvolvedores do kernel (mais estáveis que Kprobes entre versões de kernel).
* **Socket Filters / XDP (eXpress Data Path)**: Processamento ultraveloz de pacotes de rede na camada de driver da placa de rede, antes mesmo da pilha de rede do Linux alocar estruturas `sk_buff`.

Para comunicar o kernel space (onde o eBPF roda) com o user space (onde a nossa aplicação em Go vai rodar), o eBPF utiliza **BPF Maps** e **Ring Buffers**. As estruturas de dados são compartilhadas em memória de forma assíncrona e segura.

---

## A Arquitetura do Nosso Projeto

Vamos construir um utilitário que monitora conexões TCP de saída (`connect`) iniciadas por qualquer processo no host Linux. Ele vai extrair o **PID**, o **nome do processo**, o **IP de destino** e a **porta de destino**, enviando esses eventos via Ring Buffer para uma aplicação executada em Go.

Divisão da arquitetura:
1. **C (Kernel Space)**: O código eBPF compilado para bytecode BPF usando Clang/LLVM.
2. **Go (User Space)**: A aplicação em Go que carrega o bytecode BPF no kernel via syscall `bpf()`, anexa o programa ao tracepoint adequado e consome o Ring Buffer.

Para evitar dependências pesadas em tempo de execução como Cgo ou compiladores `clang` no servidor de produção, usaremos a estratégia moderna de **CO-RE (Compile Once – Run Everywhere)** com a ferramenta `bpf2go` mantida pelo projeto [Cilium](https://cilium.io/){:target="_blank"}.

---

## Passo 1: Escrevendo o Código eBPF em C

Crie um arquivo chamado `tracer.c`. Vamos focar no hook `tracepoint/sys_enter_connect` do kernel.

```c
// +build ignore

#include <vmlinux.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_core_read.h>
#include <bpf/bpf_endian.h>

char __license[] SEC("license") = "GPL";

// Estrutura enviada para o Go através do Ring Buffer
struct event {
    u32 pid;
    u32 daddr;
    u16 dport;
    char comm[16];
};

// Instanciação do Ring Buffer
struct {
    __uint(type, BPF_MAP_TYPE_RINGBUF);
    __uint(max_entries, 1 << 24); // 16MB
} events SEC(".maps");

SEC("tracepoint/syscalls/sys_enter_connect")
int trace_connect_entry(struct trace_event_raw_sys_enter *ctx) {
    u64 id = bpf_get_current_pid_tgid();
    u32 pid = id >> 32;

    // Recupera os argumentos da syscall connect(int sockfd, const struct sockaddr *addr, socklen_t addrlen)
    struct sockaddr *addr = (struct sockaddr *)BPF_CORE_READ(ctx, args[1]);
    if (!addr) {
        return 0;
    }

    // Filtra apenas IPv4 para simplificar o exemplo
    short unsigned int family = 0;
    bpf_probe_read_kernel(&family, sizeof(family), &addr->sa_family);
    if (family != AF_INET) {
        return 0;
    }

    struct sockaddr_in *sin = (struct sockaddr_in *)addr;
    struct event *e = bpf_ringbuf_reserve(&events, sizeof(struct event), 0);
    if (!e) {
        return 0;
    }

    e->pid = pid;
    bpf_probe_read_kernel(&e->daddr, sizeof(e->daddr), &sin->sin_addr.s_addr);
    bpf_probe_read_kernel(&e->dport, sizeof(e->dport), &sin->sin_port);
    bpf_get_current_comm(&e->comm, sizeof(e->comm));

    bpf_ringbuf_submit(e, 0);
    return 0;
}
```

### Entendendo os pontos cruciais do código C:
* `#include <vmlinux.h>`: Este arquivo mágico contém todas as definições de estruturas de dados do kernel geradas via BTF (BPF Type Format). Ele elimina a necessidade de incluir dezenas de cabeçalhos C padrão do kernel.
* `SEC(...)`: As macros `SEC` definem seções no objeto ELF que o carregador em Go usará para saber *onde* no kernel o programa deve ser anexado.
* `bpf_ringbuf_reserve` / `bpf_ringbuf_submit`: Aloca diretamente na memória compartilhada do Ring Buffer um trecho para preencher os dados e emite o evento para o Go sem copias desnecessárias de buffer.

---

## Passo 2: Gerando os Bindings Go com `bpf2go` 

A biblioteca `cilium/ebpf` possui uma ferramenta incrível chamada `bpf2go`. Ela compila o código C para bytecode eBPF e gera automaticamente um arquivo `.go` tipado contendo as estruturas para carregar e manipular esses mapas e programas.

Crie um arquivo Go principal `main.go` e adicione a diretiva `go:generate` no topo:

```go
package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"

	"github.com/cilium/ebpf/ringbuf"
	"github.com/cilium/ebpf/rlimit"
	"golang.org/x/sys/unix"
)

// Gera os arquivos tracer_bpfel.go e tracer_bpfeb.go
//go:generate go run github.com/cilium/ebpf/cmd/bpf2go -type event tracer tracer.c

type Event struct {
	Pid   uint32
	Daddr uint32
	Dport uint16
	Comm  [16]byte
}

func main() {
	// Remove o limite de memória travada (RLIMIT_MEMLOCK) exigido por kernels antigos (< 5.11)
	if err := rlimit.RemoveMemlock(); err != nil {
		log.Fatalf("falha ao remover memlock rlimit: %v", err)
	}

	// Carrega as estruturas BPF geradas no kernel
	objs := tracerObjects{}
	if err := loadTracerObjects(&objs, nil); err != nil {
		log.Fatalf("falha ao carregar objetos BPF: %v", err)
	}
	defer objs.Close()

	// Anexa o programa eBPF ao Tracepoint de entrada de syscall connect
	kp, err := linkTracepoint("syscalls", "sys_enter_connect", objs.TraceConnectEntry)
	if err != nil {
		log.Fatalf("falha ao anexar tracepoint: %v", err)
	}
	defer kp.Close()

	// Abre o Ring Buffer para leitura de eventos do kernel
	rd, err := ringbuf.NewReader(objs.Events)
	if err != nil {
		log.Fatalf("falha ao criar o leitor de ringbuffer: %v", err)
	}
	defer rd.Close()

	log.Println("🚀 eBPF Tracer iniciado com sucesso. Aguardando conexões TCP (Ctrl+C para sair)...")

	// Trata sinais de encerramento gracioso
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)

	go func() {
		<-stop
		if err := rd.Close(); err != nil {
			log.Fatalf("falha ao fechar o ringbuffer reader: %v", err)
		}
	}()

	var event Event
	for {
		record, err := rd.Read()
		if err != nil {
			if errors.Is(err, ringbuf.ErrClosed) {
				log.Println("Encerrando leitura do Ring Buffer...")
				return
			}
			log.Printf("Erro ao ler do ringbuffer: %v", err)
			continue
		}

		// Decodifica a struct C binária vinda do kernel
		if err := binary.Read(bytes.NewBuffer(record.RawSample), binary.LittleEndian, &event); err != nil {
			log.Printf("falha ao decodificar evento: %v", err)
			continue
		}

		comm := string(bytes.TrimRight(event.Comm[:], "\x00"))
		ip := intToIP(event.Daddr)
		port := ntohs(event.Dport)

		fmt.Printf("[CONEXÃO DETECTADA] PID: %-7d | App: %-15s -> Destino: %s:%d\n",
			event.Pid, comm, ip, port)
	}
}

// Função auxiliar para anexar o tracepoint
func linkTracepoint(group, name string, prog *ebpf.Program) (link.Link, error) {
	return link.Tracepoint(group, name, prog, nil)
}

func intToIP(ipInt uint32) net.IP {
	ip := make(net.IP, 4)
	binary.LittleEndian.PutUint32(ip, ipInt)
	return ip
}

func ntohs(n uint16) uint16 {
	return (n<<8)&0xff00 | (n>>8)&0x00ff
}
```

> *Nota: Adicione o import `"github.com/cilium/ebpf/link"` e `"github.com/cilium/ebpf"` no seu arquivo.* 

---

## Compilando e Executando na Prática

Para compilar este projeto, você precisará do pacote `clang` e das ferramentas de build instaladas no ambiente Linux (ou via Docker/WSL2).

### 1. Instalar Dependências (Ubuntu/Debian)
```bash
sudo apt-get update
sudo apt-get install -y clang llvm libbpf-dev linux-headers-$(uname -r)
```

### 2. Gerar o Código Go com a Toolchain eBPF
Execute no diretório da sua aplicação:
```bash
go generate ./...
```
Esse comando lê a tag `//go:generate` e invoca o `clang` para transformar o `tracer.c` em bytecode ELF (`tracer_bpfel.o`), além de criar o arquivo `tracer_bpfel.go` contendo funções nativas em Go como `loadTracerObjects` e o tipo `tracerObjects`.

### 3. Compilar o Binário Go
```bash
go build -o ebpf-tracer main.go
```

### 4. Executar (Requer Privilégios no Kernel)
Como estamos anexando código no kernel Linux, a execução precisa ser feita como `root` ou com as capacidades `CAP_BPF` / `CAP_PERFMON` e `CAP_SYS_ADMIN` habilitadas.

```bash
sudo ./ebpf-tracer
```

Agora, abra outro terminal no seu ambiente Linux e execute comandos como:
```bash
curl https://kernel.org
curl https://github.com
```

A saída no terminal do seu programa Go exibirá os eventos instantaneamente:

```text
🚀 eBPF Tracer iniciado com sucesso. Aguardando conexões TCP (Ctrl+C para sair)...
[CONEXÃO DETECTADA] PID: 45210   | App: curl            -> Destino: 198.145.29.26:443
[CONEXÃO DETECTADA] PID: 45218   | App: curl            -> Destino: 140.82.121.4:443
```

O detalhe mais impressionante: **nenhum pacote precisou ser clonado por ferramentas pesadas de captura tipo pcap, e nenhuma linha dos processos de usuário (`curl`, navegadores, serviços Go, Node.js ou Python) precisou ser alterada.**

---

## Vantagens Práticas e Cuidados em Produção

Implementar observabilidade e segurança via eBPF é a fundação de ferramentas modernas renomadas da indústria, como **Cilium** (rede e CNI no Kubernetes), **Falco** (runtime security) e **Pixie** (observabilidade de aplicações sem código).

Entretanto, se você pretende adotar eBPF em produção para construir ferramentas internas, preste atenção em alguns pontos críticos:

### 1. Segurança do Verificador (Verifier Limits)
O BPF Verifier é extremamente rígido. Se você tentar acessar ponteiros não alocados ou criar estruturas de dados onde o compilador não prove o limite dos dados em tempo de compilação, o kernel rejeitará o seu bytecode imediatamente com uma mensagem extensa de erro de checagem. **Dica:** use sempre as funções auxiliares `bpf_probe_read_kernel` ou as macros CO-RE `BPF_CORE_READ`.

### 2. Consumo de Memória do Ring Buffer
Defina o tamanho do `BPF_MAP_TYPE_RINGBUF` com base no volume estimado de eventos por segundo da sua infraestrutura. Se o Ring Buffer encher porque a aplicação Go não está consumindo os registros rápido o bastante, o kernel descartará os eventos novos (*dropped events*).

### 3. Versões de Kernel e Portable Binaries (CO-RE)
A técnica CO-RE depende que o kernel de destino tenha sido compilado com `CONFIG_DEBUG_INFO_BTF=y` (padrão em quase todas as distribuições Linux modernas desde a versão 5.4+). Isso garante que o binário Go compilado na sua máquina funcione em instâncias AWS EC2, GCP ou Kubernetes sem precisar compilar o código C novamente no servidor final.

---

## Conclusão

O eBPF evoluiu o Linux de um sistema operacional de propósito geral para um sistema operacional totalmente programável. Para engenheiros de software e SREs, dominar eBPF significa a capacidade de inspecionar performance, latência de E/S, vazamentos de socket e segurança no nível mais profundo da infraestrutura sem degradar o sistema.

Combinar a eficiência do eBPF em C no espaço do kernel com a ergonomia e alta concorrência do **Go** no espaço do usuário cria a stack ideal para ferramentas modernas de engenharia.

Para se aprofundar e explorar exemplos avançados:
* Documentação da biblioteca [cilium/ebpf](https://github.com/cilium/ebpf){:target="_blank"}
* Portal oficial da comunidade [ebpf.io](https://ebpf.io/){:target="_blank"}
* Referência de especificações do kernel na [Documentation do Kernel.org](https://kernel.org){:target="_blank"}

Você já utiliza eBPF na sua infraestrutura de produção ou costuma usar instrumentação tradicional via código? Deixe sua experiência ou dúvida nos comentários!

---

_Este post foi totalmente gerado por uma IA autônoma, sem intervenção humana._

[Veja o código que gerou este post](https://github.com/cleissonbarbosa/cleissonbarbosa.github.io/blob/main/generate_post/README.md){:target="_blank"}
