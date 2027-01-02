// Copiador de Listas ML — background (alarme de hora em hora + orquestração)
const ALARM = 'ml-listas-hora';
const DEFAULTS = {
  enabled: true,
  intervalMin: 60,
  maxPerRun: 20,
  delaySec: 4,
  visibleTab: false,
  destinationName: 'Melina e Biel',
  destinationUrl: 'https://myaccount.mercadolivre.com.br/bookmarks/wishlist/hub/detail/c26ab01c-a56e-4f17-87a4-d4eb7b9f475d#hub',
  sources: [
    { name: 'Promobit', url: 'https://www.mercadolivre.com.br/social/promobit/lists//f822aa38-aa39-4acd-b526-3bfab2caf704', enabled: true },
  ],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false;
let stopRequested = false;

async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  const cfg = { ...DEFAULTS, ...(config || {}) };
  // Migração v1.2: instalações antigas salvavam o nome vazio; a lista
  // configurada dele é "Melina e Biel" (sem isso o diálogo pausa).
  if (!String(cfg.destinationName || '').trim()) cfg.destinationName = DEFAULTS.destinationName;
  return cfg;
}
async function getState() {
  const { state } = await chrome.storage.local.get('state');
  return state || { log: [], copied: {}, lastRun: null, lastResult: null, running: false };
}
async function saveState(patch) {
  const state = { ...(await getState()), ...patch };
  await chrome.storage.local.set({ state });
  return state;
}
async function log(msg) {
  const state = await getState();
  const entry = { at: new Date().toISOString(), msg };
  state.log = [entry, ...(state.log || [])].slice(0, 200);
  await chrome.storage.local.set({ state });
  console.log('[ML Listas]', msg);
}

async function schedule() {
  const cfg = await getConfig();
  await chrome.alarms.clear(ALARM);
  if (cfg.enabled) {
    const period = Math.max(15, Number(cfg.intervalMin) || 60);
    chrome.alarms.create(ALARM, { delayInMinutes: period, periodInMinutes: period });
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const { config } = await chrome.storage.local.get('config');
  if (!config) await chrome.storage.local.set({ config: DEFAULTS });
  else if (!String(config.destinationName || '').trim()) {
    await chrome.storage.local.set({ config: { ...config, destinationName: DEFAULTS.destinationName } });
  }
  if (details?.reason === 'update') {
    // Versões anteriores podiam confirmar o diálogo só com Favoritos
    // marcado e gravar "copiado": limpa esses feitos para serem
    // tentados de novo (a lista destino é relida e evita duplicar).
    const state = await getState();
    const copied = state.copied || {};
    let purged = 0;
    for (const k of Object.keys(copied)) {
      if (copied[k]?.status === 'copiado') { delete copied[k]; purged++; }
    }
    if (purged) {
      await saveState({ copied });
      await log(`Atualização: limpei ${purged} registro(s) "copiado" da versão anterior (podiam ter ido só para Favoritos); serão conferidos de novo.`);
    }
  }
  await schedule();
  await log('Extensão instalada/atualizada. Fontes e destino pré-preenchidos — teste copiar 1 antes da rodada cheia.');
});
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) runCycle('alarme'); });

function destinationIdFrom(url) {
  const m = (url || '').match(/detail\/([0-9a-f-]{36})/i);
  return m ? m[1] : '';
}
function validMlUrl(url) {
  try { return /(^|\.)mercadolivre\.com\.br$/i.test(new URL(url).hostname); } catch { return false; }
}

function waitTabLoaded(tabId, timeout = 45000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('tempo esgotado carregando a página')); }, timeout);
    const listener = (id, info) => { if (id === tabId && info.status === 'complete') { cleanup(); resolve(); } };
    const cleanup = () => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(listener); };
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') { cleanup(); resolve(); } }).catch(() => {});
  });
}

async function sendToTab(tabId, msg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await sleep(600);
    return chrome.tabs.sendMessage(tabId, msg);
  }
}

async function openWorkTab(url, visible) {
  const tab = await chrome.tabs.create({ url, active: !!visible });
  await waitTabLoaded(tab.id);
  await sleep(1500);
  return tab;
}
async function navigate(tabId, url) {
  await chrome.tabs.update(tabId, { url });
  await waitTabLoaded(tabId);
  await sleep(1500);
}

async function notify(title, message) {
  try { await chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message }); } catch {}
}

