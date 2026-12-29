/**
 * Foto do produto do Mercado Livre pelo Chrome com o login do usuario (ideia do Vittor, Ofertaço).
 * O Mercado Livre manda robo para "verificacao de conta"; com a sessao logada a pagina do produto
 * abre normal. O perfil fica em dados/mercado-livre e so e usado depois do login em Contas de Afiliado.
 * Consultas em fila, uma a cada 5s, e pausa quando o ML responde 429.
 */
import { setTimeout as aguardar } from "node:timers/promises";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page, type Route } from "playwright-core";
import { localizarNavegador, temNavegadorLocal } from "./navegador-local";
import { fetchSeguro } from "./rede-segura";

const LOGIN = "https://www.mercadolivre.com.br/afiliados/linkbuilder";
const perfil = path.resolve(process.env.PEGA_DADOS_DIR?.trim() || path.join(process.cwd(), "dados"), "mercado-livre");
const estado = globalThis as typeof globalThis & {
  pegaMercadoLivre?: BrowserContext;
  pegaMercadoLivrePagina?: Page;
  pegaMercadoLivreLogin?: ChildProcess;
  pegaMercadoLivreFila?: Promise<unknown>;
  pegaMercadoLivreAguardarAte?: number;
  pegaMercadoLivreUltimaConsulta?: number;
  pegaMercadoLivrePausas429?: number;
  pegaMercadoLivrePedeLogin?: boolean;
};

function naFila<T>(fazer: () => Promise<T>): Promise<T> {
  const anterior = estado.pegaMercadoLivreFila || Promise.resolve();
  const vez = anterior.then(fazer);
  estado.pegaMercadoLivreFila = vez.catch(() => {});
  return vez;
}

function temLogin(): boolean {
  return fs.existsSync(path.join(perfil, "Local State"));
}

/**
 * O login abre uma janela do Chrome NA MAQUINA que roda o pega. No servidor
 * (Coolify/container) nao ha Chrome nem tela: a janela abriria dentro do
 * servidor, invisivel para a pessoa. Nesse caso o login nao existe aqui e a
 * foto/preco vem so pela API oficial do ML.
 */
export function loginMercadoLivreDisponivel(): boolean {
  if (!temNavegadorLocal(process.env.PEGA_ML_BROWSER)) return false;
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return false;
  return true;
}

export function lerEstadoMercadoLivre() {
  if (!loginMercadoLivreDisponivel()) return { estado: "indisponivel" as const };
  if (!temLogin()) return { estado: "sem_login" as const };
  if (estado.pegaMercadoLivrePedeLogin) return { estado: "verificacao" as const };
  const ate = estado.pegaMercadoLivreAguardarAte || 0;
  return ate > Date.now()
    ? { estado: "pausado" as const, ate: new Date(ate).toISOString() }
    : { estado: "pronto" as const };
}

async function liberarConsulta() {
  if (lerEstadoMercadoLivre().estado !== "pronto" || estado.pegaMercadoLivreLogin) return false;
  const espera = 5_000 - (Date.now() - (estado.pegaMercadoLivreUltimaConsulta || 0));
  if (espera > 0) await aguardar(espera);
  if (lerEstadoMercadoLivre().estado !== "pronto" || estado.pegaMercadoLivreLogin) return false;
  estado.pegaMercadoLivreUltimaConsulta = Date.now();
  return true;
}

export function esperaMercadoLivre429(retryAfter: string | null, tentativa: number, agora = Date.now()) {
  const segundos = retryAfter?.trim() || "";
  const indicada = /^\d+$/.test(segundos) ? Number(segundos) * 1_000 : Date.parse(segundos) - agora;
  return Math.max(Number.isFinite(indicada) ? indicada : 0, Math.min(15 * 60_000, 60_000 * 2 ** tentativa));
}

function pausar(retryAfter: string | null) {
  const tentativa = estado.pegaMercadoLivrePausas429 || 0;
  estado.pegaMercadoLivrePausas429 = Math.min(tentativa + 1, 4);
  estado.pegaMercadoLivreAguardarAte = Date.now() + esperaMercadoLivre429(retryAfter, tentativa);
}

