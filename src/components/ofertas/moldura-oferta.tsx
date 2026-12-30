"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Frame, Save } from "lucide-react";
import type { Avisar } from "@/components/funil/comum";

type Escolha = "" | "nenhuma" | "padrao" | "exclusiva";

interface EstadoMoldura {
  moldura_manual: string;
  moldura_relampago: number;
  exclusiva: boolean;
  resolvida: "padrao" | "exclusiva" | null;
  relampago_resolvido: boolean;
  tem_foto_salva: boolean;
}

/**
 * Moldura manual deste produto: escolher nenhuma/padrao/exclusiva (ou voltar
 * para a automatica), relampago so dele, gerar a foto emoldurada com previa,
 * salvar como foto de postagem e baixar. A escolha manual vence a automatica.
 */
export function MolduraDaOferta({ ofertaId, avisar }: { ofertaId: string; avisar: Avisar }) {
  const [estado, setEstado] = useState<EstadoMoldura | null>(null);
  const [escolha, setEscolha] = useState<Escolha>("");
  const [relampago, setRelampago] = useState<boolean | null>(null);
  const [previa, setPrevia] = useState("");
  const [ocupado, setOcupado] = useState("");
  const urlAtual = useRef("");

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/ofertas/${encodeURIComponent(ofertaId)}/moldura`);
    if (!r.ok) return;
    const d = (await r.json()) as EstadoMoldura;
    setEstado(d);
    setEscolha((d.moldura_manual || "") as Escolha);
    setRelampago(d.moldura_relampago === 1 ? true : d.moldura_relampago === 0 ? false : null);
  }, [ofertaId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function gerarPrevia() {
    setOcupado("previa");
    try {
      const r = await fetch(`/api/ofertas/${encodeURIComponent(ofertaId)}/moldura`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "previa", moldura: escolha, relampago }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        avisar(d.erro || "Não deu para gerar a prévia.", false);
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      if (urlAtual.current) URL.revokeObjectURL(urlAtual.current);
      urlAtual.current = url;
      setPrevia(url);
    } finally {
      setOcupado("");
    }
  }

  async function salvar() {
    setOcupado("salvar");
    try {
      const r = await fetch(`/api/ofertas/${encodeURIComponent(ofertaId)}/moldura`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "salvar", moldura: escolha, relampago }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        avisar(d.erro || "Não deu para salvar a moldura.", false);
        return;
      }
      setEstado(d as EstadoMoldura);
      avisar(
        escolha === "padrao" || escolha === "exclusiva"
          ? "Foto emoldurada salva: é ela que sai na postagem deste produto."
          : escolha === "nenhuma"
            ? "Salvo: este produto sai sem moldura."
            : "Salvo: este produto volta para a moldura automática.",
        true
      );
    } finally {
      setOcupado("");
    }
  }

  if (!estado) return null;
  const automatica = estado.resolvida
    ? `Automática hoje: moldura ${estado.resolvida === "exclusiva" ? "exclusiva" : "padrão"}${estado.relampago_resolvido ? ", com oferta relâmpago" : ""}.`
    : "Automática hoje: sem moldura (nenhum perfil ligado vale para ele).";

  return (
    <section aria-label="Moldura da foto" className="mt-6">
      <h4 className="flex items-center gap-2 text-[15px] font-bold">
        <Frame className="h-4 w-4" /> Moldura da foto
        {estado.exclusiva && <span className="rounded-full bg-rebaixo px-2 py-0.5 text-[12px] font-semibold">produto exclusivo</span>}
      </h4>
      <p className="dica">
        {automatica} A escolha aqui é só deste produto e vence a automática. Configure os perfis em Redes → Contas → Molduras.
      </p>
      <div role="radiogroup" aria-label="Moldura deste produto" className="troca" style={{ marginTop: 10 }}>
        {(
          [
            ["", "Automática"],
            ["nenhuma", "Nenhuma"],
            ["padrao", "Padrão"],
            ["exclusiva", "Exclusiva"],
          ] as Array<[Escolha, string]>
        ).map(([id, rotulo]) => (
          <button key={id || "auto"} type="button" role="radio" aria-checked={escolha === id} onClick={() => setEscolha(id)}>
            {rotulo}
          </button>
        ))}
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-[15px]">
        <input
          type="checkbox"
          checked={relampago ?? estado.relampago_resolvido}
          onChange={(e) => setRelampago(e.target.checked)}
          className="h-5 w-5 accent-[#c2410c]"
        />
        Oferta relâmpago neste produto (etiqueta e raiozinhos)
      </label>
      <div className="botoes">
        <button type="button" className="fn-bot" disabled={Boolean(ocupado)} onClick={gerarPrevia}>
          <Frame className="h-4 w-4" /> {ocupado === "previa" ? "Gerando" : "Gerar foto emoldurada"}
        </button>
        <button type="button" className="fn-bot is-forte" disabled={Boolean(ocupado)} onClick={salvar}>
          <Save className="h-4 w-4" /> {ocupado === "salvar" ? "Salvando" : "Salvar como foto de postagem"}
        </button>
        <a href={`/api/ofertas/${encodeURIComponent(ofertaId)}/moldura?baixar=1`} className="fn-bot">
          <Download className="h-4 w-4" /> Baixar foto
        </a>
      </div>
      {previa && (
        <div className="mt-4 max-w-[360px] overflow-hidden rounded-[18px] bg-rebaixo" style={{ aspectRatio: "1 / 1" }}>
          <img src={previa} alt="Prévia da foto emoldurada" className="h-full w-full object-cover" />
        </div>
      )}
      {estado.tem_foto_salva && !previa && <p className="dica">Já existe uma foto emoldurada salva para este produto.</p>}
    </section>
  );
}
