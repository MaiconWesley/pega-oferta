import { NextResponse } from "next/server";
import { lerCorpo } from "@/lib/corpo";
import {
  ENDPOINT_POSTIZ_PADRAO,
  listarCanaisPostiz,
  nomeDestinoPostiz,
  salvarConfigPostiz,
  statusPostiz,
  type CanalPostiz,
} from "@/lib/postiz";
import { lerRegrasRedes } from "@/lib/regras-redes";
import { aplicarRegrasNoCanal } from "@/lib/regras-redes-canais";
import { PREFIXO_POSTIZ } from "@/lib/canais";
import { adicionarGrupo, atualizarGrupo, listarGrupos, removerGrupo } from "@/lib/grupos";
import { getDb } from "@/lib/db";
import { inicioDoDiaISO } from "@/lib/disparador";

export const dynamic = "force-dynamic";

function destinos() {
  const grupos = listarGrupos();
  const db = getDb();
  const numeros = new Map(
    (
      db
        .prepare(
          `SELECT destino,
                  SUM(CASE WHEN status IN ('enviado', 'simulado') AND criado_em >= ? THEN 1 ELSE 0 END) AS hoje,
                  SUM(CASE WHEN status = 'erro' AND criado_em >= ? THEN 1 ELSE 0 END) AS erros_hoje
           FROM envios WHERE canal = 'postiz' GROUP BY destino`
        )
        .all(inicioDoDiaISO(), inicioDoDiaISO()) as Array<{ destino: string; hoje: number; erros_hoje: number }>
    ).map((r) => [r.destino, r])
  );
  return grupos
    .filter((g) => g.jid.startsWith(PREFIXO_POSTIZ))
    .map((g) => ({
      canal_id: g.jid.slice(PREFIXO_POSTIZ.length),
      jid: g.jid,
      nome: g.nome,
      rede: g.instancia,
      hoje: numeros.get(g.jid)?.hoje || 0,
      erros_hoje: numeros.get(g.jid)?.erros_hoje || 0,
    }));
}

export async function GET(req: Request) {
  const forcar = new URL(req.url).searchParams.has("atualizar");
  const st = statusPostiz();
  let canais: CanalPostiz[] = [];
  let erro = "";
  if (st.configurado) {
    try {
      canais = await listarCanaisPostiz(forcar);
    } catch (e) {
      erro = e instanceof Error ? e.message : "Falha ao listar os canais do Postiz.";
    }
  }
  return NextResponse.json({
    configurado: st.configurado,
    endpoint: st.endpoint || ENDPOINT_POSTIZ_PADRAO,
    chave: st.chave,
    erro,
    canais,
    destinos: destinos(),
  });
}

type Corpo = { acao?: string; endpoint?: string; chave?: string; canal_id?: string };

/** Liga o canal na Esteira. Devolve o motivo quando nao da. */
function ligarCanal(canal: CanalPostiz | undefined): string {
  if (!canal) return "Canal não encontrado no Postiz. Atualize a lista.";
  if (!canal.suportado) return "O pega ainda não publica nessa rede.";
  if (canal.bloqueado) return "Canal desconectado ou precisando reconectar no Postiz.";
  const jid = `${PREFIXO_POSTIZ}${canal.id}`;
  const novo = !listarGrupos().some((g) => g.jid === jid);
  adicionarGrupo(jid, nomeDestinoPostiz(canal), canal.rede);
  if (novo) {
    atualizarGrupo(jid, { intervalo_envio_min: 30 });
    aplicarRegrasNoCanal(jid, lerRegrasRedes());
  }
  return "";
}

export async function POST(req: Request) {
  const body = await lerCorpo<Corpo>(req, "acao", "endpoint", "chave", "canal_id");
  try {
    switch (body.acao) {
      case "salvar": {
        await salvarConfigPostiz(body.endpoint || "", body.chave);
        break;
      }
      case "ligar": {
        const motivo = ligarCanal((await listarCanaisPostiz()).find((c) => c.id === body.canal_id));
        if (motivo) return NextResponse.json({ erro: motivo }, { status: 400 });
        break;
      }
      case "desligar":
        removerGrupo(`${PREFIXO_POSTIZ}${String(body.canal_id || "")}`);
        break;
      default:
        return NextResponse.json({ erro: "Ação inválida." }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "Falha ao falar com o Postiz." }, { status: 400 });
  }
  return GET(new Request(new URL(req.url).origin + "/api/postiz"));
}
