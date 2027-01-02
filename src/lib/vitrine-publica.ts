import { getDb } from "@/lib/db";

/**
 * Edicao da vitrine publica (site de achadinhos) a partir do painel.
 * O rascunho fica salvo neste painel (tabela configuracoes). A publicacao no
 * site publico usa o endpoint /api/vitrine-config dele, que exige o KV
 * VITRINE_KV ligado no Cloudflare Pages e o token VITRINE_ADMIN_TOKEN igual
 * nos dois lados: aqui como variavel de ambiente do painel, la como variavel
 * do Pages. Sem token, salva so o rascunho e avisa.
 */
export interface RedeVitrine {
  nome: string;
  icone: string;
  link: string;
  logo: string;
}

export interface ConfigVitrinePublica {
  versao: 1;
  estilo: "classico" | "grande" | "lista";
  cores: { primaria: string; destaque: string; fundo: string; texto: string; botao: string };
  banner: { mostrar: boolean; imagem: string; titulo: string; subtitulo: string; link: string; botaoTexto: string };
  redes: RedeVitrine[];
}

export const CONFIG_VITRINE_PADRAO: ConfigVitrinePublica = {
  versao: 1,
  estilo: "classico",
  cores: { primaria: "#5b1a6e", destaque: "#ff2e7e", fundo: "#fff7fb", texto: "#24142e", botao: "#ff2e7e" },
  banner: { mostrar: true, imagem: "", titulo: "", subtitulo: "", link: "", botaoTexto: "" },
  redes: [],
};

const CHAVE = "vitrine_publica_config";

export const urlVitrinePublica = () =>
  (process.env.VITRINE_PUBLICA_URL || "https://melinaebielachadinhos.mwms.com.br").replace(/\/+$/, "");

export const publicacaoLigada = () => Boolean(process.env.VITRINE_ADMIN_TOKEN?.trim());

/** Mesma limpeza que o site publico aplica ao receber a configuracao. */
export function limparConfigVitrine(c: unknown): ConfigVitrinePublica {
  const o = (c && typeof c === "object" && !Array.isArray(c) ? c : {}) as Record<string, unknown>;
  const cores = (o.cores && typeof o.cores === "object" ? o.cores : {}) as Record<string, unknown>;
  const banner = (o.banner && typeof o.banner === "object" ? o.banner : {}) as Record<string, unknown>;
  const cor = (v: unknown, r: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : r);
  const txt = (v: unknown, n: number) => String(v == null ? "" : v).slice(0, n);
  const url = (v: unknown, data = false) => {
    const s = txt(v, 400000).trim();
    if (!s) return "";
    if (data && /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s;
    try {
      const x = new URL(s);
      return ["http:", "https:"].includes(x.protocol) ? x.href : "";
    } catch {
      return "";
    }
  };
  return {
    versao: 1,
    estilo: o.estilo === "grande" || o.estilo === "lista" ? o.estilo : "classico",
    cores: {
      primaria: cor(cores.primaria, "#5b1a6e"),
      destaque: cor(cores.destaque, "#ff2e7e"),
      fundo: cor(cores.fundo, "#fff7fb"),
      texto: cor(cores.texto, "#24142e"),
      botao: cor(cores.botao, "#ff2e7e"),
    },
    banner: {
      mostrar: banner.mostrar !== false,
      imagem: url(banner.imagem, true),
      titulo: txt(banner.titulo, 120),
      subtitulo: txt(banner.subtitulo, 240),
      link: url(banner.link),
      botaoTexto: txt(banner.botaoTexto, 40),
    },
    redes: (Array.isArray(o.redes) ? o.redes.slice(0, 40) : [])
      .map((r) => {
        const rede = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
        return { nome: txt(rede.nome, 60), icone: txt(rede.icone, 30) || "generico", link: url(rede.link), logo: url(rede.logo, true) };
      })
      .filter((r) => r.nome),
  };
}

export function lerRascunhoVitrine(): ConfigVitrinePublica | null {
  try {
    const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
    return row?.valor ? limparConfigVitrine(JSON.parse(row.valor)) : null;
  } catch {
    return null;
  }
}

export function salvarRascunhoVitrine(config: ConfigVitrinePublica): void {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(config));
}

/** Configuracao que o site publico esta usando agora. */
export async function lerConfigPublicada(): Promise<{ fonte: string; config: ConfigVitrinePublica } | null> {
  try {
    const r = await fetch(`${urlVitrinePublica()}/api/vitrine-config`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const d = (await r.json()) as { fonte?: string; config?: unknown };
    return d.config ? { fonte: d.fonte || "padrao", config: limparConfigVitrine(d.config) } : null;
  } catch {
    return null;
  }
}

export type ResultadoPublicacao =
  | { publicada: true }
  | { publicada: false; motivo: "sem_token" | "kv_desligado" | "token_recusado" | "erro"; detalhe: string };

/** Publica no site publico. Sem token neste painel, nem tenta. */
export async function publicarVitrine(config: ConfigVitrinePublica): Promise<ResultadoPublicacao> {
  const token = process.env.VITRINE_ADMIN_TOKEN?.trim();
  if (!token) {
    return {
      publicada: false,
      motivo: "sem_token",
      detalhe:
        "Salvo neste painel. Para publicar no site, ligue o KV VITRINE_KV no Cloudflare Pages do site, crie a variavel VITRINE_ADMIN_TOKEN la e cole o mesmo valor na variavel VITRINE_ADMIN_TOKEN deste painel no Coolify.",
    };
  }
  try {
    const r = await fetch(`${urlVitrinePublica()}/api/vitrine-config`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-vitrine-token": token },
      body: JSON.stringify({ config }),
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) return { publicada: true };
    if (r.status === 501)
      return { publicada: false, motivo: "kv_desligado", detalhe: "Salvo neste painel. O site ainda nao tem o KV VITRINE_KV e o token ligados no Cloudflare Pages, entao nao publicou." };
    if (r.status === 401)
      return { publicada: false, motivo: "token_recusado", detalhe: "Salvo neste painel. O token VITRINE_ADMIN_TOKEN deste painel nao confere com o do site, entao nao publicou." };
    return { publicada: false, motivo: "erro", detalhe: `Salvo neste painel. O site respondeu ${r.status} ao publicar.` };
  } catch {
    return { publicada: false, motivo: "erro", detalhe: "Salvo neste painel. Nao consegui falar com o site para publicar agora." };
  }
}
