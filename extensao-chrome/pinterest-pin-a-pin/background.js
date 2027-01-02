// Publicador Automático Pinterest — serviço de fundo (v1.1.2)
// Fontes: (1) planilha Google (col.1 nome, col.2 link de afiliado),
// (2) CSV/JSON importado no popup, (3) fila JSON no Drive (opcional).
// Ritmo: 1 produto por alarme, alarme a cada 12–20 min aleatórios
// (= 3 a 5 produtos/hora), só 4h–23h. Cada produto = 2 Pins com
// 2 imagens reais, na pasta Papelaria. Não duplica; aviso pausa tudo.

const LIMITE_TITULO = 100;
function truncarTitulo(titulo, limite = LIMITE_TITULO) {
  const texto = String(titulo || "").replace(/\s+/g, " ").trim();
  if (texto.length <= limite) return texto;
  const corte = texto.slice(0, limite);
  const ultimoEspaco = corte.lastIndexOf(" ");
  return (ultimoEspaco > 0 ? corte.slice(0, ultimoEspaco) : corte).trim();
}

const PADRAO = {
  ativo: false, pausado: false,
  planilhaId: "1xhEXLzj8v3xETlfavC9sGN_OCINZZzOW_mHHhWiCfKo",
  usarPlanilha: true, usarFilaDrive: false,
  filaDriveId: "18GDsuVqlLMvFUXWBT-e0Gys91H4Um8nz",
  pastaPapelaria: "Papelaria", imagensPorProduto: 2,
  intervaloMin: 12, intervaloMax: 20, maxPorRodada: 1, maxPorDia: 80,
  pausaMinSeg: 40, pausaMaxSeg: 120, horaInicio: 4, horaFim: 23, v110: true,
};
let rodando = false;
async function logEtapa(etapa) {
  await chrome.storage.local.set({ etapaAtual: { etapa, quando: new Date().toISOString() } });
}
async function logErro(erro) {
  const salvo = await chrome.storage.local.get("historicoErros");
  const lista = salvo.historicoErros || [];
  lista.unshift({ erro: String(erro), quando: new Date().toISOString() });
  await chrome.storage.local.set({ historicoErros: lista.slice(0, 20) });
}

async function config() {
  const salvo = await chrome.storage.local.get("config");
  const cfg = { ...PADRAO, ...(salvo.config || {}) };
  if (!salvo.config?.v110) { // migração do ritmo antigo 25–70min/20 por rodada
    cfg.intervaloMin = 12; cfg.intervaloMax = 20; cfg.maxPorRodada = 1; cfg.v110 = true;
    await chrome.storage.local.set({ config: cfg });
  }
  return cfg;
}
function dormir(ms) { return new Promise(r => setTimeout(r, ms)); }
function aleatorio(min, max) { return Math.floor(min + Math.random() * (max - min + 1)); }
function dentroDoHorario(cfg) { const h = new Date().getHours(); return h >= cfg.horaInicio && h < cfg.horaFim; }
async function estaPausado() { return !!(await config()).pausado; }
async function dormirAtePausar(ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await estaPausado()) return true;
    await dormir(Math.min(1000, fim - Date.now()));
  }
  return estaPausado();
}

