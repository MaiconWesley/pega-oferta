import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { definirInicializar, estadoInicializar } from "@/lib/inicializar";

export const dynamic = "force-dynamic";

/** Estado: o que esta marcado para iniciar com o Windows (Pega Oferta e Postiz, separados). */
export async function GET() {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: "Entre no painel." }, { status: 401 });
  return NextResponse.json(await estadoInicializar());
}

/** Liga/desliga cada um. Campos ausentes nao mexem naquele sistema. */
export async function POST(req: Request) {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: "Entre no painel." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { pega?: unknown; postiz?: unknown };
  try {
    const estado = await definirInicializar({
      pega: typeof body.pega === "boolean" ? body.pega : undefined,
      postiz: typeof body.postiz === "boolean" ? body.postiz : undefined,
    });
    return NextResponse.json({ ok: true, ...estado });
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "Não deu para mexer na inicialização." }, { status: 400 });
  }
}
