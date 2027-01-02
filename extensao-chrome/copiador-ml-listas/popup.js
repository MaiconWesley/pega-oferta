const $ = (id) => document.getElementById(id);
let config = null;

function sourceRow(source = { name: '', url: '', enabled: true }) {
  const div = document.createElement('div');
  div.className = 'source';
  div.innerHTML = `
    <div class="top">
      <input type="checkbox" class="s-enabled" ${source.enabled !== false ? 'checked' : ''} title="Ativa">
      <input type="text" class="s-name" placeholder="Nome da fonte" value="">
      <button class="secondary small s-remove" title="Remover">✕</button>
    </div>
    <input type="url" class="s-url" placeholder="https://www.mercadolivre.com.br/social/.../lists/...">`;
  div.querySelector('.s-name').value = source.name || '';
  div.querySelector('.s-url').value = source.url || '';
  div.querySelector('.s-remove').onclick = () => div.remove();
  return div;
}

function readConfig() {
  return {
    enabled: $('enabled').checked,
    intervalMin: Number($('intervalMin').value) || 60,
    maxPerRun: Number($('maxPerRun').value) || 20,
    delaySec: Number($('delaySec').value) || 4,
    visibleTab: $('visibleTab').checked,
    destinationUrl: $('destinationUrl').value.trim(),
    destinationName: $('destinationName').value.trim(),
    sources: [...document.querySelectorAll('.source')].map((div) => ({
      enabled: div.querySelector('.s-enabled').checked,
      name: div.querySelector('.s-name').value.trim(),
      url: div.querySelector('.s-url').value.trim(),
    })).filter((s) => s.url),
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
  $('destinationUrl').value = config.destinationUrl || '';
  $('destinationName').value = config.destinationName || '';
  const box = $('sources');
  box.innerHTML = '';
  (config.sources?.length ? config.sources : [{}]).forEach((s) => box.appendChild(sourceRow(s)));

  const copied = Object.values(res.state.copied || {}).filter((c) => c.status === 'copiado').length;
  const next = res.nextRun ? new Date(res.nextRun).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
  $('status').textContent = res.running
    ? 'Rodando agora…'
    : `${config.enabled ? 'Ativo' : 'Pausado'} · próxima checagem ${next} · ${copied} copiado(s) no histórico`;
  $('log').innerHTML = (res.state.log || []).map((e) =>
    `<div><time>${new Date(e.at).toLocaleString('pt-BR')}</time> ${e.msg.replace(/</g, '&lt;')}</div>`).join('') || '<div>Sem registro ainda.</div>';
}

async function save() {
  await chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config: readConfig() });
  await refresh();
}

$('addSource').onclick = () => $('sources').appendChild(sourceRow());
$('save').onclick = save;
$('test1').onclick = async () => { await save(); $('status').textContent = 'Testando copiar 1 (aba visível)…'; await chrome.runtime.sendMessage({ type: 'RUN_NOW', limit: 1, visible: true }); refresh(); };
$('run').onclick = async () => { await save(); $('status').textContent = 'Rodando…'; await chrome.runtime.sendMessage({ type: 'RUN_NOW' }); refresh(); };
$('diag').onclick = async () => { await save(); $('status').textContent = 'Diagnosticando (não copia nada)…'; await chrome.runtime.sendMessage({ type: 'DIAGNOSTIC' }); refresh(); };
$('stop').onclick = async () => { await chrome.runtime.sendMessage({ type: 'STOP' }); refresh(); };
$('clear').onclick = async () => { if (confirm('Limpar histórico de copiados e registro?')) { await chrome.runtime.sendMessage({ type: 'CLEAR_HISTORY' }); refresh(); } };

refresh();
setInterval(refresh, 5000);
