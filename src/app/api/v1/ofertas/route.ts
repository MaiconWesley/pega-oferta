import { NextResponse } from "next/server";
import { alcanca, entrarNaApi } from "@/lib/api-tokens";
import { lerCorpo } from "@/lib/corpo";
import { criarOferta } from "@/lib/criar-oferta";
import { getDbV4 } from "@/lib/db-v4";
import { dispararOferta } from "@/lib/disparador";
import { triarTodos } from "@/lib/grupos";
import { oQueEstaSeguro } from "@/lib/pausas";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const acesso = entrarNaApi(req, "ler");
  if (acesso instanceof Response) return acesso;
  const db = getDbV4();
  const ofertas = db.prepare("SELECT * FROM ofertas ORDER BY prioridade DESC, criado_em DESC LIMIT 50").all();
  return NextResponse.json({ ofertas });
}

export async function POST(req: Request) {
  const acesso = entrarNaApi(req, "fila");
  if (acesso instanceof Response) return acesso;
  const body = await lerCorpo<{
    texto?: string;
    titulo?: string;
    url?: string;
    preco?: string;
    cupom?: string;
    prioridade?: string;
    marca_id?: string;
    disparar?: boolean;
    origem_label?: string;
    imagem_url?: string;
    imagem_base64?: string;
    criado_em?: string;
  }>(req, "texto", "titulo", "url", "preco", "cupom", "prioridade", "marca_id", "origem_label", "imagem_url", "imagem_base64", "criado_em");
  const texto =
    body.texto?.trim() ||
    [body.titulo?.trim(), body.preco?.trim() ? `Por R$ ${body.preco.trim()}` : "", body.cupom?.trim() ? `Cupom: ${body.cupom.trim().toUpperCase()}` : "", body.url?.trim()]
      .filter(Boolean)
      .join("\n");
  if (!texto || !/https?:\/\//i.test(texto)) return NextResponse.json({ erro: "Faltou o link do produto (campo texto ou url)." }, { status: 400 });
  if (body.disparar && !alcanca(acesso.nivel, "enviar")) return NextResponse.json({ erro: "Essa chave não pode enviar. Use o botão do começo da fila ou uma chave de nível Enviar." }, { status: 403 });
  const prioridade = body.prioridade === "inicio" || body.prioridade === "1" || body.prioridade === "true";

  const r = await criarOferta({
    texto,
    marcaId: body.marca_id,
    fonteId: "api_v1",
    origem: (body.origem_label || "").trim() || "API / Extensao",
    imagem: body.imagem_url,
    // Foto em bytes (grupo de WhatsApp) so de chamada interna/painel: chave de
    // fora nao sobe foto para o ImgBB da conta.
    imagemBase64:
      !acesso.deFora && body.imagem_base64 && body.imagem_base64.length <= 24_000_000
        ? body.imagem_base64
        : undefined,
    criadoEm: body.criado_em,
    aprovada: Boolean(body.disparar),
    prioridade,
  });
  if ("erro" in r) {
    if (r.erro === "repetida") return NextResponse.json({ duplicada: true, parseada: r.parseada }, { status: 409 });
    return NextResponse.json({ erro: "Marca nao encontrada." }, { status: 404 });
  }
  let destinosNaFila = 0;
  try {
    triarTodos();
    destinosNaFila = (getDbV4().prepare("SELECT COUNT(*) AS n FROM grupo_esteira WHERE oferta_id = ? AND status = 'fila'").get(r.oferta.id) as { n: number }).n;
  } catch { /* a triagem do ciclo pega depois */ }
  const seguro = acesso.deFora ? oQueEstaSeguro() : null;
  const preso = seguro && (seguro.tudo || seguro.canais.has("whatsapp") || seguro.lojas.includes(r.oferta.loja));
  const disparo = !body.disparar ? null : preso ? { ok: false, status: "bloqueado", detalhe: "Os envios estão segurados no painel." } : await dispararOferta(r.oferta.id);
  return NextResponse.json(
    { oferta: getDbV4().prepare("SELECT * FROM ofertas WHERE id = ?").get(r.oferta.id), disparo, fila: { prioridade, destinos: destinosNaFila, promovida: "promovida" in r && Boolean(r.promovida) } },
    { status: 201 }
  );
}
