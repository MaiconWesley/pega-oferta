import { lerCorpo } from "@/lib/corpo";
import { getDb, type Oferta } from "@/lib/db";
import { ajustarImagemPostagem, baixarImagemPostagem } from "@/lib/imagem-postagem";
import {
  MOLDURAS_PADRAO,
  aplicarMoldura,
  fotoExemploMoldura,
  validarPerfilMoldura,
} from "@/lib/moldura";

export const dynamic = "force-dynamic";

/**
 * Previa ao vivo de um perfil de moldura (salvo ou nao) sobre a foto real de
 * uma oferta da fila; sem foto real, usa o produto desenhado de exemplo.
 * A previa mostra a moldura mesmo desligada — e assim que se configura.
 */
export async function POST(req: Request) {
  const body = await lerCorpo<{ perfil?: unknown; qual?: string; oferta_id?: string }>(req, "qual", "oferta_id");
  const base = body.qual === "exclusiva" ? MOLDURAS_PADRAO.exclusiva : MOLDURAS_PADRAO.padrao;
  const r = validarPerfilMoldura(body.perfil, base);
  if ("erro" in r) return Response.json({ erro: r.erro }, { status: 400 });

  const db = getDb();
  const oferta = (
    body.oferta_id
      ? db.prepare("SELECT * FROM ofertas WHERE id = ?").get(body.oferta_id)
      : db
          .prepare(
            "SELECT * FROM ofertas WHERE length(imagem_url) > 0 AND preco > 0 AND status != 'descartada' ORDER BY criado_em DESC LIMIT 1"
          )
          .get()
  ) as Oferta | undefined;

  try {
    const foto = (oferta && (await baixarImagemPostagem(oferta.imagem_url).catch(() => null))) || (await fotoExemploMoldura());
    const quadrada = (await ajustarImagemPostagem(foto)) || foto;
    const jpeg = await aplicarMoldura(quadrada, r.perfil, r.perfil.relampago);
    return new Response(new Uint8Array(jpeg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  } catch (e) {
    return Response.json({ erro: e instanceof Error ? e.message : "Falha ao gerar a prévia da moldura." }, { status: 500 });
  }
}