// ---------- fontes ----------
function codigoDoLink(link) {
  let h = 0; const s = String(link || "").trim().toLowerCase();
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return "lnk" + Math.abs(h).toString(36);
}
function normalizarItem(bruto, fonte) {
  const link = String(bruto.link || bruto.link_afiliado || bruto.url || "").trim();
  const nome = String(bruto.nome || bruto.titulo || bruto.produto || "").trim();
  if (!link.startsWith("http")) return null;
  const imagens = [].concat(bruto.imagens || bruto.images || [])
    .concat(bruto.imageUrl || bruto.imagem || [])
    .filter(u => typeof u === "string" && u.startsWith("http"));
  return {
    codigo: String(bruto.codigo || codigoDoLink(link)),
    titulo: nome || "Achadinho de papelaria personalizada",
    descricao: bruto.descricao || "",
    hashtags: bruto.hashtags || "#papelaria #papelariapersonalizada #achadinhos #shopee #voltaasaulas",
    link, imagens, fonte, arquivo: bruto.arquivo || null,
    mediaDriveId: bruto.mediaDriveId || null, mediaUrl: bruto.mediaUrl || null,
    status: bruto.status || "pendente",
  };
}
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
function itensDeCSV(texto, fonte) {
  const linhas = parseCSV(texto.replace(/^\uFEFF/, ""));
  if (!linhas.length) return [];
  const cab = linhas[0].map(c => c.trim().toLowerCase());
  const temCab = cab.some(c => /nome|link|titulo|produto|url/.test(c));
  const idx = (nomes, padrao) => { const i = cab.findIndex(c => nomes.some(n => c.includes(n))); return i >= 0 ? i : padrao; };
  const iNome = temCab ? idx(["nome", "titulo", "produto"], 0) : 0;
  const iLink = temCab ? idx(["link", "url"], 1) : 1;
  const iImg = temCab ? idx(["imagem", "image", "foto"], -1) : -1;
  return linhas.slice(temCab ? 1 : 0).map(l => normalizarItem({
    nome: l[iNome], link: l[iLink],
    imagens: iImg >= 0 && l[iImg] ? l[iImg].split(/[;| ]+/).filter(Boolean) : [],
  }, fonte)).filter(Boolean);
}
async function lerPlanilha(cfg) {
  if (!cfg.planilhaId) throw new Error("ID da planilha não configurado");
  const url = `https://docs.google.com/spreadsheets/d/${cfg.planilhaId}/gviz/tq?tqx=out:csv`;
  const resp = await fetch(url, { credentials: "include" });
  if (!resp.ok) throw new Error(`planilha inacessível (HTTP ${resp.status}): compartilhe por link ou faça login no Google neste Chrome`);
  const texto = await resp.text();
  if (/^\s*</.test(texto)) throw new Error("planilha devolveu página de login: compartilhe por link (qualquer pessoa com o link pode ver) ou faça login no Google neste Chrome");
  return itensDeCSV(texto, "planilha");
}
function urlDrive(id) { return `https://drive.google.com/uc?export=download&id=${id}`; }
async function lerFilaDrive(cfg) {
  const resp = await fetch(urlDrive(cfg.filaDriveId), { credentials: "include" });
  if (!resp.ok) throw new Error(`Fila inacessível (HTTP ${resp.status})`);
  let dados;
  try { dados = JSON.parse(await resp.text()); }
  catch { throw new Error("fila do Drive não acessível neste Chrome"); }
  return (Array.isArray(dados) ? dados : dados.itens || [])
    .map(i => normalizarItem(i, "drive")).filter(Boolean);
}
async function coletarItens(cfg) {
  const fontes = [], erros = [];
  if (cfg.usarPlanilha) {
    try { fontes.push(...await lerPlanilha(cfg)); } catch (e) { erros.push(e.message); }
  }
  const imp = await chrome.storage.local.get("itensImportados");
  fontes.push(...(imp.itensImportados || []));
  if (cfg.usarFilaDrive && cfg.filaDriveId) {
    try { fontes.push(...await lerFilaDrive(cfg)); } catch (e) { erros.push(e.message); }
  }
  const porLink = new Map();
  for (const item of fontes) {
    const chave = item.link.trim().toLowerCase();
    if (!porLink.has(chave)) porLink.set(chave, item);
    else { const a = porLink.get(chave); a.imagens = [...new Set([...a.imagens, ...item.imagens])]; }
  }
  return { itens: [...porLink.values()], erros };
}

// ---------- imagens reais do produto (mínimo 2) ----------
async function imagensDaPagina(link) {
  const resp = await fetch(link, { credentials: "include", redirect: "follow" });
  if (!resp.ok) throw new Error(`página do produto inacessível (HTTP ${resp.status})`);
  let html = await resp.text();
  if (/captcha|verify|robot/i.test(html.slice(0, 5000)) && !html.includes("og:image"))
    throw new Error("Shopee pediu verificação anti-robô ao ler a página do produto");
  html = html.replace(/\\u002F/g, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const achadas = [];
  const og = html.match(/property="og:image"\s+content="([^"]+)"/i) ||
             html.match(/content="([^"]+)"\s+property="og:image"/i);
  if (og) achadas.push(og[1]);
  // URLs completas do CDN
  const padrao = /https:\/\/(?:cf\.shopee\.com\.br|down-[a-z]+\.img\.susercontent\.com)\/file\/[A-Za-z0-9_@.-]+/g;
  for (const m of html.matchAll(padrao)) achadas.push(m[0]);
  // IDs de imagem no JSON embutido: "images":["br-11134207-...","sg-..."]
  const bloco = html.match(/"images"\s*:\s*\[([^\]]+)\]/);
  if (bloco) for (const m of bloco[1].matchAll(/"([a-z]{2}-[A-Za-z0-9_-]{10,})"/g))
    achadas.push(`https://cf.shopee.com.br/file/${m[1]}`);
  for (const m of html.matchAll(/"(?:image|imageUrl|cover)"\s*:\s*"([a-z]{2}-[A-Za-z0-9_-]{10,})"/g))
    achadas.push(`https://cf.shopee.com.br/file/${m[1]}`);
  const vistas = new Set(), unicas = [];
  for (const u of achadas) {
    const base = u.split("?")[0].replace(/(_tn|_resize.*|@.*)$/, "");
    if (!vistas.has(base)) { vistas.add(base); unicas.push(base); }
  }
  return unicas;
}
async function garantirImagens(item, minimo) {
  let imagens = [...new Set(item.imagens || [])];
  if (imagens.length < minimo) {
    try { imagens = [...new Set([...imagens, ...await imagensDaPagina(item.link)])]; }
    catch (e) { if (!imagens.length) throw e; }
  }
  return imagens;
}

