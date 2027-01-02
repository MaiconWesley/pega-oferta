import { Download, ListPlus, Rocket, Smartphone } from "lucide-react";

export const dynamic = "force-dynamic";

const ITENS = [
  {
    icone: Smartphone,
    nome: "App Android Lançar Oferta",
    versao: "v1.0.1",
    serve:
      "No celular, cole o link de um produto e envie direto pro começo da fila de postagem deste painel, com aviso de confirmação quando o produto é enviado. Também recebe link pelo Compartilhar de outros apps.",
    href: "/api/download/lancar-oferta.apk",
    arquivo: "lancar-oferta.apk",
    passos: [
      "Baixe o APK e instale, permitindo a instalação quando o Android pedir.",
      "Neste painel, crie uma chave no menu API, nível Mexer na fila.",
      "No app, abra Configurações no menu e cole o site deste painel e a chave.",
      "Na tela principal, cole o link do produto e toque em Enviar pro começo da fila.",
    ],
  },
  {
    icone: Rocket,
    nome: "Extensão oficial Pega Oferta (Chrome)",
    versao: "v1.2.0",
    serve:
      "Vendo um produto na loja pelo computador, um clique manda ele pro começo da fila de todos os destinos, com foto e a sua tag.",
    href: "/api/extensao/download",
    arquivo: "pega-oferta-extensao-chrome.zip",
    passos: [
      "Baixe e extraia o arquivo.",
      "Abra chrome://extensions, ligue o Modo do desenvolvedor e clique em Carregar sem compactação, escolhendo a pasta extraída.",
      "Crie uma chave no menu API, nível Mexer na fila (para Disparar agora, nível Enviar).",
      "Abra o produto na loja, clique no ícone da extensão, cole a chave e clique em Enviar pro começo da fila.",
    ],
  },
  {
    icone: ListPlus,
    nome: "Coletor ML — Ofertas por Grupo (Chrome)",
    versao: "v1.1.1",
    serve:
      "Coleta ofertas do Mercado Livre dos 3 grupos (Papelaria, Beleza/Casa/Cozinha, Moda Plusize/Beleza) às 06:40, 10:40, 14:40 e 18:40, salva as linhas nas listas CSV dos grupos e só Beleza/Casa/Cozinha entra direto na fila do ofertas, com a sua tag; Papelaria e Moda Plusize vão só para a lista CSV do grupo delas. O Chrome precisa estar aberto e logado no Mercado Livre nesses horários. Nunca clica em Favoritos.",
    href: "/api/download/coletor-ml-ofertas-grupos-v1.1.1.zip",
    arquivo: "coletor-ml-ofertas-grupos-v1.1.1.zip",
    passos: [
      "Baixe e extraia o arquivo numa pasta fixa.",
      "Abra chrome://extensions, ligue o Modo do desenvolvedor e clique em Carregar sem compactação, escolhendo a pasta extraída. Para atualizar, substitua os arquivos da pasta e clique em recarregar.",
      "Neste painel, crie uma chave no menu API, nível Mexer na fila.",
      "Clique no ícone da extensão, confira o servidor deste painel, cole a chave e clique em Salvar.",
      "Teste com o botão Coletar agora (teste) e confira na fila se os produtos entraram com a sua tag do Mercado Livre.",
    ],
  },
  {
    icone: ListPlus,
    nome: "Copiador de Listas do Mercado Livre (Chrome)",
    versao: "v1.6.0",
    serve:
      "Copia produtos de listas fonte do Mercado Livre para a sua lista destino, sem duplicar e sem marcar favorito como se fosse cópia.",
    href: "/api/download/copiador-listas-ml-v1.6.0.zip",
    arquivo: "copiador-listas-ml-v1.6.0.zip",
    passos: [
      "Baixe e extraia o arquivo.",
      "Abra chrome://extensions, ligue o Modo do desenvolvedor e clique em Carregar sem compactação, escolhendo a pasta extraída.",
      "Confira a lista destino configurada na extensão antes de rodar.",
      "Teste com 1 produto e confira se ele entrou na lista certa.",
    ],
  },
  {
    icone: ListPlus,
    nome: "Vitrine Ofertas para Lista do Mercado Livre (Chrome)",
    versao: "v1.4.0",
    serve:
      "Adiciona os produtos do Mercado Livre da vitrine deste painel à lista Minhas Recomendações, pelo botão direto da página do produto. Nunca adiciona aos Favoritos.",
    href: "/api/download/vitrine-lista-ml-v1.4.0.zip",
    arquivo: "vitrine-lista-ml-v1.4.0.zip",
    passos: [
      "Baixe e extraia o arquivo.",
      "Abra chrome://extensions, ligue o Modo do desenvolvedor e clique em Carregar sem compactação, escolhendo a pasta extraída.",
      "Clique em Testar adicionar 1 e confira o produto em Minhas Recomendações, não em Favoritos.",
      "Funcionando o teste, rode para a vitrine inteira.",
    ],
  },
] as const;

export default function PaginaDownload() {
  return (
    <div className="linhas" style={{ textAlign: "left", maxWidth: 760, margin: "0 auto" }}>
      <h2 style={{ fontFamily: "var(--font-display)", fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em" }}>
        Download
      </h2>
      <p style={{ marginTop: 8, lineHeight: 1.55 }}>
        O aplicativo de lançamento de ofertas e as extensões, sempre na versão que este painel usa.
      </p>
      {ITENS.map((item) => (
        <section key={item.nome} style={{ marginTop: 36 }}>
          <h3 style={{ marginTop: 0, display: "flex", alignItems: "center", gap: 10 }}>
            <item.icone className="h-6 w-6" aria-hidden />
            {item.nome} <small style={{ display: "inline" }}>{item.versao}</small>
          </h3>
          <p style={{ marginTop: 8, lineHeight: 1.55 }}>{item.serve}</p>
          <div className="botoes" style={{ justifyContent: "flex-start" }}>
            <a href={item.href} download={item.arquivo} className="fn-bot is-forte">
              <Download className="h-4 w-4" /> Baixar {item.versao}
            </a>
          </div>
          <ol className="passos" style={{ marginLeft: 0 }}>
            {item.passos.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
