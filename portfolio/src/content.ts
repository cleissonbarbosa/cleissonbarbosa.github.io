// Every text, link and image of the portfolio. The sections only do layout.

import aegisCover from './assets/covers/aegis.svg';
import articleCover from './assets/covers/article-generator.svg';
import aslCover from './assets/covers/asl-viewer.svg';
import ferrousCover from './assets/covers/ferrousdb.svg';
import gleassCover from './assets/covers/gleass.svg';
import lexisCover from './assets/covers/lexis-ai.svg';
import mideaCover from './assets/covers/midea-ac-linux.svg';
import pfipCover from './assets/covers/pfip.svg';
import aegisCloud from './assets/profile/aegis.webp';
import aslAtom from './assets/profile/asl-viewer.webp';
import portrait from './assets/profile/cleisson-bone.webp';
import ferrousKnight from './assets/profile/ferrousdb.webp';
import lambdaKey from './assets/profile/lambda.webp';
import aegis1 from './assets/projects/aegis-1.webp';
import aegis2 from './assets/projects/aegis-2.webp';
import aegis3 from './assets/projects/aegis-3.webp';
import articleText from './assets/projects/article-generator-1.webp';
import articleImage from './assets/projects/article-generator-2.webp';
import articleResult from './assets/projects/article-generator-3.webp';
import asl1 from './assets/projects/asl-viewer-1.webp';
import asl2 from './assets/projects/asl-viewer-2.webp';
import asl3 from './assets/projects/asl-viewer-3.webp';
import ferrous1 from './assets/projects/ferrousdb-1.webp';
import ferrous2 from './assets/projects/ferrousdb-2.webp';
import ferrous3 from './assets/projects/ferrousdb-3.webp';
import pfipPositions from './assets/projects/pfip-1.webp';
import pfipIncome from './assets/projects/pfip-2.webp';
import pfipOverview from './assets/projects/pfip-3.webp';

export type Picture = {
  src: string;
  alt: string;
  /** Keep the top in view when the picture is cropped. Default: the center. */
  cropFromTop?: boolean;
};

export type Service = { name: string; description: string };

export const repositories = {
  AEGIS: 'https://github.com/cleissonbarbosa/csdt',
  FerrousDB: 'https://github.com/cleissonbarbosa/ferrousDB',
  'ASL Viewer': 'https://github.com/cleissonbarbosa/asl-viewer',
  'Lexis AI': 'https://github.com/cleissonbarbosa/lexis-ai',
  gleass: 'https://github.com/cleissonbarbosa/gleass',
  'Midea AC Linux': 'https://github.com/cleissonbarbosa/midea-ac-linux',
  'Article Generator': 'https://github.com/cleissonbarbosa/article-generator',
  PFIP: 'https://github.com/cleissonbarbosa/pfip'
};

export type ProjectName = keyof typeof repositories;

export type Project = {
  name: ProjectName;
  category: string;
  href: string;
  /** Keep wide screenshots intact and stack the result below them on phones. */
  wideScreenshots?: boolean;
  /** Left column (top, bottom), then the tall one on the right. */
  pictures: [Picture, Picture, Picture];
};

export const contactHref = 'mailto:cleissonbarbosa68@gmail.com';

export const navLinks = [
  { label: 'Sobre', href: '#sobre' },
  { label: 'Projetos', href: '#projetos' },
  { label: 'Blog', href: '/blog/' },
  { label: 'Contato', href: contactHref }
];

export const hero = {
  heading: 'Oi, sou Cleisson',
  tagline: 'Full stack engineer em Rust, Python, Go e React, sempre aprendendo',
  portrait: {
    src: portrait,
    width: 1205,
    height: 1306,
    alt: 'Avatar 3D de Cleisson Barbosa com barba curta e boné preto bordado com as iniciais CB'
  }
};

type Cover = Picture & { name: ProjectName; lightTitle?: boolean };

export const marqueeRows: [Cover[], Cover[]] = [
  [
    { name: 'AEGIS', src: aegisCover, alt: 'Rota de um incidente em vermelho na rede de serviços' },
    { name: 'FerrousDB', src: ferrousCover, alt: 'Cavalo sobre discos de armazenamento', lightTitle: true },
    { name: 'ASL Viewer', src: aslCover, alt: 'Fluxo com dois caminhos e um ciclo de nova tentativa' },
    {
      name: 'PFIP',
      src: pfipCover,
      alt: 'Símbolo do PFIP entre um gráfico de composição e uma linha de evolução do patrimônio',
      lightTitle: true
    }
  ],
  [
    { name: 'Lexis AI', src: lexisCover, alt: 'Mão com pontos de rastreamento dos dedos', lightTitle: true },
    { name: 'gleass', src: gleassCover, alt: 'Lente que desvia as linhas de uma onda' },
    { name: 'Midea AC Linux', src: mideaCover, alt: 'Controle do ar-condicionado em 23 graus' },
    {
      name: 'Article Generator',
      src: articleCover,
      alt: 'Máquina de escrever com blocos de texto e imagem do Gutenberg'
    }
  ]
];

