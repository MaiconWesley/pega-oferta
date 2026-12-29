import { NextResponse } from "next/server";
import { usuarioAtual } from "@/lib/auth";
import { abrirLoginMercadoLivre, lerEstadoMercadoLivre } from "@/lib/mercado-livre";

export const dynamic = "force-dynamic";

/** Situacao do Chrome do Mercado Livre usado para ler a foto dos produtos. */
export async function GET() {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: "Entre no painel." }, { status: 401 });
  return NextResponse.json(lerEstadoMercadoLivre());
}

/** Abre o Chrome do pega no Mercado Livre para fazer login. */
export async function POST() {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: "Entre no painel." }, { status: 401 });
  try {
    const acesso = await abrirLoginMercadoLivre();
    return NextResponse.json({ ok: true, acesso });
  } catch (e) {
    if (e instanceof Error && e.message === "login_indisponivel_no_servidor") {
      return NextResponse.json(
        {
          erro: "Este login só funciona rodando o pega-oferta no seu computador: ele abre uma janela do Chrome na máquina do servidor, onde você não consegue ver nem digitar. Aqui no servidor a foto e o preço do Mercado Livre vêm pela API oficial, sem login. A sua tag de afiliado é outra coisa e se cadastra no campo acima.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { erro: "Não achei o Google Chrome nem o Microsoft Edge no computador que roda o pega-oferta." },
      { status: 502 }
    );
  }
}
