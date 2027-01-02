// Vitrine Ofertas → Lista ML — background (alarme de hora em hora + orquestração)
// Lê a vitrine do site de ofertas, pega só os produtos do Mercado Livre e
// adiciona todos à lista destino no ML, sem duplicar.
const ALARM = 'vitrine-ml-lista-hora';
const DEFAULTS = {
  enabled: true,
  intervalMin: 60,
  maxPerRun: 50,
  delaySec: 4,
  visibleTab: false,
  vitrineUrl: 'https://ofertas.mwms.com.br/vitrine',
  destinationName: 'Minhas Recomendações',
  destinationUrl: 'https://myaccount.mercadolivre.com.br/bookmarks/wishlist/hub/detail/c26ab01c-a56e-4f17-87a4-d4eb7b9f475d#hub',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false;
let stopRequested = false;

const normName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Correção dele (29/12): o destino é a lista "Minhas Recomendações",
// não "Melina e Biel" nem Favoritos. Configuração salva com o nome
// antigo é corrigida sozinha, sem ele precisar editar o popup.
function fixDestinationName(name) {
  const n = normName(name);
  if (!n || n === 'melina e biel') return DEFAULTS.destinationName;
  return String(name).trim();
}
async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  const cfg = { ...DEFAULTS, ...(config || {}) };
  cfg.destinationName = fixDestinationName(cfg.destinationName);
  if (!String(cfg.vitrineUrl || '').trim()) cfg.vitrineUrl = DEFAULTS.vitrineUrl;
  return cfg;
}
async function getState() {
  const { state } = await chrome.storage.local.get('state');
  return state || { log: [], done: {}, lastRun: null, lastResult: null, running: false };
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
  console.log('[Vitrine→ML]', msg);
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
  else if (fixDestinationName(config.destinationName) !== config.destinationName) {
    await chrome.storage.local.set({ config: { ...config, destinationName: DEFAULTS.destinationName } });
  }
  if (details?.reason === 'update') {
    // Versões anteriores miravam "Melina e Biel"/Favoritos e podiam
    // gravar "copiado" sem o produto estar em "Minhas Recomendações":
    // limpa esses feitos para serem conferidos de novo. Quem já está
    // de verdade na lista destino é relido dela a cada rodada e
    // continua pulado, sem duplicar.
    const state = await getState();
    const done = state.done || {};
    let purged = 0;
    for (const k of Object.keys(done)) {
      if (done[k]?.status === 'copiado') { delete done[k]; purged++; }
    }
    if (purged) {
      await saveState({ done });
      await log(`Atualização: limpei ${purged} registro(s) "copiado" da versão anterior (podiam ter ido para Favoritos/outra lista, não para "Minhas Recomendações"); eles serão conferidos de novo contra a lista.`);
    }
  }
  await schedule();
  await log('Extensão instalada/atualizada (v1.4.0: botão direto pela classe exata ui-vpp-gift-registry-wishlist ("Adicionar a MinhasRecomendações", div+span abaixo da caixa de compra); nunca clica no coração/favoritos). Teste adicionar 1 e confira nessa lista antes da rodada cheia.');
});
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) runCycle('alarme'); });

