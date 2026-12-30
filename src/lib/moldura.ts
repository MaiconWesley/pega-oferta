/**
 * Moldura nas fotos de postagem: dois perfis configuraveis no painel
 * (Redes > Contas > Molduras) — Padrao e Exclusiva.
 *
 * - Automatica: a foto gerada para postar (post 1080x1080 contain e a arte do
 *   Instagram, story/post) sai emoldurada. Produto exclusivo (app Android
 *   Lancar Oferta, extensao coletora oficial, prioridade inicio) usa a
 *   Exclusiva quando ligada; os demais usam a Padrao quando ligada. Exclusivo
 *   com a Exclusiva desligada cai na Padrao. Nenhuma ligada = comportamento
 *   de hoje, intacto.
 * - Manual por produto: na tela da oferta da para escolher nenhuma/padrao/
 *   exclusiva e o relampago daquele produto; a escolha manual vence a
 *   automatica e a foto emoldurada salva vira a foto de postagem dele.
 *
 * A moldura e desenhada ao redor da imagem ja gerada (sharp, o mesmo da foto
 * de postagem): o produto nunca e cortado nem esticado. A etiqueta
 * "OFERTA RELAMPAGO" e os raiozinhos sao desenhados por codigo; o texto usa a
 * IBM Plex Mono do projeto (fontfile), sem depender de fonte do sistema —
 * o container slim nao tem nenhuma.
 */
import fs from "node:fs";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { gravarChave, lerChave, pastaDados, type Oferta } from "./db";
import { getDbV4 } from "./db-v4";
import { baixarImagemPostagem } from "./imagem-postagem";

export type PosicaoLogoMoldura =
  | "topo-esquerda"
  | "topo-centro"
  | "topo-direita"
  | "base-esquerda"
  | "base-centro"
  | "base-direita";

export interface PerfilMoldura {
  ligada: boolean;
  /** Cor da moldura (#rrggbb). */
  cor: string;
  /** Espessura em px relativos a uma imagem de 1080 de largura. */
  espessura: number;
  logo_ligado: boolean;
  /** Logo em data URI (PNG, JPEG, WebP ou SVG), guardado nos dados do painel. */
  logo: string;
  logo_posicao: PosicaoLogoMoldura;
  /** Etiqueta "OFERTA RELAMPAGO" com raiozinhos ao redor da moldura. */
  relampago: boolean;
}

export interface ConfigMolduras {
  padrao: PerfilMoldura;
  exclusiva: PerfilMoldura;
}

export const MOLDURAS_PADRAO: ConfigMolduras = {
  padrao: {
    ligada: false,
    cor: "#b45309",
    espessura: 36,
    logo_ligado: false,
    logo: "",
    logo_posicao: "base-direita",
    relampago: false,
  },
  exclusiva: {
    ligada: false,
    cor: "#7c3aed",
    espessura: 48,
    logo_ligado: false,
    logo: "",
    logo_posicao: "base-direita",
    relampago: true,
  },
};

const CHAVE = "molduras_config";
const LOGO_MAX_BYTES = 512 * 1024;
const RE_LOGO = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const POSICOES: PosicaoLogoMoldura[] = [
  "topo-esquerda",
  "topo-centro",
  "topo-direita",
  "base-esquerda",
  "base-centro",
  "base-direita",
];

