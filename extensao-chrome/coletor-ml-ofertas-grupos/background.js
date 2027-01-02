// Coletor ML — Ofertas por Grupo (background) v1.1.0
// Horários das rodadas: 06:40, 10:40, 14:40, 18:40 (hora local do Chrome),
// 10 minutos ANTES das rodadas Shopee das :50, para os itens ML já estarem
// no painel quando a rotina das :50 mesclar os produtos nas listas CSV.
// Cada rodada: 8 produtos por grupo (32 ML/dia/grupo; os outros 32 são Shopee).
// Destinos: (1) POST {servidor}/api/v1/ofertas do painel Pega Oferta, que
// converte o link com a tag ML já cadastrada e coloca na fila; (2) POST
// {servidor}/api/v1/csv-grupos, que guarda a linha do produto para a rotina
// das :50 anexar no CSV do grupo no Drive (papelaria também na planilha).
// Se o endpoint csv-grupos falhar (ex.: 404 enquanto não é publicado no
// painel), a linha fica na fila de pendentes do storage e é reenviada na
// rodada seguinte — nada se perde. Também guarda histórico local para
// exportar 1 CSV por grupo, com nome e header exatos da lista.
// Sem burlar captcha/bloqueio: detectou verificação/login, para e notifica.

const HORARIOS = ['06:40', '10:40', '14:40', '18:40']; // 10 min antes das rodadas Shopee (:50)
const POR_GRUPO = 8;

const GRUPOS = [
  {
    id: 'papelaria',
    nome: 'Papelaria',
    categoria: 'Papelaria',
    termos: ['papelaria personalizada', 'kit papelaria', 'agenda personalizada', 'etiquetas escolares personalizadas'],
    proibidos: ['roupa', 'vestido', 'blusa', 'calca', 'sapato', 'tenis'],
  },
  {
    id: 'beleza-casa-cozinha',
    nome: 'Beleza/Casa/Cozinha',
    categoria: 'Beleza/Casa/Cozinha',
    termos: ['potes hermeticos', 'organizador de cozinha', 'escova secadora', 'kit skincare'],
    proibidos: ['papelaria', 'caderno', 'caneta', 'vestido', 'blusa'],
  },
  {
    id: 'moda-plusize-beleza',
    nome: 'Moda Plusize/Beleza',
    categoria: 'Moda Plusize/Beleza',
    termos: ['vestido plus size', 'blusa plus size feminina', 'calca plus size feminina', 'conjunto plus size'],
    proibidos: ['papelaria', 'caderno', 'caneta', 'pote', 'panela'],
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function getConfig() {
  const d = await chrome.storage.local.get(['config', 'vistos', 'historico', 'ultimaRodada', 'log', 'pendentesCsv']);
  return {
    config: { enabled: true, servidor: 'https://ofertas.mwms.com.br', token: '', ...(d.config || {}) },
    vistos: d.vistos || {},
    historico: d.historico || [],
    ultimaRodada: d.ultimaRodada || '',
    log: d.log || [],
    pendentesCsv: d.pendentesCsv || [],
  };
}

async function save(patch) { await chrome.storage.local.set(patch); }

async function logar(msg) {
  const { log } = await getConfig();
  log.unshift(`${new Date().toLocaleString('pt-BR')} — ${msg}`);
  await save({ log: log.slice(0, 60) });
}

function notificar(title, message) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message });
}

function urlBusca(termo) {
  return 'https://lista.mercadolivre.com.br/' + encodeURIComponent(termo).replace(/%20/g, '-');
}

async function coletarGrupo(grupo, vistos) {
  const coletados = [];
  for (const termo of grupo.termos) {
    if (coletados.length >= POR_GRUPO) break;
    const tab = await chrome.tabs.create({ url: urlBusca(termo), active: false });
    try {
      await sleep(6000);
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'ML_COLETAR', limit: POR_GRUPO * 2 }).catch(() => null);
      if (!res) { await logar(`${grupo.nome}: página não respondeu (${termo})`); continue; }
      if (res.block) return { coletados, block: res.block };
      for (const item of res.items || []) {
        if (coletados.length >= POR_GRUPO) break;
        if (vistos[item.id]) continue;
        const t = norm(item.title);
        if (grupo.proibidos.some((p) => t.includes(p))) continue;
        if (grupo.id === 'moda-plusize-beleza' && !/plus size|plussize|plus-size/.test(t)) continue;
        if (!item.image) continue; // sem foto não entra, mesma regra do painel
        coletados.push({ ...item, grupo: grupo.id, categoria: grupo.categoria });
        vistos[item.id] = Date.now();
      }
    } finally {
      await chrome.tabs.remove(tab.id).catch(() => {});
      await sleep(3000); // ritmo humano entre buscas
    }
  }
  return { coletados, block: null };
}

async function enviarAoPainel(config, item) {
  const res = await fetch(`${config.servidor.replace(/\/$/, '')}/api/v1/ofertas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify({
      titulo: item.title,
      preco: item.price || '',
      url: item.url,
      imagem_url: item.image,
      prioridade: 'normal',
      origem_label: `Extensão ML — ${item.categoria}`,
      disparar: false,
    }),
  });
  // 409 = já está no painel (duplicada): conta como tratado, não é erro.
  return res.ok || res.status === 409;
}

// Linha para a lista CSV do grupo. O painel aplica a conversão da tag ML
// ao gravar, então o link no CSV sai já como link de afiliado dele.
async function enviarCsvGrupo(config, item) {
  const res = await fetch(`${config.servidor.replace(/\/$/, '')}/api/v1/csv-grupos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify({
      grupo: item.grupo,
      id: `mercadolivre-${item.id}`,
      title: item.title,
      url: item.url,
      image: item.image,
      price: item.price || '',
      categoria: item.categoria,
    }),
  });
  // 409 = linha já guardada no painel (duplicada): tratado, não é erro.
  return res.ok || res.status === 409;
}