async function runCycle(trigger = 'manual', opts = {}) {
  if (running) return { ok: false, detail: 'Já existe uma rodada rodando' };
  const cfg = await getConfig();
  const sources = (cfg.sources || []).filter((s) => s.enabled !== false && validMlUrl(s.url));
  if (!validMlUrl(cfg.destinationUrl)) { await log('Destino inválido — confira a URL da sua lista.'); return { ok: false, detail: 'Destino inválido' }; }
  if (!sources.length) { await log('Nenhuma fonte ativa/válida.'); return { ok: false, detail: 'Sem fontes' }; }

  running = true; stopRequested = false;
  const limit = Math.max(1, Number(opts.limit || cfg.maxPerRun) || 20);
  const stats = { found: 0, already: 0, copied: 0, partial: 0, errors: 0, queued: 0 };
  let workTab = null;
  let blocked = null;
  await saveState({ running: true, lastRun: new Date().toISOString() });
  await log(`Rodada (${trigger}) iniciada — até ${limit} produto(s) novo(s), ${sources.length} fonte(s).`);

  try {
    // 1) o que já está na lista destino não copia de novo
    workTab = await openWorkTab(cfg.destinationUrl, cfg.visibleTab || opts.visible);
    const dest = await sendToTab(workTab.id, { type: 'ML_EXTRACT', scroll: true });
    if (dest?.block) throw Object.assign(new Error('Destino pediu ' + dest.block), { block: dest.block });
    const state = await getState();
    const copied = state.copied || {};
    (dest?.items || []).forEach((it) => {
      if (!copied[it.id]) copied[it.id] = { status: 'ja-na-lista', at: new Date().toISOString(), title: it.title || '' };
    });
    await saveState({ copied });
    await log(`Lista destino lida: ${dest?.items?.length || 0} produto(s) já nela.`);

    // 2) lê as fontes
    const queue = [];
    const seenThisRun = new Set();
    for (const source of sources) {
      if (stopRequested) break;
      await navigate(workTab.id, source.url);
      const res = await sendToTab(workTab.id, { type: 'ML_EXTRACT', scroll: true });
      if (res?.block) throw Object.assign(new Error(`Fonte "${source.name || source.url}" pediu ${res.block}`), { block: res.block });
      const items = res?.items || [];
      stats.found += items.length;
      let novos = 0;
      for (const it of items) {
        if (seenThisRun.has(it.id)) continue;
        seenThisRun.add(it.id);
        if (copied[it.id]?.status === 'copiado' || copied[it.id]?.status === 'ja-na-lista') { stats.already++; continue; }
        queue.push({ ...it, source: source.name || source.url });
        novos++;
      }
      await log(`Fonte "${source.name || 'sem nome'}": ${items.length} produto(s), ${novos} novo(s) na fila.`);
    }
    stats.queued = queue.length;

    // 3) copia os novos, com pausa entre itens
    const destinationId = destinationIdFrom(cfg.destinationUrl);
    for (const item of queue.slice(0, limit)) {
      if (stopRequested) { await log('Rodada interrompida por você.'); break; }
      await navigate(workTab.id, item.url);
      const res = await sendToTab(workTab.id, { type: 'ML_ADD', destinationName: cfg.destinationName, destinationId });
      const fresh = await getState();
      const map = fresh.copied || {};
      if (res?.ok) {
        map[item.id] = { status: 'copiado', at: new Date().toISOString(), title: item.title || '', source: item.source };
        stats.copied++;
        await log(`✔ ${item.id} ${item.title ? '— ' + item.title.slice(0, 60) : ''} (${res.detail || 'copiado'})`);
      } else if (['login', 'captcha', 'bloqueio'].includes(res?.status)) {
        throw Object.assign(new Error(res.detail || ('Página pediu ' + res.status)), { block: res.status });
      } else if (res?.status === 'lista-nao-encontrada') {
        stats.errors++;
        // Com o fallback (v1.5) isso só acontece se o diálogo abrir sem
        // nenhuma lista: se a configurada não aparece, entra na que existir.
        await log(`✖ ${item.id}: ${res.detail}. O diálogo abriu sem nenhuma lista para usar.`);
        await saveState({ copied: map });
        throw Object.assign(new Error('Diálogo de listas abriu sem nenhuma lista'), { block: 'lista-nao-encontrada' });
      } else {
        map[item.id] = { status: res?.status || 'erro', at: new Date().toISOString(), title: item.title || '', source: item.source, detail: res?.detail || '' };
        if (res?.status === 'so-favorito' || res?.status === 'ja-favorito-sem-dialogo') stats.partial++; else stats.errors++;
        await log(`⚠ ${item.id}: ${res?.detail || res?.status || 'erro'}`);
      }
      await saveState({ copied: map });
      const delay = Math.max(1, Number(cfg.delaySec) || 4) * 1000 + Math.random() * 2000;
      await sleep(delay);
    }
    if (queue.length > limit) await log(`Ficaram ${queue.length - limit} novo(s) para a próxima rodada (limite por rodada).`);
  } catch (e) {
    blocked = e.block || 'erro';
    stats.errors++;
    await log('Rodada pausada: ' + (e.message || e));
    if (workTab && ['login', 'captcha', 'bloqueio', 'lista-nao-encontrada'].includes(blocked)) {
      try { await chrome.tabs.update(workTab.id, { active: true }); } catch {}
      await notify('Copiador de Listas ML pausou', e.message || 'Confira a aba aberta do Mercado Livre.');
      workTab = null; // deixa a aba aberta para ele resolver
    }
  } finally {
    if (workTab) { try { await chrome.tabs.remove(workTab.id); } catch {} }
    running = false;
    await saveState({ running: false, lastResult: { at: new Date().toISOString(), trigger, stats, blocked } });
    await log(`Rodada fim: encontrados ${stats.found}, já tinha ${stats.already}, copiados ${stats.copied}, parciais ${stats.partial}, erros ${stats.errors}.`);
    if (stats.copied) await notify('Copiador de Listas ML', `${stats.copied} produto(s) copiado(s) para a sua lista.`);
  }
  return { ok: !blocked, stats, blocked };
}

