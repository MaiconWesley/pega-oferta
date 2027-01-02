const $ = (id) => document.getElementById(id);
const enviar = (msg) => chrome.runtime.sendMessage(msg);

async function atualizar() {
  const r = await enviar({ tipo: "ESTADO" });
  if (!r.ok) { $("estado").textContent = "Erro: " + r.erro; return; }
  const { cfg, alarmes, importando } = r;
  if (document.activeElement !== $("csvUrl")) $("csvUrl").value = cfg.csvUrl || "";
  $("automatico").checked = !!cfg.automatico;
  $("pausar").textContent = cfg.pausado ? "▶ Retomar automação" : "⏸ Pausar automação";
  const prox = alarmes.length ? alarmes.map((t) => new Date(t).toLocaleString("pt-BR")).join("\n") : "—";
  $("estado").textContent =
    `${cfg.pausado ? "⏸ PAUSADA" : cfg.automatico ? "🟢 Automático ligado (07:00/17:00)" : "⚪ Automático desligado"}` +
    (importando ? "\n⏳ Importando agora…" : "") +
    `\nPróximas: ${prox}` +
    `\nÚltima importação: ${cfg.ultimaImportacao ? new Date(cfg.ultimaImportacao).toLocaleString("pt-BR") : "nenhuma"}`;
  $("logs").innerHTML = (cfg.logs || []).map((l) =>
    `<div class="${l.tipo}">${new Date(l.t).toLocaleTimeString("pt-BR")} ${l.msg.replace(/</g, "&lt;")}</div>`).join("") || "Sem registros ainda.";
}

async function acao(btn, fn) {
  btn.disabled = true;
  try {
    const r = await fn();
    if (!r.ok) alert("Erro: " + (r.erro || r.motivo || "falhou"));
    else if (r.pins) alert(`OK: ${r.pins} Pins.`);
  } catch (e) { alert("Erro: " + e.message); }
  btn.disabled = false;
  atualizar();
}

async function pedirPermissaoUrl(url) {
  try {
    const origem = new URL(url).origin + "/*";
    if (!(await chrome.permissions.contains({ origins: [origem] }))) {
      await chrome.permissions.request({ origins: [origem] });
    }
  } catch (e) { /* URL inválida: o background reporta */ }
}

$("salvar").onclick = () => acao($("salvar"), async () => {
  await pedirPermissaoUrl($("csvUrl").value);
  return enviar({ tipo: "SALVAR", csvUrl: $("csvUrl").value.trim(), automatico: $("automatico").checked, horarios: ["07:00", "17:00"] });
});
$("testar").onclick = () => acao($("testar"), async () => {
  await pedirPermissaoUrl($("csvUrl").value);
  await enviar({ tipo: "SALVAR", csvUrl: $("csvUrl").value.trim(), automatico: $("automatico").checked, horarios: ["07:00", "17:00"] });
  return enviar({ tipo: "TESTAR_DOWNLOAD" });
});
$("diagnostico").onclick = () => acao($("diagnostico"), () => enviar({ tipo: "DIAGNOSTICO" }));
$("importar").onclick = () => acao($("importar"), async () => {
  await pedirPermissaoUrl($("csvUrl").value);
  await enviar({ tipo: "SALVAR", csvUrl: $("csvUrl").value.trim(), automatico: $("automatico").checked, horarios: ["07:00", "17:00"] });
  return enviar({ tipo: "IMPORTAR", forcar: $("forcar").checked });
});
$("pausar").onclick = () => acao($("pausar"), async () => {
  const r = await enviar({ tipo: "ESTADO" });
  return enviar({ tipo: "PAUSAR", pausado: !(r.cfg && r.cfg.pausado) });
});
$("arquivo").onchange = async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  const texto = await f.text();
  acao($("importar"), () => enviar({ tipo: "IMPORTAR", forcar: $("forcar").checked, csvManual: { texto, filename: f.name } }));
};

atualizar();
setInterval(atualizar, 3000);
