const $ = (id) => document.getElementById(id);
let config = null;

function readConfig() {
  return {
    enabled: $('enabled').checked,
    intervalMin: Number($('intervalMin').value) || 60,
    maxPerRun: Number($('maxPerRun').value) || 50,
    delaySec: Number($('delaySec').value) || 4,
    visibleTab: $('visibleTab').checked,
    vitrineUrl: $('vitrineUrl').value.trim(),
    destinationUrl: $('destinationUrl').value.trim(),
    destinationName: $('destinationName').value.trim(),
  };
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_ALL' });
  if (!res?.ok) { $('status').textContent = 'Erro ao carregar.'; return; }
  config = res.config;
  $('enabled').checked = !!config.enabled;
  $('intervalMin').value = config.intervalMin;
  $('maxPerRun').value = config.maxPerRun;
  $('delaySec').value = config.delaySec;
  $('visibleTab').checked = !!config.visibleTab;
  $('vitrineUrl').value = config.vitrineUrl || '';
  $('destinationUrl').value = config.destinationUrl || '';
  $('destinationName').value = config.destinationName || '';

  const added = Object.values(res.state.done || {}).filter((c) => c.status === 'copiado').length;
  const next = res.nextRun ? new Date(res.nextRun).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
  $('status').textContent = res.running
    ? 'Rodando agora…'
    : `${config.enabled ? 'Ativo' : 'Pausado'} · próxima checagem ${next} · ${added} adicionado(s) no histórico`;
  $('log').innerHTML = (res.state.log || []).map((e) =>
    `<div><time>${new Date(e.at).toLocaleString('pt-BR')}</time> ${e.msg.replace(/</g, '&lt;')}</div>`).join('') || '<div>Sem registro ainda.</div>';
}

async function save() {
  await chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config: readConfig() });
  await refresh();
}

$('save').onclick = save;
$('test1').onclick = async () => { await save(); $('status').textContent = 'Testando adicionar 1 (aba visível)…'; await chrome.runtime.sendMessage({ type: 'RUN_NOW', limit: 1, visible: true }); refresh(); };
$('run').onclick = async () => { await save(); $('status').textContent = 'Rodando…'; await chrome.runtime.sendMessage({ type: 'RUN_NOW' }); refresh(); };
$('diag').onclick = async () => { await save(); $('status').textContent = 'Lendo a vitrine (não adiciona nada)…'; await chrome.runtime.sendMessage({ type: 'DIAGNOSTIC' }); refresh(); };
$('stop').onclick = async () => { await chrome.runtime.sendMessage({ type: 'STOP' }); refresh(); };
$('clear').onclick = async () => { if (confirm('Limpar histórico de adicionados e registro?')) { await chrome.runtime.sendMessage({ type: 'CLEAR_HISTORY' }); refresh(); } };

refresh();
setInterval(refresh, 5000);
