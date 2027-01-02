import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

/**
 * Arquivos da tela /download (app Android e extensoes). Ficam no repositorio
 * em base64 (downloads/*.b64) e sao servidos aqui, atras do login do painel
 * como o resto da /api.
 */
const ARQUIVOS: Record<string, string> = {
  "lancar-oferta.apk": "application/vnd.android.package-archive",
  "copiador-listas-ml-v1.6.0.zip": "application/zip",
  "vitrine-lista-ml-v1.4.0.zip": "application/zip",
  "coletor-ml-ofertas-grupos-v1.1.1.zip": "application/zip",
};

export async function GET(_req: Request, { params }: { params: Promise<{ arquivo: string }> }) {
  const { arquivo } = await params;
  const tipo = ARQUIVOS[arquivo];
  if (!tipo) return NextResponse.json({ erro: "Arquivo nao encontrado." }, { status: 404 });
  try {
    const b64 = await fs.readFile(path.resolve(process.cwd(), "downloads", `${arquivo}.b64`), "utf8");
    const dados = Buffer.from(b64.replace(/\s/g, ""), "base64");
    return new NextResponse(new Uint8Array(dados), {
      status: 200,
      headers: {
        "Content-Type": tipo,
        "Content-Disposition": `attachment; filename="${arquivo}"`,
        "Content-Length": String(dados.length),
      },
    });
  } catch {
    return NextResponse.json({ erro: "Arquivo de download nao encontrado no servidor." }, { status: 500 });
  }
}
