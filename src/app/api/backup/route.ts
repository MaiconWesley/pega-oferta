import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { getDb, pastaDados } from "@/lib/db";
import { zipStore, type ArquivoZip } from "@/lib/zip-store";

export const dynamic = "force-dynamic";

/**
 * Copia de seguranca com um clique: baixa um ZIP com o banco (tags, ofertas, historico,
 * tokens cifrados), o segredo interno (sem ele os segredos cifrados nao abrem) e o .env
 * da raiz, se houver. As sessoes do WhatsApp e do Mercado Livre moram fora do banco:
 * copie servicos/whatsapp/.sessao* e dados/mercado-livre junto quando precisar restaurar
 * tudo. Guarde este ZIP como quem guarda senha: ele abre a sua operacao inteira.
 */
export async function GET() {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: "Entre no painel." }, { status: 401 });
  try {
    const db = getDb();
    try {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      /* segue com o arquivo como esta */
    }
    const dir = pastaDados();
    const arquivos: ArquivoZip[] = [];
    const dbPath = path.join(dir, "pega-oferta.db");
    if (fs.existsSync(dbPath)) arquivos.push({ nome: "banco/pega-oferta.db", dados: fs.readFileSync(dbPath) });
    const wal = `${dbPath}-wal`;
    if (fs.existsSync(wal) && fs.statSync(wal).size > 0) arquivos.push({ nome: "banco/pega-oferta.db-wal", dados: fs.readFileSync(wal) });
    const segredo = path.join(dir, "segredo-interno");
    if (fs.existsSync(segredo)) arquivos.push({ nome: "segredo-interno", dados: fs.readFileSync(segredo) });
    const envRaiz = path.join(process.cwd(), ".env");
    if (fs.existsSync(envRaiz)) arquivos.push({ nome: ".env-raiz", dados: fs.readFileSync(envRaiz) });

    let versao = "";
    try {
      versao = String(JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"))?.version || "");
    } catch {
      /* sem versao no manifesto */
    }
    const manifesto = {
      gerado_em: new Date().toISOString(),
      versao,
      conteudo: arquivos.map((a) => a.nome),
      nota: "Restaurar: coloque banco/pega-oferta.db (e o -wal, se foi junto) e segredo-interno na pasta dados/ do projeto parado. Sessoes do WhatsApp (servicos/whatsapp/.sessao*) e do Mercado Livre (dados/mercado-livre) NAO sao incluidas: copie essas pastas junto se precisar voltar operando.",
    };
    arquivos.push({ nome: "manifesto.json", dados: Buffer.from(JSON.stringify(manifesto, null, 2), "utf8") });

    const zip = zipStore(arquivos);
    const agora = new Date();
    const carimbo = `${agora.getFullYear()}${String(agora.getMonth() + 1).padStart(2, "0")}${String(agora.getDate()).padStart(2, "0")}-${String(agora.getHours()).padStart(2, "0")}${String(agora.getMinutes()).padStart(2, "0")}`;
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="pega-backup-${carimbo}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "Não deu para montar a cópia de segurança." }, { status: 500 });
  }
}
