/**
 * Conversor de link do Promobit: do link promobit.com.br (Redirect/to, pagina da oferta
 * ou link colado de grupo/fonte) ate o destino final na loja, ainda com a tag de quem
 * publicou. Quem chama troca a tag pela do usuario (linkDaLojaComTag/converterLinkAfiliado):
 * link do Promobit nunca sai como esta, senao a comissao e dele.
 */
import { fetchSeguro } from "./rede-segura";

export interface PromobitOffer {
  offerId?: number;
  offerTitle?: string;
  offerPrice?: number;
  offerOldPrice?: number;
  offerDiscontPercentage?: number;
  offerCoupon?: string | null;
  offerPhoto?: string;
  offerSlug?: string;
  storeName?: string;
  storeDomain?: string;
  offerPublished?: string;
}

export interface PromobitCoupon {
  couponCode?: string | null;
  couponDiscount?: string | null;
  couponTitle?: string | null;
  couponInstructions?: string | null;
  storeName?: string | null;
  storeDomain?: string | null;
}


// ---------- Link real da loja (agregadores escondem atras de redirecionamento) ----------

/** O painel diz quem e. O Promobit barrava (403) quando ele se passava por Chrome. */
const QUEM_SOU = "Mozilla/5.0 (compatible; pega-oferta)";

/**
 * Sessao do Promobit: a pagina entrega cookies e o clique no link da oferta
 * (/Redirect/to/<id>/) vai com esses cookies e com o Referer da pagina onde a
 * oferta estava. Sem isso o Redirect responde 403 mesmo com a pagina abrindo:
 * era o que acontecia aqui (cada fetch saia "frio", sem cookie nenhum).
 * Guardamos so nome=valor dos cookies que o proprio Promobit mandou, na memoria.
 */
const cookiesPromobit = new Map<string, string>();

export function guardarCookiesPromobit(res: Response) {
  const crus =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""].filter(Boolean);
  for (const cru of crus) {
    const par = cru.split(";")[0]?.trim();
    const igual = par?.indexOf("=") ?? -1;
    if (!par || igual <= 0) continue;
    const nome = par.slice(0, igual).trim();
    const valor = par.slice(igual + 1).trim();
    if (valor) cookiesPromobit.set(nome, valor);
    else cookiesPromobit.delete(nome);
  }
}

export function cabecalhosPromobit(referer?: string): Record<string, string> {
  const h: Record<string, string> = {
    "User-Agent": QUEM_SOU,
    Accept: "text/html,application/xhtml+xml",
    "Accept-Language": "pt-BR,pt;q=0.9",
  };
  if (cookiesPromobit.size) {
    h.Cookie = [...cookiesPromobit].map(([n, v]) => `${n}=${v}`).join("; ");
  }
  if (referer) h.Referer = referer;
  return h;
}

export function hostDe(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}


// O Promobit bloqueia (HTTP 429) quem abre muitos links seguidos: uma consulta por vez,
// com pausa curta. Se ele bloquear, a coleta para e o site descansa (ver coleta.ts).
const PAUSA_ENTRE_LINKS_MS = 8000;
/** Links abertos por leitura. Poucos de proposito: rajada de cliques e o que faz o site barrar. O resto entra na proxima. */
export const LINKS_POR_LEITURA = 3;
let filaLinksPromobit: Promise<unknown> = Promise.resolve();

export const PROMOBIT_BLOQUEADO = "bloqueado" as const;

/**
 * Le o destino real da oferta no Promobit (/Redirect/to/<id>/).
 * NAO segue o redirecionamento de olhos fechados: se o Promobit responde 302 para a loja,
 * seguir baixava a pagina da loja (que pode barrar robo com 403 e fazia o site inteiro
 * descansar) e o destino sumia. Aqui o 3xx e lido na mao: Location fora do Promobit e o
 * destino; pagina intermediaria (200) e lida pelos formatos que ela ja teve.
 */