function destinationIdFrom(url) {
  const m = (url || '').match(/detail\/([0-9a-f-]{36})/i);
  return m ? m[1] : '';
}
function isMlHost(url) {
  try { return /(^|\.)mercadolivre\.com\.br$/i.test(new URL(url).hostname); } catch { return false; }
}
function mlbIdFrom(url) {
  const m = (url || '').match(/\/p\/(MLB\d{6,})/i) || (url || '').match(/(MLB)-?(\d{6,})/i);
  if (!m) return null;
  return (m[1].toUpperCase() === 'MLB' && m[2] ? 'MLB' + m[2] : m[1]).toUpperCase();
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

// O card da vitrine aponta para /ir/<id>, que redireciona (pode passar
// pelo link curto ofertas.mwms.com.br/l/...) até o produto no ML.
// Espera a aba parar no Mercado Livre; se parar fora dele, devolve a URL.
async function waitForMlTab(tabId, timeout = 30000) {
  const end = Date.now() + timeout;
  let settledOutsideSince = 0;
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { ok: false, url: '', detail: 'aba fechou' };
    if (isMlHost(tab.url) && tab.status === 'complete') {
      await sleep(1500);
      const again = await chrome.tabs.get(tabId).catch(() => tab);
      return { ok: true, url: again.url || tab.url };
    }
    if (tab.status === 'complete' && tab.url && !isMlHost(tab.url) && !/ofertas\.mwms\.com\.br/.test(tab.url)) {
      if (!settledOutsideSince) settledOutsideSince = Date.now();
      if (Date.now() - settledOutsideSince > 4000) return { ok: false, url: tab.url, detail: 'link parou fora do Mercado Livre' };
    } else settledOutsideSince = 0;
    await sleep(700);
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return { ok: isMlHost(tab?.url || ''), url: tab?.url || '', detail: 'tempo esgotado esperando chegar no Mercado Livre' };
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
  if (!isMlHost(cfg.destinationUrl)) { await log('Destino inválido — confira a URL da sua lista.'); return { ok: false, detail: 'Destino inválido' }; }

  running = true; stopRequested = false;
  const limit = Math.max(1, Number(opts.limit || cfg.maxPerRun) || 50);
  const stats = { found: 0, ended: 0, already: 0, added: 0, partial: 0, errors: 0, queued: 0 };
  let workTab = null;
  let blocked = null;
  await saveState({ running: true, lastRun: new Date().toISOString() });
  await log(`Rodada (${trigger}) iniciada — vitrine ${cfg.vitrineUrl}, até ${limit} produto(s) novo(s).`);

  try {
    // 1) lê a vitrine: filtro Mercado Livre + "Ver mais" até o fim
    workTab = await openWorkTab(cfg.vitrineUrl, cfg.visibleTab || opts.visible);
    const vitrine = await sendToTab(workTab.id, { type: 'VITRINE_EXTRACT_ML' });
    if (!vitrine?.ok) throw new Error(vitrine?.detail || 'Não consegui ler a vitrine');
    const items = vitrine.items || [];
    stats.found = items.length;
    stats.ended = vitrine.ended || 0;
    await log(`Vitrine lida: ${items.length} produto(s) do Mercado Livre${stats.ended ? ` (${stats.ended} marcado(s) "Acabou", pulados)` : ''}.`);

    // 2) o que já está na lista destino não entra de novo
    await navigate(workTab.id, cfg.destinationUrl);
    const dest = await sendToTab(workTab.id, { type: 'ML_EXTRACT', scroll: true });
    if (dest?.block) throw Object.assign(new Error('Destino pediu ' + dest.block), { block: dest.block });
    const inList = new Set((dest?.items || []).map((it) => it.id));
    await log(`Lista destino lida: ${inList.size} produto(s) já nela.`);

    // 3) fila: fora os já feitos em rodadas anteriores (histórico por
    // oferta da vitrine); parcial/erro tenta de novo na próxima rodada.
    const state = await getState();
    const done = state.done || {};
    const queue = [];
    for (const item of items) {
      const prev = done[item.offerId];
      if (prev?.status === 'copiado' || prev?.status === 'ja-na-lista') { stats.already++; continue; }
      queue.push(item);
    }
    stats.queued = queue.length;
    await log(`Fila: ${queue.length} para adicionar, ${stats.already} já feito(s) antes.`);

    // 4) abre cada produto pelo link da vitrine e adiciona à lista
    const destinationId = destinationIdFrom(cfg.destinationUrl);
    for (const item of queue.slice(0, limit)) {
      if (stopRequested) { await log('Rodada interrompida por você.'); break; }
      await chrome.tabs.update(workTab.id, { url: item.irUrl });
      const landed = await waitForMlTab(workTab.id);
      const fresh = await getState();
      const map = fresh.done || {};
      if (!landed.ok) {
        map[item.offerId] = { status: 'erro', at: new Date().toISOString(), title: item.title, detail: landed.detail + (landed.url ? ' (' + landed.url.slice(0, 90) + ')' : '') };
        stats.errors++;
        await log(`✖ ${item.title.slice(0, 60)}: ${map[item.offerId].detail}`);
        await saveState({ done: map });
        continue;
      }
      const mlb = mlbIdFrom(landed.url);
      if (mlb && inList.has(mlb)) {
        map[item.offerId] = { status: 'ja-na-lista', mlb, at: new Date().toISOString(), title: item.title };
        stats.already++;
        await log(`• ${mlb} já estava na lista — ${item.title.slice(0, 60)}`);
        await saveState({ done: map });
        continue;
      }
      const res = await sendToTab(workTab.id, { type: 'ML_ADD', destinationName: cfg.destinationName, destinationId });
      // Trava: Favoritos não é lista destino. Se voltar isso, trata
      // como parcial (tenta de novo), nunca como adicionado.
      if (res?.ok && !res.matchedById && /^(meus favoritos|favoritos)\b/i.test(String(res.listUsed || ''))) {
        res.ok = false; res.status = 'so-favorito';
        res.detail = 'Voltou como Favoritos, não como lista — não gravei como adicionado. ' + (res.detail || '');
      }
      if (res?.ok) {
        map[item.offerId] = { status: 'copiado', mlb, at: new Date().toISOString(), title: item.title, listUsed: res.listUsed || cfg.destinationName };
        if (mlb) inList.add(mlb);
        stats.added++;
        await log(`✔ ${mlb || item.offerId} — ${item.title.slice(0, 60)} (${res.detail || 'adicionado'})`);
      } else if (['login', 'captcha', 'bloqueio'].includes(res?.status)) {
        await saveState({ done: map });
        throw Object.assign(new Error(res.detail || ('Página pediu ' + res.status)), { block: res.status });
      } else if (res?.status === 'lista-nao-encontrada') {
        stats.errors++;
        await log(`✖ ${item.title.slice(0, 60)}: ${res.detail}. Não confirmei nada (não foi para Favoritos nem para outra lista).`);
        await saveState({ done: map });
        throw Object.assign(new Error('Não achei o botão direto "Adicionar a Minhas Recomendações" nem a lista no diálogo — nada foi confirmado'), { block: 'lista-nao-encontrada' });
      } else {
        map[item.offerId] = { status: res?.status || 'erro', mlb, at: new Date().toISOString(), title: item.title, detail: res?.detail || '' };
        if (res?.status === 'so-favorito' || res?.status === 'ja-favorito-sem-dialogo') stats.partial++; else stats.errors++;
        await log(`⚠ ${item.title.slice(0, 60)}: ${res?.detail || res?.status || 'erro'}`);
      }
      await saveState({ done: map });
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
      await notify('Vitrine → Lista ML pausou', e.message || 'Confira a aba aberta do Mercado Livre.');
      workTab = null; // deixa a aba aberta para ele resolver
    }
  } finally {
    if (workTab) { try { await chrome.tabs.remove(workTab.id); } catch {} }
    running = false;
    await saveState({ running: false, lastResult: { at: new Date().toISOString(), trigger, stats, blocked } });
    await log(`Rodada fim: ML na vitrine ${stats.found}, já tinha ${stats.already}, adicionados ${stats.added}, parciais ${stats.partial}, erros ${stats.errors}.`);
    if (stats.added) await notify('Vitrine → Lista ML', `${stats.added} produto(s) da vitrine adicionado(s) à sua lista.`);
  }
  return { ok: !blocked, stats, blocked };
}

async function diagnostic() {
  const cfg = await getConfig();
  const tab = await openWorkTab(cfg.vitrineUrl, true);
  const vitrine = await sendToTab(tab.id, { type: 'VITRINE_EXTRACT_ML' });
  const items = vitrine?.items || [];
  await log(`Diagnóstico vitrine: ${items.length} produto(s) do Mercado Livre, ${vitrine?.ended || 0} "Acabou" pulado(s), filtro clicado: ${vitrine?.filtered ? 'sim' : 'não (já estava ou não existe)'}.`);
  items.slice(0, 5).forEach((it) => log(`· ${it.title.slice(0, 70)} (${it.irUrl})`));
  return { ok: !!vitrine?.ok, found: items.length, ended: vitrine?.ended || 0, first: items[0] || null, tabLeftOpen: true };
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
        next.destinationName = fixDestinationName(next.destinationName);
        if (!String(next.vitrineUrl || '').trim()) next.vitrineUrl = DEFAULTS.vitrineUrl;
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
        await saveState({ done: {}, log: [] });
        await log('Histórico limpo (produtos já na lista destino serão relidos na próxima rodada).');
        sendResponse({ ok: true });
      } else sendResponse({ ok: false, detail: 'mensagem desconhecida' });
    } catch (e) {
      sendResponse({ ok: false, detail: String(e?.message || e) });
    }
  })();
  return true;
});
