import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import { getDb, normalizarUrlFonte, type Fonte } from "@/lib/db";
import { descobrirFontes } from "@/lib/rastreador-fontes";
import { fetchSeguro } from "@/lib/rede-segura";

/** Rastreador: sugere fontes a partir de uma pagina. Nao ativa nada sozinho. */
export async function POST(req: Request) {
  const { url } = await lerCorpo<{ url?: string }>(req, "url");
  const alvo = (url || "").trim();
  if (!/^https?:\/\//i.test(alvo)) return NextResponse.json({ erro: "Informe o endereço da página (https://…)." }, { status: 400 });
  try {
    const res = await fetchSeguro(alvo, {
      signal: AbortSignal.timeout(12_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; pega-oferta)", Accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) return NextResponse.json({ erro: `A página respondeu com erro ${res.status}.` }, { status: 502 });
    const candidatas = descobrirFontes(await res.text(), alvo);
    const existentes = new Set(
      (getDb().prepare("SELECT url FROM fontes WHERE url != ''").all() as unknown as Fonte[]).map((f) => normalizarUrlFonte(f.url))
    );
    return NextResponse.json({
      candidatas: candidatas.map((c) => ({ ...c, ja_cadastrada: existentes.has(normalizarUrlFonte(c.url)) })),
    });
  } catch (err) {
    return NextResponse.json({ erro: err instanceof Error ? err.message : "Não consegui ler a página." }, { status: 502 });
  }
}
