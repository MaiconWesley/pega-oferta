"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Save, Store } from "lucide-react";
import type { ConfigVitrinePublica } from "@/lib/vitrine-publica";

const CORES: Array<{ chave: keyof ConfigVitrinePublica["cores"]; nome: string }> = [
  { chave: "primaria", nome: "Cor principal" },
  { chave: "destaque", nome: "Destaque" },
  { chave: "fundo", nome: "Fundo" },
  { chave: "texto", nome: "Texto" },
  { chave: "botao", nome: "Botão" },
];

const campo: React.CSSProperties = { display: "grid", gap: 4, fontSize: 14 };
const entrada: React.CSSProperties = {
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--borda, #d8d2e0)",
  background: "var(--fundo-cartao, #fff)",
  color: "inherit",
  width: "100%",
};

export default function EditarVitrinePage() {
  const [config, setConfig] = useState<ConfigVitrinePublica | null>(null);
  const [site, setSite] = useState("");
  const [fonte, setFonte] = useState("");
  const [publicacaoLigada, setPublicacaoLigada] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [recado, setRecado] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    fetch("/api/vitrine-publica")
      .then((r) => r.json())
      .then((d) => {
        setConfig(d.config);
        setSite(d.site || "");
        setFonte(d.fonte || "");
        setPublicacaoLigada(Boolean(d.publicacaoLigada));
      })
      .catch(() => setRecado({ ok: false, texto: "Não consegui carregar a configuração da vitrine." }));
  }, []);

  if (!config) return <p style={{ padding: 24 }}>Carregando a edição da vitrine…</p>;

  const mudar = (parte: Partial<ConfigVitrinePublica>) => setConfig({ ...config, ...parte });

  async function salvar() {
    setSalvando(true);
    setRecado(null);
    try {
      const r = await fetch("/api/vitrine-publica", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || "erro");
      if (d.config) setConfig(d.config);
      setRecado(
        d.publicada
          ? { ok: true, texto: "Salvo e publicado na vitrine pública." }
          : { ok: false, texto: d.detalhe || "Salvo neste painel, mas ainda não publicado no site." }
      );
    } catch {
      setRecado({ ok: false, texto: "Não consegui salvar. Confira a conexão e tente de novo." });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div style={{ padding: 24, display: "grid", gap: 20, maxWidth: 860 }}>
      <header style={{ display: "grid", gap: 6 }}>
        <h1 style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 24, margin: 0 }}>
          <Store aria-hidden /> Editar vitrine
        </h1>
        <p style={{ margin: 0, opacity: 0.85 }}>
          Banner, cores, estilo e redes da vitrine pública{site ? <> em <a href={site} target="_blank" rel="noreferrer">{site.replace("https://", "")} <ExternalLink size={13} aria-hidden /></a></> : null}.
          A lista de produtos continua vindo do CSV de papelaria, atualizada nas rodadas.
        </p>
        <p style={{ margin: 0, opacity: 0.85 }}>
          {publicacaoLigada
            ? "Publicação ligada: ao salvar, a mudança vai para o site."
            : "Publicação ainda não ligada: ao salvar, fica guardado neste painel até ligar o KV e o token do site."}
          {fonte ? ` Fonte atual no site: ${fonte === "compartilhada" ? "configuração publicada" : "padrão do site"}.` : ""}
        </p>
      </header>

      <section style={{ display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Banner</h2>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
          <input
            type="checkbox"
            checked={config.banner.mostrar}
            onChange={(e) => mudar({ banner: { ...config.banner, mostrar: e.target.checked } })}
          />
          Mostrar o banner no topo da vitrine
        </label>
        <label style={campo}>
          Título
          <input style={entrada} value={config.banner.titulo} maxLength={120} onChange={(e) => mudar({ banner: { ...config.banner, titulo: e.target.value } })} />
        </label>
        <label style={campo}>
          Subtítulo
          <input style={entrada} value={config.banner.subtitulo} maxLength={240} onChange={(e) => mudar({ banner: { ...config.banner, subtitulo: e.target.value } })} />
        </label>
        <label style={campo}>
          Imagem do banner (endereço https)
          <input style={entrada} value={config.banner.imagem.startsWith("data:") ? "" : config.banner.imagem} placeholder={config.banner.imagem.startsWith("data:") ? "Imagem enviada guardada" : "https://…"} onChange={(e) => mudar({ banner: { ...config.banner, imagem: e.target.value } })} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={campo}>
            Link do banner
            <input style={entrada} value={config.banner.link} onChange={(e) => mudar({ banner: { ...config.banner, link: e.target.value } })} />
          </label>
          <label style={campo}>
            Texto do botão
            <input style={entrada} value={config.banner.botaoTexto} maxLength={40} onChange={(e) => mudar({ banner: { ...config.banner, botaoTexto: e.target.value } })} />
          </label>
        </div>
      </section>

      <section style={{ display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Estilo e cores</h2>
        <label style={campo}>
          Estilo dos produtos
          <select style={entrada} value={config.estilo} onChange={(e) => mudar({ estilo: e.target.value as ConfigVitrinePublica["estilo"] })}>
            <option value="classico">Clássico</option>
            <option value="grande">Grande</option>
            <option value="lista">Lista</option>
          </select>
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
          {CORES.map(({ chave, nome }) => (
            <label key={chave} style={campo}>
              {nome}
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="color"
                  value={config.cores[chave]}
                  onChange={(e) => mudar({ cores: { ...config.cores, [chave]: e.target.value } })}
                  aria-label={nome}
                />
                <code>{config.cores[chave]}</code>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section style={{ display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Redes sociais</h2>
        <p style={{ margin: 0, opacity: 0.85, fontSize: 14 }}>O botão flutuante da vitrine mostra as redes com link preenchido.</p>
        {config.redes.map((rede, i) => (
          <label key={`${rede.nome}-${i}`} style={campo}>
            {rede.nome}
            <input
              style={entrada}
              value={rede.link}
              placeholder="https://…"
              onChange={(e) => {
                const redes = config.redes.map((r, j) => (j === i ? { ...r, link: e.target.value } : r));
                mudar({ redes });
              }}
            />
          </label>
        ))}
        {config.redes.length === 0 && <p style={{ margin: 0, opacity: 0.85 }}>Nenhuma rede carregada do site ainda.</p>}
      </section>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="fn-bot is-forte" onClick={salvar} disabled={salvando}>
          <Save size={16} aria-hidden /> {salvando ? "Salvando…" : "Salvar vitrine"}
        </button>
        {recado && <span role="status" style={{ color: recado.ok ? "#1b7a43" : "#b00020" }}>{recado.texto}</span>}
      </div>
    </div>
  );
}