export async function destinoDaOfertaPromobit(
  offerId: number,
  paginaDaFonte = "https://www.promobit.com.br/"
): Promise<string | null | typeof PROMOBIT_BLOQUEADO> {
  const vez = filaLinksPromobit.then(async () => {
    try {
      // Mesmo formato do clique no site: pr_session_url diz de que pagina a oferta saiu.
      let atual = `https://www.promobit.com.br/Redirect/to/${offerId}/?pr_session_url=${encodeURIComponent(paginaDaFonte)}`;
      for (let pulo = 0; pulo <= 3; pulo++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetchSeguro(atual, {
          signal: controller.signal,
          redirect: "manual",
          headers: cabecalhosPromobit(paginaDaFonte),
        });
        clearTimeout(timer);
        guardarCookiesPromobit(res);
        if (res.status === 429 || res.status === 403) {
          await res.body?.cancel().catch(() => {});
          return PROMOBIT_BLOQUEADO;
        }
        const local = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && local) {
          await res.body?.cancel().catch(() => {});
          const destino = new URL(local, atual).toString();
          if (!/(^|\.)promobit\.com\.br$/i.test(hostDe(destino))) return destino;
          atual = destino;
          continue;
        }
        if (!res.ok) return null;
        const html = (await res.text()).replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
        const destino =
          html.match(/\bl\s*=\s*["'](https?:\/\/[^"']+)["']/)?.[1] ||
          html.match(/window\.location(?:\.href)?\s*=\s*["'](https?:\/\/[^"']+)["']/)?.[1] ||
          html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=(https?:\/\/[^"']+)["']/i)?.[1] ||
          html.match(/<a href="(https?:\/\/[^"]+)"[^>]*>\s*clique aqui/i)?.[1] ||
          null;
        const limpo = destino ? destino.replace(/&amp;/g, "&") : null;
        return limpo && !/(^|\.)promobit\.com\.br$/i.test(hostDe(limpo)) ? limpo : null;
      }
      return null;
    } catch {
      return null;
    } finally {
      await new Promise((r) => setTimeout(r, PAUSA_ENTRE_LINKS_MS));
    }
  });
  filaLinksPromobit = vez.catch(() => null);
  return vez;
}

/**
 * Ofertas/cupons embutidos na pagina do Promobit, em qualquer formato que ela ja teve:
 * __NEXT_DATA__ com serverOffers (home), chaves diferentes nas paginas de categoria/cupons
 * e o payload RSC (self.__next_f) das paginas novas. Em vez de depender de uma chave so,
 * procura os objetos pelo formato (offerId+offerTitle / couponCode) onde eles estiverem.
 */
