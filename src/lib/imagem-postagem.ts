/**
 * Imagem pronta para postagem sem corte.
 *
 * Foto de produto vem em qualquer proporcao (larga, alta, panoramica). Mandada crua,
 * Facebook/Instagram/X cortam as bordas para caber no formato do feed e o produto
 * sai cortado. Aqui a foto inteira entra num quadro quadrado 1080x1080 (formato que
 * nenhuma rede corta), centralizada, com o espaco que sobra preenchido de branco —
 * nunca estica, nunca corta. Se a foto ja e quadrada, so normaliza para JPEG.
 */
import sharp from "sharp";
import { fetchSeguro } from "./rede-segura";

export const LADO_POSTAGEM = 1080;

/**
 * A URL parece foto de produto de verdade? Barra o que as lojas mandam no lugar da foto:
 * logo, placeholder, sprite, icone, avatar, pixel de rastreio e miniatura minuscula.
 * Nao prova que a foto abre — quem prova e baixarImagemPostagem.
 */
export function urlDeFotoPlausivel(url: string): boolean {
  const valor = (url || "").trim();
  if (!/^https:\/\//i.test(valor)) return false;
  let u: URL;
  try {
    u = new URL(valor);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  const caminho = decodeURIComponent(u.pathname).toLowerCase();
  if (/\.(svg|ico|gif)$/.test(caminho)) return false;
  if (
    /(placeholder|no[-_]?image|sem[-_]?foto|default[-_]?image|image[-_]?not[-_]?found|notfound|sprite|favicon|avatar|blank|pixel|tracking|spacer|logo)/.test(
      caminho
    )
  )
    return false;
  // Miniatura declarada no caminho (ex.: /50x50/, _100x100.): pequena demais para post
  const tamanho = caminho.match(/(\d{2,4})x(\d{2,4})/);
  if (tamanho && Math.max(Number(tamanho[1]), Number(tamanho[2])) < 200) return false;
  return true;
}

/** Ajusta os bytes de uma foto para o quadro de postagem. null se nao for imagem legivel. */
export async function ajustarImagemPostagem(bytes: Buffer): Promise<Buffer | null> {
  if (!bytes?.length || bytes.length > 15 * 1024 * 1024) return null;
  try {
    // Miniatura/icone disfarcado de foto: menor que 200px nao vira post
    const meta = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
    if (!meta.width || !meta.height || Math.max(meta.width, meta.height) < 200) return null;
    return await sharp(bytes, { limitInputPixels: 40_000_000 })
      .rotate() // respeita o EXIF: foto deitada nao sai deitada
      .resize(LADO_POSTAGEM, LADO_POSTAGEM, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Baixa a foto da oferta e devolve ja ajustada (sem corte). null se nao der para baixar/ler. */
export async function baixarImagemPostagem(url: string): Promise<Buffer | null> {
  if (!/^https:\/\//i.test(url || "")) return null;
  try {
    const res = await fetchSeguro(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: "image/*" } });
    if (!res.ok || !/^image\//i.test(res.headers.get("content-type") || "")) return null;
    return ajustarImagemPostagem(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}
