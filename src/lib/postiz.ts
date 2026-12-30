/**
 * Postiz self-hosted (open source) como provedor alternativo de redes, ao lado do Buffer.
 * API publica REST do Postiz: GET /integrations lista os canais conectados nele;
 * POST /upload sobe a imagem; POST /posts com type "now" publica na hora.
 * Cada canal ligado vira um destino da esteira: "postiz:<id da integracao>", no canal "redes".
 * Endpoint e chave ficam na configuracao local (chave cifrada no banco, ver cofre.ts).
 */
import { gravarChave, lerChave, type Oferta } from "./db";
import { REDES_BUFFER } from "./buffer";
import { gerarArte, lerModeloArte, type FormatoArte } from "./arte-story";
import { fotoPostagemDaOferta, resolverMoldura } from "./moldura";
import { textoParaRede } from "./texto-redes";
import { cifrarSegredoSeguro, decifrarSegredo } from "./cofre";
import { EnderecoBloqueado, fetchConexao } from "./rede-segura";
import { mascararSegredo } from "./segredo-interno";

const CHAVE_ENDPOINT = "postiz_endpoint";
const CHAVE_API = "postiz_chave";
export const ENDPOINT_POSTIZ_PADRAO = process.env.POSTIZ_ENDPOINT || "https://postiz.mwms.com.br/api/public/v1";

/** identificador da integracao no Postiz -> rede que o pega conhece (texto/limites vivem ai) */
const REDE_DO_IDENTIFICADOR: Record<string, string> = {
  x: "twitter",
  instagram: "instagram",
  "instagram-standalone": "instagram",
  threads: "threads",
  bluesky: "bluesky",
  mastodon: "mastodon",
  facebook: "facebook",
  linkedin: "linkedin",
  "linkedin-page": "linkedin",
};

/** rede do pega -> __type das settings do Postiz */
const TIPO_POSTIZ: Record<string, string> = {
  twitter: "x",
  instagram: "instagram",
  threads: "threads",
  bluesky: "bluesky",
  mastodon: "mastodon",
  facebook: "facebook",
  linkedin: "linkedin",
};

export interface CanalPostiz {
  id: string;
  nome: string;
  /** rede canonica do pega (twitter, instagram...), guardada na instancia do destino */
  rede: string;
  /** identificador original do Postiz (x, instagram-standalone...) */
  identificador: string;
  avatar: string;
  suportado: boolean;
  bloqueado: boolean;
}

export function configPostiz(): { endpoint: string; chave: string } {
  return {
    endpoint: (lerChave(CHAVE_ENDPOINT) || process.env.POSTIZ_ENDPOINT || ENDPOINT_POSTIZ_PADRAO).replace(/\/+$/, ""),
    chave: decifrarSegredo(lerChave(CHAVE_API) || "") || process.env.POSTIZ_API_KEY || "",
  };
}

export function statusPostiz() {
  const c = configPostiz();
  return {
    configurado: Boolean(c.endpoint && c.chave),
    endpoint: c.endpoint,
    chave: mascararSegredo(c.chave),
  };
}

function endpointValido(bruto: string): string {
  const limpo = (bruto || "").trim().replace(/\/+$/, "");
  let u: URL;
  try {
    u = new URL(limpo);
  } catch {
    throw new Error("Endereco do Postiz invalido. Ex.: http://127.0.0.1:4007/api/public/v1");
  }
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
    throw new Error("Postiz remoto precisa de https; http so vale na propria maquina (127.0.0.1).");
  if (u.username || u.password) throw new Error("Endereco do Postiz nao pode embutir usuario/senha.");
  return limpo;
}

async function apiPostiz<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  const cfg = configPostiz();
  if (!cfg.endpoint || !cfg.chave) throw new Error("Postiz nao configurado. Ligue em Redes → Contas.");
  let res: Response;
  try {
    res = await fetchConexao(`${cfg.endpoint}${caminho}`, {
      ...init,
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: cfg.chave, ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}), ...(init.headers || {}) },
    });
  } catch (e) {
    if (e instanceof EnderecoBloqueado)
      throw new Error("Endereco local do Postiz bloqueado: coloque PEGA_PERMITIR_ENDPOINT_LOCAL=1 no .env e reinicie o painel (padrao de seguranca).");
    throw e;
  }
  const corpo = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!res.ok) throw new Error(String(corpo?.message || corpo?.error || `Postiz respondeu HTTP ${res.status}.`).slice(0, 200));
  return corpo as T;
}

