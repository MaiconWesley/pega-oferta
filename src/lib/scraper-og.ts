import { ehPaginaDeProduto } from "./afiliado";
import { gerarId } from "./db";
import { fetchSeguro } from "./rede-segura";
import { getDbV3 } from "./db-v3";
import { urlDeFotoPlausivel } from "./imagem-postagem";

export interface MetadadosProduto {
  imagemUrl: string;
  tituloPagina: string;
  precoAtual: number;
  precoAntigo: number;
}

function parseNumeroPreco(raw: string): number {
  const limpo = raw.trim().replace(/[^\d.,]/g, "");
  if (!limpo) return 0;
  // Se tem virgula como decimal (BR: 1.299,90)
  if (/,\d{1,2}$/.test(limpo)) {
    const n = Number(limpo.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(limpo.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/** Foto principal da Amazon (landingImage): a og:image de la costuma ser o logo da loja. */
function fotoOficialAmazon(html: string): string {
  const imagem = html.match(/<img\b[^>]*\bid\s*=\s*["']landingImage["'][^>]*>/i)?.[0] || "";
  const atributo = (nome: string) => imagem.match(new RegExp(`(?:^|\\s)${nome}\\s*=\\s*(["'])(.*?)\\1`, "is"))?.[2] || "";
  const decodificar = (valor: string) =>
    valor.replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&").replace(/\\\//g, "/");
  const candidata = (valor: string) => {
    try {
      const url = new URL(decodificar(valor));
      return url.protocol === "https:" &&
        /(^|\.)(media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com)$/i.test(url.hostname) &&
        !url.username && !url.password && !url.port
        ? url.href
        : "";
    } catch {
      return "";
    }
  };
  const alta = candidata(atributo("data-old-hires"));
  if (alta) return alta;
  const dados = atributo("data-a-dynamic-image");
  if (dados) {
    try {
      const tamanhos = Object.entries(JSON.parse(decodificar(dados)) as Record<string, [number, number]>).filter(
        ([, tamanho]) => Array.isArray(tamanho) && tamanho.every(Number.isFinite)
      );
      tamanhos.sort((a, b) => b[1][0] * b[1][1] - a[1][0] * a[1][1]);
      const maior = tamanhos.map(([url]) => candidata(url)).find(Boolean);
      if (maior) return maior;
    } catch {
      /* a pagina pode omitir ou variar o formato da galeria */
    }
  }
  return (
    candidata(atributo("src")) ||
    candidata(html.match(/["']hiRes["']\s*:\s*["']([^"']+)/i)?.[1] || "") ||
    candidata(html.match(/["']large["']\s*:\s*["']([^"']+)/i)?.[1] || "")
  );
}

/** Pagina de um produto (e nao home, busca, vitrine ou pagina de erro da loja). */
export function ehPaginaComFotoDeProduto(valor: string): boolean {
  if (ehPaginaDeProduto(valor)) return true;
  try {
    const { hostname, pathname } = new URL(valor);
    return (
      /(^|\.)(magazineluiza\.com\.br|magalu\.com|magalu\.com\.br|magazinevoce\.com\.br)$/i.test(hostname) &&
      /\/p\/[a-z0-9]+(?:\/|$)/i.test(pathname)
    );
  } catch {
    return false;
  }
}

/** Fotos do bloco JSON-LD do tipo Product (todas, na ordem da pagina). */
function fotosDoJsonLd(html: string): string[] {
  const fotos: string[] = [];
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const documento = JSON.parse(script[1]);
      const nos = Array.isArray(documento) ? documento : documento?.["@graph"] || [documento];
      if (!Array.isArray(nos)) continue;
      const produto = nos.find((no) => [no?.["@type"]].flat().includes("Product"));
      for (const i of [produto?.image].flat()) {
        const url = typeof i === "string" ? i : i?.contentUrl || i?.url;
        if (typeof url === "string" && /^(https?:)?\/\//i.test(url)) fotos.push(url);
      }
    } catch {
      /* paginas podem ter blocos JSON-LD invalidos alem do produto */
    }
  }
  return fotos;
}

/**
 * Fotos da galeria da pagina: <img> com srcset/data-src/src grandes.
 * Loja sem og:image/JSON-LD (muito VTEX/minhaloja) so mostra o produto aqui.
 */
function fotosDaGaleria(html: string): string[] {
  const fotos: Array<{ url: string; largura: number }> = [];
  const juntar = (url: string, largura = 0) => {
    const limpa = (url || "").trim();
    if (limpa && !limpa.startsWith("data:")) fotos.push({ url: limpa, largura });
  };
  for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = img[0];
    const atributo = (nome: string) => tag.match(new RegExp(`(?:^|\\s)${nome}\\s*=\\s*(["'])(.*?)\\1`, "is"))?.[2] || "";
    const srcset = atributo("srcset") || atributo("data-srcset");
    if (srcset) {
      for (const parte of srcset.split(",")) {
        const [url, tamanho] = parte.trim().split(/\s+/);
        juntar(url, Number((tamanho || "").replace(/\D/g, "")) || 0);
      }
    }
    juntar(atributo("data-src") || atributo("data-lazy-src") || atributo("data-original"));
    juntar(atributo("src"), Number(atributo("width")) || 0);
  }
  // JSON embutido da loja (VTEX/Shopee/Magalu): "image":"https://...jpg"
  for (const m of html.matchAll(/["'](?:image|imageUrl|imagem|foto)["']\s*:\s*["'](https?:\\?\/\\?\/[^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi)) {
    juntar(m[1].replace(/\\\//g, "/"));
  }
  // Maior largura declarada primeiro; sem largura, ordem da pagina
  return fotos
    .map((f, i) => ({ ...f, i }))
    .sort((a, b) => b.largura - a.largura || a.i - b.i)
    .map((f) => f.url);
}

/**
 * Foto do produto na pagina da loja. Amazon: landingImage > JSON-LD > og:image.
 * Mercado Livre: og:image > JSON-LD. Demais: JSON-LD > og:image / twitter:image.
 */
export function fotoDaPagina(html: string, pagina: string): string {
  let host = "";
  try {
    host = new URL(pagina).hostname;
  } catch {
    return "";
  }
  const amazon = /(^|\.)amazon\.com(?:\.br)?$/i.test(host);
  const mercadoLivre = /(^|\.)mercadoli[vb]re\.com(\.br)?$/i.test(host);
  const principal = amazon ? fotoOficialAmazon(html) : "";
  const estruturadas = fotosDoJsonLd(html);
  const metas = [
    ...html.matchAll(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/gi),
    ...html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/gi),
    ...html.matchAll(/<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/gi),
    ...html.matchAll(/<meta[^>]+itemprop=["']image["'][^>]+content=["']([^"']+)["']/gi),
    ...html.matchAll(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/gi),
  ].map((m) => m[1]);
  const galeria = fotosDaGaleria(html);
  // Ordem de confianca por loja; a primeira candidata plausivel vence
  // (logo/placeholder/miniatura nao contam como foto do produto).
  const candidatas = mercadoLivre
    ? [...metas, ...estruturadas, ...galeria]
    : [principal, ...estruturadas, ...metas, ...galeria];
  for (const valor of candidatas) {
    if (!valor) continue;
    try {
      const url = new URL(valor.replace(/&amp;/gi, "&"), pagina);
      if (url.protocol === "http:") url.protocol = "https:";
      if (urlDeFotoPlausivel(url.href)) return url.href;
    } catch {
      /* candidata quebrada: tenta a proxima */
    }
  }
  return "";
}

/**
 * Link do AliExpress que cai numa pagina de campanha (moedas, "coin-index") com o produto em
 * `productIds`: le a pagina do proprio produto, que tem a foto.
 */
function paginaDoProdutoAliExpress(urlStr: string): string {
  try {
    const url = new URL(urlStr);
    if (!/(^|\.)aliexpress\.[a-z.]+$/i.test(url.hostname) || /\/item\/\d+\.html/.test(url.pathname)) return urlStr;
    const id = url.searchParams.get("productIds") || url.searchParams.get("productId") || "";
    return /^\d{6,20}$/.test(id) ? `https://pt.aliexpress.com/item/${id}.html` : urlStr;
  } catch {
    return urlStr;
  }
}

/**
 * Le foto, titulo e preco da pagina. Com `exigirProduto`, so aceita a foto se a pagina final
 * (depois dos redirecionamentos) for de um produto: home, busca ou erro da loja trazem logo/banner.
 */
export async function extrairMetadadosUrl(urlStr: string, exigirProduto = false): Promise<MetadadosProduto> {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) {
    return { imagemUrl: "", tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
  }

  urlStr = paginaDoProdutoAliExpress(urlStr);
  try {
    const res = await fetchSeguro(urlStr, {
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });

    if (!res.ok) return { imagemUrl: "", tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
    const pagina = res.url || urlStr;
    const documento = await res.text();
    const html = documento.slice(0, 180_000);

    // 1. Foto do produto (a pagina inteira: a landingImage da Amazon fica longe do topo)
    const imagemUrl = exigirProduto && !ehPaginaComFotoDeProduto(pagina) ? "" : fotoDaPagina(documento, pagina);

    // 2. Titulo (og:title / <title>)
    const titlePatterns = [
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
      /<title[^>]*>([^<]+)<\/title>/i,
    ];

    let tituloPagina = "";
    for (const r of titlePatterns) {
      const m = html.match(r);
      if (m && m[1]) {
        tituloPagina = m[1]
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s*\|\s*Amazon.*$/i, "")
          .replace(/\s*\|\s*Mercado Livre.*$/i, "")
          .replace(/\s*\|\s*Shopee.*$/i, "")
          .trim();
        break;
      }
    }

    // 3. Preco atual (meta product:price:amount / JSON-LD / itemprop)
    const pricePatterns = [
      /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']product:price:amount["']/i,
      /<meta[^>]+itemprop=["']price["'][^>]+content=["']([^"']+)["']/i,
      /"(?:lowPrice|price)"\s*:\s*"?(\d+(?:[.,]\d{1,2})?)"?/i,
      /R\$\s*([\d.]+,\d{2})/i,
    ];

    let precoAtual = 0;
    for (const r of pricePatterns) {
      const m = html.match(r);
      if (m && m[1]) {
        const val = parseNumeroPreco(m[1]);
        if (val >= 5 && val <= 100_000) {
          precoAtual = val;
          break;
        }
      }
    }

    let precoAntigo = 0;
    const oldMatch = html.match(/"(?:highPrice|originalPrice|listPrice)"\s*:\s*"?(\d+(?:[.,]\d{1,2})?)"?/i);
    if (oldMatch && oldMatch[1]) {
      const val = parseNumeroPreco(oldMatch[1]);
      if (val > precoAtual && val <= 150_000) precoAntigo = val;
    }

    return { imagemUrl, tituloPagina, precoAtual, precoAntigo };
  } catch {
    return { imagemUrl: "", tituloPagina: "", precoAtual: 0, precoAntigo: 0 };
  }
}

export function registrarCupomAutomatico(
  codigo: string,
  loja: string,
  tituloOferta: string
) {
  const limpo = codigo.trim().toUpperCase();
  if (!limpo || limpo.length < 4) return;
  const db = getDbV3();

  const existe = db
    .prepare("SELECT id FROM cupons WHERE codigo = ? AND loja = ? LIMIT 1")
    .get(limpo, loja) as { id: string } | undefined;

  if (existe) {
    db.prepare("UPDATE cupons SET status = 'ativo', reportes_expirado = 0 WHERE id = ?").run(
      existe.id
    );
    return;
  }

  db.prepare(`
    INSERT INTO cupons (id, codigo, loja, descricao, valor_minimo, status, reportes_expirado, validade, criado_em)
    VALUES (?, ?, ?, ?, 0, 'ativo', 0, '', ?)
  `).run(
    gerarId("cup"),
    limpo,
    loja || "outra",
    tituloOferta.slice(0, 120),
    new Date().toISOString()
  );
}