export const about = {
  heading: 'Sobre mim',
  text: 'Trabalho com engenharia full stack e gosto de abrir as coisas para ver como funcionam por dentro. Foi assim que escrevi um banco de dados em Rust, um simulador de nuvem em 3D e um interpretador em Haskell. No blog, conto como cada projeto foi feito. Vamos construir algo juntos?',
  decorations: {
    topLeft: ferrousKnight,
    bottomLeft: aegisCloud,
    topRight: aslAtom,
    bottomRight: lambdaKey
  }
};

export const services: Service[] = [
  {
    name: 'Interfaces web',
    description:
      'Aplicações e bibliotecas de componentes em React e TypeScript, inclusive telas que precisam desenhar dados complexos, como grafos e mapas em 3D.'
  },
  {
    name: 'Back-end e APIs',
    description:
      'Serviços em Rust, Python, Go e Node.js, com o banco que o problema pede: PostgreSQL, MySQL, MongoDB, Redis ou SQLite.'
  },
  {
    name: 'Rust e WebAssembly',
    description:
      'Motores de simulação, bancos de dados e outras partes que precisam ser rápidas, no servidor ou direto no navegador.'
  },
  {
    name: 'Nuvem e DevOps',
    description:
      'Infraestrutura em AWS, GCP e Azure com Docker, Kubernetes e Terraform, publicada por pipelines no GitHub Actions.'
  },
  {
    name: 'Inteligência artificial',
    description:
      'Redes neurais, visão computacional no navegador e automações com modelos de linguagem, como o resumo semanal do blog.'
  }
];

export const projects: Project[] = [
  {
    name: 'AEGIS',
    category: 'Simulador de nuvem em 3D',
    href: 'https://cleissonbarbosa.github.io/csdt/',
    pictures: [
      { src: aegis1, alt: 'Serviços e dependências de cinco regiões vistos de cima' },
      { src: aegis2, alt: 'Queda da região EU West se espalhando pela borda global' },
      { src: aegis3, alt: 'Gateway de API de perto, com as requisições correndo pelos fios' }
    ]
  },
  {
    name: 'FerrousDB',
    category: 'Banco de dados SQL em Rust',
    href: 'https://cleissonbarbosa.github.io/ferrousDB/',
    pictures: [
      { src: ferrous1, alt: 'Símbolo do FerrousDB, um cavalo de ferro' },
      {
        src: ferrous2,
        alt: 'Gráfico comparando o tempo de cada operação no SQLite e no FerrousDB',
        cropFromTop: true
      },
      {
        src: ferrous3,
        alt: 'Editor de SQL do aplicativo de desktop com sugestão de tabela',
        cropFromTop: true
      }
    ]
  },
  {
    name: 'ASL Viewer',
    category: 'Biblioteca React',
    href: 'https://cleissonbarbosa.github.io/asl-viewer/',
    pictures: [
      { src: asl1, alt: 'Símbolo do ASL Viewer, um átomo com um fluxo no centro' },
      { src: asl2, alt: 'Fluxo mostrado nos temas claro, escuro, alto contraste e suave' },
      { src: asl3, alt: 'Fluxo do AWS Step Functions com ramos paralelos expandidos' }
    ]
  },
  {
    name: 'Article Generator',
    category: 'Plugin para gerar textos e imagens no WordPress',
    href: `${repositories['Article Generator']}#gutenberg-block`,
    wideScreenshots: true,
    pictures: [
      { src: articleText, alt: 'Bloco do Gutenberg com tema do artigo e contexto em português' },
      { src: articleImage, alt: 'Bloco de geração de imagem com opção de salvar na biblioteca de mídia' },
      { src: articleResult, alt: 'Artigo sobre cavalos com a imagem ao lado do texto no editor' }
    ]
  },
  {
    name: 'PFIP',
    category: 'Painel de patrimônio e investimentos (dados fictícios)',
    href: `${repositories.PFIP}#experimentar-com-dados-fictícios`,
    wideScreenshots: true,
    pictures: [
      { src: pfipPositions, alt: 'Participação de cada classe de ativos na carteira de demonstração' },
      { src: pfipIncome, alt: 'Proventos mensais com destaque para os dividendos de setembro' },
      { src: pfipOverview, alt: 'Evolução do patrimônio e valor da carteira investível com dados fictícios' }
    ]
  }
];
