import { NextResponse } from "next/server";
import { converterLinkAfiliado, detectarLoja } from "@/lib/afiliado";
import { entrarNaApi } from "@/lib/api-tokens";
import { lerCorpo } from "@/lib/corpo";
import type { Marca } from "@/lib/db";
import { getDbV4 } from "@/lib/db-v4";

export const dynamic = "force-dynamic";

/**
 * Linhas das listas CSV dos grupos (Papelaria, Beleza/Casa/Cozinha e
 * Moda Plusize/Beleza), coletadas pela extensao Coletor ML.
 * POST (chave da API, nivel fila): guarda a linha ja com a tag ML do painel
 * aplicada; a rotina das :50 busca o GET e anexa so as linhas novas no CSV
 * do grupo no Drive, sem duplicar. GET publico: sao dados de vitrine, sem
 * segredo, no formato exato de colunas de cada lista.
 */
const GRUPOS = {
  papelaria: {
    arquivo: "produtos-achadinhos.csv",
    categoria: "Papelaria",
    header: [
      "id", "title", "description", "link", "image_link", "additional_image_link",
      "price", "availability", "brand", "product_type", "condition", "tipo", "keywords",
    ],
  },
  "beleza-casa-cozinha": {
    arquivo: "produtos-beleza-casa-cozinha.csv",
    categoria: "Beleza/Casa/Cozinha",
    header: [
      "id", "title", "description", "link", "image_link", "additional_image_link",
      "price", "availability", "brand", "product_type", "condition", "tipo", "keywords",
      "categoria_principal", "data_adicionado", "hora_adicionado",
    ],
  },
  "moda-plusize-beleza": {
    arquivo: "produtos-moda-plusize.csv",
    categoria: "Moda Plusize/Beleza",
    header: [
      "id", "title", "description", "link", "image_link", "additional_image_link",
      "price", "availability", "brand", "product_type", "condition", "tipo", "keywords",
      "categoria_principal", "data_adicionado", "hora_adicionado",
    ],
  },
} as const;

type GrupoId = keyof typeof GRUPOS;

interface LinhaCsvGrupo {
  id: string;
  grupo: string;
  titulo: string;
  link: string;
  imagem: string;
  preco: string;
  categoria: string;
  criado_em: string;
}

/** "1.234,56" -> "1234.56"; "123,45" -> "123.45"; sem numero -> "" */
function normalizarPreco(bruto: string): string {
  const limpo = (bruto || "").replace(/[R$\s]/g, "");
  if (!limpo) return "";
  const decimal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const valor = Number(decimal);
  return Number.isFinite(valor) && valor > 0 ? valor.toFixed(2) : "";
}

export async function POST(req: Request) {
  const acesso = entrarNaApi(req, "fila");
  if (acesso instanceof Response) return acesso;
  const body = await lerCorpo<{
    grupo?: string;
    id?: string;
    title?: string;
    url?: string;
    image?: string;
    price?: string;
    categoria?: string;
  }>(req, "grupo", "id", "title", "url", "image", "price", "categoria");

  const grupo = (body.grupo || "").trim() as GrupoId;
  if (!(grupo in GRUPOS)) {
    return NextResponse.json({ erro: "Grupo invalido. Use papelaria, beleza-casa-cozinha ou moda-plusize-beleza." }, { status: 400 });
  }
  const id = (body.id || "").trim();
  const titulo = (body.title || "").trim();
  const url = (body.url || "").trim();
  const imagem = (body.image || "").trim();
  if (!id || !titulo || !/^https?:\/\//i.test(url)) {
    return NextResponse.json({ erro: "Faltou id, title ou url do produto." }, { status: 400 });
  }
  // Sem foto nao entra na lista, mesma regra do resto do painel.
  if (!imagem) return NextResponse.json({ erro: "Produto sem foto nao entra na lista CSV." }, { status: 422 });
  if (detectarLoja(url) !== "mercadolivre") {
    return NextResponse.json({ erro: "Essa lista so recebe produto do Mercado Livre." }, { status: 422 });
  }

  const db = getDbV4();
  const ja = db.prepare("SELECT id FROM csv_grupos_linhas WHERE id = ?").get(id);
  if (ja) return NextResponse.json({ duplicada: true, id, grupo }, { status: 409 });

  // O link gravado ja sai com a tag ML cadastrada neste painel.
  const marca = db.prepare("SELECT * FROM marcas ORDER BY criado_em ASC LIMIT 1").get() as Marca | undefined;
  const link = marca ? converterLinkAfiliado(url, marca).urlAfiliado : url;
  const categoria = (body.categoria || "").trim() || GRUPOS[grupo].categoria;

  db.prepare(
    `INSERT INTO csv_grupos_linhas (id, grupo, titulo, link, imagem, preco, categoria, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, grupo, titulo, link, imagem, normalizarPreco(body.price || ""), categoria, new Date().toISOString());

  return NextResponse.json({ ok: true, id, grupo, link }, { status: 201 });
}

export async function GET(req: Request) {
  const grupo = (new URL(req.url).searchParams.get("grupo") || "").trim() as GrupoId;
  if (!(grupo in GRUPOS)) {
    return NextResponse.json({ erro: "Grupo invalido. Use papelaria, beleza-casa-cozinha ou moda-plusize-beleza." }, { status: 400 });
  }
  const lista = GRUPOS[grupo];
  const linhas = getDbV4()
    .prepare("SELECT * FROM csv_grupos_linhas WHERE grupo = ? ORDER BY criado_em ASC, id ASC")
    .all(grupo) as unknown as LinhaCsvGrupo[];

  const dataHora = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const celula = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [lista.header.join(",")];
  for (const l of linhas) {
    const base = [
      l.id,
      l.titulo,
      `${l.titulo}. Achadinho no Mercado Livre. Confira detalhes e preço atualizado no link.`,
      l.link,
      l.imagem,
      "",
      l.preco ? `${l.preco} BRL` : "",
      "in stock",
      "",
      `Achadinhos > ${l.categoria}`,
      "new",
      "afiliado_mercadolivre",
      l.categoria.toLowerCase(),
    ];
    if (lista.header.length === 16) {
      const partes = dataHora.formatToParts(new Date(l.criado_em));
      const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value || "";
      base.push(l.categoria, `${parte("year")}-${parte("month")}-${parte("day")}`, `${parte("hour")}:${parte("minute")}`);
    }
    rows.push(base.map(celula).join(","));
  }

  return new NextResponse(rows.join("\n") + "\n", {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${lista.arquivo}"`,
      "Cache-Control": "no-store",
    },
  });
}
