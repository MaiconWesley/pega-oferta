import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import { definirAlbumImgbb, imgbbConfigurado, listarAlbunsImgbb } from "@/lib/imgbb";

export const dynamic = "force-dynamic";

/** Albuns de fotos do ImgBB por categoria (foto que vem do grupo de WhatsApp). */
export async function GET() {
  return NextResponse.json({ configurado: imgbbConfigurado(), albuns: listarAlbunsImgbb() });
}

/**
 * Cola o id de um album criado no site do ImgBB (ibb.co/album/<id>) para a
 * categoria: as proximas fotos dela entram nesse album de verdade.
 */
export async function POST(req: Request) {
  const body = await lerCorpo<{ categoria?: string; album_id?: string }>(req, "categoria", "album_id");
  const categoria = (body.categoria || "").trim();
  // Aceita colar o link inteiro do album ou so o id.
  const albumId = (body.album_id || "").trim().replace(/^https?:\/\/ibb\.co\/album\//i, "").split(/[/?#]/)[0] || "";
  if (!categoria || !albumId) return NextResponse.json({ erro: "Informe categoria e album_id." }, { status: 400 });
  if (!definirAlbumImgbb(categoria, albumId))
    return NextResponse.json({ erro: "Categoria nao encontrada." }, { status: 404 });
  return NextResponse.json({ ok: true, albuns: listarAlbunsImgbb() });
}
