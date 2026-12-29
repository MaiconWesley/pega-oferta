import { erroLinkModeloBoticario, erroLinkModeloNatura, erroTagMercadoLivre, NOMES_PORTAIS_BOTICARIO, normalizarLinkModeloBoticario, normalizarLinkModeloNatura, normalizarTagMercadoLivre, PORTAIS_BOTICARIO, CAMPO_PORTAL_BOTICARIO } from "@/lib/afiliado";
import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import { getDb, type Marca } from "@/lib/db";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getDb();
  const body = await lerCorpo<Partial<Marca>>(req, "nome", "nichos", "palavras_bloqueadas", "amazon_tag", "shopee_id", "mercadolivre_tag", "aliexpress_id", "awin_id", "boticario_oboticario", "boticario_eudora", "boticario_qdb", "boticario_belezanaweb", "boticario_vult", "boticario_oui", "boticario_truss", "natura_avon_loja", "template_mensagem");

  const atual = db.prepare("SELECT * FROM marcas WHERE id = ?").get(id) as Marca | undefined;
  if (!atual) {
    return NextResponse.json({ erro: "Marca nao encontrada." }, { status: 404 });
  }
  const erroMl = erroTagMercadoLivre(body.mercadolivre_tag);
  if (body.mercadolivre_tag !== undefined && erroMl) {
    return NextResponse.json({ erro: erroMl }, { status: 400 });
  }
  for (const portal of PORTAIS_BOTICARIO) {
    const campo = CAMPO_PORTAL_BOTICARIO[portal] as keyof Marca;
    if (body[campo] === undefined) continue;
    const erro = erroLinkModeloBoticario(body[campo] as string | undefined, NOMES_PORTAIS_BOTICARIO[portal]);
    if (erro) return NextResponse.json({ erro }, { status: 400 });
  }
  if (body.natura_avon_loja !== undefined) {
    const erroNatura = erroLinkModeloNatura(body.natura_avon_loja);
    if (erroNatura) return NextResponse.json({ erro: erroNatura }, { status: 400 });
  }
  const bot = (campo: keyof Marca, atualValor?: string) =>
    body[campo] !== undefined ? normalizarLinkModeloBoticario(body[campo] as string) : atualValor || "";

  db.prepare(`
    UPDATE marcas SET
      nome = ?,
      nichos = ?,
      palavras_bloqueadas = ?,
      preco_min = ?,
      preco_max = ?,
      amazon_tag = ?,
      shopee_id = ?,
      mercadolivre_tag = ?,
      aliexpress_id = ?,
      awin_id = ?,
      boticario_oboticario = ?,
      boticario_eudora = ?,
      boticario_qdb = ?,
      boticario_belezanaweb = ?,
      boticario_vult = ?,
      boticario_oui = ?,
      boticario_truss = ?,
      natura_avon_loja = ?,
      template_mensagem = ?
    WHERE id = ?
  `).run(
    body.nome ?? atual.nome,
    body.nichos ?? atual.nichos,
    body.palavras_bloqueadas ?? atual.palavras_bloqueadas,
    body.preco_min !== undefined ? Number(body.preco_min) : atual.preco_min,
    body.preco_max !== undefined ? Number(body.preco_max) : atual.preco_max,
    body.amazon_tag ?? atual.amazon_tag,
    body.shopee_id ?? atual.shopee_id,
    body.mercadolivre_tag !== undefined ? normalizarTagMercadoLivre(body.mercadolivre_tag) : atual.mercadolivre_tag,
    body.aliexpress_id ?? atual.aliexpress_id,
    body.awin_id ?? atual.awin_id,
    bot("boticario_oboticario", atual.boticario_oboticario),
    bot("boticario_eudora", atual.boticario_eudora),
    bot("boticario_qdb", atual.boticario_qdb),
    bot("boticario_belezanaweb", atual.boticario_belezanaweb),
    bot("boticario_vult", atual.boticario_vult),
    bot("boticario_oui", atual.boticario_oui),
    bot("boticario_truss", atual.boticario_truss),
    body.natura_avon_loja !== undefined ? normalizarLinkModeloNatura(body.natura_avon_loja) : atual.natura_avon_loja || "",
    body.template_mensagem ?? atual.template_mensagem,
    id
  );

  const marca = db.prepare("SELECT * FROM marcas WHERE id = ?").get(id);
  return NextResponse.json({ marca });
}