/** Salva endpoint (e a chave, se vier) ja testando listar as integracoes. */
export async function salvarConfigPostiz(endpointBruto: string, chave?: string) {
  const endpoint = endpointValido(endpointBruto || ENDPOINT_POSTIZ_PADRAO);
  const nova = (chave || "").trim();
  gravarChave(CHAVE_ENDPOINT, endpoint);
  if (nova) gravarChave(CHAVE_API, cifrarSegredoSeguro(nova));
  cacheCanais = null;
  await apiPostiz("/integrations"); // se a chave/endpoint nao servir, o erro volta para a tela e nada fica pela metade na pratica
}

let cacheCanais: { em: number; canais: CanalPostiz[] } | null = null;

interface IntegracaoApi {
  id: string;
  name?: string;
  identifier?: string;
  picture?: string;
  disabled?: boolean;
  refreshNeeded?: boolean;
}

export async function listarCanaisPostiz(forcar = false): Promise<CanalPostiz[]> {
  if (!forcar && cacheCanais && Date.now() - cacheCanais.em < 5 * 60_000) return cacheCanais.canais;
  const lista = await apiPostiz<IntegracaoApi[]>("/integrations");
  const canais: CanalPostiz[] = (Array.isArray(lista) ? lista : [])
    .filter((i) => i && i.id)
    .map((i) => {
      const identificador = i.identifier || "";
      const rede = REDE_DO_IDENTIFICADOR[identificador] || identificador;
      return {
        id: i.id,
        nome: i.name || identificador || "Canal",
        rede,
        identificador,
        avatar: /^https:\/\//i.test(i.picture || "") ? i.picture! : "",
        suportado: rede in REDES_BUFFER,
        bloqueado: Boolean(i.disabled || i.refreshNeeded),
      };
    });
  cacheCanais = { em: Date.now(), canais };
  return canais;
}

export function nomeDestinoPostiz(c: Pick<CanalPostiz, "nome" | "rede">): string {
  return `${REDES_BUFFER[c.rede] || c.rede} · ${c.nome}`;
}

async function subirImagemPostiz(bytes: Buffer): Promise<{ id: string; path: string }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "oferta.jpg");
  const r = await apiPostiz<{ id: string; path: string }>("/upload", { method: "POST", body: form });
  if (!r?.id || !r.path) throw new Error("O Postiz nao devolveu a imagem enviada.");
  return r;
}

// Foto crua a rede corta para caber no feed; ajustada (quadrada, inteira, emoldurada) nao corta.

/** Publica a oferta agora no canal do Postiz. A rede vem da esteira (salva quando o canal foi ligado). */
export async function publicarOfertaNoPostiz(
  canalId: string,
  rede: string,
  oferta: Oferta,
  mensagem: string
): Promise<{ ok: boolean; detalhe: string }> {
  try {
    if (!(rede in REDES_BUFFER)) return { ok: false, detalhe: `O pega ainda não publica em ${rede} pelo Postiz.` };
    const cfg = configPostiz();
    if (!cfg.chave) return { ok: false, detalhe: "Postiz nao configurado. Ligue em Redes." };

    // Instagram: formato escolhido na Arte (story, post comum ou os dois).
    const modelo = rede === "instagram" ? lerModeloArte() : null;
    const formatos: Array<FormatoArte | null> =
      rede !== "instagram" ? [null] : modelo!.formato === "ambos" ? ["story", "post"] : [modelo!.formato];
    const feitos: string[] = [];
    for (const formato of formatos) {
      const texto =
        formato === "story" ? oferta.titulo.slice(0, 200) : textoParaRede(rede, oferta, mensagem);
      // Sem imagem nao publica: foto que nao baixa/gera arte segura o post inteiro
      const bytes = formato ? await gerarArte(oferta, modelo!, formato, true, resolverMoldura(oferta)) : await fotoPostagemDaOferta(oferta);
      if (!bytes) return { ok: false, detalhe: "Sem foto do produto para o post do Postiz. Não publicou sem imagem." };
      const imagem = [await subirImagemPostiz(bytes)];
      const settings: Record<string, unknown> = { __type: TIPO_POSTIZ[rede] || rede };
      if (formato) settings.post_type = formato;
      await apiPostiz("/posts", {
        method: "POST",
        body: JSON.stringify({
          type: "now",
          date: new Date().toISOString(),
          shortLink: false,
          tags: [],
          posts: [{ integration: { id: canalId }, value: [{ content: texto, image: imagem }], settings }],
        }),
      });
      feitos.push(formato === "story" ? "story" : formato === "post" ? "post" : REDES_BUFFER[rede]);
    }
    return { ok: true, detalhe: `Publicado pelo Postiz (${feitos.join(" + ")}).` };
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") return { ok: false, detalhe: "O Postiz demorou e nao confirmou o post." };
    return { ok: false, detalhe: e instanceof Error ? e.message : "Falha ao falar com o Postiz." };
  }
}
