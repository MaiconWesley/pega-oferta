import { getDb } from "@/lib/db";

/**
 * Edicao da vitrine do proprio painel (ofertas.../vitrine).
 * A configuracao fica salva neste painel (tabela configuracoes) e e aplicada
 * direto na vitrine do Pega Oferta. Nao publica nada em site externo.
 */
export interface RedeVitrine {
  nome: string;
  icone: string;
  link: string;
  logo: string;
}

export interface ConfigVitrinePainel {
  versao: 1;
  estilo: "classico" | "grande" | "lista";
  cores: { primaria: string; destaque: string; fundo: string; texto: string; botao: string };
  banner: { mostrar: boolean; imagem: string; titulo: string; subtitulo: string; link: string; botaoTexto: string };
  redes: RedeVitrine[];
}

export const CONFIG_VITRINE_PADRAO: ConfigVitrinePainel = {
  versao: 1,
  estilo: "classico",
  cores: { primaria: "#5b1a6e", destaque: "#ff2e7e", fundo: "#fff7fb", texto: "#24142e", botao: "#ff2e7e" },
  banner: { mostrar: true, imagem: "", titulo: "", subtitulo: "", link: "", botaoTexto: "" },
  redes: [
    { nome: "Instagram", icone: "instagram", link: "", logo: "" },
    { nome: "Facebook", icone: "facebook", link: "", logo: "" },
    { nome: "WhatsApp", icone: "whatsapp", link: "", logo: "" },
    { nome: "TikTok", icone: "tiktok", link: "", logo: "" },
    { nome: "Pinterest", icone: "pinterest", link: "", logo: "" },
  ],
};

const CHAVE = "vitrine_painel_config";


/** Limpeza dos valores antes de salvar/aplicar. */
export function limparConfigVitrine(c: unknown): ConfigVitrinePainel {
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

export function lerConfigVitrinePainel(): ConfigVitrinePainel | null {
  try {
    const row = getDb().prepare("SELECT valor FROM configuracoes WHERE chave = ?").get(CHAVE) as { valor: string } | undefined;
    return row?.valor ? limparConfigVitrine(JSON.parse(row.valor)) : null;
  } catch {
    return null;
  }
}

export function salvarConfigVitrinePainel(config: ConfigVitrinePainel): void {
  getDb()
    .prepare("INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor")
    .run(CHAVE, JSON.stringify(config));
}

