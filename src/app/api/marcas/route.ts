import { erroLinkModeloBoticario, erroLinkModeloJequiti, erroLinkModeloMagalu, erroLinkModeloNatura, erroLinkModeloShein, erroLinkModeloSocial, erroTagMercadoLivre, NOMES_PORTAIS_BOTICARIO, normalizarLinkModeloBoticario, normalizarLinkModeloJequiti, normalizarLinkModeloMagalu, normalizarLinkModeloNatura, normalizarLinkModeloShein, normalizarLinkModeloSocial, normalizarTagMercadoLivre, PORTAIS_BOTICARIO, CAMPO_PORTAL_BOTICARIO } from "@/lib/afiliado";
import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import { getDb, gerarId, type Marca } from "@/lib/db";

export async function GET() {
  const db = getDb();
  const marcas = db
    .prepare("SELECT * FROM marcas ORDER BY criado_em ASC")
    .all() as unknown as Marca[];
  return NextResponse.json({ marcas });
}

export async function POST(req: Request) {
  const db = getDb();
  const body = await lerCorpo<Partial<Marca>>(req, "nome", "nichos", "palavras_bloqueadas", "amazon_tag", "shopee_id", "mercadolivre_tag", "aliexpress_id", "awin_id", "boticario_oboticario", "boticario_eudora", "boticario_qdb", "boticario_belezanaweb", "boticario_vult", "boticario_oui", "boticario_truss", "natura_avon_loja", "magalu_loja", "jequiti_loja", "shein_id", "tiktok_loja", "kwai_loja", "template_mensagem");
  if (!body.nome?.trim()) {
    return NextResponse.json({ erro: "Nome da marca obrigatorio." }, { status: 400 });
  }
  const erroMl = erroTagMercadoLivre(body.mercadolivre_tag);
  if (body.mercadolivre_tag !== undefined && erroMl) {
    return NextResponse.json({ erro: erroMl }, { status: 400 });
  }
  for (const portal of PORTAIS_BOTICARIO) {
    const campo = CAMPO_PORTAL_BOTICARIO[portal] as keyof Marca;
    const erro = erroLinkModeloBoticario(body[campo] as string | undefined, NOMES_PORTAIS_BOTICARIO[portal]);
    if (erro) return NextResponse.json({ erro }, { status: 400 });
  }
  const erroNatura = erroLinkModeloNatura(body.natura_avon_loja);
  if (erroNatura) return NextResponse.json({ erro: erroNatura }, { status: 400 });
  for (const [campo, erro] of [
    ["magalu_loja", erroLinkModeloMagalu(body.magalu_loja)],
    ["jequiti_loja", erroLinkModeloJequiti(body.jequiti_loja)],
    ["shein_id", erroLinkModeloShein(body.shein_id)],
    ["tiktok_loja", erroLinkModeloSocial(body.tiktok_loja, "TikTok Shop")],
    ["kwai_loja", erroLinkModeloSocial(body.kwai_loja, "Kwai Shop")],
  ] as const) {
    if (body[campo] !== undefined && erro) return NextResponse.json({ erro }, { status: 400 });
  }
  const modelosBoticario = () =>
    PORTAIS_BOTICARIO.map((p) => normalizarLinkModeloBoticario(body[CAMPO_PORTAL_BOTICARIO[p] as keyof Marca] as string | undefined));

  const id = gerarId("mrc");
  const slugBase = body.nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `${slugBase || "marca"}-${id.slice(-4)}`;

  const templatePadrao =
    body.template_mensagem ||
    "*{{titulo}}*\n\n{{bloco_preco}}\n{{bloco_cupom}}\nLoja: {{loja}}\nPegar oferta: {{link}}";

  const [botOboticario, botEudora, botQdb, botBeleza, botVult, botOui, botTruss] = modelosBoticario();
  db.prepare(`
    INSERT INTO marcas (
      id, nome, slug, nichos, palavras_bloqueadas, preco_min, preco_max,
      amazon_tag, shopee_id, mercadolivre_tag, aliexpress_id, awin_id,
      boticario_oboticario, boticario_eudora, boticario_qdb, boticario_belezanaweb, boticario_vult, boticario_oui, boticario_truss, natura_avon_loja, magalu_loja, jequiti_loja, shein_id, tiktok_loja, kwai_loja,
      template_mensagem, ativa, criado_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    body.nome.trim(),
    slug,
    body.nichos || "",
    body.palavras_bloqueadas || "",
    Number(body.preco_min) || 0,
    Number(body.preco_max) || 0,
    body.amazon_tag || "",
    body.shopee_id || "",
    normalizarTagMercadoLivre(body.mercadolivre_tag),
    body.aliexpress_id || "",
    body.awin_id || "",
    botOboticario,
    botEudora,
    botQdb,
    botBeleza,
    botVult,
    botOui,
    botTruss,
    normalizarLinkModeloNatura(body.natura_avon_loja),
    normalizarLinkModeloMagalu(body.magalu_loja),
    normalizarLinkModeloJequiti(body.jequiti_loja),
    normalizarLinkModeloShein(body.shein_id),
    normalizarLinkModeloSocial(body.tiktok_loja),
    normalizarLinkModeloSocial(body.kwai_loja),
    templatePadrao,
    new Date().toISOString()
  );

  const marca = db.prepare("SELECT * FROM marcas WHERE id = ?").get(id);
  return NextResponse.json({ marca }, { status: 201 });
}
