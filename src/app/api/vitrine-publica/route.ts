import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import {
  CONFIG_VITRINE_PADRAO,
  lerConfigPublicada,
  lerRascunhoVitrine,
  limparConfigVitrine,
  publicacaoLigada,
  publicarVitrine,
  salvarRascunhoVitrine,
  urlVitrinePublica,
} from "@/lib/vitrine-publica";

/** Edicao da vitrine publica. O middleware ja exige login do painel nesta rota. */
export async function GET() {
  const publicada = await lerConfigPublicada();
  const rascunho = lerRascunhoVitrine();
  return NextResponse.json({
    site: urlVitrinePublica(),
    fonte: publicada?.fonte ?? "desconhecida",
    publicacaoLigada: publicacaoLigada(),
    config: rascunho ?? publicada?.config ?? CONFIG_VITRINE_PADRAO,
    temRascunho: Boolean(rascunho),
  });
}

export async function POST(req: Request) {
  const body = await lerCorpo<{ config?: unknown }>(req);
  const config = limparConfigVitrine(body.config ?? body);
  salvarRascunhoVitrine(config);
  const resultado = await publicarVitrine(config);
  return NextResponse.json({ ok: true, config, ...resultado });
}