async function pagina(): Promise<Page> {
  if (!estado.pegaMercadoLivre) {
    // O perfil guarda os cookies da sessao logada do ML: equivale a senha da conta. Trava a pasta
    // (no Windows fs.chmod e ignorado pelo sistema; vale o ACL da pasta dados).
    try {
      fs.mkdirSync(perfil, { recursive: true, mode: 0o700 });
      if (process.platform !== "win32") fs.chmodSync(perfil, 0o700);
    } catch {
      /* sem permissao: segue */
    }
    const contexto = await chromium.launchPersistentContext(perfil, {
      executablePath: localizarNavegador(process.env.PEGA_ML_BROWSER),
      headless: process.env.PEGA_ML_HEADLESS === "1",
      chromiumSandbox: true,
      timeout: 15_000,
    });
    estado.pegaMercadoLivre = contexto;
    contexto.on("close", () => {
      if (estado.pegaMercadoLivre === contexto) delete estado.pegaMercadoLivre;
    });
  }
  const contexto = estado.pegaMercadoLivre;
  const anterior = estado.pegaMercadoLivrePagina;
  if (anterior && !anterior.isClosed() && anterior.context() === contexto) return anterior;
  const ativa = contexto.pages()[0] || (await contexto.newPage());
  estado.pegaMercadoLivrePagina = ativa;
  return ativa;
}

/** Abre o Chrome do pega no Mercado Livre para a pessoa fazer login (uma vez). */
export async function abrirLoginMercadoLivre() {
  if (!loginMercadoLivreDisponivel()) throw new Error("login_indisponivel_no_servidor");
  return naFila(async () => {
    if (estado.pegaMercadoLivreLogin) return "ja_aberto";
    const navegador = localizarNavegador(process.env.PEGA_ML_BROWSER);
    await estado.pegaMercadoLivre?.close();
    fs.mkdirSync(perfil, { recursive: true, mode: 0o700 });
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(perfil, 0o700);
      } catch {
        /* sem permissao: segue */
      }
    }
    const login = spawn(navegador, [`--user-data-dir=${perfil}`, "--new-window", LOGIN], {
      detached: true,
      stdio: "ignore",
    });
    estado.pegaMercadoLivreLogin = login;
    const liberarPerfil = () => {
      if (estado.pegaMercadoLivreLogin === login) delete estado.pegaMercadoLivreLogin;
    };
    login.once("exit", liberarPerfil);
    login.once("error", liberarPerfil);
    await new Promise<void>((resolve, reject) => {
      login.once("spawn", resolve);
      login.once("error", reject);
    });
    login.unref();
    estado.pegaMercadoLivrePedeLogin = false;
    return "aberto";
  });
}

function urlProdutoMercadoLivre(valor: string): URL | undefined {
  try {
    const u = new URL(valor);
    if (
      u.protocol !== "https:" ||
      !/^(?:www\.|produto\.)?mercadolivre\.com\.br$/i.test(u.hostname) ||
      u.username ||
      u.password ||
      u.port ||
      !/\/(?:p\/MLB\d+|MLB-?\d+)(?:[-/]|$)/i.test(u.pathname)
    )
      return;
    u.hash = "";
    for (const chave of [...u.searchParams.keys()]) {
      if (/^(matt_|utm_|tracking)/i.test(chave)) u.searchParams.delete(chave);
    }
    return u;
  } catch {
    return;
  }
}

/** Roda dentro da pagina do produto. O preco e o de comprar agora. */
export function lerTelaMercadoLivre(): PaginaMercadoLivre {
  const imagem = document.querySelector<HTMLImageElement>("img.ui-pdp-gallery__figure__image");
  const valor = (e: Element | null | undefined) => {
    if (!e) return 0;
    const inteiro = (e.querySelector(".andes-money-amount__fraction")?.textContent || "").replace(/\D/g, "");
    const centavos = (e.querySelector(".andes-money-amount__cents")?.textContent || "").replace(/\D/g, "");
    return Number(`${inteiro || 0}.${centavos || 0}`) || 0;
  };
  const caixa = document.querySelector(".ui-pdp-price");
  const aviso = document.querySelector(".ui-pdp-buybox .ui-pdp-shipping-message__text, .ui-pdp-message, .andes-message")?.textContent || "";
  const preco = valor(caixa?.querySelector(".ui-pdp-price__second-line .andes-money-amount")) ||
    Number(document.querySelector<HTMLMetaElement>('meta[itemprop="price"]')?.content) || 0;
  return {
    foto: document.querySelector<HTMLMetaElement>('meta[property="og:image:secure_url"], meta[property="og:image"]')?.content || imagem?.currentSrc || imagem?.src || "",
    preco,
    preco_antigo: valor(caixa?.querySelector("s.andes-money-amount, .andes-money-amount--previous")),
    acabou: /pausado|finalizado|sem estoque|indispon[ií]vel|n[aã]o est[aá] dispon[ií]vel/i.test(aviso),
  };
}

export interface PaginaMercadoLivre {
  foto: string;
  preco: number;
  preco_antigo: number;
  acabou: boolean;
}

/** Paginas lidas ha pouco: a foto e a conferencia do preco usam a mesma visita. */
const lidas = new Map<string, { em: number; pagina: PaginaMercadoLivre }>();

