import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import {
  CONFIG_VITRINE_PADRAO,
  lerConfigVitrinePainel,
  limparConfigVitrine,
  salvarConfigVitrinePainel,
} from "@/lib/vitrine-painel";

/** Edicao da vitrine do painel. O middleware ja exige login nesta rota. */
export async function GET() {
  return NextResponse.json({ config: lerConfigVitrinePainel() ?? CONFIG_VITRINE_PADRAO });
}

export async function POST(req: Request) {
  const body = await lerCorpo<{ config?: unknown }>(req);
  const config = limparConfigVitrine(body.config ?? body);
  salvarConfigVitrinePainel(config);
  return NextResponse.json({ ok: true, config });
}
