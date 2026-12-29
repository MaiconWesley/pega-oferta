// Fonte CSV compartilhado (ex.: arquivo do Google Drive alimentado pela API de afiliados).
// Parser puro, sem dependencias: aspas, virgulas internas, CRLF e BOM.

export interface OfertaCsv {
  id: string;
  titulo: string;
  descricao: string;
  link: string;
  imagem: string;
  preco: number;
  categoria: string;
  criadoEm: string;
}

export function parseCsv(texto: string): Array<Record<string, string>> {
  const src = texto.replace(/^\uFEFF/, "");
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (aspas) {
      if (c === '"') {
        if (src[i + 1] === '"') { campo += '"'; i++; }
        else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((v) => v.trim() !== "")) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((v) => v.trim() !== "")) linhas.push(linha);
  if (linhas.length < 2) return [];
  const cab = linhas[0].map((h) => h.trim().toLowerCase());
  return linhas.slice(1).map((vals) => Object.fromEntries(cab.map((h, i) => [h, (vals[i] ?? "").trim()])));
}

/** Link de visualizacao do Drive/Sheets vira link de download CSV do mesmo arquivo. */
export function urlCsvCompartilhado(url: string): string {
  const u = (url || "").trim();
  const drive = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (drive) return `https://drive.usercontent.google.com/download?id=${drive[1]}&export=download`;
  const sheets = u.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/);
  if (sheets) {
    const gid = u.match(/[#?&]gid=(\d+)/)?.[1] || "0";
    return `https://docs.google.com/spreadsheets/d/${sheets[1]}/export?format=csv&gid=${gid}`;
  }
  return u;
}

export function ehUrlCsv(url: string | null | undefined): boolean {
  const u = (url || "").toLowerCase();
  return /\.csv(\?|#|$)/.test(u) || u.includes("drive.google.com/file/d/") || u.includes("docs.google.com/spreadsheets/d/") || u.includes("drive.usercontent.google.com/download");
}

export function precoCsv(valor: string): number {
  const s = (valor || "").replace(/[^\d.,-]/g, "");
  if (!s) return 0;
  // "139.99" (padrao do feed) e "1.234,56" (pt-BR) convivem
  const normal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function ofertasDoCsv(texto: string): OfertaCsv[] {
  return parseCsv(texto)
    .map((r) => {
      const data = r.data_adicionado || r.data || "";
      const hora = r.hora_adicionado || r.hora || "";
      const quando = data ? Date.parse(`${data}T${/^\d{2}:\d{2}/.test(hora) ? hora : "12:00"}:00-03:00`) : NaN;
      return {
        id: r.id || r.codigo || "",
        titulo: r.title || r.titulo || r.nome || r.produto || "",
        descricao: r.description || r.descricao || "",
        link: r.link || r.url || r.url_afiliado || "",
        imagem: r.image_link || r.imagem || r.image || r.additional_image_link || "",
        preco: precoCsv(r.price || r.preco || ""),
        categoria: r.categoria_principal || r.categoria || r.product_type || "",
        criadoEm: Number.isNaN(quando) ? new Date().toISOString() : new Date(quando).toISOString(),
      };
    })
    .filter((o) => o.titulo && /^https?:\/\//i.test(o.link));
}

/**
 * Modo do link de uma fonte CSV: padrao e verificar/converter igual as outras fontes
 * (expandir, loja oficial, tag do usuario). So preserva como veio quando a fonte foi
 * marcada csv_preservar_link (CSV alimentado pela propria API de afiliados do usuario).
 */
/** A fonte e um CSV (tipo csv ou link de arquivo CSV/Drive/Sheets cadastrado como RSS)? */
export function ehFonteCsv(fonte: { tipo?: string | null; url?: string | null } | null | undefined): boolean {
  return Boolean(fonte && (fonte.tipo === "csv" || ehUrlCsv(fonte.url)));
}

export function linkCsvPreservado(fonte: { csv_preservar_link?: number | null }): boolean {
  return fonte.csv_preservar_link === 1;
}