function objetosComFormato<T>(raiz: unknown, serve: (o: Record<string, unknown>) => boolean, teto = 200): T[] {
  const achados: T[] = [];
  const vistos = new Set<unknown>();
  const andar = (v: unknown, profundidade: number) => {
    if (!v || typeof v !== "object" || profundidade > 12 || achados.length >= teto || vistos.has(v)) return;
    vistos.add(v);
    if (Array.isArray(v)) {
      for (const item of v) andar(item, profundidade + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    if (serve(o)) achados.push(o as T);
    for (const valor of Object.values(o)) andar(valor, profundidade + 1);
  };
  andar(raiz, 0);
  return achados;
}

export function ofertasDoHtmlPromobit(html: string): { ofertas: PromobitOffer[]; cupons: PromobitCoupon[] } {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (match?.[1]) {
    try {
      const json: unknown = JSON.parse(match[1]);
      const ofertas = objetosComFormato<PromobitOffer>(
        json,
        (o) => typeof o.offerId === "number" && typeof o.offerTitle === "string" && Boolean(o.offerTitle)
      );
      const cupons = objetosComFormato<PromobitCoupon>(
        json,
        (o) => typeof o.couponCode === "string" && Boolean((o.couponCode as string).trim())
      );
      if (ofertas.length || cupons.length) return { ofertas, cupons };
    } catch {
      /* cai para a leitura do texto embutido */
    }
  }
  // Payload RSC/flight: os objetos vem como texto escapado dentro de scripts.
  const texto = html.replace(/\\"/g, '"').replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
  const campoTexto = (janela: string, campo: string) =>
    janela.match(new RegExp(`"${campo}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`))?.[1]?.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  const campoNumero = (janela: string, campo: string) => {
    const v = janela.match(new RegExp(`"${campo}"\\s*:\\s*([0-9]+(?:\\.[0-9]+)?)`))?.[1];
    return v === undefined ? undefined : Number(v);
  };
  const ofertas: PromobitOffer[] = [];
  for (const m of texto.matchAll(/"offerId"\s*:\s*(\d+)/g)) {
    const janela = texto.slice(Math.max(0, (m.index || 0) - 2500), (m.index || 0) + 2500);
    const titulo = campoTexto(janela, "offerTitle");
    if (!titulo) continue;
    ofertas.push({
      offerId: Number(m[1]),
      offerTitle: titulo,
      offerPrice: campoNumero(janela, "offerPrice"),
      offerOldPrice: campoNumero(janela, "offerOldPrice"),
      offerDiscontPercentage: campoNumero(janela, "offerDiscontPercentage"),
      offerCoupon: campoTexto(janela, "offerCoupon") || null,
      offerPhoto: campoTexto(janela, "offerPhoto"),
      offerSlug: campoTexto(janela, "offerSlug"),
      storeName: campoTexto(janela, "storeName"),
      storeDomain: campoTexto(janela, "storeDomain"),
      offerPublished: campoTexto(janela, "offerPublished"),
    });
    if (ofertas.length >= 200) break;
  }
  const cupons: PromobitCoupon[] = [];
  for (const m of texto.matchAll(/"couponCode"\s*:\s*"([^"]+)"/g)) {
    const janela = texto.slice(Math.max(0, (m.index || 0) - 1500), (m.index || 0) + 1500);
    cupons.push({
      couponCode: m[1],
      couponDiscount: campoTexto(janela, "couponDiscount"),
      couponTitle: campoTexto(janela, "couponTitle"),
      couponInstructions: campoTexto(janela, "couponInstructions"),
      storeName: campoTexto(janela, "storeName"),
      storeDomain: campoTexto(janela, "storeDomain"),
    });
    if (cupons.length >= 200) break;
  }
  return { ofertas, cupons };
}

// ---------- Conversor: qualquer link promobit.com.br -> destino final na loja ----------

/** O link e do Promobit (qualquer subdominio)? */
export function ehLinkPromobit(url: string): boolean {
  return /(^|\.)promobit\.com\.br$/i.test(hostDe(url));
}

/** ID da oferta num link /Redirect/to/<id>/ (o clique que sai do site). null = nao e esse formato. */
export function idRedirectPromobit(url: string): number | null {
  try {
    const m = new URL(url).pathname.match(/\/Redirect\/to\/(\d+)\/?/i);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** Slug da oferta num link /oferta/<slug>/ (a pagina da oferta). "" = nao e esse formato. */
export function slugOfertaPromobit(url: string): string {
  try {
    const m = new URL(url).pathname.match(/\/oferta\/([^/?#]+)\/?/i);
    return m ? decodeURIComponent(m[1]).toLowerCase() : "";
  } catch {
    return "";
  }
}

/** Destino ja resolvido nesta execucao: o mesmo link colado/coletado nao bate no Promobit de novo. */
const destinosResolvidos = new Map<string, string>();

/**
 * Pega o link final de redirecionamento de um link do Promobit e devolve ele pro sistema
 * por a tag do usuario. Aceita /Redirect/to/<id>/, /oferta/<slug>/ e qualquer outro
 * endereco promobit.com.br que redirecione ou traga a oferta embutida.
 * null = nao deu para chegar na loja (bloqueio, pagina sem oferta unica, link quebrado):
 * quem chama descarta/bloqueia, nunca posta o link do Promobit.
 */
export async function resolverLinkPromobit(url: string): Promise<string | null> {
  const limpa = (url || "").trim();
  if (!ehLinkPromobit(limpa)) return null;
  const guardado = destinosResolvidos.get(limpa);
  if (guardado) return guardado;
  const destino = await resolverSemCache(limpa);
  if (destino) {
    if (destinosResolvidos.size > 500) destinosResolvidos.clear();
    destinosResolvidos.set(limpa, destino);
  }
  return destino;
}

async function resolverSemCache(url: string): Promise<string | null> {
  // Formato do clique: direto no Redirect, com sessao e Referer (sem isso o Promobit barra)
  const id = idRedirectPromobit(url);
  if (id) {
    const destino = await destinoDaOfertaPromobit(id, "https://www.promobit.com.br/");
    return destino && destino !== PROMOBIT_BLOQUEADO ? destino : null;
  }
  // Pagina da oferta (ou outro endereco do site): abre com a sessao, le a oferta embutida
  // e resolve pelo ID dela, igual a coleta. Se a pagina redirecionar pra fora, esse e o destino.
  let atual = url;
  for (let pulo = 0; pulo <= 3; pulo++) {
    let res: Response;
    try {
      res = await fetchSeguro(atual, {
        signal: AbortSignal.timeout(10_000),
        redirect: "manual",
        headers: cabecalhosPromobit("https://www.promobit.com.br/"),
      });
    } catch {
      return null;
    }
    guardarCookiesPromobit(res);
    if (res.status === 403 || res.status === 429) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const local = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && local) {
      await res.body?.cancel().catch(() => {});
      let proximo = "";
      try {
        proximo = new URL(local, atual).toString();
      } catch {
        return null;
      }
      if (!ehLinkPromobit(proximo)) return proximo;
      const idProximo = idRedirectPromobit(proximo);
      if (idProximo) {
        const destino = await destinoDaOfertaPromobit(idProximo, atual);
        return destino && destino !== PROMOBIT_BLOQUEADO ? destino : null;
      }
      atual = proximo;
      continue;
    }
    if (!res.ok) return null;
    const html = await res.text().catch(() => "");
    if (!html) return null;
    const { ofertas } = ofertasDoHtmlPromobit(html);
    const slug = slugOfertaPromobit(atual);
    const daPagina = slug
      ? ofertas.filter((o) => (o.offerSlug || "").toLowerCase() === slug)
      : ofertas;
    const ids = [...new Set(daPagina.map((o) => o.offerId).filter((v): v is number => Boolean(v)))];
    // Pagina com varias ofertas e nenhuma casando o slug: nao chuta qual e a do link
    if (ids.length !== 1) return null;
    const destino = await destinoDaOfertaPromobit(ids[0], atual);
    return destino && destino !== PROMOBIT_BLOQUEADO ? destino : null;
  }
  return null;
}

// ---------- Verificador promoby.me: encurtador do Promobit dos grupos de WhatsApp ----------

/** O link e do encurtador promoby.me (com ou sem https://)? */
export function ehLinkPromoby(url: string): boolean {
  const limpa = (url || "").trim();
  const comEsquema = /^https?:\/\//i.test(limpa) ? limpa : `https://${limpa}`;
  return /(^|\.)promoby\.me$/i.test(hostDe(comEsquema));
}

/** Destino ja confirmado nesta execucao: o mesmo promoby.me nao e testado de novo. */
const destinosPromoby = new Map<string, string>();

/**
 * Verificador interno do promoby.me: testa o redirecionamento pulo a pulo (3xx lido na
 * mao, mesmo ritmo anti-bloqueio do Promobit) e confirma o link oficial de destino.
 * Se um pulo cair no promobit.com.br, entrega pro conversor dele (sessao/cookies/Referer).
 * O destino confirmado volta pro fluxo normal de conversao de tag (tag do usuario).
 * null = nao confirmou (403/429, pagina sem destino, link quebrado): quem chama segura
 * a oferta, nunca posta o promoby.me como esta (a comissao seria do Promobit).
 */
export async function resolverLinkPromoby(url: string): Promise<string | null> {
  const limpa = (url || "").trim();
  if (!ehLinkPromoby(limpa)) return null;
  const inicial = /^https?:\/\//i.test(limpa) ? limpa : `https://${limpa}`;
  const guardado = destinosPromoby.get(inicial);
  if (guardado) return guardado;
  const destino = await testarRedirecionamentoPromoby(inicial);
  if (destino && !ehLinkPromoby(destino)) {
    if (destinosPromoby.size > 500) destinosPromoby.clear();
    destinosPromoby.set(inicial, destino);
    return destino;
  }
  return null;
}

async function testarRedirecionamentoPromoby(inicial: string): Promise<string | null> {
  let atual = inicial;
  const vistos = new Set<string>();
  for (let pulo = 0; pulo <= 6; pulo++) {
    if (vistos.has(atual)) return null;
    vistos.add(atual);
    // Cada pulo entra na mesma fila do Promobit: um por vez, com pausa (rajada = bloqueio)
    const vez = filaLinksPromobit.then(async () => {
      try {
        const res = await fetchSeguro(atual, {
          signal: AbortSignal.timeout(10_000),
          redirect: "manual",
          headers: cabecalhosPromobit("https://www.promobit.com.br/"),
        });
        guardarCookiesPromobit(res);
        if (res.status === 403 || res.status === 429) {
          await res.body?.cancel().catch(() => {});
          return { tipo: "bloqueado" as const, destino: "" };
        }
        const local = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && local) {
          await res.body?.cancel().catch(() => {});
          try {
            return { tipo: "pulo" as const, destino: new URL(local, atual).toString() };
          } catch {
            return { tipo: "nada" as const, destino: "" };
          }
        }
        if (!res.ok) return { tipo: "nada" as const, destino: "" };
        // Pagina intermediaria (200): o destino vem embutido (refresh/script/clique aqui)
        const html = (await res.text().catch(() => ""))
          .replace(/\\u002F/gi, "/")
          .replace(/\\\//g, "/");
        const destino =
          html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=(https?:\/\/[^"']+)["']/i)?.[1] ||
          html.match(/window\.location(?:\.href)?\s*=\s*["'](https?:\/\/[^"']+)["']/)?.[1] ||
          html.match(/\bl\s*=\s*["'](https?:\/\/[^"']+)["']/)?.[1] ||
          html.match(/<a href="(https?:\/\/[^"]+)"[^>]*>\s*clique aqui/i)?.[1] ||
          "";
        return destino
          ? { tipo: "pulo" as const, destino: destino.replace(/&amp;/g, "&") }
          : { tipo: "nada" as const, destino: "" };
      } catch {
        return { tipo: "nada" as const, destino: "" };
      } finally {
        await new Promise((r) => setTimeout(r, PAUSA_ENTRE_LINKS_MS));
      }
    });
    filaLinksPromobit = vez.catch(() => null);
    const passo = await vez;
    if (passo.tipo !== "pulo" || !passo.destino) return null;
    const proximo = passo.destino;
    // Pulo pra api do Promobit (api.promobit.com.br/v4/redirect/<codigo>): continua
    // testando aqui, com os cookies da cadeia e o promoby como Referer do proximo pulo
    if (ehLinkPromobit(proximo) && hostDe(proximo).startsWith("api.")) {
      atual = proximo;
      continue;
    }
    // Caiu numa pagina/Redirect do Promobit: o conversor dele confirma o destino final
    if (ehLinkPromobit(proximo)) return resolverLinkPromobit(proximo);
    // Outro pulo do proprio encurtador: continua testando
    if (ehLinkPromoby(proximo)) {
      atual = proximo;
      continue;
    }
    // Saiu do agregador: esse e o link oficial de destino (loja ou encurtador da loja,
    // que o fluxo normal desencurta e converte pra tag do usuario)
    return proximo;
  }
  return null;
}
