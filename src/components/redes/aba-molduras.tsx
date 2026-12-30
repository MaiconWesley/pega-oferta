"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Zap } from "lucide-react";
import {
  TrocarExemplo,
  type Acao,
  type ConfigMolduras,
  type Estado,
  type PerfilMoldura,
  type PosicaoLogoMoldura,
} from "./comum";

const CORES = ["#b45309", "#e11d48", "#db2777", "#7c3aed", "#2563eb", "#0891b2", "#059669", "#0f0f0f"];
const POSICOES: Array<[PosicaoLogoMoldura, string]> = [
  ["topo-esquerda", "Topo, esquerda"],
  ["topo-centro", "Topo, centro"],
  ["topo-direita", "Topo, direita"],
  ["base-esquerda", "Base, esquerda"],
  ["base-centro", "Base, centro"],
  ["base-direita", "Base, direita"],
];

/** Um perfil de moldura: cor, espessura, logo, relampago e previa ao vivo. */
function Perfil({
  qual,
  titulo,
  explicacao,
  perfil,
  mudar,
  ofertaId,
  avisar,
}: {
  qual: "padrao" | "exclusiva";
  titulo: string;
  explicacao: string;
  perfil: PerfilMoldura;
  mudar: (p: PerfilMoldura) => void;
  ofertaId?: string;
  avisar: (texto: string) => void;
}) {
  const [previa, setPrevia] = useState("");
  const [gerando, setGerando] = useState(false);
  const urlAtual = useRef("");

  // Previa ao vivo: refaz 500ms depois da ultima mudanca
  useEffect(() => {
    const t = setTimeout(async () => {
      setGerando(true);
      try {
        const r = await fetch("/api/molduras/previa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ perfil, qual, oferta_id: ofertaId }),
        });
        if (!r.ok) return;
        const url = URL.createObjectURL(await r.blob());
        if (urlAtual.current) URL.revokeObjectURL(urlAtual.current);
        urlAtual.current = url;
        setPrevia(url);
      } finally {
        setGerando(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [perfil, qual, ofertaId]);

  function escolherLogo(arquivo: File | undefined) {
    if (!arquivo) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(arquivo.type)) return avisar("Use um logo em PNG, JPG, WebP ou SVG.");
    if (arquivo.size > 512 * 1024) return avisar("Logo grande demais (máximo 512 KB).");
    const leitor = new FileReader();
    leitor.onload = () => mudar({ ...perfil, logo: String(leitor.result || ""), logo_ligado: true });
    leitor.readAsDataURL(arquivo);
  }

  const interruptor = (campo: "ligada" | "logo_ligado" | "relampago", rotulo: string) => (
    <label className="flex cursor-pointer items-center gap-2.5 text-[15px]">
      <input
        type="checkbox"
        checked={perfil[campo]}
        onChange={(e) => mudar({ ...perfil, [campo]: e.target.checked })}
        className="h-5 w-5 accent-[#c2410c]"
      />
      {rotulo}
    </label>
  );

  return (
    <section aria-label={titulo} className="min-w-0">
      <h3 className="text-[17px] font-bold">{titulo}</h3>
      <p className="dica">{explicacao}</p>
      <div className="mt-3 flex flex-col gap-3">
        {interruptor("ligada", "Moldura ligada (automática)")}
        {interruptor("relampago", "Oferta relâmpago (etiqueta e raiozinhos)")}
      </div>

      <p className="dica" style={{ marginTop: 14 }}>Cor da moldura</p>
      <div className="arte-cores">
        {CORES.map((c) => (
          <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={perfil.cor === c} onClick={() => mudar({ ...perfil, cor: c })} style={{ background: c }} />
        ))}
        <label title="Outra cor" aria-pressed={!CORES.includes(perfil.cor)} style={CORES.includes(perfil.cor) ? undefined : { background: perfil.cor }}>
          <input type="color" value={perfil.cor} onChange={(e) => mudar({ ...perfil, cor: e.target.value })} aria-label="Outra cor" />
          {CORES.includes(perfil.cor) && "+"}
        </label>
      </div>

      <p className="dica" style={{ marginTop: 14 }}>
        Espessura: <b className="num">{perfil.espessura}px</b> (numa foto de 1080)
      </p>
      <input
        type="range"
        min={8}
        max={120}
        step={2}
        value={perfil.espessura}
        onChange={(e) => mudar({ ...perfil, espessura: Number(e.target.value) })}
        aria-label={`Espessura da ${titulo}`}
        className="regua"
      />

      <div className="mt-4 flex flex-col gap-3">
        {interruptor("logo_ligado", "Logo na moldura")}
      </div>
      <div className="botoes">
        {perfil.logo && <img src={perfil.logo} alt="Seu logo" className="arte-logo" />}
        <label className="fn-bot cursor-pointer">
          <ImagePlus className="h-4 w-4" /> {perfil.logo ? "Trocar logo" : "Pôr logo"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => escolherLogo(e.target.files?.[0])} />
        </label>
        {perfil.logo && (
          <button type="button" className="fn-bot is-perigo" onClick={() => mudar({ ...perfil, logo: "", logo_ligado: false })}>
            Tirar logo
          </button>
        )}
      </div>
      {perfil.logo_ligado && perfil.logo && (
        <label className="mt-3 block text-[15px]">
          Posição do logo
          <select
            value={perfil.logo_posicao}
            onChange={(e) => mudar({ ...perfil, logo_posicao: e.target.value as PosicaoLogoMoldura })}
            className="campo"
            aria-label={`Posição do logo na ${titulo}`}
          >
            {POSICOES.map(([id, rotulo]) => (
              <option key={id} value={id}>{rotulo}</option>
            ))}
          </select>
        </label>
      )}

      <div className="mt-5 overflow-hidden rounded-[18px] bg-rebaixo" style={{ aspectRatio: "1 / 1" }}>
        {previa ? (
          <img src={previa} alt={`Prévia da ${titulo}`} className={`h-full w-full object-cover transition-opacity duration-300 ${gerando ? "opacity-70" : "opacity-100"}`} />
        ) : (
          <span className="grid h-full place-items-center text-[13px] opacity-60">Gerando prévia...</span>
        )}
      </div>
      {!perfil.ligada && <p className="dica">Desligada: a prévia mostra como ficaria, mas nada sai emoldurado por ela.</p>}
    </section>
  );
}

export function AbaMolduras({
  estado,
  molduras,
  setMolduras,
  acao,
  ocupado,
  avisar,
}: {
  estado: Estado;
  molduras: ConfigMolduras;
  setMolduras: (m: ConfigMolduras) => void;
  acao: Acao;
  ocupado: string;
  avisar: (texto: string) => void;
}) {
  const [indice, setIndice] = useState(0);
  const exemplo = estado.exemplos[indice];
  const salvo = JSON.stringify(molduras) === JSON.stringify(estado.molduras);

  return (
    <div>
      <p className="dica">
        A foto gerada para postar (post quadrado e arte do Instagram, story e post) sai com a moldura ao redor,
        sem cortar o produto. Produto enviado pelo app Android Lançar Oferta ou pela extensão coletora oficial
        (começo da fila) usa a <b>Moldura Exclusiva</b>; os demais usam a <b>Moldura Padrão</b>. Se a exclusiva
        estiver desligada, o produto exclusivo usa a padrão. Na tela de cada oferta dá para escolher a moldura
        daquele produto, e a escolha manual vence a automática.
      </p>
      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <Perfil
          qual="padrao"
          titulo="Moldura Padrão"
          explicacao="Para os produtos comuns, coletados das fontes."
          perfil={molduras.padrao}
          mudar={(p) => setMolduras({ ...molduras, padrao: p })}
          ofertaId={exemplo?.id}
          avisar={avisar}
        />
        <Perfil
          qual="exclusiva"
          titulo="Moldura Exclusiva"
          explicacao="Só para produto exclusivo: app Android Lançar Oferta e extensão coletora oficial."
          perfil={molduras.exclusiva}
          mudar={(p) => setMolduras({ ...molduras, exclusiva: p })}
          ofertaId={exemplo?.id}
          avisar={avisar}
        />
      </div>
      <TrocarExemplo exemplos={estado.exemplos} indice={indice} trocar={setIndice} />
      <p className="dica mt-4 flex items-center gap-1.5">
        <Zap className="h-4 w-4" /> Com a oferta relâmpago ligada, a moldura ganha a etiqueta amarela e raiozinhos ao redor.
      </p>

      {!salvo && (
        <div className="guardar">
          <button type="button" className="fn-bot" onClick={() => setMolduras(estado.molduras)}>
            Desfazer
          </button>
          <button
            type="button"
            className="fn-bot is-forte"
            disabled={!!ocupado}
            onClick={() => acao("salvar_molduras", { molduras }, "Salvo. As próximas fotos de postagem saem assim.")}
          >
            {ocupado === "salvar_molduras" ? "Salvando" : "Salvar molduras"}
          </button>
        </div>
      )}
    </div>
  );
}
