import { lerCorpo } from "@/lib/corpo";
import { getDb, type Oferta } from "@/lib/db";
import { gerarArte, lerModeloArte, validarModelo } from "@/lib/arte-story";
import { lerMolduras, resolverMoldura } from "@/lib/moldura";

export const dynamic = "force-dynamic";

const EXEMPLO = {
  titulo: "Fone de Ouvido Bluetooth com Cancelamento de Ruído",
  loja: "amazon",
  preco: 99.9,
  preco_antigo: 199.9,
  desconto_pct: 50,
  cupom: "",
  imagem_url: "",
};

/** Previa da arte do story com o modelo da tela (salvo ou nao), numa oferta real da fila. */
export async function POST(req: Request) {
  const body = await lerCorpo<{ modelo?: unknown; oferta_id?: string; formato?: string }>(req, "oferta_id");
  const r = body.modelo === undefined ? { modelo: lerModeloArte() } : validarModelo(body.modelo);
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
    const moldura = oferta
      ? resolverMoldura(oferta)
      : lerMolduras().padrao.ligada
        ? { perfil: lerMolduras().padrao, qual: "padrao" as const, relampago: lerMolduras().padrao.relampago, manual: false }
        : null;
    const jpeg = await gerarArte(oferta || EXEMPLO, r.modelo, body.formato === "post" ? "post" : "story", false, moldura);
    return new Response(new Uint8Array(jpeg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  } catch (e) {
    return Response.json({ erro: e instanceof Error ? e.message : "Falha ao gerar a arte." }, { status: 500 });
  }
}
