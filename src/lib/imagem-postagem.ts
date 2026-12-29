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

/** Ajusta os bytes de uma foto para o quadro de postagem. null se nao for imagem legivel. */
export async function ajustarImagemPostagem(bytes: Buffer): Promise<Buffer | null> {
  if (!bytes?.length || bytes.length > 15 * 1024 * 1024) return null;
  try {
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