// Reenvia as linhas CSV que falharam antes. Devolve as que continuam pendentes.
async function tentarPendentesCsv(config, pendentes) {
  const restantes = [];
  let enviados = 0;
  for (const item of pendentes) {
    const ok = await enviarCsvGrupo(config, item).catch(() => false);
    if (ok) enviados++;
    else restantes.push(item);
    await sleep(600);
  }
  if (pendentes.length) {
    await logar(`Pendentes CSV: ${enviados}/${pendentes.length} reenviados ao painel; ${restantes.length} continuam na fila.`);
  }
  return restantes;
}

let rodando = false;
async function rodada(motivo) {
  if (rodando) return { ok: false, erro: 'rodada já em andamento' };
  rodando = true;
  try {
    const { config, vistos, historico } = await getConfig();
    let { pendentesCsv } = await getConfig();
    if (!config.enabled) return { ok: false, erro: 'extensão desligada' };
    if (!config.token) {
      notificar('Coletor ML', 'Cole a chave da API do painel na extensão para enviar as ofertas.');
      await logar('Rodada pulada: sem chave da API do painel.');
      return { ok: false, erro: 'sem chave' };
    }
    // Primeiro tenta esvaziar a fila de linhas CSV pendentes de rodadas
    // anteriores (ex.: endpoint ainda não publicado no painel).
    pendentesCsv = await tentarPendentesCsv(config, pendentesCsv);
    await save({ pendentesCsv });
    let totalEnviados = 0;
    let totalCsv = 0;
    for (const grupo of GRUPOS) {
      const { coletados, block } = await coletarGrupo(grupo, vistos);
      if (block) {
        notificar('Coletor ML parou', `O Mercado Livre pediu verificação (${block}). Abra o site, resolva e a próxima rodada continua.`);
        await logar(`PAROU por bloqueio: ${block}. Enviados até aqui: ${totalEnviados}.`);
        await save({ vistos, historico, pendentesCsv });
        return { ok: false, erro: block, enviados: totalEnviados };
      }
      let enviados = 0;
      let csvOk = 0;
      for (const item of coletados) {
        // Coleta centralizada no painel ofertas, mas cada painel publica
        // só o grupo dele: ofertas = Beleza/Casa/Cozinha, neli = Moda
        // Plusize, vivi = Papelaria. Só o grupo do ofertas entra direto
        // na fila dele; papelaria e moda vão apenas para a lista CSV e
        // chegam aos painéis deles pela fonte CSV de cada um.
        const ok = item.grupo === 'beleza-casa-cozinha'
          ? await enviarAoPainel(config, item).catch(() => false)
          : false;
        if (ok) enviados++;
        // Também salva a linha na lista CSV do grupo (via painel). Se o
        // endpoint falhar/404, a linha fica pendente e é reenviada na
        // próxima rodada; o produto não se perde.
        const okCsv = await enviarCsvGrupo(config, item).catch(() => false);
        if (okCsv) csvOk++;
        else pendentesCsv.push(item);
        if (ok || okCsv) historico.unshift({ ...item, data: new Date().toISOString() });
        await sleep(1200);
      }
      totalEnviados += enviados;
      totalCsv += csvOk;
      await save({ pendentesCsv });
      await logar(`${grupo.nome}: ${coletados.length} coletados, ${enviados} enviados à fila do painel, ${csvOk} salvos para o CSV do grupo (${motivo}). Pendentes CSV: ${pendentesCsv.length}.`);
    }
    await save({ vistos, historico: historico.slice(0, 2000), pendentesCsv });
    return { ok: true, enviados: totalEnviados, csv: totalCsv, pendentesCsv: pendentesCsv.length };
  } finally {
    rodando = false;
  }
}

// Relógio das rodadas: confere a cada minuto; roda uma vez por horário/dia.
chrome.alarms.create('relogio', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'relogio') return;
  const agora = new Date();
  const hhmm = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  if (!HORARIOS.includes(hhmm)) return;
  const chave = `${agora.toDateString()} ${hhmm}`;
  const { ultimaRodada } = await getConfig();
  if (ultimaRodada === chave) return;
  await save({ ultimaRodada: chave });
  await rodada(`horário ${hhmm}`);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'GET_ALL') {
      const s = await getConfig();
      sendResponse({ ok: true, config: s.config, log: s.log, totalHistorico: s.historico.length, totalPendentesCsv: s.pendentesCsv.length });
    } else if (msg?.type === 'SAVE_CONFIG') {
      await save({ config: msg.config });
      sendResponse({ ok: true });
    } else if (msg?.type === 'RODAR_AGORA') {
      sendResponse(await rodada('manual'));
    } else if (msg?.type === 'EXPORTAR_CSV') {
      const { historico } = await getConfig();
      sendResponse({ ok: true, historico });
    } else {
      sendResponse({ ok: false });
    }
  })();
  return true;
});
