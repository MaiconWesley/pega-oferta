const $ = (id) => document.getElementById(id);

// Listas CSV dos grupos: nome de arquivo e header EXATOS de cada lista.
// Papelaria tem 13 colunas (sem categoria_principal/data/hora); os outros
// dois grupos têm 16 colunas.
const LISTAS = {
  'papelaria': {
    arquivo: 'produtos-achadinhos.csv',
    header: ['id', 'title', 'description', 'link', 'image_link', 'additional_image_link', 'price', 'availability', 'brand', 'product_type', 'condition', 'tipo', 'keywords'],
  },
  'beleza-casa-cozinha': {
    arquivo: 'produtos-beleza-casa-cozinha.csv',
    header: ['id', 'title', 'description', 'link', 'image_link', 'additional_image_link', 'price', 'availability', 'brand', 'product_type', 'condition', 'tipo', 'keywords', 'categoria_principal', 'data_adicionado', 'hora_adicionado'],
  },
  'moda-plusize-beleza': {
    arquivo: 'produtos-moda-plusize.csv',
    header: ['id', 'title', 'description', 'link', 'image_link', 'additional_image_link', 'price', 'availability', 'brand', 'product_type', 'condition', 'tipo', 'keywords', 'categoria_principal', 'data_adicionado', 'hora_adicionado'],
  },
};

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_ALL' });
  if (!res?.ok) { $('status').textContent = 'Erro ao carregar.'; return; }
  $('enabled').checked = !!res.config.enabled;
  $('servidor').value = res.config.servidor || 'https://ofertas.mwms.com.br';
  $('token').value = res.config.token || '';
  $('log').textContent = (res.log || []).join('\n');
  $('status').textContent = `Histórico local: ${res.totalHistorico} produtos coletados. Pendentes para o CSV: ${res.totalPendentesCsv || 0}.`;
}

$('salvar').onclick = async () => {
  await chrome.runtime.sendMessage({
    type: 'SAVE_CONFIG',
    config: { enabled: $('enabled').checked, servidor: $('servidor').value.trim(), token: $('token').value.trim() },
  });
  $('status').textContent = 'Salvo.';
  refresh();
};

$('rodar').onclick = async () => {
  $('status').textContent = 'Coletando… leva alguns minutos (3 grupos). Não feche o Chrome.';
  const res = await chrome.runtime.sendMessage({ type: 'RODAR_AGORA' });
  $('status').textContent = res?.ok
    ? `Pronto: ${res.enviados} produtos enviados à fila do painel, ${res.csv || 0} salvos para os CSVs${res.pendentesCsv ? ` (${res.pendentesCsv} pendentes, reenviados na próxima rodada)` : ''}.`
    : `Parou: ${res?.erro || 'erro desconhecido'}${res?.enviados ? ` (${res.enviados} enviados antes)` : ''}`;
  refresh();
};

// Exporta 1 arquivo por grupo, com nome e header exatos da lista do grupo.
// id: mercadolivre-<MLB...>; tipo: afiliado_mercadolivre; sem foto não entra.
$('csv').onclick = async () => {
  const res = await chrome.runtime.sendMessage({ type: 'EXPORTAR_CSV' });
  const porGrupo = {};
  for (const h of res.historico || []) {
    if (!h.image) continue; // sem foto não entra
    if (!LISTAS[h.grupo]) continue;
    (porGrupo[h.grupo] = porGrupo[h.grupo] || new Map()).set(h.id, h); // dedupe por id
  }
  const resumo = [];
  for (const [grupo, lista] of Object.entries(LISTAS)) {
    const itens = [...(porGrupo[grupo]?.values() || [])].reverse(); // ordem de coleta
    const rows = [lista.header];
    for (const h of itens) {
      const d = new Date(h.data);
      const base = [
        `mercadolivre-${h.id}`, h.title,
        `${h.title}. Achadinho no Mercado Livre. Confira detalhes e preço atualizado no link.`,
        h.url, h.image, '', h.price ? `${String(h.price).replace(',', '.')} BRL` : '', 'in stock', '',
        `Achadinhos > ${h.categoria}`, 'new', 'afiliado_mercadolivre', h.categoria.toLowerCase(),
      ];
      if (lista.header.length === 16) {
        base.push(h.categoria, d.toISOString().slice(0, 10), d.toTimeString().slice(0, 5));
      }
      rows.push(base);
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    await chrome.downloads.download({ url, filename: lista.arquivo });
    resumo.push(`${lista.arquivo}: ${itens.length}`);
  }
  $('status').textContent = `CSVs exportados (1 por grupo) — ${resumo.join('; ')}.`;
};

refresh();