/** Foto do produto lida na pagina aberta no Chrome logado. "" se nao tiver login ou nao der. */
export async function extrairFotoProdutoMercadoLivre(url: string): Promise<string> {
  return (await lerProdutoMercadoLivre(url))?.foto || "";
}

/**
 * Via API oficial do ML (GET /items/<MLB>): foto, preco e status sem precisar do Chrome logado —
 * reduz a chance de verificacao/bloqueio da conta. Se a API nao responder ou nao trouxer preco,
 * quem chama cai para a leitura no navegador. Cache e ritmo continuam valendo no chamador.
 */
async function lerProdutoMercadoLivreApi(produto: URL): Promise<PaginaMercadoLivre | null> {
  const m = produto.pathname.match(/MLB-?(\d{7,14})/i);
  if (!m) return null;
  try {
    const res = await fetchSeguro(`https://api.mercadolivre.com/items/MLB${m[1]}`, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const d = (await res.json().catch(() => null)) as {
      price?: number;
      original_price?: number | null;
      status?: string;
      pictures?: Array<{ secure_url?: string; url?: string }>;
    } | null;
    if (!d) return null;
    const foto = d.pictures?.find((p) => /^https:\/\/[a-z0-9.-]*mlstatic\.com\//i.test(p.secure_url || ""))?.secure_url || "";
    const preco = Number(d.price) || 0;
    const acabou = ["paused", "closed", "finished", "under_review", "payment_required"].includes(String(d.status || "").toLowerCase());
    if (!(preco > 0)) return acabou ? { foto, preco: 0, preco_antigo: 0, acabou: true } : null;
    const antigo = Number(d.original_price) || 0;
    return { foto, preco, preco_antigo: antigo > preco ? antigo : 0, acabou: false };
  } catch {
    return null;
  }
}

/** Foto, preco e estoque do produto: API oficial primeiro, Chrome logado como reserva. */
export async function lerProdutoMercadoLivre(url: string): Promise<PaginaMercadoLivre | null> {
  const produto = urlProdutoMercadoLivre(url);
  if (!produto) return null;
  const antesApi = lidas.get(produto.href);
  if (antesApi && Date.now() - antesApi.em < 10 * 60_000) return antesApi.pagina;
  const daApi = await lerProdutoMercadoLivreApi(produto);
  if (daApi) {
    if (lidas.size > 300) lidas.clear();
    lidas.set(produto.href, { em: Date.now(), pagina: daApi });
    return daApi;
  }
  if (!temLogin()) return null;
  return naFila(async () => {
    const antes = lidas.get(produto.href);
    if (antes && Date.now() - antes.em < 10 * 60_000) return antes.pagina;
    if (!(await liberarConsulta())) return null;
    // So deixa a aba falar com o proprio Mercado Livre e so navegar para pagina de produto
    const filtrar = async (rota: Route) => {
      const pedido = rota.request();
      const u = new URL(pedido.url());
      if (u.protocol !== "https:" || !/(^|\.)(mercadolivre\.com\.br|mlstatic\.com)$/i.test(u.hostname)) {
        await rota.abort();
        return;
      }
      if (pedido.isNavigationRequest() && !urlProdutoMercadoLivre(u.href)) {
        if (/\/captcha\//i.test(u.pathname) || /^\/login(?:\/|$)/i.test(u.pathname) || /account-verification/i.test(u.pathname)) {
          estado.pegaMercadoLivrePedeLogin = true;
        }
        await rota.abort();
        return;
      }
      await rota.continue();
    };
    let aba: Page | undefined;
    try {
      aba = await pagina();
      await aba.route("**/*", filtrar);
      const resposta = await aba.goto(produto.href, { waitUntil: "domcontentloaded", timeout: 15_000 });
      if (resposta?.status() === 429) {
        pausar(await resposta.headerValue("retry-after"));
        return null;
      }
      if (resposta?.status() === 401 || resposta?.status() === 403 || /\/captcha\//i.test(aba.url())) {
        estado.pegaMercadoLivrePedeLogin = true;
        return null;
      }
      if (resposta?.status() === 404) return { foto: "", preco: 0, preco_antigo: 0, acabou: true };
      if (!resposta?.ok() || !urlProdutoMercadoLivre(aba.url())) return null;
      estado.pegaMercadoLivrePausas429 = 0;
      const bruto = await aba.evaluate(lerTelaMercadoLivre);
      const lida = { ...bruto, foto: /^https:\/\/[a-z0-9.-]*mlstatic\.com\//i.test(bruto.foto) ? bruto.foto : "" };
      if (lidas.size > 300) lidas.clear();
      lidas.set(produto.href, { em: Date.now(), pagina: lida });
      return lida;
    } catch {
      return null;
    } finally {
      await aba?.unroute("**/*", filtrar).catch(() => {});
    }
  });
}