// ---------- publicação ----------
async function baixarMidiaUrl(url) {
  const resp = await fetch(url, { credentials: "include" });
  if (!resp.ok) throw new Error(`download da imagem falhou (HTTP ${resp.status})`);
  const tipo = (resp.headers.get("content-type") || "").split(";")[0];
  if (tipo.includes("text/html")) throw new Error("imagem inacessível (veio página HTML)");
  const bytes = new Uint8Array(await resp.arrayBuffer());
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { base64: btoa(binario), tipo: tipo || "image/jpeg" };
}
// Se a Shopee só entregar 1 imagem, o 2º Pin usa um recorte detalhe
// (zoom central) da mesma foto real — nunca imagem inventada.
async function varianteDetalhe(midia) {
  const binario = atob(midia.base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: midia.tipo || "image/jpeg" }));
  const lado = Math.floor(Math.min(bitmap.width, bitmap.height) * 0.72);
  const canvas = new OffscreenCanvas(1000, 1500);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 1000, 1500);
  const sx = Math.floor((bitmap.width - lado) / 2), sy = Math.floor((bitmap.height - lado) / 2);
  ctx.drawImage(bitmap, sx, sy, lado, lado, 0, 250, 1000, 1000);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000)
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { base64: btoa(bin), tipo: "image/jpeg" };
}
async function publicados() {
  return (await chrome.storage.local.get("publicados")).publicados || {};
}
async function marcarPublicado(chave, info) {
  const mapa = await publicados();
  mapa[chave] = { ...info, quando: new Date().toISOString() };
  await chrome.storage.local.set({ publicados: mapa });
}
async function publicarPin(item, imagemUrl, indice, total, cfg, midiaPronta = null) {
  const pin = {
    ...item,
    titulo: truncarTitulo(item.titulo + (total > 1 && indice > 0 ? " — detalhe" : "")),
    descricao: item.descricao ||
      `${item.titulo} na Shopee. Papelaria personalizada para volta às aulas e lembrancinhas. Link de afiliado: posso ganhar comissão na sua compra, sem custo extra para você.`,
    categoria: "Papelaria", pastaPinterest: cfg.pastaPapelaria || "Papelaria",
    arquivo: `${item.codigo}-${indice + 1}.jpg`,
  };
  const url = imagemUrl || (item.mediaDriveId ? urlDrive(item.mediaDriveId) : item.mediaUrl);
  if (!url && !midiaPronta) throw new Error("item sem imagem");
  await logEtapa(`baixando imagem ${indice + 1} de "${item.titulo.slice(0, 40)}"`);
  const midia = midiaPronta || await baixarMidiaUrl(url);
  await logEtapa(`abrindo Criar Pin (imagem ${indice + 1})`);
  const aba = await chrome.tabs.create({ url: "https://br.pinterest.com/pin-creation-tool/", active: true });
  try {
    await new Promise((resolve) => {
      const ouvinte = (tabId, info) => {
        if (tabId === aba.id && info.status === "complete") {
          chrome.tabs.onUpdated.removeListener(ouvinte); resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(ouvinte);
      setTimeout(resolve, 20000);
    });
    await dormir(3000);
    await logEtapa(`preenchendo Pin ${indice + 1} e publicando na pasta ${pin.pastaPinterest}`);
    const mensagem = { tipo: "publicar", item: pin, midia };
    try { return await chrome.tabs.sendMessage(aba.id, mensagem); }
    catch {
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["content.js"] });
      await dormir(1000);
      return await chrome.tabs.sendMessage(aba.id, mensagem);
    }
  } finally {
    await dormir(2000);
    chrome.tabs.remove(aba.id).catch(() => {});
  }
}

