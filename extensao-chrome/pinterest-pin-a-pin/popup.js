const $ = (id) => document.getElementById(id);

async function carregar() {
  const estado = await chrome.runtime.sendMessage({ tipo: "estado" });
  const cfg = estado.config;
  $("ativo").checked = cfg.ativo;
  const pausado = !!estado.pausado;
  const status = $("statusAutomacao");
  status.className = pausado ? "pausada" : (cfg.ativo ? "rodando" : "");
  status.textContent = pausado
    ? "⏸ Automação pausada" + (estado.rodando ? " (para ao fim do item atual)" : "")
    : cfg.ativo ? "🟢 Automação rodando" : "⚪ Automático desligado";
  const btnPausar = $("pausar");
  btnPausar.textContent = pausado ? "▶ Retomar automação" : "⏸ Pausar automação";
  btnPausar.className = pausado ? "pausada" : "secundario";
  btnPausar.dataset.pausado = pausado ? "1" : "";
  $("rodar").disabled = pausado;
  $("planilhaId").value = cfg.planilhaId || "";
  $("pastaPapelaria").value = cfg.pastaPapelaria || "Papelaria";
  $("intervaloMin").value = cfg.intervaloMin;
  $("intervaloMax").value = cfg.intervaloMax;
  $("maxPorDia").value = cfg.maxPorDia || 80;
  let texto = `Produtos completos: ${estado.produtosCompletos} (${estado.totalPublicados} Pins) · hoje: ${estado.pinsHoje} Pins · importados: ${estado.importados}`;
  if (estado.proximaVerificacao && cfg.ativo && !pausado)
    texto += `\nPróximo produto: ~${new Date(estado.proximaVerificacao).toLocaleTimeString("pt-BR")}`;
  if (estado.ultimaRodada) {
    texto += `\nÚltima rodada: ${estado.ultimaRodada.produtos || 0} produto(s), ${estado.ultimaRodada.publicados} Pin(s)` +
      (estado.ultimaRodada.erros.length ? `\nErros: ${estado.ultimaRodada.erros.join("; ")}` : "");
  }
  if (estado.etapaAtual)
    texto += `\nEtapa: ${estado.etapaAtual.etapa} (${new Date(estado.etapaAtual.quando).toLocaleTimeString("pt-BR")})`;
  if (estado.historicoErros && estado.historicoErros.length)
    texto += `\nÚltimos erros:\n- ${estado.historicoErros.slice(0, 3).map(e => e.erro).join("\n- ")}`;
  $("estado").textContent = texto;
}

$("pausar").addEventListener("click", async () => {
  const pausado = !!$("pausar").dataset.pausado;
  try {
    const r = await chrome.runtime.sendMessage({ tipo: pausado ? "retomar" : "pausar" });
    var aviso = r.pausado
      ? "Automação pausada. Nenhum produto novo começa; se houver um em andamento, para entre Pins."
      : r.ativo
        ? "Automação retomada: próximo produto em horário aleatório (12–20 min)."
        : "Pausa retirada. O automático segue desligado (ligue e salve para rodar sozinha).";
  } catch (e) { var aviso = `Erro ao falar com a extensão: ${e.message}.`; }
  await carregar().catch(() => {});
  $("estado").textContent = aviso;
});

$("salvar").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({
    tipo: "salvar-config",
    config: {
      ativo: $("ativo").checked,
      planilhaId: $("planilhaId").value.trim(),
      usarPlanilha: true,
      pastaPapelaria: $("pastaPapelaria").value.trim() || "Papelaria",
      intervaloMin: Number($("intervaloMin").value) || 12,
      intervaloMax: Number($("intervaloMax").value) || 20,
      maxPorDia: Number($("maxPorDia").value) || 80,
    },
  });
  $("estado").textContent = "Configuração salva.";
  carregar();
});

$("testar").addEventListener("click", async () => {
  $("estado").textContent = "Lendo planilha/importação (sem publicar)…";
  try {
    const r = await chrome.runtime.sendMessage({ tipo: "testar-planilha" });
    $("estado").textContent = r.ok
      ? `Leitura ok: ${r.total} produto(s), ${r.pendentes} pendente(s).` +
        (r.exemplos.length ? `\nEx.: ${r.exemplos.join(" | ")}` : "") +
        (r.erros.length ? `\nErros: ${r.erros.join("; ")}` : "")
      : `Erro: ${r.erro}`;
  } catch (e) { $("estado").textContent = `Erro: ${e.message}`; }
});

