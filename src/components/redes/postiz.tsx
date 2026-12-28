"use client";

import { useCallback, useEffect, useState } from "react";

interface CanalPostiz {
  id: string;
  nome: string;
  rede: string;
  identificador: string;
  avatar: string;
  suportado: boolean;
  bloqueado: boolean;
}

interface EstadoPostiz {
  configurado: boolean;
  endpoint: string;
  chave: string;
  erro: string;
  canais: CanalPostiz[];
  destinos: Array<{ canal_id: string; jid: string; nome: string; rede: string; hoje: number; erros_hoje: number }>;
}

/** Postiz self-hosted (alternativa local ao Buffer): configuracao, canais e ligar/desligar na esteira. */
export function PostizSecao() {
  const [estado, setEstado] = useState<EstadoPostiz | null>(null);
  const [endpoint, setEndpoint] = useState("http://127.0.0.1:4007/api/public/v1");
  const [chave, setChave] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await fetch("/api/postiz");
      if (!r.ok) return;
      const d = (await r.json()) as EstadoPostiz;
      setEstado(d);
      if (d.endpoint) setEndpoint(d.endpoint);
    } catch {
      /* painel fora do ar */
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function acao(nome: string, corpo: Record<string, unknown>, sucesso: string) {
    setOcupado(nome + String(corpo.canal_id || ""));
    setAviso(null);
    try {
      const r = await fetch("/api/postiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: nome, ...corpo }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAviso({ ok: false, texto: d.erro || "Não deu certo." });
        return false;
      }
      setEstado(d as EstadoPostiz);
      setChave("");
      setAviso({ ok: true, texto: sucesso });
      return true;
    } catch {
      setAviso({ ok: false, texto: "Sem resposta do painel. Ele está rodando?" });
      return false;
    } finally {
      setOcupado("");
    }
  }

  const ligados = new Set(estado?.destinos.map((d) => d.canal_id) || []);

  return (
    <section className="mt-8">
      <h3>Postiz local (sem Buffer)</h3>
      <p className="dica mt-2 mb-5">
        O Postiz é o gerenciador de redes open source rodando na sua máquina (servicos/postiz, http://localhost:4007).
        Conecte suas redes dentro dele, gere a chave da API lá e cole aqui. Para o painel falar com o Postiz local,
        o <b>PEGA_PERMITIR_ENDPOINT_LOCAL=1</b> precisa estar no .env da raiz.
      </p>
      {aviso && (
        <p role="status" className={`dica mb-4 ${aviso.ok ? "is-ok" : "is-erro"}`}>
          {aviso.texto}
        </p>
      )}
      <form
        className="formu"
        onSubmit={async (e) => {
          e.preventDefault();
          await acao("salvar", { endpoint, chave: chave || undefined }, "Postiz conferido e salvo. Os canais dele estão logo abaixo.");
        }}
      >
        <label>
          Endereco da API do Postiz
          <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="http://127.0.0.1:4007/api/public/v1" spellCheck={false} autoCapitalize="none" autoComplete="off" className="campo" />
        </label>
        <label>
          Chave da API do Postiz{estado?.chave ? ` (salva: ${estado.chave})` : ""}
          <input value={chave} onChange={(e) => setChave(e.target.value)} type="password" autoComplete="off" placeholder={estado?.configurado ? "Vazia = manter a atual" : "Cole a chave das configuracoes do Postiz"} className="campo" />
        </label>
        <button type="submit" className="fn-bot is-forte" disabled={!!ocupado}>
          {ocupado === "salvar" ? "Conferindo" : "Salvar e conferir"}
        </button>
      </form>

      {estado?.erro && <p role="alert" className="dica is-erro mt-4">{estado.erro}</p>}

      {estado && estado.canais.length > 0 && (
        <div className="linhas mt-6">
          <ul>
            {estado.canais.map((c) => {
              const ligado = ligados.has(c.id);
              return (
                <li key={c.id}>
                  <span className="min-w-0">
                    <b className="block truncate">{c.nome}</b>
                    <small className={c.bloqueado ? "text-erro" : "num"}>
                      {c.bloqueado ? "Reconectar no Postiz" : !c.suportado ? "Rede ainda nao suportada" : ligado ? "No funil" : "Fora do funil"} · {c.identificador}
                    </small>
                  </span>
                  <span className="linhas-fim">
                    {ligado ? (
                      <button type="button" className="is-perigo" disabled={!!ocupado} onClick={() => acao("desligar", { canal_id: c.id }, "Canal tirado do funil.")}>
                        Desligar
                      </button>
                    ) : (
                      <button type="button" disabled={!!ocupado || !c.suportado || c.bloqueado} onClick={() => acao("ligar", { canal_id: c.id }, "Canal ligado no funil.")}>
                        Ligar
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
