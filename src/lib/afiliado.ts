import crypto from "node:crypto";
import { EnderecoBloqueado, fetchSeguro } from "./rede-segura";
import type { Marca } from "./db";
import { produtoDoHtmlDaVitrineML } from "./vitrine-ml";

export type LojaDetectada =
  | "amazon"
  | "mercadolivre"
  | "shopee"
  | "aliexpress"
  | "awin"
  | "boticario"
  | "natura"
  | "magalu"
  | "jequiti"
  | "shein"
  | "tiktok"
  | "kwai"
  | "outra";

export const NOMES_LOJAS: Record<LojaDetectada, string> = {
  amazon: "Amazon",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  aliexpress: "AliExpress",
  awin: "Awin",
  boticario: "Grupo Boticário",
  natura: "Natura / Avon",
  magalu: "Magalu",
  jequiti: "Jequiti",
  shein: "Shein",
  tiktok: "TikTok Shop",
  kwai: "Kwai Shop",
  outra: "Loja",
};

/** Lojas com link oficial de afiliado. So esses links vao para os grupos. */
export const LOJAS_OFICIAIS = ["amazon", "mercadolivre", "shopee", "aliexpress", "boticario", "natura", "magalu", "jequiti", "shein", "tiktok", "kwai"] as const;
export type LojaOficial = (typeof LOJAS_OFICIAIS)[number];

export function ehLojaOficial(loja: string): loja is LojaOficial {
  return (LOJAS_OFICIAIS as readonly string[]).includes(loja);
}

