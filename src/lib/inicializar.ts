import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const rodar = promisify(execFile);

/**
 * Iniciar com o Windows (tarefas agendadas de logon), liga/desliga por sistema:
 * o Pega Oferta ("npm run tudo") e o Postiz ("docker compose up -d").
 * So Windows: em outros sistemas a tela mostra indisponivel, sem tentar nada.
 */
export const TAREFA_PEGA = "PegaOfertaInicio";
export const TAREFA_POSTIZ = "PegaOfertaPostiz";

export const disponivelInicializar = () => process.platform === "win32";

function raizProjeto(): string {
  const aqui = process.cwd();
  return fs.existsSync(path.join(aqui, "package.json")) ? aqui : path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
}

async function tarefaExiste(nome: string): Promise<boolean> {
  try {
    await rodar("schtasks", ["/Query", "/TN", nome], { timeout: 15_000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function criarTarefa(nome: string, bat: string, atrasoMin: number) {
  const args = ["/Create", "/TN", nome, "/TR", `"${bat}"`, "/SC", "ONLOGON", "/RL", "LIMITED", "/F"];
  if (atrasoMin > 0) args.push("/DELAY", `000${atrasoMin}:00`);
  await rodar("schtasks", args, { timeout: 30_000, windowsHide: true });
}

async function apagarTarefa(nome: string) {
  try {
    await rodar("schtasks", ["/Delete", "/TN", nome, "/F"], { timeout: 30_000, windowsHide: true });
  } catch {
    /* ja nao existia */
  }
}

function escreverBat(caminho: string, linhas: string[]) {
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  fs.writeFileSync(caminho, ["@echo off", "chcp 65001 >nul", ...linhas, ""].join("\r\n"), "utf8");
}

export async function estadoInicializar() {
  if (!disponivelInicializar()) return { disponivel: false, pega: false, postiz: false };
  const [pega, postiz] = await Promise.all([tarefaExiste(TAREFA_PEGA), tarefaExiste(TAREFA_POSTIZ)]);
  return { disponivel: true, pega, postiz };
}

/** Liga (cria a tarefa) ou desliga (apaga) cada sistema pedido. Devolve o estado final. */
export async function definirInicializar(pedido: { pega?: boolean; postiz?: boolean }) {
  if (!disponivelInicializar()) throw new Error("Iniciar com o Windows so esta disponivel no Windows.");
  const raiz = raizProjeto();

  if (pedido.pega !== undefined) {
    if (pedido.pega) {
      const bat = path.join(raiz, "inicializar-pega.bat");
      escreverBat(bat, [
        `cd /d "${raiz}"`,
        `start "Pega Oferta" /min cmd /c "npm run tudo"`,
      ]);
      await criarTarefa(TAREFA_PEGA, bat, 0);
    } else await apagarTarefa(TAREFA_PEGA);
  }

  if (pedido.postiz !== undefined) {
    if (pedido.postiz) {
      const dir = path.join(raiz, "servicos", "postiz");
      if (!fs.existsSync(path.join(dir, "docker-compose.yml"))) throw new Error("Postiz nao encontrado em servicos/postiz nesta copia.");
      const bat = path.join(dir, "inicializar.bat");
      escreverBat(bat, [`cd /d "${dir}"`, "docker compose up -d"]);
      // 1 min de folga para o Docker Desktop abrir junto com o Windows
      await criarTarefa(TAREFA_POSTIZ, bat, 1);
    } else await apagarTarefa(TAREFA_POSTIZ);
  }

  return estadoInicializar();
}