export function validarPerfilMoldura(bruto: unknown, base: PerfilMoldura): { perfil: PerfilMoldura } | { erro: string } {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Partial<Record<keyof PerfilMoldura, unknown>>;
  const cor = typeof b.cor === "string" ? b.cor.trim() : base.cor;
  if (!/^#[0-9a-f]{6}$/i.test(cor)) return { erro: "Cor da moldura inválida. Use o formato #rrggbb." };
  const logo = typeof b.logo === "string" ? b.logo.trim() : base.logo;
  if (logo && !RE_LOGO.test(logo)) return { erro: "Logo inválido. Envie PNG, JPG, WebP ou SVG." };
  if (logo && Buffer.byteLength(logo.split(",")[1] || "", "base64") > LOGO_MAX_BYTES) {
    return { erro: "Logo grande demais (máximo 512 KB)." };
  }
  const espessura = Math.round(Number(b.espessura));
  return {
    perfil: {
      ligada: b.ligada === true,
      cor: cor.toLowerCase(),
      espessura: Number.isFinite(espessura) ? Math.min(120, Math.max(8, espessura)) : base.espessura,
      logo_ligado: b.logo_ligado === true,
      logo,
      logo_posicao: POSICOES.includes(b.logo_posicao as PosicaoLogoMoldura)
        ? (b.logo_posicao as PosicaoLogoMoldura)
        : base.logo_posicao,
      relampago: b.relampago === true,
    },
  };
}

export function validarMolduras(bruto: unknown): { molduras: ConfigMolduras } | { erro: string } {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as { padrao?: unknown; exclusiva?: unknown };
  const padrao = validarPerfilMoldura(b.padrao, MOLDURAS_PADRAO.padrao);
  if ("erro" in padrao) return padrao;
  const exclusiva = validarPerfilMoldura(b.exclusiva, MOLDURAS_PADRAO.exclusiva);
  if ("erro" in exclusiva) return exclusiva;
  return { molduras: { padrao: padrao.perfil, exclusiva: exclusiva.perfil } };
}

export function lerMolduras(): ConfigMolduras {
  getDbV4(); // garante as colunas da moldura manual nos bancos ja instalados
  const bruto = lerChave(CHAVE);
  if (!bruto) return structuredClone(MOLDURAS_PADRAO);
  try {
    const r = validarMolduras(JSON.parse(bruto));
    return "molduras" in r ? r.molduras : structuredClone(MOLDURAS_PADRAO);
  } catch {
    return structuredClone(MOLDURAS_PADRAO);
  }
}

export function salvarMolduras(molduras: ConfigMolduras) {
  gravarChave(CHAVE, JSON.stringify(molduras));
}

/**
 * Produto exclusivo: enviado pelo app Android Lancar Oferta ou pela extensao
 * coletora oficial. Os dois entram com prioridade "inicio" (prioridade = 1);
 * a origem_label guarda quem mandou ("App Android", "Extensao oficial"...).
 */
export function ehProdutoExclusivo(oferta: Pick<Oferta, "origem_label" | "prioridade">): boolean {
  if (oferta.prioridade) return true;
  const origem = (oferta.origem_label || "").toLowerCase();
  return /app android|lan[çc]ar oferta|extens[ãa]o/.test(origem);
}

export type EscolhaMoldura = "" | "nenhuma" | "padrao" | "exclusiva";

export interface MolduraResolvida {
  perfil: PerfilMoldura;
  /** Qual perfil valeu (para a tela explicar). */
  qual: "padrao" | "exclusiva";
  relampago: boolean;
  /** Veio da escolha manual do produto (vence a automatica). */
  manual: boolean;
}

type OfertaMoldura = Pick<Oferta, "origem_label" | "prioridade"> & {
  moldura_manual?: string;
  /** -1 segue o perfil, 0 desligado, 1 ligado (escolha manual do produto). */
  moldura_relampago?: number;
};

/**
 * Qual moldura vale para a oferta. null = sem moldura (comportamento atual).
 * Manual vence: "nenhuma" nunca emoldura; "padrao"/"exclusiva" emoldura com
 * aquele perfil mesmo se ele estiver desligado no automatico.
 */
export function resolverMoldura(oferta: OfertaMoldura, config: ConfigMolduras = lerMolduras()): MolduraResolvida | null {
  const manual = (oferta.moldura_manual || "") as EscolhaMoldura;
  const relampagoDe = (perfil: PerfilMoldura) =>
    oferta.moldura_relampago === 1 ? true : oferta.moldura_relampago === 0 ? false : perfil.relampago;
  if (manual === "nenhuma") return null;
  if (manual === "padrao" || manual === "exclusiva") {
    const perfil = config[manual];
    return { perfil, qual: manual, relampago: relampagoDe(perfil), manual: true };
  }
  if (ehProdutoExclusivo(oferta) && config.exclusiva.ligada) {
    return { perfil: config.exclusiva, qual: "exclusiva", relampago: relampagoDe(config.exclusiva), manual: false };
  }
  if (config.padrao.ligada) {
    return { perfil: config.padrao, qual: "padrao", relampago: relampagoDe(config.padrao), manual: false };
  }
  return null;
}

/** Raio desenhado por codigo, centrado em (cx, cy), com a altura dada. */
function raioSvg(cx: number, cy: number, altura: number, giro: number, cor: string, contorno: string): string {
  const l = altura * 0.52;
  const pontos: Array<[number, number]> = [
    [0.18, -0.5],
    [-0.32, 0.08],
    [-0.02, 0.08],
    [-0.18, 0.5],
    [0.32, -0.1],
    [0.02, -0.1],
  ];
  const d = pontos.map(([x, y]) => `${(x * l * 2).toFixed(1)},${(y * altura).toFixed(1)}`).join(" ");
  return `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${giro})"><polygon points="${d}" fill="${cor}" stroke="${contorno}" stroke-width="${Math.max(1.5, altura * 0.05).toFixed(1)}" stroke-linejoin="round"/></g>`;
}

/** Texto da etiqueta com a fonte do projeto; devolve PNG transparente ja no tamanho. */
async function textoEtiqueta(alturaAlvo: number): Promise<Buffer> {
  const fonte = path.join(
    process.cwd(),
    "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff"
  );
  const bruto = await sharp({
    text: {
      text: "OFERTA RELÂMPAGO",
      font: "IBM Plex Mono",
      fontfile: fs.existsSync(fonte) ? fonte : undefined,
      rgba: true,
      dpi: 300,
    },
  })
    .png()
    .toBuffer();
  const meta = await sharp(bruto).metadata();
  const altura = meta.height || alturaAlvo;
  if (Math.abs(altura - alturaAlvo) <= 2) return bruto;
  return sharp(bruto).resize({ height: Math.round(alturaAlvo) }).png().toBuffer();
}

/**
 * Desenha a moldura ao redor da imagem (qualquer tamanho; a espessura escala
 * com a largura, pensada para 1080). Devolve JPEG. Logo sem distorcer
 * (contain), etiqueta legivel e raiozinhos ao redor quando relampago.
 */
export async function aplicarMoldura(bytes: Buffer, perfil: PerfilMoldura, relampago: boolean): Promise<Buffer> {
  const meta = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
  const w = meta.width || 1080;
  const h = meta.height || 1080;
  const escala = w / 1080;
  const e = Math.max(4, Math.min(Math.round(perfil.espessura * escala), Math.floor(Math.min(w, h) / 4)));

  const partes: string[] = [
    `<rect x="0" y="0" width="${w}" height="${e}" fill="${perfil.cor}"/>`,
    `<rect x="0" y="${h - e}" width="${w}" height="${e}" fill="${perfil.cor}"/>`,
    `<rect x="0" y="0" width="${e}" height="${h}" fill="${perfil.cor}"/>`,
    `<rect x="${w - e}" y="0" width="${e}" height="${h}" fill="${perfil.cor}"/>`,
    // Fio claro na borda interna: separa a moldura da foto sem roubar produto
    `<rect x="${e}" y="${e}" width="${w - 2 * e}" height="${h - 2 * e}" fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="${Math.max(2, 3 * escala)}"/>`,
  ];

  if (relampago) {
    const alturaRaio = Math.min(64 * escala, Math.max(e * 1.15, 30 * escala));
    const passo = 150 * escala;
    let i = 0;
    const porRaio = (cx: number, cy: number) => {
      partes.push(raioSvg(cx, cy, alturaRaio, i++ % 2 ? 16 : -16, "#ffd400", "#141210"));
    };
    for (let x = passo; x < w - passo / 2; x += passo) {
      if (Math.abs(x - w / 2) > 300 * escala) porRaio(x, e / 2); // o meio do topo e da etiqueta
      porRaio(x, h - e / 2);
    }
    for (let y = passo; y < h - passo / 2; y += passo) {
      porRaio(e / 2, y);
      porRaio(w - e / 2, y);
    }
  }

  const camadas: OverlayOptions[] = [
    { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${partes.join("")}</svg>`), left: 0, top: 0 },
  ];

  // Logo sobre a moldura, num selinho branco para ler sobre qualquer cor/foto
  if (perfil.logo_ligado && perfil.logo) {
    try {
      const logoBytes = Buffer.from(perfil.logo.slice(perfil.logo.indexOf(",") + 1), "base64");
      const alturaLogo = Math.round(Math.min(150 * escala, Math.max(44 * escala, e * 1.5)));
      const logo = await sharp(logoBytes, { density: 300, limitInputPixels: 40_000_000 })
        .resize({ width: Math.round(420 * escala), height: alturaLogo, fit: "inside", withoutEnlargement: false })
        .png()
        .toBuffer();
      const lm = await sharp(logo).metadata();
      const pad = Math.round(12 * escala);
      const seloW = (lm.width || alturaLogo) + pad * 2;
      const seloH = (lm.height || alturaLogo) + pad * 2;
      const margem = Math.round(14 * escala);
      const [vertical, horizontal] = perfil.logo_posicao.split("-");
      let x = horizontal === "esquerda" ? margem : horizontal === "direita" ? w - margem - seloW : Math.round((w - seloW) / 2);
      let y = vertical === "topo" ? margem : h - margem - seloH;
      // Etiqueta relampago mora no topo-centro: o logo desce para nao brigar
      if (relampago && vertical === "topo" && horizontal === "centro") y += Math.round(92 * escala);
      x = Math.max(0, Math.min(x, w - seloW));
      y = Math.max(0, Math.min(y, h - seloH));
      const selo = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${seloW}" height="${seloH}"><rect x="1" y="1" width="${seloW - 2}" height="${seloH - 2}" rx="${Math.round(18 * escala)}" fill="#ffffff" fill-opacity="0.94" stroke="#141210" stroke-opacity="0.18"/></svg>`
      );
      camadas.push({ input: selo, left: x, top: y });
      camadas.push({ input: logo, left: x + pad, top: y + pad });
    } catch {
      /* logo que nao abre nao derruba a postagem: sai sem logo */
    }
  }

  // Etiqueta OFERTA RELAMPAGO no topo, sobre a moldura
  if (relampago) {
    const alturaTexto = Math.round(44 * escala);
    const texto = await textoEtiqueta(alturaTexto);
    const tm = await sharp(texto).metadata();
    const textoW = tm.width || Math.round(480 * escala);
    const raioEtiqueta = Math.round(52 * escala);
    const padX = Math.round(26 * escala);
    const pillW = textoW + raioEtiqueta * 2 + padX * 2;
    const pillH = Math.round(80 * escala);
    const pillX = Math.round((w - pillW) / 2);
    const pillY = Math.max(Math.round(8 * escala), Math.round(e / 2 - pillH / 2));
    const pill = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${pillW}" height="${pillH}">` +
        `<rect x="2" y="2" width="${pillW - 4}" height="${pillH - 4}" rx="${pillH / 2}" fill="#ffd400" stroke="#141210" stroke-width="${Math.max(2, 4 * escala)}"/>` +
        raioSvg(padX + raioEtiqueta / 2, pillH / 2, raioEtiqueta, 0, "#141210", "#141210") +
        raioSvg(pillW - padX - raioEtiqueta / 2, pillH / 2, raioEtiqueta, 0, "#141210", "#141210") +
        `</svg>`
    );
    camadas.push({ input: pill, left: pillX, top: pillY });
    // Deslocamento de 1px = negrito falso, para a etiqueta ler de longe
    const textoX = pillX + padX + raioEtiqueta;
    const textoY = pillY + Math.round((pillH - alturaTexto) / 2);
    camadas.push({ input: texto, left: textoX, top: textoY });
    camadas.push({ input: texto, left: textoX + Math.max(1, Math.round(escala)), top: textoY });
  }

  // A imagem encolhe para dentro da moldura (contain): produto inteiro,
  // sem a faixa da moldura cobrir a borda da foto.
  const interna = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .resize(w - 2 * e, h - 2 * e, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toBuffer();
  return sharp({ create: { width: w, height: h, channels: 4, background: "#ffffff" } })
    .composite([{ input: interna, left: e, top: e }, ...camadas])
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}

