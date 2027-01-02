// Pinterest Bulk CSV — baixa o CSV gerado e importa em Configurações > Importar conteúdo.
// NUNCA importa o mesmo arquivo duas vezes (hash), a menos que forçado pelo popup.

const DEFAULTS = {
  csvUrl: "https://melinaebielachadinhos.mwms.com.br/pinterest-bulk.csv",
  automatico: false, // só liga pelo popup (aprovação do usuário)
  pausado: false,
  horarios: ["07:00", "17:00"],
  ultimoHashImportado: "",
  ultimaImportacao: "",
  logs: [],
};

let importando = false;

async function getCfg() {
  const c = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...c };
}
async function setCfg(patch) {
  await chrome.storage.local.set(patch);
}
async function log(msg, tipo = "info") {
  const cfg = await getCfg();
  const logs = [{ t: new Date().toISOString(), tipo, msg }, ...(cfg.logs || [])].slice(0, 60);
  await setCfg({ logs });
  console.log("[bulk]", msg);
}

// ---------- URL do CSV (Drive/site) ----------
function normalizarUrl(url) {
  const u = String(url || "").trim();
  let m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (m) return `https://drive.usercontent.google.com/download?id=${m[1]}&export=download`;
  m = u.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/);
  if (m) return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv`;
  return u;
}

function validarCsv(texto) {
  const linhas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) throw new Error("CSV vazio ou sem linhas de Pin.");
  const cab = linhas[0].toLowerCase();
  for (const col of ["title", "media url", "pinterest board"]) {
    if (!cab.includes(col)) throw new Error(`CSV sem a coluna obrigatória "${col}". Cabeçalho: ${linhas[0].slice(0, 120)}`);
  }
  const pins = linhas.length - 1;
  if (pins > 200) throw new Error(`CSV com ${pins} Pins passa do limite oficial de 200 por importação.`);
  return { pins, cabecalho: linhas[0] };
}

async function hashTexto(texto) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function baixarCsv(urlBruta) {
  const url = normalizarUrl(urlBruta);
  if (!/^https:\/\//i.test(url)) throw new Error("URL do CSV inválida (precisa começar com https://).");
  // cache-bust: arquivo novo do Drive/site nunca vem do cache
  const sep = url.includes("?") ? "&" : "?";
  const resp = await fetch(`${url}${sep}_=${Date.now()}`, { cache: "no-store", credentials: "include" });
  if (!resp.ok) throw new Error(`Download do CSV falhou: HTTP ${resp.status} em ${url}`);
  const texto = await resp.text();
  if (/^\s*</.test(texto)) throw new Error("A URL retornou HTML, não CSV (arquivo não publicado/compartilhado?).");
  const { pins } = validarCsv(texto);
  const nome = (url.split("/").pop() || "pinterest-bulk.csv").split("?")[0];
  return { texto, pins, hash: await hashTexto(texto), filename: /\.csv$/i.test(nome) ? nome : "pinterest-bulk.csv", url };
}

// ---------- Aba do Pinterest ----------
async function abrirImportarConteudo() {
  const url = "https://br.pinterest.com/settings/";
  const tabs = await chrome.tabs.query({ url: ["https://*.pinterest.com/settings/*", "https://*.pinterest.com.br/settings/*"] });
  let tab = tabs[0];
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true, url });
  } else {
    tab = await chrome.tabs.create({ url, active: true });
  }
  await esperarCarregar(tab.id, 30000);
  await sleep(1500); // React montar
  return tab.id;
}
function esperarCarregar(tabId, timeout) {
  return new Promise((resolve, reject) => {
    const fim = setTimeout(() => { chrome.tabs.onUpdated.removeListener(fn); reject(new Error("Página do Pinterest demorou demais para carregar.")); }, timeout);
    const fn = (id, info) => {
      if (id === tabId && info.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(fn); resolve(); }
    };
    chrome.tabs.onUpdated.addListener(fn);
    chrome.tabs.get(tabId, (t) => { if (t && t.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(fn); resolve(); } });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function enviarParaAba(tabId, mensagem) {
  try {
    return await chrome.tabs.sendMessage(tabId, mensagem);
  } catch (e) {
    // content script pode não ter injetado (aba antiga): injeta e tenta de novo
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    await sleep(600);
    return chrome.tabs.sendMessage(tabId, mensagem);
  }
}

// ---------- Fluxo principal ----------
async function importar({ origem = "botao", forcar = false, csvManual = null, dryRun = false } = {}) {
  if (importando) throw new Error("Já existe uma importação em andamento.");
  const cfg = await getCfg();
  if (cfg.pausado && origem === "automatico") { await log("Automático pausado — importação das " + new Date().toLocaleTimeString("pt-BR") + " ignorada.", "aviso"); return { ok: false, motivo: "pausado" }; }

  importando = true;
  try {
    await log(`Iniciando (${origem}${dryRun ? ", diagnóstico sem enviar" : ""})…`);
    let csv;
    if (csvManual) {
      const { pins } = validarCsv(csvManual.texto);
      csv = { ...csvManual, pins, hash: await hashTexto(csvManual.texto) };
      await log(`Arquivo manual: ${csv.filename} (${pins} Pins).`);
    } else {
      csv = await baixarCsv(cfg.csvUrl);
      await log(`CSV baixado: ${csv.pins} Pins de ${csv.url}`);
    }
    if (dryRun === "download") return { ok: true, pins: csv.pins, hash: csv.hash.slice(0, 12) };

    if (!forcar && !dryRun && csv.hash === cfg.ultimoHashImportado) {
      await log("Mesmo CSV da última importação — não importo de novo (use Forçar se quiser repetir).", "aviso");
      return { ok: false, motivo: "duplicado", pins: csv.pins };
    }

    const tabId = await abrirImportarConteudo();
    await log("Pinterest aberto em Configurações; procurando Importar conteúdo…");
    const res = await enviarParaAba(tabId, { tipo: "BULK_IMPORT", csvTexto: csv.texto, filename: csv.filename, dryRun: !!dryRun });
    if (!res || !res.ok) throw new Error((res && res.erro) || "A página não confirmou a importação.");
    (res.etapas || []).forEach((e) => log("· " + e));

    if (dryRun) { await log("Diagnóstico OK: tela e botão encontrados, nada enviado."); return { ok: true, diagnostico: res }; }

    await setCfg({ ultimoHashImportado: csv.hash, ultimaImportacao: new Date().toISOString() });
    await log(`✅ CSV enviado ao Pinterest (${csv.pins} Pins). Confirmação chega por e-mail; Pins agendados pela coluna Publish date.`, "ok");
    return { ok: true, pins: csv.pins };
  } catch (e) {
    await log("❌ " + e.message, "erro");
    throw e;
  } finally {
    importando = false;
  }
}

// ---------- Alarmes 07:00 / 17:00 ----------
function proximoHorario(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const agora = new Date();
  const alvo = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), h, m, 0, 0);
  if (alvo <= agora) alvo.setDate(alvo.getDate() + 1);
  return alvo.getTime();
}
async function reagendar() {
  const cfg = await getCfg();
  await chrome.alarms.clearAll();
  if (!cfg.automatico || cfg.pausado) return;
  for (const h of cfg.horarios) {
    chrome.alarms.create("bulk-" + h, { when: proximoHorario(h) });
  }
  const lista = await chrome.alarms.getAll();
  await log("Automático ligado. Próximas importações: " + lista.map((a) => new Date(a.scheduledTime).toLocaleString("pt-BR")).join(" · "));
}
chrome.alarms.onAlarm.addListener(async (a) => {
  if (!a.name.startsWith("bulk-")) return;
  try { await importar({ origem: "automatico " + a.name.replace("bulk-", "") }); }
  catch (e) { /* já logado */ }
  reagendar();
});
chrome.runtime.onInstalled.addListener(reagendar);
chrome.runtime.onStartup.addListener(reagendar);

// ---------- Mensagens do popup ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.tipo === "ESTADO") {
        const cfg = await getCfg();
        const alarmes = await chrome.alarms.getAll();
        sendResponse({ ok: true, cfg, alarmes: alarmes.map((a) => a.scheduledTime), importando });
      } else if (msg.tipo === "SALVAR") {
        await setCfg({ csvUrl: msg.csvUrl, automatico: !!msg.automatico, horarios: msg.horarios || DEFAULTS.horarios });
        await reagendar();
        sendResponse({ ok: true });
      } else if (msg.tipo === "PAUSAR") {
        await setCfg({ pausado: !!msg.pausado });
        await reagendar();
        await log(msg.pausado ? "⏸ Automação pausada." : "▶ Automação retomada.");
        sendResponse({ ok: true });
      } else if (msg.tipo === "TESTAR_DOWNLOAD") {
        sendResponse({ ok: true, ...(await importar({ origem: "teste de download", dryRun: "download" })) });
      } else if (msg.tipo === "DIAGNOSTICO") {
        sendResponse({ ok: true, ...(await importar({ origem: "diagnóstico", dryRun: true })) });
      } else if (msg.tipo === "IMPORTAR") {
        sendResponse({ ok: true, ...(await importar({ origem: "botao", forcar: !!msg.forcar, csvManual: msg.csvManual || null })) });
      } else {
        sendResponse({ ok: false, erro: "Mensagem desconhecida." });
      }
    } catch (e) {
      sendResponse({ ok: false, erro: e.message });
    }
  })();
  return true; // resposta assíncrona
});