function hostDoLink(urlStr: string): string {
  const t = (urlStr || "").trim();
  try {
    return new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Dominios reais de cada loja (lista fixa). Nada de "amazon.<qualquer coisa>": amazon.zz ou
 * shopee.xyz podem ser registrados por qualquer um e nao sao loja oficial.
 */
const DOMINIOS_LOJA: Record<LojaOficial, readonly string[]> = {
  amazon: [
    "amazon.com", "amazon.com.br", "amazon.ca", "amazon.com.mx", "amazon.co.uk", "amazon.de",
    "amazon.fr", "amazon.it", "amazon.es", "amazon.nl", "amazon.se", "amazon.pl", "amazon.com.be",
    "amazon.com.tr", "amazon.ae", "amazon.sa", "amazon.eg", "amazon.in", "amazon.co.jp",
    "amazon.sg", "amazon.com.au", "amazon.cn", "amazon.ie",
  ],
  mercadolivre: [
    "mercadolivre.com.br", "mercadolivre.com", "mercadolibre.com", "mercadolibre.com.ar",
    "mercadolibre.com.mx", "mercadolibre.cl", "mercadolibre.com.co", "mercadolibre.com.pe",
    "mercadolibre.com.uy", "mercadolibre.com.ve", "mercadolibre.com.ec", "mercadolibre.com.bo",
    "mercadolibre.com.py", "mercadolibre.co.cr", "mercadolibre.com.do", "mercadolibre.com.pa",
    "mercadolibre.com.gt", "mercadolibre.com.hn", "mercadolibre.com.ni", "mercadolibre.com.sv",
  ],
  shopee: [
    "shopee.com.br", "shopee.com", "shopee.com.mx", "shopee.com.co", "shopee.cl", "shopee.co.id",
    "shopee.com.my", "shopee.ph", "shopee.sg", "shopee.co.th", "shopee.tw", "shopee.vn",
  ],
  aliexpress: ["aliexpress.com", "aliexpress.us", "aliexpress.ru"],
  // Grupo Boticário: cada marca tem o seu portal (o link-modelo e por portal, ver abaixo).
  // oboticario.com.br hoje redireciona para boticario.com.br; os dois ficam na lista fixa.
  boticario: [
    "boticario.com.br", "oboticario.com.br", "eudora.com.br", "quemdisseberenice.com.br",
    "qdb.com.br", "belezanaweb.com.br", "vult.com.br", "ouiparis.com", "trussprofessional.com.br",
    // "Minha loja" do Grupo Boticario: minhaloja.grupoboticario.com.br/<sua-loja>/produto/<id>
    "grupoboticario.com.br",
  ],
  // Natura e Avon sao uma consultoria so: Minha Loja (minhaloja.natura.com/consultoria/<nome>,
  // vende as duas marcas), Espaco Digital legado (natura.com.br/consultoria/<nome>) e
  // Avon Conecta legado (<nome>.loja.avon.com.br).
  natura: ["natura.com.br", "natura.com", "avon.com.br", "avon.com"],
  // Magalu divulgador (Magazine Você): a loja e o 1o pedaco do caminho em magazinevoce.com.br.
  magalu: ["magazineluiza.com.br", "magalu.com.br", "magalu.com", "magazinevoce.com.br"],
  // Jequiti consultora: Minha Loja em minhaloja.jequiti.com.br/<loja>/...
  jequiti: ["jequiti.com.br"],
  shein: ["shein.com.br", "shein.com"],
  // TikTok Shop: produto/vitrine no shop.tiktok.com e link curto do app (vt/vm.tiktok.com).
  tiktok: ["tiktok.com"],
  kwai: ["kwai.com", "kwai.com.br", "kw.ai"],
};

/** Portal do Grupo Boticário dono do link (a tag e configurada por portal). null = nao e do grupo. */
export type PortalBoticario = "oboticario" | "eudora" | "qdb" | "belezanaweb" | "vult" | "oui" | "truss";

const DOMINIOS_PORTAL_BOTICARIO: Array<[PortalBoticario, readonly string[]]> = [
  // minhaloja.grupoboticario.com.br e a loja de afiliado/revendedora do grupo: o modelo
  // aprendido dela mora no campo do O Boticario (ver lerLinkModeloBoticario).
  ["oboticario", ["boticario.com.br", "oboticario.com.br", "grupoboticario.com.br"]],
  ["eudora", ["eudora.com.br"]],
  ["qdb", ["quemdisseberenice.com.br", "qdb.com.br"]],
  ["belezanaweb", ["belezanaweb.com.br"]],
  ["vult", ["vult.com.br"]],
  ["oui", ["ouiparis.com"]],
  ["truss", ["trussprofessional.com.br"]],
];

export const PORTAIS_BOTICARIO: PortalBoticario[] = DOMINIOS_PORTAL_BOTICARIO.map(([p]) => p);

export const NOMES_PORTAIS_BOTICARIO: Record<PortalBoticario, string> = {
  oboticario: "O Boticário",
  eudora: "Eudora",
  qdb: "Quem Disse, Berenice?",
  belezanaweb: "Beleza na Web",
  vult: "Vult",
  oui: "Oui Paris",
  truss: "Truss Professional",
};

/** Campo da marca onde mora o link-modelo de cada portal. */
export const CAMPO_PORTAL_BOTICARIO: Record<PortalBoticario, string> = {
  oboticario: "boticario_oboticario",
  eudora: "boticario_eudora",
  qdb: "boticario_qdb",
  belezanaweb: "boticario_belezanaweb",
  vult: "boticario_vult",
  oui: "boticario_oui",
  truss: "boticario_truss",
};

export function portalBoticario(urlStr: string): PortalBoticario | null {
  const h = hostDoLink(urlStr).replace(/\.$/, "").replace(/^www\./, "");
  if (!h) return null;
  for (const [portal, dominios] of DOMINIOS_PORTAL_BOTICARIO) {
    if (dominios.some((d) => h === d || h.endsWith(`.${d}`))) return portal;
  }
  return null;
}

/** Site da loja de verdade (onde fica a pagina do produto): o dominio oficial ou um subdominio dele. */
function hostDeLoja(host: string): LojaOficial | null {
  const h = host.replace(/\.$/, "");
  for (const loja of LOJAS_OFICIAIS) {
    if (DOMINIOS_LOJA[loja].some((d) => h === d || h.endsWith(`.${d}`))) return loja;
  }
  return null;
}

/**
 * Detecta a loja pelo DOMINIO do link (nao por pedaco de texto: "loja.com" nao e "a.co").
 * Sem lista fixa de encurtador: qualquer dominio com o nome da loja (amazon.*, *.amazon, amzn.*,
 * mercadolivre/mercadolibre, meli.la, shopee/shope.ee/shp.ee, aliexpress) conta.
 */
export function detectarLoja(urlStr: string): LojaDetectada {
  const host = hostDoLink(urlStr);
  if (!host) return "outra";
  const loja = hostDeLoja(host);
  if (loja) return loja;
  if (/(^|\.)(amzn\.[a-z.]+|a\.co)$|(^|\.)amazon$|\.amazon\.[a-z.]+$/.test(host)) return "amazon";
  if (/(^|\.)(meli\.la|mercadoli[vb]re\.[a-z.]+)$/.test(host)) return "mercadolivre";
  if (/(^|\.)(shope\.ee|shp\.ee|shopee\.[a-z.]+)$/.test(host)) return "shopee";
  if (/(^|\.)aliexpress\.[a-z.]+$/.test(host)) return "aliexpress";
  if (/(^|\.)(awin1\.com|tidd\.ly)$/.test(host)) return "awin";
  if (/(^|\.)shein\.[a-z.]+$/.test(host)) return "shein";
  if (/(^|\.)tiktok\.[a-z.]+$/.test(host)) return "tiktok";
  if (/(^|\.)(kwai\.[a-z.]+|kw\.ai)$/.test(host)) return "kwai";
  return "outra";
}

/**
 * Ja e a pagina da loja (e nao um encurtador/redirecionador/vitrine)? So esses vao pro grupo.
 * Excecoes que sao link oficial gerado com a SUA conta: s.shopee.com.br (API da Shopee) e o
 * deep link s.click.aliexpress.com/deep_link.htm (montado com a sua aff_short_key).
 */
export function linkDeLojaOficial(url: string | null | undefined): boolean {
  const u = (url || "").trim();
  const host = hostDoLink(u);
  if (!host) return false;
  if (/^s\.shopee\.com\.br$/.test(host)) return true;
  if (/^s\.click\.aliexpress\.com$/.test(host)) return /\/deep_link\.htm/i.test(u);
  // Awin montado por nos (ex.: Grupo Boticario via Awin): oficial se o destino (ued) e pagina de loja
  if (/(^|\.)(awin1\.com|tidd\.ly)$/.test(host)) {
    try {
      const destino = new URL(u).searchParams.get("ued") || "";
      return Boolean(destino && hostDeLoja(hostDoLink(destino)));
    } catch {
      return false;
    }
  }
  if (!hostDeLoja(host)) return false;
  if (/mercadoli[vb]re\.com(\.[a-z]{2})?\/(sec|social)\//i.test(u)) return false;
  // TikTok/Kwai: video ou perfil comum nao e loja; so link de shop/produto/vitrine.
  if (detectarLoja(u) === "tiktok") return /^(shop|vt|vm)\.tiktok\.com$/i.test(host) || /tiktok\.com\/(shop|t)\//i.test(u);
  if (detectarLoja(u) === "kwai") return /kwai\.(com|com\.br)\/(shop|loja|produto|@)/i.test(u) || host === "kw.ai";
  return true;
}

const UA_EXPANDIR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

export function ehVitrineML(url: string): boolean {
  return /mercadoli[vb]re\.com(\.[a-z]{2})?\/social\//i.test(url || "");
}

/** Pagina que e o produto em si (nao busca, nao vitrine). */
export function ehPaginaDeProduto(url: string): boolean {
  const loja = hostDeLoja(hostDoLink(url));
  if (!loja) return false;
  if (loja === "amazon") return /\/(dp|gp\/product|gp\/aw\/d)\/[A-Z0-9]{10}/i.test(url);
  if (loja === "mercadolivre") return /\/p\/MLB\d+|\/up\/MLBU\d+|MLB-?\d{7,}/i.test(url) && !ehVitrineML(url);
  if (loja === "shopee") return /-i\.\d+\.\d+|\/product\/\d+\/\d+/.test(url);
  // Portais do Grupo Boticário sao VTEX: pagina de produto termina em /p (ou /p/<id>)
  if (loja === "boticario") return /\/p(?:\/[a-z0-9-]+)?\/?(?:[?#]|$)/i.test(url) || /\/produto\//i.test(url);
  // Natura/Avon: produto dentro da consultoria, ou pagina de produto da loja Avon Conecta
  if (loja === "magalu") return /\/p\/[a-z0-9]+/i.test(url) || /\/produto\//i.test(url);
  if (loja === "jequiti") return /\/produto\//i.test(url) || /\/p(?:\/|$)/i.test(url);
  if (loja === "shein") return /-p-\d+/i.test(url) || /\/product\//i.test(url);
  if (loja === "tiktok") return /shop\.tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com/i.test(url);
  if (loja === "kwai") return /kwai\.(com|com\.br)\/(shop|loja|produto)/i.test(url);
  if (loja === "natura") return /\/consultoria\/[^/]+\/.+/i.test(url) || /\/produto\//i.test(url) || (/\.loja\.avon\.com\.br\/.+/i.test(url) && !/\.loja\.avon\.com\.br\/?(?:[?#]|$)/i.test(url));
  return /\/item\/\d+\.html/.test(url);
}

/**
 * Chegou na loja de verdade? (pagina da loja que nao e encurtador/vitrine). Daqui pra frente nao
 * segue mais: a loja as vezes joga robo pra pagina de erro (ex.: shopee.com.br/unsupported.html).
 */
export function chegouNaLoja(url: string): boolean {
  const host = hostDoLink(url);
  if (!hostDeLoja(host)) return false;
  if (/^(s\.shopee\.|shope\.ee|shp\.ee|s\.click\.aliexpress\.)/.test(host)) return false;
  if (/mercadoli[vb]re\.com(\.[a-z]{2})?\/(sec|social)\//i.test(url)) return false;
  let caminho = "";
  try {
    caminho = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).pathname;
  } catch {
    return false;
  }
  if (/\/(unsupported|error|captcha|login|signin)(\.html)?([/?#]|$)/i.test(caminho)) return false;
  return true;
}

async function abrir(url: string): Promise<{ status: number; local: string; html: string } | null> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetchSeguro(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": UA_EXPANDIR, "Accept-Language": "pt-BR,pt;q=0.9", Accept: "text/html,*/*" },
      });
      let html = "";
      if (res.status < 300 && (res.headers.get("content-type") || "").includes("html")) {
        html = (await res.text()).slice(0, 1_500_000);
      }
      clearTimeout(timer);
      return { status: res.status, local: res.headers.get("location") || "", html };
    } catch (e) {
      if (e instanceof EnderecoBloqueado) return null;
      /* tenta mais uma vez */
    }
  }
  return null;
}

/** Proximo pulo escondido no HTML: meta refresh, location.href em JS, ou canonical/og:url da loja. */
function proximoPuloNoHtml(html: string, base: string): string | null {
  const absoluto = (v: string) => {
    try {
      return new URL(v.replace(/&amp;/g, "&").replace(/\\\//g, "/"), base).toString();
    } catch {
      return null;
    }
  };
  const refresh = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>\s]+)/i);
  if (refresh) return absoluto(refresh[1]);
  const js = html.match(/(?:window\.|document\.)?location(?:\.href)?\s*(?:=|\.replace\(|\.assign\()\s*["']([^"']+)["']/i);
  if (js && /^https?:|^\//i.test(js[1])) return absoluto(js[1]);
  for (const re of [
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
  ]) {
    const m = html.match(re);
    const u = m && absoluto(m[1]);
    if (u && hostDeLoja(hostDoLink(u))) return u;
  }
  return null;
}

/** Pagina intermediaria (agregador, encurtador com botao) com UM produto de loja dentro: pega ele. */
function produtoUnicoNoHtml(html: string): string | null {
  const texto = html.replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const achados = new Map<string, string>();
  const padroes: Array<[RegExp, (m: RegExpMatchArray) => [string, string]]> = [
    [/https?:\/\/(?:www\.)?amazon\.com\.br\/(?:[^"'\s<>]*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/gi, (m) => [`amz:${m[1].toUpperCase()}`, `https://www.amazon.com.br/dp/${m[1].toUpperCase()}`]],
    [/https?:\/\/(?:www\.)?mercadolivre\.com\.br\/[^"'\s<>?#]*\/p\/(MLB\d+)/gi, (m) => [`ml:${m[1]}`, m[0]]],
    [/https?:\/\/produto\.mercadolivre\.com\.br\/(MLB-\d+)[^"'\s<>?#]*/gi, (m) => [`ml:${m[1]}`, m[0]]],
    [/https?:\/\/(?:www\.)?shopee\.com\.br\/[^"'\s<>?#]*-i\.(\d+)\.(\d+)/gi, (m) => [`shp:${m[2]}`, m[0]]],
    [/https?:\/\/(?:[a-z]{2,3}\.)?aliexpress\.com\/item\/(\d+)\.html/gi, (m) => [`ali:${m[1]}`, m[0]]],
    // Grupo Boticario (VTEX): pagina-agregadora com um unico produto /p dentro (sites/RSS de ofertas)
    [/https?:\/\/(?:www\.)?(?:(?:boticario|oboticario|eudora|quemdisseberenice|qdb|belezanaweb|vult|trussprofessional)\.com\.br|ouiparis\.com)\/[^"'\s<>?#]*\/p(?:[^"'\s<>?#]*)?/gi, (m) => [`bot:${m[0]}`, m[0]]],
    // Grupo Boticario "minha loja": /<loja-do-afiliado>/produto/<id>
    [/https?:\/\/minhaloja\.(?:grupoboticario|eudora)\.com\.br\/[^"'\s<>?#]+\/produto\/\d+/gi, (m) => [`bot:${m[0]}`, m[0]]],
    // Natura/Avon: produto na Minha Loja/Espaco Digital de uma consultoria, ou no Avon Conecta
    [/https?:\/\/(?:www\.)?(?:minhaloja\.natura\.com|natura\.com\.br)\/consultoria\/[^"'\s<>?#]+\/[^"'\s<>?#]+/gi, (m) => [`nat:${m[0]}`, m[0]]],
    [/https?:\/\/[^"'\s<>?#/]+\.loja\.avon\.com\.br\/[^"'\s<>?#]+/gi, (m) => [`nat:${m[0]}`, m[0]]],
    [/https?:\/\/(?:www\.)?(?:magazineluiza|magazinevoce)\.com\.br\/[^"'\s<>?#]+\/p\/[a-z0-9]+[^"'\s<>?#]*/gi, (m) => [`mag:${m[0]}`, m[0]]],
    [/https?:\/\/(?:www\.|minhaloja\.)?jequiti\.com\.br\/[^"'\s<>?#]+/gi, (m) => [`jeq:${m[0]}`, m[0]]],
    [/https?:\/\/(?:www\.|m\.|onelink\.)?shein\.com(?:\.br)?\/[^"'\s<>?#]+/gi, (m) => [`she:${m[0]}`, m[0]]],
    [/https?:\/\/(?:shop|vt|vm)\.tiktok\.com\/[^"'\s<>?#]+/gi, (m) => [`tik:${m[0]}`, m[0]]],
  ];
  for (const [re, f] of padroes) {
    for (const m of texto.matchAll(re)) {
      const [chave, url] = f(m);
      if (!achados.has(chave)) achados.set(chave, url);
    }
  }
  return achados.size === 1 ? Array.from(achados.values())[0] : null;
}

/**
 * Link de afiliado do ML (meli.la, mercadolivre.com/sec) de outra pessoa abre a VITRINE dela
 * (/social/<perfil>?matt_tool=<tag dela>), nao o produto. Pega o link limpo do produto em
 * destaque, sem a tag de ninguem (ver vitrine-ml).
 */
export async function produtoDaVitrineML(urlVitrine: string): Promise<string | null> {
  if (!ehVitrineML(urlVitrine)) return null;
  const r = await abrir(urlVitrine);
  return r?.html ? produtoDoHtmlDaVitrineML(r.html) : null;
}

/**
 * Do link que chegou (encurtador de qualquer tipo, redirecionador, vitrine, link de afiliado de
 * outra pessoa) ate a pagina da loja. Nao depende de lista de encurtadores: segue pulo a pulo
 * qualquer link que ainda nao seja a loja (ate 10 pulos) e para assim que chega nela.
 * Se nao chegar na loja, devolve o ultimo endereco (e a oferta cai em "Sem link oficial de loja").
 */
export async function desencurtarUrl(urlInicial: string): Promise<string> {
  const pulos: string[] = [];
  const final = await seguirPulos(urlInicial, pulos);
  if (pulos.length > 1 || (pulos[0] && pulos[0] !== final)) {
    if (trilhas.size > 1_000) trilhas.clear();
    trilhas.set(final, pulos.filter((p) => p !== final));
  }
  return final;
}

/** Por onde o link passou ate chegar na loja, para a Sala de quebra mostrar. So os ultimos. */
const lembrado = globalThis as typeof globalThis & { __pegaTrilhas?: Map<string, string[]> };
const trilhas = (lembrado.__pegaTrilhas ??= new Map<string, string[]>());
export const trilhaAte = (urlFinal: string) => trilhas.get(urlFinal) || [];

/** A identificacao de afiliado que o link carrega, de quem quer que seja. "" = link limpo. */
export function tagNoLink(url: string): string {
  try {
    const q = new URL(url).searchParams;
    const shopee = q.get("utm_source") || "";
    return (
      q.get("tag") || q.get("matt_word") || (/^an_/.test(shopee) ? shopee.slice(3) : "") || q.get("aff_short_key") || q.get("aff_fcid")?.slice(0, 10) || q.get("af_id") || q.get("aff_id") || q.get("pub_id") || q.get("koc_id") || q.get("promoter_id") || q.get("creator_id") || ""
    ).slice(0, 60);
  } catch {
    return "";
  }
}

async function seguirPulos(urlInicial: string, pulos: string[]): Promise<string> {
  let atual = urlInicial.trim();
  if (!/^https?:\/\//i.test(atual)) return atual;
  const vistos = new Set<string>();
  for (let pulo = 0; pulo < 10; pulo++) {
    if (chegouNaLoja(atual)) return atual;
    if (vistos.has(atual)) return atual;
    vistos.add(atual);
    pulos.push(atual);
    const r = await abrir(atual);
    if (!r) return atual;
    if (r.status >= 300 && r.status < 400 && r.local) {
      try {
        atual = new URL(r.local, atual).toString();
      } catch {
        return atual;
      }
      continue;
    }
    if (ehVitrineML(atual)) return produtoDoHtmlDaVitrineML(r.html) || atual;
    if (!r.html) return atual;
    const proximo = proximoPuloNoHtml(r.html, atual) || produtoUnicoNoHtml(r.html);
    if (!proximo || proximo === atual) return atual;
    atual = proximo;
  }
  return atual;
}

export function extrairHashDedup(urlStr: string, tituloFallback = ""): string {
  const loja = detectarLoja(urlStr);

  // Amazon ASIN
  if (loja === "amazon") {
    const m = urlStr.match(/(?:\/dp\/|\/gp\/product\/|\/product\/)([A-Z0-9]{10})/i);
    if (m) return `amazon:${m[1].toUpperCase()}`;
  }

  // Mercado Livre MLB ID
  if (loja === "mercadolivre") {
    const m = urlStr.match(/(MLBU\d{7,14}|MLB-?\d{7,14})/i);
    if (m) return `mercadolivre:${m[1].replace("-", "").toUpperCase()}`;
  }

  // Shopee item ID
  if (loja === "shopee") {
    const m =
      urlStr.match(/-i\.(\d+)\.(\d+)/) ||
      urlStr.match(/\/product\/(\d+)\/(\d+)/);
    if (m) return `shopee:${m[2]}`;
  }

  // AliExpress item ID
  if (loja === "aliexpress") {
    const m = urlStr.match(/\/item\/(\d+)\.html/);
    if (m) return `aliexpress:${m[1]}`;
  }

  // Minha loja/consultoria: o mesmo produto na loja de outra pessoa e o mesmo produto
  if (loja === "boticario" || loja === "natura" || loja === "magalu" || loja === "jequiti") {
    try {
      const u = new URL(urlStr);
      let host = u.hostname.toLowerCase();
      let caminho = u.pathname.toLowerCase();
      if (/^minhaloja\.(grupoboticario|eudora)\.com\.br$/.test(host)) caminho = caminho.replace(/^\/[^/]+/, "");
      caminho = caminho.replace(/\/consultoria\/[^/]+/, "/consultoria");
      if (/magazinevoce\.com\.br$/.test(host) || /^minhaloja\.jequiti\.com\.br$/.test(host)) caminho = caminho.replace(/^\/[^/]+/, "");
      if (/\.loja\.avon\.com\.br$/.test(host)) host = "loja.avon.com.br";
      const digest = crypto.createHash("sha1").update(`${host}${caminho.replace(/\/+$/, "")}`).digest("hex").slice(0, 12);
      return `${loja}:${digest}`;
    } catch { /* cai no fallback */ }
  }

  // Fallback por URL limpa (sem query) ou titulo normalizado
  try {
    const u = new URL(urlStr);
    const base = `${u.hostname}${u.pathname}`.toLowerCase().replace(/\/+$/, "");
    const digest = crypto.createHash("sha1").update(base).digest("hex").slice(0, 12);
    return `${loja}:${digest}`;
  } catch {
    const norm = tituloFallback
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .slice(0, 60);
    const digest = crypto.createHash("sha1").update(norm || urlStr).digest("hex").slice(0, 12);
    return `${loja}:${digest}`;
  }
}

const TAGS_PLACEHOLDER = new Set([
  "suatag-20",
  "sua_tag_ml",
  "seu_id_shopee",
  "seu_id_aliexpress",
  "seu_id_awin",
  "pegaoferta-20",
]);

export function tagValida(valor?: string | null): string {
  const limpa = (valor || "").trim();
  if (!limpa || TAGS_PLACEHOLDER.has(limpa.toLowerCase())) return "";
  return limpa;
}

/**
 * Tag do Mercado Livre. O link oficial do Gerador de Links leva DOIS parametros:
 * matt_word (seu usuario de afiliado) e matt_tool (o ID da ferramenta/conta).
 * So o matt_tool nao identifica a conta. Aceita:
 *  - "usuario:12345678" (formato salvo)
 *  - "matt:usuario:12345678"
 *  - o link longo inteiro gerado pelo ML (com matt_word= e matt_tool=)
 *  - so um dos dois (fica marcado como incompleto)
 */
export function lerTagMercadoLivre(valor?: string | null): {
  word: string;
  tool: string;
  completa: boolean;
} {
  const limpa = tagValida(valor);
  let word = "";
  let tool = "";
  if (/matt_(word|tool)=/i.test(limpa)) {
    try {
      const u = new URL(limpa.startsWith("http") ? limpa : `https://x.com/?${limpa.replace(/^.*\?/, "")}`);
      word = (u.searchParams.get("matt_word") || "").trim();
      tool = (u.searchParams.get("matt_tool") || "").trim();
    } catch {
      /* segue vazio */
    }
  } else if (limpa.includes(":")) {
    const partes = limpa.split(":").map((x) => x.trim()).filter(Boolean);
    if (partes[0]?.toLowerCase() === "matt") partes.shift();
    word = partes[0] || "";
    tool = partes[1] || "";
  } else if (/^\d+$/.test(limpa)) {
    tool = limpa;
  } else {
    word = limpa;
  }
  // Link colado no lugar da tag (ex.: a vitrine .../social/perfil) virava matt_word=https:
  // so vale usuario de afiliado de verdade e ID numerico.
  if (!/^[A-Za-z0-9._-]{2,60}$/.test(word)) word = "";
  if (!/^\d{3,20}$/.test(tool)) tool = "";
  return { word, tool, completa: Boolean(word && tool) };
}

/** Mensagem pro usuario quando o que ele colou nao serve como tag do Mercado Livre (null = ok). */
export function erroTagMercadoLivre(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto)) return null;
  if (lerTagMercadoLivre(bruto).completa) return null;
  if (/\/social\//i.test(bruto) && !/matt_(word|tool)=/i.test(bruto)) {
    return "Esse é o link da sua vitrine do Mercado Livre, não a sua tag. No Gerador de Links do ML, gere o link de um produto, abra e cole aqui a URL longa (com matt_word= e matt_tool=), ou digite usuario:ID.";
  }
  return "Tag do Mercado Livre incompleta ou inválida. Precisa do usuário (matt_word) e do ID numérico (matt_tool): cole a URL longa do Gerador de Links ou digite usuario:ID.";
}

/** Formato salvo no banco: "usuario:id". */
export function normalizarTagMercadoLivre(valor?: string | null): string {
  const t = lerTagMercadoLivre(valor);
  if (t.word && t.tool) return `${t.word}:${t.tool}`;
  return t.word || t.tool;
}

/**
 * Link-modelo do Grupo Boticário, por portal. Cada portal gera o link de um jeito (parametro
 * proprio, Awin, agregador), entao em vez de adivinhar o formato a pessoa cola em Afiliado um
 * link que ela mesma gerou naquele portal: o sistema aprende quais parametros carregam a tag
 * dela e reaplica esses parametros (com os valores dela) em todo link novo daquele portal.
 * Aceita tambem "param=valor" direto, para quem ja sabe o parametro do portal.
 */
export type LinkModeloBoticario =
  | { tipo: "vazio" }
  | { tipo: "invalido" }
  | { tipo: "params"; pares: Array<[string, string]> }
  | { tipo: "awin"; mid: string; aff: string }
  /** "Minha loja": a comissao vai para a loja do caminho (minhaloja.../<loja>/produto/<id>). */
  | { tipo: "minhaloja"; loja: string; host: string };

/** Hosts "Minha Loja Digital" do Grupo Boticario: a loja e o 1o pedaco do caminho. */
const HOSTS_MINHALOJA_BOTICARIO = ["minhaloja.grupoboticario.com.br", "minhaloja.eudora.com.br"];

/** A loja do afiliado num link minhaloja (Grupo Boticario ou Eudora), ou null. */
export function lojaMinhaLojaBoticario(urlStr: string | null | undefined): { loja: string; host: string } | null {
  try {
    const u = new URL(/^https?:\/\//i.test((urlStr || "").trim()) ? (urlStr || "").trim() : `https://${(urlStr || "").trim()}`);
    const host = u.hostname.toLowerCase();
    if (!HOSTS_MINHALOJA_BOTICARIO.includes(host)) return null;
    const loja = decodeURIComponent(u.pathname.split("/").filter(Boolean)[0] || "").trim().toLowerCase();
    if (!/^[a-z0-9_-][a-z0-9._-]{1,59}$/.test(loja)) return null;
    if (["produto", "produtos", "categoria", "categorias", "busca", "login", "carrinho", "checkout"].includes(loja)) return null;
    return { loja, host };
  } catch {
    return null;
  }
}

/** Parametro de sessao/anuncio que nada tem a ver com afiliado: nao entra no modelo aprendido. */
const PARAMS_VOLATEIS_BOTICARIO = new Set([
  "fbclid", "gclid", "msclkid", "dclid", "_gl", "_ga", "_gac", "srsltid", "igshid", "mc_eid",
  "yclid", "wbraid", "gbraid", "_kx", "udec", "hsa_acc", "hsa_cam", "hsa_grp", "hsa_ad", "hsa_src",
]);

export function lerLinkModeloBoticario(valor?: string | null): LinkModeloBoticario {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  let paresBrutos: Array<[string, string]> = [];
  if (/^https?:\/\//i.test(limpa)) {
    let u: URL;
    try {
      u = new URL(limpa);
    } catch {
      return { tipo: "invalido" };
    }
    if (/(^|\.)(awin1\.com|tidd\.ly)$/i.test(u.hostname)) {
      const mid = (u.searchParams.get("awinmid") || u.searchParams.get("mid") || "").trim();
      const aff = (u.searchParams.get("awinaffid") || "").trim();
      return mid && aff ? { tipo: "awin", mid: mid.slice(0, 40), aff: aff.slice(0, 40) } : { tipo: "invalido" };
    }
    // "Minha loja" nao tem parametro de tag: a loja e o primeiro pedaco do caminho.
    const minhaLoja = lojaMinhaLojaBoticario(limpa);
    if (minhaLoja) return { tipo: "minhaloja", loja: minhaLoja.loja, host: minhaLoja.host };
    paresBrutos = Array.from(u.searchParams.entries());
  } else if (limpa.includes("=")) {
    paresBrutos = Array.from(new URLSearchParams(limpa.replace(/^\?/, "")).entries());
  } else {
    return { tipo: "invalido" };
  }
  const vistos = new Set<string>();
  const pares: Array<[string, string]> = [];
  for (const [kBruta, vBruto] of paresBrutos) {
    const k = kBruta.trim();
    const v = (vBruto || "").trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || !v || PARAMS_VOLATEIS_BOTICARIO.has(k.toLowerCase())) continue;
    if (vistos.has(k.toLowerCase())) continue;
    vistos.add(k.toLowerCase());
    pares.push([k, v.slice(0, 200)]);
    if (pares.length >= 6) break;
  }
  return pares.length ? { tipo: "params", pares } : { tipo: "invalido" };
}

/** Forma guardada no banco: "param=valor&..." ou a URL Awin com mid/aff (sem o produto do exemplo). */
export function normalizarLinkModeloBoticario(valor?: string | null): string {
  const m = lerLinkModeloBoticario(valor);
  if (m.tipo === "params") return m.pares.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  if (m.tipo === "awin") {
    return `https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(m.mid)}&awinaffid=${encodeURIComponent(m.aff)}`;
  }
  if (m.tipo === "minhaloja") {
    return `https://${m.host}/${encodeURIComponent(m.loja)}`;
  }
  return "";
}

/** Mensagem quando o que foi colado nao da para aprender (null = ok ou vazio). */
export function erroLinkModeloBoticario(valor?: string | null, portal = "portal"): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto)) return null;
  if (lerLinkModeloBoticario(bruto).tipo !== "invalido") return null;
  return `Não consegui aprender a sua tag desse link (${portal}). Cole um link que o portal gerou para você já com a sua tag (vale também o da sua loja: minhaloja.grupoboticario.com.br/sua-loja/produto/... ou minhaloja.eudora.com.br/sua-loja/produto/...), ou o trecho param=valor (ex.: utm_source=sua_tag).`;
}

/**
 * Natura/Avon: uma consultoria so, tres formatos de link com o nome dela:
 *  - Minha Loja (atual, vende Natura e Avon): minhaloja.natura.com/consultoria/<nome>/...
 *  - Espaco Digital (legado): natura.com.br/consultoria/<nome>/...
 *  - Avon Conecta (legado): <nome>.loja.avon.com.br/...
 * O modelo aprendido e o nome da consultoria; converter e trocar o nome no link que chegou.
 */
export type LinkModeloNatura =
  | { tipo: "vazio" }
  | { tipo: "invalido" }
  | { tipo: "consultoria"; nome: string };

/** O nome da consultoria num link Natura/Avon, ou null. */
export function nomeConsultoriaNaturaAvon(urlStr: string | null | undefined): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test((urlStr || "").trim()) ? (urlStr || "").trim() : `https://${(urlStr || "").trim()}`);
    const host = u.hostname.toLowerCase();
    const avon = host.match(/^([a-z0-9][a-z0-9-]{1,59})\.loja\.avon\.com\.br$/);
    if (avon) return avon[1];
    if (/^(www\.)?minhaloja\.natura\.com$/.test(host) || /^(www\.)?natura\.com\.br$/.test(host)) {
      const partes = u.pathname.split("/").filter(Boolean);
      if (partes[0]?.toLowerCase() === "consultoria" && partes[1]) {
        const nome = decodeURIComponent(partes[1]).trim().toLowerCase();
        if (/^[a-z0-9][a-z0-9._-]{1,59}$/.test(nome)) return nome;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function lerLinkModeloNatura(valor?: string | null): LinkModeloNatura {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  const nome = nomeConsultoriaNaturaAvon(limpa);
  if (nome) return { tipo: "consultoria", nome };
  // So o nome da consultoria tambem serve (ex.: melinaebielachadinhos)
  if (/^[a-z0-9][a-z0-9._-]{1,59}$/i.test(limpa)) return { tipo: "consultoria", nome: limpa.toLowerCase() };
  return { tipo: "invalido" };
}

/** Forma guardada no banco: o link da Minha Loja dela. */
export function normalizarLinkModeloNatura(valor?: string | null): string {
  const m = lerLinkModeloNatura(valor);
  return m.tipo === "consultoria" ? `https://minhaloja.natura.com/consultoria/${encodeURIComponent(m.nome)}` : "";
}

export function erroLinkModeloNatura(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto)) return null;
  if (lerLinkModeloNatura(bruto).tipo !== "invalido") return null;
  return "Não consegui aprender a sua consultoria desse link (Natura/Avon). Cole o link da sua loja (minhaloja.natura.com/consultoria/seu-nome, natura.com.br/consultoria/seu-nome ou seu-nome.loja.avon.com.br), ou só o nome da consultoria.";
}


/**
 * Magalu (Parceiro Magalu / Magazine Você) e Jequiti (Minha Loja da consultora):
 * a comissao vai para a loja do caminho — magazinevoce.com.br/<loja>/... e
 * minhaloja.jequiti.com.br/<loja>/... Converter e trocar a loja do link que
 * chegou pela sua; produto do site comum ganha o prefixo da sua loja.
 */
export type LinkModeloLoja = { tipo: "vazio" } | { tipo: "invalido" } | { tipo: "loja"; loja: string };

function slugLoja(valor: string): string {
  const slug = decodeURIComponent(valor || "").trim().toLowerCase().replace(/^@/, "");
  return /^[a-z0-9][a-z0-9._-]{1,59}$/.test(slug) && !["produto","produtos","categoria","categorias","busca","login","carrinho","checkout","p"].includes(slug) ? slug : "";
}

export function lojaMagalu(urlStr: string | null | undefined): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test((urlStr || "").trim()) ? (urlStr || "").trim() : `https://${(urlStr || "").trim()}`);
    if (!/(^|\.)magazinevoce\.com\.br$/i.test(u.hostname)) return null;
    return slugLoja(u.pathname.split("/").filter(Boolean)[0] || "") || null;
  } catch { return null; }
}

export function lojaJequiti(urlStr: string | null | undefined): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test((urlStr || "").trim()) ? (urlStr || "").trim() : `https://${(urlStr || "").trim()}`);
    if (!/^minhaloja\.jequiti\.com\.br$/i.test(u.hostname)) return null;
    return slugLoja(u.pathname.split("/").filter(Boolean)[0] || "") || null;
  } catch { return null; }
}

export function lerLinkModeloMagalu(valor?: string | null): LinkModeloLoja {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  const loja = lojaMagalu(limpa) || slugLoja(limpa);
  return loja ? { tipo: "loja", loja } : { tipo: "invalido" };
}

export function lerLinkModeloJequiti(valor?: string | null): LinkModeloLoja {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  const loja = lojaJequiti(limpa) || slugLoja(limpa);
  return loja ? { tipo: "loja", loja } : { tipo: "invalido" };
}

export const normalizarLinkModeloMagalu = (valor?: string | null) => {
  const m = lerLinkModeloMagalu(valor);
  return m.tipo === "loja" ? `https://www.magazinevoce.com.br/${encodeURIComponent(m.loja)}` : "";
};
export const normalizarLinkModeloJequiti = (valor?: string | null) => {
  const m = lerLinkModeloJequiti(valor);
  return m.tipo === "loja" ? `https://minhaloja.jequiti.com.br/${encodeURIComponent(m.loja)}` : "";
};

export function erroLinkModeloMagalu(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto) || lerLinkModeloMagalu(bruto).tipo !== "invalido") return null;
  return "Não consegui aprender a sua loja Magalu desse link. Cole o link da sua loja do Parceiro Magalu (magazinevoce.com.br/sua-loja) ou só o nome da loja.";
}
export function erroLinkModeloJequiti(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto) || lerLinkModeloJequiti(bruto).tipo !== "invalido") return null;
  return "Não consegui aprender a sua loja Jequiti desse link. Cole o link da sua Minha Loja (minhaloja.jequiti.com.br/sua-loja) ou só o nome da loja.";
}

/**
 * Shein: o link oficial nasce no app (onelink.shein.com) com o ID do afiliado
 * embutido (koc_id/promoter_id). O modelo aprendido e o parametro+valor do link
 * que a pessoa gerou; converter reaplica esse parametro no produto que chegou.
 */
export type LinkModeloShein = { tipo: "vazio" } | { tipo: "invalido" } | { tipo: "param"; param: string; valor: string };
const PARAMS_SHEIN = ["koc_id", "promoter_id", "aff_id", "af_id", "affiliate_id"];

export function lerLinkModeloShein(valor?: string | null): LinkModeloShein {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  if (/^https?:\/\//i.test(limpa) || limpa.includes("=")) {
    try {
      const q = /^https?:\/\//i.test(limpa) ? new URL(limpa).searchParams : new URLSearchParams(limpa.replace(/^\?/, ""));
      for (const param of PARAMS_SHEIN) {
        const v = (q.get(param) || "").trim();
        if (v) return { tipo: "param", param, valor: v.slice(0, 80) };
      }
      return { tipo: "invalido" };
    } catch { return { tipo: "invalido" }; }
  }
  if (/^[A-Za-z0-9_-]{3,80}$/.test(limpa)) return { tipo: "param", param: "koc_id", valor: limpa };
  return { tipo: "invalido" };
}
export const normalizarLinkModeloShein = (valor?: string | null) => {
  const m = lerLinkModeloShein(valor);
  return m.tipo === "param" ? `${m.param}=${encodeURIComponent(m.valor)}` : "";
};
export function erroLinkModeloShein(valor?: string | null): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto) || lerLinkModeloShein(bruto).tipo !== "invalido") return null;
  return "Não consegui aprender o seu ID Shein desse link. No app da Shein, gere um link no Centro de Afiliados e cole aqui o link comprido (com koc_id= ou promoter_id=), ou cole só o seu ID.";
}

/**
 * TikTok Shop e Kwai Shop: o link de afiliado nasce dentro do app, com o
 * rastreio embutido — nao da para converter o link de outra pessoa trocando um
 * parametro. O cadastro guarda o @/creator_id para reconhecer o link dele:
 * link dele passa, link de terceiro fica sem conversao e o disparo bloqueia.
 */
export type LinkModeloSocial = { tipo: "vazio" } | { tipo: "invalido" } | { tipo: "conta"; conta: string };

export function lerLinkModeloSocial(valor?: string | null): LinkModeloSocial {
  const limpa = tagValida(valor);
  if (!limpa) return { tipo: "vazio" };
  if (/^https?:\/\//i.test(limpa)) {
    try {
      const u = new URL(limpa);
      const creator = (u.searchParams.get("creator_id") || "").trim();
      if (creator) return { tipo: "conta", conta: creator.slice(0, 80) };
      const arroba = u.pathname.split("/").filter(Boolean).find((x) => x.startsWith("@"));
      if (arroba && slugLoja(arroba)) return { tipo: "conta", conta: slugLoja(arroba) };
      return { tipo: "invalido" };
    } catch { return { tipo: "invalido" }; }
  }
  const conta = slugLoja(limpa) || (/^[A-Za-z0-9_-]{3,80}$/.test(limpa) ? limpa : "");
  return conta ? { tipo: "conta", conta } : { tipo: "invalido" };
}
export const normalizarLinkModeloSocial = (valor?: string | null) => {
  const m = lerLinkModeloSocial(valor);
  return m.tipo === "conta" ? m.conta : "";
};
export function erroLinkModeloSocial(valor?: string | null, rede = "TikTok Shop"): string | null {
  const bruto = (valor || "").trim();
  if (!bruto || !tagValida(bruto) || lerLinkModeloSocial(bruto).tipo !== "invalido") return null;
  return `Não consegui aprender a sua conta ${rede} desse link. Cole o link da sua vitrine/perfil de afiliado (com @seuusuario ou creator_id=), ou só o seu @.`;
}

/** O link social carrega a conta cadastrada (@ no caminho ou creator_id)? */
function linkSocialDaConta(url: string, conta: string): boolean {
  try {
    const u = new URL(url);
    if ((u.searchParams.get("creator_id") || "") === conta) return true;
    return u.pathname.toLowerCase().includes(`@${conta.toLowerCase()}`);
  } catch { return false; }
}

type MarcaComBoticario = Partial<Record<string, string>>;

export function valorModeloBoticario(marca: MarcaComBoticario | null | undefined, portal: PortalBoticario): string {
  if (!marca) return "";
  switch (portal) {
    case "oboticario": return marca.boticario_oboticario || "";
    case "eudora": return marca.boticario_eudora || "";
    case "qdb": return marca.boticario_qdb || "";
    case "belezanaweb": return marca.boticario_belezanaweb || "";
    case "vult": return marca.boticario_vult || "";
    case "oui": return marca.boticario_oui || "";
    case "truss": return marca.boticario_truss || "";
  }
}

export function converterLinkAfiliado(
  urlExpandida: string,
  marca: Pick<
    Marca,
    | "amazon_tag" | "shopee_id" | "mercadolivre_tag" | "aliexpress_id" | "awin_id"
    | "boticario_oboticario" | "boticario_eudora" | "boticario_qdb" | "boticario_belezanaweb" | "boticario_vult" | "boticario_oui" | "boticario_truss"
    | "natura_avon_loja"
  > &
    Partial<Pick<Marca, "magalu_loja" | "jequiti_loja" | "shein_id" | "tiktok_loja" | "kwai_loja">>
): { urlAfiliado: string; loja: LojaDetectada; convertido: boolean } {
  const loja = detectarLoja(urlExpandida);

  try {
    const u = new URL(urlExpandida);

    // Limpa parametros de rastreio de terceiros
    const remover = [
      "tag",
      "ref",
      "ref_",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_content",
      "utm_term",
      "fbclid",
      "gclid",
      "matt_tool",
      "matt_word",
      "af_siteid",
      "aff_fcid",
      "aff_fsk",
      "aff_platform",
      "sk",
      // Amazon (link de outro afiliado)
      "linkCode",
      "linkId",
      "ascsubtag",
      "btn_type",
      "btn_ref",
      "creative",
      "creativeASIN",
      "camp",
      // Shopee (link de outro afiliado)
      "mmp_pid",
      "uls_trackid",
      "sp_atk",
      "xptdk",
      "af_sub_siteid",
      "af_click_lookback",
      // Mercado Livre
      "forceInApp",
      "koc_id",
      "promoter_id",
      "creator_id",
      "matt_event_ts",
      "matt_d2id",
    ];
    for (const p of remover) u.searchParams.delete(p);

    const amz = tagValida(marca.amazon_tag);
    const ml = tagValida(marca.mercadolivre_tag);
    const shp = tagValida(marca.shopee_id);
    const ali = tagValida(marca.aliexpress_id);
    const awin = tagValida(marca.awin_id);

    if (loja === "amazon" && amz) {
      const m = urlExpandida.match(/(?:\/dp\/|\/gp\/product\/)([A-Z0-9]{10})/i);
      const urlLimpa = m
        ? `https://www.amazon.com.br/dp/${m[1].toUpperCase()}?tag=${encodeURIComponent(amz)}`
        : (() => {
            u.searchParams.set("tag", amz);
            return u.toString();
          })();
      return { urlAfiliado: urlLimpa, loja, convertido: true };
    }

    if (loja === "mercadolivre" && ml) {
      const t = lerTagMercadoLivre(ml);
      if (t.word) u.searchParams.set("matt_word", t.word);
      if (t.tool) u.searchParams.set("matt_tool", t.tool);
      return { urlAfiliado: u.toString(), loja, convertido: t.completa };
    }

    if (loja === "shopee" && shp) {
      u.searchParams.set("utm_source", `an_${shp}`);
      u.searchParams.set("utm_medium", "affiliates");
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }

    // AliExpress Portals: a chave da conta (aff_short_key) vai no deep link oficial
    // s.click.aliexpress.com/deep_link.htm apontando pro produto limpo.
    if (loja === "aliexpress" && ali) {
      const m = urlExpandida.match(/\/item\/(\d+)\.html/);
      const alvo = m ? `https://pt.aliexpress.com/item/${m[1]}.html` : `${u.origin}${u.pathname}`;
      return {
        urlAfiliado: `https://s.click.aliexpress.com/deep_link.htm?aff_short_key=${encodeURIComponent(
          ali
        )}&dl_target_url=${encodeURIComponent(alvo)}`,
        loja,
        convertido: true,
      };
    }

    // Grupo Boticário: reaplica os parametros do link-modelo daquele portal (os valores sao
    // os seus, aprendidos do link que voce colou). Tira antes qualquer parametro de afiliado
    // conhecido, dos seus outros portais ou de outro afiliado, para nao duplicar rastreio.
    if (loja === "boticario") {
      const portal = portalBoticario(urlExpandida);
      const modelo = portal ? lerLinkModeloBoticario(valorModeloBoticario(marca, portal)) : ({ tipo: "vazio" } as LinkModeloBoticario);
      // Link "minha loja" de outra pessoa: troca a loja do caminho pela sua (o produto e o mesmo).
      const minhaLojaLink = lojaMinhaLojaBoticario(urlExpandida);
      if (minhaLojaLink) {
        const meu = [modelo, ...PORTAIS_BOTICARIO.map((p) => lerLinkModeloBoticario(valorModeloBoticario(marca, p)))]
          .find((m) => m.tipo === "minhaloja" && m.host === minhaLojaLink.host);
        if (!meu || meu.tipo !== "minhaloja") return { urlAfiliado: u.toString(), loja, convertido: false };
        const partes = u.pathname.split("/").filter(Boolean);
        partes[0] = meu.loja;
        u.pathname = `/${partes.join("/")}`;
        u.search = "";
        return { urlAfiliado: u.toString(), loja, convertido: true };
      }
      if (!portal || (modelo.tipo !== "params" && modelo.tipo !== "awin")) {
        return { urlAfiliado: u.toString(), loja, convertido: false };
      }
      for (const p of ["af_id", "aff_id", "affiliate_id", "pub_id", "publisher_id"]) u.searchParams.delete(p);
      for (const outro of PORTAIS_BOTICARIO) {
        const m2 = lerLinkModeloBoticario(valorModeloBoticario(marca, outro));
        if (m2.tipo === "params") for (const [k] of m2.pares) u.searchParams.delete(k);
      }
      if (modelo.tipo === "awin") {
        const alvo = `${u.origin}${u.pathname}`;
        return {
          urlAfiliado: `https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(modelo.mid)}&awinaffid=${encodeURIComponent(modelo.aff)}&ued=${encodeURIComponent(alvo)}`,
          loja,
          convertido: true,
        };
      }
      for (const [k, v] of modelo.pares) u.searchParams.set(k, v);
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }

    // Natura/Avon: troca o nome da consultoria do link pelo seu (Minha Loja, Espaco Digital
    // ou Avon Conecta). Pagina de produto sem consultoria nao vira link da sua loja: o
    // cadastro do produto e outro, entao nao converte e o disparo bloqueia.
    if (loja === "natura") {
      const modelo = lerLinkModeloNatura(marca.natura_avon_loja);
      if (modelo.tipo !== "consultoria" || !nomeConsultoriaNaturaAvon(urlExpandida)) {
        return { urlAfiliado: u.toString(), loja, convertido: false };
      }
      if (/\.loja\.avon\.com\.br$/i.test(u.hostname)) {
        u.hostname = `${modelo.nome}.loja.avon.com.br`;
      } else {
        const partes = u.pathname.split("/").filter(Boolean);
        partes[1] = modelo.nome;
        u.pathname = `/${partes.join("/")}`;
      }
      u.search = "";
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }


    // Magalu: troca a loja do Magazine Você pela sua; produto do site comum
    // (magazineluiza.com.br/<produto>/p/<id>) ganha o prefixo da sua loja.
    if (loja === "magalu") {
      const modelo = lerLinkModeloMagalu(marca.magalu_loja);
      if (modelo.tipo !== "loja") return { urlAfiliado: u.toString(), loja, convertido: false };
      const partes = u.pathname.split("/").filter(Boolean);
      if (lojaMagalu(urlExpandida)) partes[0] = modelo.loja;
      else if (partes.length) partes.unshift(modelo.loja);
      else return { urlAfiliado: u.toString(), loja, convertido: false };
      u.hostname = "www.magazinevoce.com.br";
      u.pathname = `/${partes.join("/")}`;
      u.search = "";
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }

    // Jequiti: troca a loja da Minha Loja pela sua; produto do site comum
    // ganha o prefixo da sua loja.
    if (loja === "jequiti") {
      const modelo = lerLinkModeloJequiti(marca.jequiti_loja);
      if (modelo.tipo !== "loja") return { urlAfiliado: u.toString(), loja, convertido: false };
      const partes = u.pathname.split("/").filter(Boolean);
      if (lojaJequiti(urlExpandida)) partes[0] = modelo.loja;
      else if (partes.length) partes.unshift(modelo.loja);
      else return { urlAfiliado: u.toString(), loja, convertido: false };
      u.hostname = "minhaloja.jequiti.com.br";
      u.pathname = `/${partes.join("/")}`;
      u.search = "";
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }

    // Shein: reaplica o parametro do seu ID aprendido do link do app.
    if (loja === "shein") {
      const modelo = lerLinkModeloShein(marca.shein_id);
      if (modelo.tipo !== "param") return { urlAfiliado: u.toString(), loja, convertido: false };
      for (const param of PARAMS_SHEIN) u.searchParams.delete(param);
      u.searchParams.set(modelo.param, modelo.valor);
      return { urlAfiliado: u.toString(), loja, convertido: true };
    }

    // TikTok Shop / Kwai Shop: link nasce no app. O seu passa como esta;
    // o de outra pessoa nao converte (disparo bloqueia sem a sua conta).
    if (loja === "tiktok" || loja === "kwai") {
      const modelo = lerLinkModeloSocial(loja === "tiktok" ? marca.tiktok_loja : marca.kwai_loja);
      const meu = modelo.tipo === "conta" && linkSocialDaConta(urlExpandida, modelo.conta);
      return { urlAfiliado: urlExpandida, loja, convertido: meu };
    }

    // Awin: o link ja traz o ID da loja (awinmid). Mantem a loja e troca so o
    // afiliado (awinaffid) pelo seu Publisher ID.
    if (awin && loja === "awin") {
      const awinOriginal = new URL(urlExpandida);
      const mid = awinOriginal.searchParams.get("awinmid") || awinOriginal.searchParams.get("mid");
      const destino = awinOriginal.searchParams.get("ued") || awinOriginal.searchParams.get("p");
      if (mid && destino && /awin1\.com$/i.test(awinOriginal.hostname)) {
        return {
          urlAfiliado: `https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(
            mid
          )}&awinaffid=${encodeURIComponent(awin)}&ued=${encodeURIComponent(destino)}`,
          loja,
          convertido: true,
        };
      }
      return { urlAfiliado: urlExpandida, loja, convertido: false };
    }

    return { urlAfiliado: u.toString(), loja, convertido: false };
  } catch {
    return { urlAfiliado: urlExpandida, loja, convertido: false };
  }
}

/** Links curtos da Shopee: a comissao vai para quem GEROU o link, e nao da pra saber quem foi so pelo endereco. */
export function linkCurtoShopee(url: string): boolean {
  try {
    return /(^|\.)(s\.shopee\.com\.br|shope\.ee|shp\.ee)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * O link carrega a SUA tag? Confere o parametro de cada loja contra o que esta salvo na marca.
 * Link curto s.shopee.com.br so conta quando a API oficial da Shopee esta ligada e o link original
 * da oferta e o produto (expandido): ai foi a sua API que gerou o link curto, com a sua conta.
 */
export function linkComTagDoUsuario(
  url: string | null | undefined,
  marca: (Pick<
    Marca,
    | "amazon_tag" | "shopee_id" | "mercadolivre_tag" | "aliexpress_id"
    | "boticario_oboticario" | "boticario_eudora" | "boticario_qdb" | "boticario_belezanaweb" | "boticario_vult" | "boticario_oui" | "boticario_truss"
    | "natura_avon_loja"
  > &
    Partial<Pick<Marca, "magalu_loja" | "jequiti_loja" | "shein_id" | "tiktok_loja" | "kwai_loja">>) | null | undefined,
  opcoes: { shopeeApiAtiva: boolean; urlOriginal?: string | null }
): boolean {
  if (!url || !marca) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const loja = detectarLoja(url);

  if (loja === "amazon") {
    const tag = tagValida(marca.amazon_tag);
    return Boolean(tag) && u.searchParams.get("tag") === tag;
  }
  if (loja === "mercadolivre") {
    const t = lerTagMercadoLivre(marca.mercadolivre_tag);
    return t.completa && u.searchParams.get("matt_word") === t.word && u.searchParams.get("matt_tool") === t.tool;
  }
  if (loja === "shopee") {
    if (linkCurtoShopee(url)) {
      // Aceito so se a API oficial esta ligada E o produto original foi aberto (nao e o link curto de terceiro)
      const original = (opcoes.urlOriginal || "").trim();
      return (
        opcoes.shopeeApiAtiva &&
        /^s\.shopee\.com\.br$/i.test(u.hostname) &&
        detectarLoja(original) === "shopee" &&
        !linkCurtoShopee(original)
      );
    }
    const id = tagValida(marca.shopee_id);
    return Boolean(id) && u.searchParams.get("utm_source") === `an_${id}`;
  }
  if (loja === "aliexpress") {
    const id = tagValida(marca.aliexpress_id);
    return (
      Boolean(id) &&
      u.hostname === "s.click.aliexpress.com" &&
      u.searchParams.get("aff_short_key") === id
    );
  }
  // Link do Grupo Boticario montado via Awin chega com host awin1: o portal e o do destino (ued)
  if (loja === "boticario" || (loja === "awin" && portalBoticario(u.searchParams.get("ued") || ""))) {
    const portal = portalBoticario(url) || portalBoticario(u.searchParams.get("ued") || "");
    if (!portal) return false;
    const modelo = lerLinkModeloBoticario(valorModeloBoticario(marca, portal));
    if (modelo.tipo === "params") return modelo.pares.every(([k, v]) => u.searchParams.get(k) === v);
    if (modelo.tipo === "awin") {
      if (!/(^|\.)awin1\.com$/i.test(u.hostname) || u.searchParams.get("awinaffid") !== modelo.aff) return false;
      return portalBoticario(u.searchParams.get("ued") || "") === portal;
    }
    if (modelo.tipo === "minhaloja") {
      const minha = lojaMinhaLojaBoticario(url);
      return Boolean(minha) && minha!.loja === modelo.loja && minha!.host === modelo.host;
    }
    return false;
  }
  if (loja === "natura") {
    const modelo = lerLinkModeloNatura(marca.natura_avon_loja);
    return modelo.tipo === "consultoria" && nomeConsultoriaNaturaAvon(url) === modelo.nome;
  }
  if (loja === "magalu") {
    const modelo = lerLinkModeloMagalu(marca.magalu_loja);
    return modelo.tipo === "loja" && lojaMagalu(url) === modelo.loja;
  }
  if (loja === "jequiti") {
    const modelo = lerLinkModeloJequiti(marca.jequiti_loja);
    return modelo.tipo === "loja" && lojaJequiti(url) === modelo.loja;
  }
  if (loja === "shein") {
    const modelo = lerLinkModeloShein(marca.shein_id);
    return modelo.tipo === "param" && u.searchParams.get(modelo.param) === modelo.valor;
  }
  if (loja === "tiktok" || loja === "kwai") {
    const modelo = lerLinkModeloSocial(loja === "tiktok" ? marca.tiktok_loja : marca.kwai_loja);
    return modelo.tipo === "conta" && linkSocialDaConta(url, modelo.conta);
  }
  return false;
}

/** Criar o formatador e a parte lenta: um so serve para todos os precos. */
const REAIS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatarMoeda(valor: number): string {
  return REAIS.format(valor);
}