/** Pasta das fotos emolduradas salvas manualmente, dentro dos dados do painel. */
export function pastaMolduras(): string {
  return path.join(pastaDados(), "molduras");
}

export function caminhoFotoSalva(ofertaId: string): string {
  return path.join(pastaMolduras(), `${ofertaId.replace(/[^A-Za-z0-9_-]/g, "")}.jpg`);
}

/**
 * Foto de postagem da oferta (1080x1080 contain), ja emoldurada quando a
 * moldura vale. Foto salva manualmente vence; sem foto valida, null e quem
 * chama bloqueia o envio (regra dura: sem foto nao posta).
 */
export async function fotoPostagemDaOferta(
  oferta: OfertaMoldura & Pick<Oferta, "id" | "imagem_url"> & { moldura_foto?: string }
): Promise<Buffer | null> {
  const resolvida = resolverMoldura(oferta);
  if (resolvida?.manual && oferta.moldura_foto) {
    try {
      const salva = fs.readFileSync(caminhoFotoSalva(oferta.id));
      const meta = await sharp(salva).metadata();
      if (meta.width && meta.height) return salva;
    } catch {
      /* arquivo sumiu: gera de novo abaixo */
    }
  }
  const bytes = await baixarImagemPostagem(oferta.imagem_url);
  if (!bytes) return null;
  if (!resolvida) return bytes;
  return aplicarMoldura(bytes, resolvida.perfil, resolvida.relampago);
}

/** Foto de exemplo para a previa quando a fila nao tem foto real: produto desenhado. */
export async function fotoExemploMoldura(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080">
    <defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f7f5f0"/><stop offset="1" stop-color="#e7e2da"/>
    </linearGradient></defs>
    <rect width="1080" height="1080" fill="url(#f)"/>
    <ellipse cx="540" cy="860" rx="300" ry="46" fill="#141210" opacity="0.12"/>
    <rect x="330" y="300" width="420" height="520" rx="36" fill="#ffffff" stroke="#d9d4cc" stroke-width="6"/>
    <rect x="330" y="300" width="420" height="150" rx="36" fill="#d9d4cc"/>
    <circle cx="540" cy="620" r="105" fill="#e7e2da"/>
    <rect x="420" y="760" width="240" height="34" rx="17" fill="#d9d4cc"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}
