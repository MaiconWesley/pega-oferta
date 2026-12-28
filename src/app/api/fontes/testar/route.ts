import { NextResponse } from "next/server";
import { testarFonte } from "@/lib/coleta";
import { lerCorpo } from "@/lib/corpo";

/** Testa uma fonte agora (diagnostico + coleta imediata, respeitando termos/descanso). */
export async function POST(req: Request) {
  const { id } = await lerCorpo<{ id?: string }>(req, "id");
  if (!id) return NextResponse.json({ erro: "Informe a fonte." }, { status: 400 });
  return NextResponse.json({ resultado: await testarFonte(id) });
}
