/**
 * Posts por hora em horarios aleatorios: a pessoa define quantos posts quer por hora e,
 * dentro de cada hora, os minutos de cada post sao sorteados (sem repetir minuto no
 * mesmo destino). A cada hora nova sorteia de novo: nao e padrao fixo.
 */

export interface AgendaDaHora {
  /** Hora a que o sorteio vale, no fuso das travas: "2027-01-01T23". */
  hora: string;
  /** Minutos sorteados dentro da hora, em ordem crescente, sem repeticao. */
  minutos: number[];
  /** Quantos desses horarios ja viraram post. */
  feitos: number;
}

const FUSO = process.env.PEGA_FUSO || "America/Sao_Paulo";

/** Sorteia `quantidade` minutos distintos de 0 a 59, em ordem crescente. */
export function sortearMinutos(quantidade: number, aleatorio: () => number = Math.random): number[] {
  const n = Math.max(0, Math.min(60, Math.round(quantidade) || 0));
  const todos = Array.from({ length: 60 }, (_, i) => i);
  // Fisher-Yates parcial: embaralha so o comeco e pega os n primeiros
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(aleatorio() * (60 - i));
    [todos[i], todos[j]] = [todos[j], todos[i]];
  }
  return todos.slice(0, n).sort((a, b) => a - b);
}

/** Chave da hora atual e minuto atual, no fuso das travas (o servidor pode estar em UTC). */
export function horaEMinutoAgora(agora = new Date()): { hora: string; minuto: number } {
  try {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: FUSO,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(agora);
    const v = (t: string) => partes.find((p) => p.type === t)?.value || "00";
    return { hora: `${v("year")}-${v("month")}-${v("day")}T${v("hour")}`, minuto: Number(v("minute")) || 0 };
  } catch {
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      hora: `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}T${pad(agora.getHours())}`,
      minuto: agora.getMinutes(),
    };
  }
}

/**
 * Agenda valida para esta hora: se a guardada e de outra hora, ou a quantidade mudou,
 * sorteia minutos novos mantendo quantos ja sairam nesta hora.
 */
export function agendaDaHora(
  guardada: AgendaDaHora | undefined,
  postsPorHora: number,
  agora = new Date(),
  aleatorio: () => number = Math.random
): AgendaDaHora {
  const { hora } = horaEMinutoAgora(agora);
  const n = Math.max(0, Math.min(60, Math.round(postsPorHora) || 0));
  if (guardada && guardada.hora === hora && guardada.minutos.length === n) return guardada;
  const feitos = guardada && guardada.hora === hora ? Math.min(guardada.feitos, n) : 0;
  return { hora, minutos: sortearMinutos(n, aleatorio), feitos };
}

/** Chegou o minuto sorteado do proximo post desta hora? */
export function slotDevido(agenda: AgendaDaHora, agora = new Date()): boolean {
  if (agenda.feitos >= agenda.minutos.length) return false;
  const { hora, minuto } = horaEMinutoAgora(agora);
  return agenda.hora === hora && minuto >= agenda.minutos[agenda.feitos];
}
