import fs from "node:fs";
import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import { getDb, type Oferta } from "@/lib/db";
import { getDbV4 } from "@/lib/db-v4";
import { baixarImagemPostagem } from "@/lib/imagem-postagem";
import {
  aplicarMoldura,
  caminhoFotoSalva,
  ehProdutoExclusivo,
  lerMolduras,
  pastaMolduras,
  resolverMoldura,
  type EscolhaMoldura,
} from "@/lib/moldura";

export const dynamic = "force-dynamic";

function buscarOferta(id: string): Oferta | undefined {
  getDbV4();
  return getDb().prepare("SELECT * FROM ofertas WHERE id = ?").get(id) as Oferta | undefined;
}

function estado(oferta: Oferta) {
  const resolvida = resolverMoldura(oferta);
  return {
    moldura_manual: oferta.moldura_manual || "",
    moldura_relampago: oferta.moldura_relampago ?? -1,
    exclusiva: ehProdutoExclusivo(oferta),
    origem_label: oferta.origem_label || "",
    prioridade: oferta.prioridade || 0,
    resolvida: resolvida ? resolvida.qual : null,
    relampago_resolvido: resolvida ? resolvida.relampago : false,
    manual: resolvida ? resolvida.manual : Boolean(oferta.moldura_manual),
    tem_foto_salva: Boolean(oferta.moldura_foto),
  };
}

/** Estado da moldura do produto; com ?baixar=1, a foto emoldurada para baixar. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const oferta = buscarOferta(id);
  if (!oferta) return NextResponse.json({ erro: "Oferta não encontrada." }, { status: 404 });

  if (new URL(req.url).searchParams.has("baixar")) {
    let bytes: Buffer | null = null;
    if (oferta.moldura_foto) {
      try {
        bytes = fs.readFileSync(caminhoFotoSalva(oferta.id));
      } catch {
        bytes = null;
      }
    }
    if (!bytes) {
      const foto = await baixarImagemPostagem(oferta.imagem_url).catch(() => null);
      if (!foto) return NextResponse.json({ erro: "Sem foto válida do produto para gerar a imagem." }, { status: 400 });
      const resolvida = resolverMoldura(oferta);
      bytes = resolvida ? await aplicarMoldura(foto, resolvida.perfil, resolvida.relampago) : foto;
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Disposition": `attachment; filename="oferta-${oferta.id}.jpg"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json(estado(oferta));
}

type Corpo = {
  acao?: string;
  moldura?: string;
  /** true/false = escolha do produto; null/ausente = segue o perfil. */
  relampago?: boolean | null;
};

/**
 * Moldura manual do produto: "previa" gera a foto emoldurada sem salvar;
 * "salvar" grava a escolha (vence a automatica) e, para padrao/exclusiva,
 * guarda a foto emoldurada como foto de postagem do produto.
 */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const oferta = buscarOferta(id);
  if (!oferta) return NextResponse.json({ erro: "Oferta não encontrada." }, { status: 404 });
  const body = await lerCorpo<Corpo>(req, "acao", "moldura");
  const escolha = (["", "nenhuma", "padrao", "exclusiva"].includes(body.moldura || "") ? body.moldura || "" : null) as
    | EscolhaMoldura
    | null;
  if (escolha === null) return NextResponse.json({ erro: "Escolha de moldura inválida." }, { status: 400 });
  const relampagoManual = body.relampago === true ? 1 : body.relampago === false ? 0 : -1;

  const candidata: Oferta = { ...oferta, moldura_manual: escolha, moldura_relampago: relampagoManual };
  const resolvida = resolverMoldura(candidata, lerMolduras());

  async function gerar(): Promise<Buffer | null> {
    const foto = await baixarImagemPostagem(oferta!.imagem_url).catch(() => null);
    if (!foto) return null;
    return resolvida ? aplicarMoldura(foto, resolvida.perfil, resolvida.relampago) : foto;
  }

  if (body.acao === "previa") {
    const bytes = await gerar();
    if (!bytes) return NextResponse.json({ erro: "Sem foto válida do produto para gerar a prévia." }, { status: 400 });
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  }

  if (body.acao === "salvar") {
    let fotoSalva = "";
    if (escolha === "padrao" || escolha === "exclusiva") {
      const bytes = await gerar();
      if (!bytes) return NextResponse.json({ erro: "Sem foto válida do produto: nada foi salvo." }, { status: 400 });
      fs.mkdirSync(pastaMolduras(), { recursive: true });
      fs.writeFileSync(caminhoFotoSalva(oferta.id), bytes);
      fotoSalva = `${oferta.id}.jpg`;
    } else {
      try {
        fs.unlinkSync(caminhoFotoSalva(oferta.id));
      } catch {
        /* nao tinha foto salva */
      }
    }
    getDb()
      .prepare("UPDATE ofertas SET moldura_manual = ?, moldura_relampago = ?, moldura_foto = ? WHERE id = ?")
      .run(escolha, relampagoManual, fotoSalva, oferta.id);
    const atualizada = buscarOferta(oferta.id)!;
    return NextResponse.json({ ok: true, ...estado(atualizada) });
  }

  return NextResponse.json({ erro: "Ação inválida." }, { status: 400 });
}