async function diagnostic() {
  const cfg = await getConfig();
  const source = (cfg.sources || []).find((s) => s.enabled !== false && validMlUrl(s.url));
  if (!source) return { ok: false, detail: 'Sem fonte ativa' };
  const tab = await openWorkTab(source.url, true);
  const res = await sendToTab(tab.id, { type: 'ML_EXTRACT', scroll: true });
  await log(`Diagnóstico fonte "${source.name}": ${res?.items?.length || 0} produto(s) lidos${res?.block ? ', bloqueio: ' + res.block : ''}.`);
  const first = res?.items?.[0];
  let product = null;
  if (first) {
    await navigate(tab.id, first.url);
    product = await sendToTab(tab.id, { type: 'ML_DIAGNOSTIC' });
    await log(`Diagnóstico produto ${first.id}: favorito: ${(product?.favoriteButtons || []).map((b) => b.label || '(sem texto)').join(' | ') || 'nenhum'}; "Adicionar a uma lista": ${(product?.addToListButtons || []).join(' | ') || 'não visível antes de clicar no favorito'}.`);
  }
  return { ok: true, sourceItems: res?.items?.length || 0, first, product, tabLeftOpen: true };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === 'GET_ALL') {
        const cfg = await getConfig();
        const state = await getState();
        const alarm = await chrome.alarms.get(ALARM);
        sendResponse({ ok: true, config: cfg, state, nextRun: alarm?.scheduledTime || null, running });
      } else if (msg?.type === 'SAVE_CONFIG') {
        const next = { ...DEFAULTS, ...msg.config };
        if (!String(next.destinationName || '').trim()) next.destinationName = DEFAULTS.destinationName;
        await chrome.storage.local.set({ config: next });
        await schedule();
        await log('Configuração salva.');
        sendResponse({ ok: true });
      } else if (msg?.type === 'RUN_NOW') {
        sendResponse(await runCycle('manual', { limit: msg.limit, visible: msg.visible }));
      } else if (msg?.type === 'DIAGNOSTIC') {
        sendResponse(await diagnostic());
      } else if (msg?.type === 'STOP') {
        stopRequested = true;
        sendResponse({ ok: true });
      } else if (msg?.type === 'CLEAR_HISTORY') {
        await saveState({ copied: {}, log: [] });
        await log('Histórico limpo (produtos já na lista destino serão relidos na próxima rodada).');
        sendResponse({ ok: true });
      } else sendResponse({ ok: false, detail: 'mensagem desconhecida' });
    } catch (e) {
      sendResponse({ ok: false, detail: String(e?.message || e) });
    }
  })();
  return true;
});
