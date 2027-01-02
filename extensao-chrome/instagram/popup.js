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
  $("filaDriveId").value = cfg.filaDriveId || "";
  $("intervaloMin").value = cfg.intervaloMin;
  $("intervaloMax").value = cfg.intervaloMax;
  $("maxPorRodada").value = cfg.maxPorRodada;
  $("maxPorDia").value = cfg.maxPorDia || 5;
  $("pausaMinSeg").value = cfg.pausaMinSeg;
  $("pausaMaxSeg").value = cfg.pausaMaxSeg;
  $("horaInicio").value = cfg.horaInicio;
  $("horaFim").value = cfg.horaFim;
  let texto = `Publicados pela extensão: ${estado.totalPublicados}`;
  if (estado.ultimaRodada) {
    texto += `\nÚltima rodada: ${estado.ultimaRodada.publicados} publicados` +
      (estado.ultimaRodada.erros.length
        ? `\nErros: ${estado.ultimaRodada.erros.join("; ")}` : "");
  }
  $("estado").textContent = texto;
}

$("pausar").addEventListener("click", async () => {
  const pausado = !!$("pausar").dataset.pausado;
  try {
    const r = await chrome.runtime.sendMessage(
      { tipo: pausado ? "retomar" : "pausar" });
    var aviso = r.pausado
      ? "Automação pausada. Nenhuma rodada nova começa; se houver uma em andamento, ela para entre itens."
      : r.ativo
        ? "Automação retomada: automático ligado, próxima verificação reagendada."
        : "Pausa retirada. O automático segue desligado (ligue e salve para rodar sozinha).";
  } catch (e) {
    var aviso = `Erro ao falar com a extensão: ${e.message}.`;
  }
  await carregar().catch(() => {});
  $("estado").textContent = aviso;
});

$("salvar").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({
    tipo: "salvar-config",
    config: {
      ativo: $("ativo").checked,
      filaDriveId: $("filaDriveId").value.trim(),
      intervaloMin: Number($("intervaloMin").value) || 90,
      intervaloMax: Number($("intervaloMax").value) || 180,
      maxPorRodada: Number($("maxPorRodada").value) || 1,
      maxPorDia: Number($("maxPorDia").value) || 5,
      pausaMinSeg: Number($("pausaMinSeg").value) || 120,
      pausaMaxSeg: Number($("pausaMaxSeg").value) || 300,
      horaInicio: Number($("horaInicio").value) || 4,
      horaFim: Number($("horaFim").value) || 23,
    },
  });
  $("estado").textContent = "Configuração salva.";
  carregar();
});

$("rodar").addEventListener("click", async () => {
  $("estado").textContent = "Publicando... não feche o Chrome.";
  try {
    const r = await chrome.runtime.sendMessage({ tipo: "rodar-agora" });
    $("estado").textContent = r.ok
      ? `Rodada concluída: ${r.publicados} publicados.` +
        (r.erros.length ? `\nErros: ${r.erros.join("; ")}` : "")
      : `Não rodou: ${r.motivo}`;
  } catch (e) {
    $("estado").textContent =
      `Erro ao falar com a extensão: ${e.message}. ` +
      "Recarregue a extensão em chrome://extensions e tente de novo.";
  }
  carregar().catch(() => {});
});

carregar().catch((e) => {
  $("estado").textContent =
    `Erro ao carregar: ${e.message}. Recarregue a extensão em chrome://extensions.`;
});
