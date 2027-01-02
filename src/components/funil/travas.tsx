"use client";

import { useEffect, useState } from "react";
import { Gaveta } from "@/components/ui/gaveta";
import { pedir, type Avisar } from "./comum";

interface Travas {
  modo_teste: boolean;
  limite_diario: number;
  intervalo_segundos: number;
  posts_por_hora_whatsapp: number;
  expirar_ofertas_horas: number;
  horario_inicio: string;
  horario_fim: string;
}

/** Ritmo e horario dos envios, para o numero nao correr risco. */
export function TravasEnvio({ aoFechar, aoSalvar, avisar }: { aoFechar: () => void; aoSalvar: () => void; avisar: Avisar }) {
  const [t, setT] = useState<Travas | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    pedir("/api/config", "GET").then((c) => {
      const cfg = c.config as Travas | undefined;
      if (!cfg) return avisar("Não consegui abrir.", false);
      const { modo_teste, limite_diario, intervalo_segundos, posts_por_hora_whatsapp, expirar_ofertas_horas, horario_inicio, horario_fim } = cfg;
      setT({ modo_teste, limite_diario, intervalo_segundos, posts_por_hora_whatsapp: posts_por_hora_whatsapp ?? 0, expirar_ofertas_horas, horario_inicio, horario_fim });
    });
  }, [avisar]);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    const r = await pedir("/api/config", "PATCH", t);
    setSalvando(false);
    if (!r.config) return avisar("Não consegui salvar. Tente de novo.", false);
    avisar("Salvo.");
    aoSalvar();
  }

  const mudar = <K extends keyof Travas>(k: K, v: Travas[K]) => setT((a) => (a ? { ...a, [k]: v } : a));
  const rotulo = "block text-[14px] font-semibold text-tinta";
  return (
    <Gaveta aberta aoFechar={aoFechar} titulo="Horário e limites">
      {t && (
        <form onSubmit={salvar} className="space-y-5">
          <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-[14px] border border-linha-forte px-4">
            <span className="text-[14px] font-semibold text-tinta">Só simular, sem enviar</span>
            <input type="checkbox" checked={t.modo_teste} onChange={(e) => mudar("modo_teste", e.target.checked)} className="h-5 w-5 accent-fogo" />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label className={rotulo}>
              Envios por dia
              <input type="number" min={1} value={t.limite_diario} onChange={(e) => mudar("limite_diario", Number(e.target.value))} className="campo mt-1.5" />
            </label>
            <label className={rotulo}>
              Posts por hora
              <input type="number" min={0} max={60} value={t.posts_por_hora_whatsapp || ""} placeholder="desligado" onChange={(e) => mudar("posts_por_hora_whatsapp", Math.min(60, Math.max(0, Number(e.target.value) || 0)))} className="campo mt-1.5" />
              <span className="mt-1 block text-[12px] font-normal opacity-60">Quantos posts por hora em cada grupo, em minutos sorteados dentro da hora. Vazio ou 0 mantém o ritmo antigo.</span>
            </label>
            <label className={rotulo}>
              Segundos entre envios
              <input type="number" min={0} value={t.intervalo_segundos} onChange={(e) => mudar("intervalo_segundos", Number(e.target.value))} className="campo mt-1.5" />
            </label>
            <label className={rotulo}>
              Começa às
              <input type="time" value={t.horario_inicio} onChange={(e) => mudar("horario_inicio", e.target.value)} className="campo mt-1.5" />
            </label>
            <label className={rotulo}>
              Para às
              <input type="time" value={t.horario_fim} onChange={(e) => mudar("horario_fim", e.target.value)} className="campo mt-1.5" />
            </label>
            <label className={rotulo}>
              Oferta vence em
              <select value={t.expirar_ofertas_horas} onChange={(e) => mudar("expirar_ofertas_horas", Number(e.target.value))} className="campo mt-1.5">
                {[...new Set([6, 12, 24, 48, 72, t.expirar_ofertas_horas])].filter(Boolean).sort((a, b) => a - b).map((h) => (
                  <option key={h} value={h}>
                    {h} horas
                  </option>
                ))}
                <option value={0}>Nunca</option>
              </select>
            </label>
          </div>
          <button type="submit" disabled={salvando} className="btn-primario w-full">
            {salvando ? "Salvando..." : "Salvar"}
          </button>
        </form>
      )}
    </Gaveta>
  );
}