// Importação local: CSV (nome,link[,imagem]) ou JSON (lista de objetos)
function parseCSV(texto) {
  const linhas = []; let campo = "", linha = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') aspas = false; else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ",") { linha.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some(c => c.trim())) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some(c => c.trim())) linhas.push(linha);
  return linhas;
}
$("arquivoImportar").addEventListener("change", async (ev) => {
  const arquivo = ev.target.files[0];
  if (!arquivo) return;
  try {
    const texto = (await arquivo.text()).replace(/^\uFEFF/, "");
    let itens;
    if (arquivo.name.endsWith(".json") || texto.trim().startsWith("[")) {
      const dados = JSON.parse(texto);
      itens = Array.isArray(dados) ? dados : dados.itens || [];
    } else {
      const linhas = parseCSV(texto);
      const cab = (linhas[0] || []).map(c => c.trim().toLowerCase());
      const temCab = cab.some(c => /nome|link|titulo|produto|url/.test(c));
      const idx = (nomes, padrao) => { const i = cab.findIndex(c => nomes.some(n => c.includes(n))); return i >= 0 ? i : padrao; };
      const iNome = temCab ? idx(["nome", "titulo", "produto"], 0) : 0;
      const iLink = temCab ? idx(["link", "url"], 1) : 1;
      const iImg = temCab ? idx(["imagem", "image", "foto"], -1) : -1;
      itens = linhas.slice(temCab ? 1 : 0).map(l => ({
        nome: l[iNome], link: l[iLink],
        imagens: iImg >= 0 && l[iImg] ? l[iImg].split(/[;| ]+/).filter(Boolean) : [],
      }));
    }
    const r = await chrome.runtime.sendMessage({ tipo: "importar", itens });
    $("estado").textContent = `Importados ${r.importados} produto(s) novos (total importado: ${r.total}).`;
  } catch (e) { $("estado").textContent = `Erro ao importar: ${e.message}`; }
  ev.target.value = "";
  carregar().catch(() => {});
});

$("diagnostico").addEventListener("click", async () => {
  $("estado").textContent = "Abrindo Criar Pin e inspecionando (não publica)…";
  try {
    const r = await chrome.runtime.sendMessage({ tipo: "diagnostico" });
    $("estado").textContent = r.ok
      ? `Diagnóstico ok\nURL: ${r.url}\nUpload: ${r.upload ? "achado" : "NÃO achado"} · prévia: ${r.previa ? "sim" : "não"} · rascunhos abertos: ${r.rascunhosAberto ? "sim" : "não"}\nTítulo: ${r.titulo}\nDescrição: ${r.descricao}\nLink: ${r.link}\nPasta atual: ${r.pastaAtual}\nPublicar: ${r.publicar}\nCampos: ${r.campos.join(" | ")}\nBotões: ${r.botoes.join(" | ")}`
      : `Diagnóstico falhou: ${r.erro}`;
  } catch (e) { $("estado").textContent = `Erro: ${e.message}`; }
});

$("rodar").addEventListener("click", async () => {
  const atualizar = setInterval(() => carregar().catch(() => {}), 4000);
  $("estado").textContent = "Publicando 1 produto (2 Pins)… não feche o Chrome.";
  try {
    const r = await chrome.runtime.sendMessage({ tipo: "rodar-agora" });
    $("estado").textContent = r.ok
      ? `Rodada concluída: ${r.produtos || 0} produto(s), ${r.publicados} Pin(s).` +
        (r.erros.length ? `\nErros: ${r.erros.join("; ")}` : "")
      : `Não rodou: ${r.motivo}`;
  } catch (e) {
    $("estado").textContent =
      `Erro ao falar com a extensão: ${e.message}. Recarregue a extensão em chrome://extensions e tente de novo.`;
  }
  clearInterval(atualizar);
  carregar().catch(() => {});
});

carregar().catch((e) => {
  $("estado").textContent =
    `Erro ao carregar: ${e.message}. Recarregue a extensão em chrome://extensions.`;
});