async function rodada() {
  if (rodando) return { ok: false, motivo: "rodada já em andamento" };
  const cfg = await config();
  if (cfg.pausado) return { ok: false, motivo: "automação pausada" };
  if (!dentroDoHorario(cfg)) return { ok: false, motivo: "fora do horário de publicação (4h–23h)" };
  rodando = true;
  const manterVivo = setInterval(() => chrome.storage.local.get("config").catch(() => {}), 20000);
  const resumo = { publicados: 0, produtos: 0, erros: [] };
  try {
    const { itens, erros } = await coletarItens(cfg);
    resumo.erros.push(...erros);
    const feitos = await publicados();
    const hoje = new Date().toDateString();
    const pinsHoje = Object.values(feitos)
      .filter(i => i.quando && new Date(i.quando).toDateString() === hoje).length;
    const minimo = Math.max(2, cfg.imagensPorProduto || 2);
    const pendentes = itens.filter(i => i.status !== "publicado" && !feitos[`${i.codigo}#completo`]);
    let produtosFeitos = 0, tentativas = 0;
    for (const item of pendentes) {
      if (produtosFeitos >= (cfg.maxPorRodada || 1)) break;
      if (tentativas >= 5) { resumo.erros.push("5 produtos tentados sem sucesso nesta rodada — veja os erros acima"); break; }
      tentativas++;
      if (pinsHoje + resumo.publicados + minimo > (cfg.maxPorDia || 80)) {
        resumo.erros.push("teto diário de Pins atingido"); break;
      }
      if (await estaPausado()) { resumo.pausada = true; break; }
      let imagens;
      await logEtapa(`buscando imagens de "${item.titulo.slice(0, 40)}" na Shopee`);
      try { imagens = await garantirImagens(item, minimo); }
      catch (e) { resumo.erros.push(`${item.titulo.slice(0, 40)}: ${e.message}`); continue; }
      if (!imagens.length) {
        const erro = `${item.titulo.slice(0, 40)}: nenhuma imagem encontrada na página Shopee — pulado`;
        resumo.erros.push(erro); await logErro(erro);
        continue;
      }
      const usarVariante = imagens.length < minimo;
      if (usarVariante) resumo.erros.push(`${item.titulo.slice(0, 40)}: só 1 imagem real; 2º Pin será recorte detalhe da mesma foto`);
      const alvo = usarVariante ? [imagens[0], imagens[0]] : imagens.slice(0, minimo);
      let okProduto = 0, parar = false;
      for (let idx = 0; idx < alvo.length; idx++) {
        const chave = `${item.codigo}#${idx + 1}`;
        if ((await publicados())[chave]) { okProduto++; continue; }
        try {
          let midiaPronta = null;
          if (usarVariante && idx > 0) midiaPronta = await varianteDetalhe(await baixarMidiaUrl(alvo[0]));
          const r = await publicarPin(item, alvo[idx], idx, alvo.length, cfg, midiaPronta);
          if (r && r.ok) {
            await marcarPublicado(chave, { titulo: truncarTitulo(item.titulo), pasta: r.pasta || cfg.pastaPapelaria, link: item.link });
            resumo.publicados++; okProduto++;
          } else {
            const erro = `${item.titulo.slice(0, 40)} img${idx + 1}: ${(r && r.erro) || "falha desconhecida"}`;
            resumo.erros.push(erro); await logErro(erro);
            if (r && r.parar) { parar = true; break; }
          }
        } catch (e) { const erro = `${item.titulo.slice(0, 40)} img${idx + 1}: ${e.message}`; resumo.erros.push(erro); await logErro(erro); }
        if (idx < alvo.length - 1 &&
            await dormirAtePausar(aleatorio(cfg.pausaMinSeg, cfg.pausaMaxSeg) * 1000)) {
          resumo.pausada = true; parar = true; break;
        }
      }
      if (okProduto >= alvo.length) {
        await marcarPublicado(`${item.codigo}#completo`, { titulo: truncarTitulo(item.titulo), link: item.link });
        resumo.produtos++;
      }
      produtosFeitos++;
      if (parar) {
        const atual = await config(); atual.pausado = true;
        await chrome.storage.local.set({ config: atual });
        await agendar();
        resumo.erros.push("aviso do Pinterest: automação pausada automaticamente");
        break;
      }
    }
    if (!pendentes.length) resumo.erros.push("nenhum produto novo na planilha/importação");
  } catch (e) { resumo.erros.push(e.message); }
  finally {
    clearInterval(manterVivo); rodando = false;
    await chrome.storage.local.set({ ultimaRodada: { ...resumo, quando: new Date().toISOString() } });
    await logEtapa(resumo.publicados ? `rodada concluída: ${resumo.publicados} Pin(s)` : 'rodada sem publicação — veja erros');
  }
  return { ok: true, ...resumo };
}

async function agendar() {
  const cfg = await config();
  await chrome.alarms.clear("verificar-fila");
  if (cfg.ativo && !cfg.pausado) {
    const minutos = aleatorio(cfg.intervaloMin, cfg.intervaloMax);
    chrome.alarms.create("verificar-fila", { delayInMinutes: minutos });
    await chrome.storage.local.set({
      proximaVerificacao: new Date(Date.now() + minutos * 60000).toISOString() });
  }
}
chrome.alarms.onAlarm.addListener(async (alarme) => {
  if (alarme.name === "verificar-fila") { await rodada(); await agendar(); }
});
chrome.runtime.onInstalled.addListener(agendar);
chrome.runtime.onStartup.addListener(agendar);

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg.tipo === "etapa") { logEtapa(msg.etapa); return; }
  if (msg.tipo === "rodar-agora") { rodada().then(responder); return true; }
  if (msg.tipo === "diagnostico") { // abre Criar Pin e inspeciona, NÃO publica
    (async () => {
      const aba = await chrome.tabs.create({ url: "https://br.pinterest.com/pin-creation-tool/", active: true });
      await dormir(6000);
      const mensagem = { tipo: "diagnostico" };
      try { responder(await chrome.tabs.sendMessage(aba.id, mensagem)); }
      catch {
        try {
          await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["content.js"] });
          await dormir(1000);
          responder(await chrome.tabs.sendMessage(aba.id, mensagem));
        } catch (e) { responder({ ok: false, erro: `content script não respondeu: ${e.message} (login no Pinterest?)` }); }
      }
    })();
    return true;
  }
  if (msg.tipo === "testar-planilha") { // só lê e conta, NÃO publica
    config().then(cfg => coletarItens(cfg)).then(async ({ itens, erros }) => {
      const feitos = await publicados();
      responder({ ok: true, total: itens.length,
        pendentes: itens.filter(i => !feitos[`${i.codigo}#completo`]).length,
        erros, exemplos: itens.slice(0, 3).map(i => i.titulo) });
    }).catch(e => responder({ ok: false, erro: e.message }));
    return true;
  }
  if (msg.tipo === "importar") {
    const itens = (msg.itens || []).map(i => normalizarItem(i, "importado")).filter(Boolean);
    chrome.storage.local.get("itensImportados").then(async salvo => {
      const atuais = salvo.itensImportados || [];
      const links = new Set(atuais.map(i => i.link.toLowerCase()));
      const novos = itens.filter(i => !links.has(i.link.toLowerCase()));
      await chrome.storage.local.set({ itensImportados: [...atuais, ...novos] });
      responder({ ok: true, importados: novos.length, total: atuais.length + novos.length });
    });
    return true;
  }
  if (msg.tipo === "salvar-config") {
    config().then(atual => chrome.storage.local.set({ config: { ...atual, ...msg.config } }))
      .then(async () => { await agendar(); responder({ ok: true }); });
    return true;
  }
  if (msg.tipo === "pausar" || msg.tipo === "retomar") {
    (async () => {
      const cfg = await config();
      cfg.pausado = msg.tipo === "pausar";
      await chrome.storage.local.set({ config: cfg });
      await agendar();
      responder({ ok: true, pausado: cfg.pausado, ativo: cfg.ativo, rodando });
    })();
    return true;
  }
  if (msg.tipo === "estado") {
    Promise.all([config(), publicados(),
      chrome.storage.local.get(["ultimaRodada", "proximaVerificacao", "itensImportados", "etapaAtual", "historicoErros"])])
      .then(([cfg, feitos, extra]) => {
        const hoje = new Date().toDateString();
        responder({ config: cfg, pausado: !!cfg.pausado, rodando,
          totalPublicados: Object.keys(feitos).filter(k => !k.endsWith("#completo")).length,
          produtosCompletos: Object.keys(feitos).filter(k => k.endsWith("#completo")).length,
          pinsHoje: Object.values(feitos).filter(i => i.quando && new Date(i.quando).toDateString() === hoje).length,
          importados: (extra.itensImportados || []).length,
          proximaVerificacao: extra.proximaVerificacao || null,
          ultimaRodada: extra.ultimaRodada || null,
          etapaAtual: extra.etapaAtual || null,
          historicoErros: extra.historicoErros || [] });
      });
    return true;
  }
});
