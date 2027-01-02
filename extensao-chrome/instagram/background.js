// Publicador Automático Instagram — serviço de fundo
// Verifica a fila (JSON no Google Drive) de tempos em tempos e publica
// os itens pendentes no Instagram, um a um, com teto seguro.

// Título: máximo de 100 caracteres. Truncamento seguro: normaliza espaços
// e corta na última palavra inteira dentro do limite (nunca no meio da
// palavra); palavra única maior que o limite é cortada no limite.
const LIMITE_TITULO = 100;
function truncarTitulo(titulo, limite = LIMITE_TITULO) {
  const texto = String(titulo || "").replace(/\s+/g, " ").trim();
  if (texto.length <= limite) return texto;
  const corte = texto.slice(0, limite);
  const ultimoEspaco = corte.lastIndexOf(" ");
  return (ultimoEspaco > 0 ? corte.slice(0, ultimoEspaco) : corte).trim();
}

const PADRAO = {
  ativo: false,
  pausado: false,           // pausa da automação (persiste no storage)
  filaDriveId: "18GDsuVqlLMvFUXWBT-e0Gys91H4Um8nz",
  intervaloMin: 90,         // verificar a fila em intervalo aleatório
  intervaloMax: 180,         //   entre intervaloMin e intervaloMax minutos
  maxPorRodada: 1,          // Instagram: 1 por rodada (seguro)
  maxPorDia: 5,             // padrão seguro Instagram: 5/dia (configurável, máx 20)
  pausaMinSeg: 120,          // pausa aleatória entre publicações
  pausaMaxSeg: 300,         //   entre pausaMinSeg e pausaMaxSeg segundos
  horaInicio: 4,            // só publica entre horaInicio e horaFim
  horaFim: 23,
};
let rodando = false;

async function config() {
  const salvo = await chrome.storage.local.get("config");
  return { ...PADRAO, ...(salvo.config || {}) };
}

function urlDrive(fileId) {
  return `https://drive.google.com/uc?export=download&id=${fileId}`;
}

async function baixarFila(cfg) {
  const resp = await fetch(urlDrive(cfg.filaDriveId), { credentials: "include" });
  if (!resp.ok) throw new Error(`Fila inacessível (HTTP ${resp.status})`);
  const texto = await resp.text();
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch {
    // O Drive devolve uma página HTML de login quando o arquivo não está
    // acessível neste Chrome (sem login no Google ou sem compartilhamento).
    throw new Error("fila do Drive não acessível neste Chrome: faça login no Google Drive neste perfil ou compartilhe o arquivo da fila");
  }
  return Array.isArray(dados) ? dados : dados.itens || [];
}

// A mídia é baixada AQUI, no serviço de fundo, e não na página do Instagram:
// um fetch feito pelo content script segue o CORS da página (instagram.com)
// e o Drive bloqueia; no serviço de fundo vale a host_permission da extensão.
async function baixarMidia(item) {
  const url = item.mediaDriveId ? urlDrive(item.mediaDriveId) : item.mediaUrl;
  if (!url) throw new Error("item sem mediaDriveId/mediaUrl");
  const resp = await fetch(url, { credentials: "include" });
  if (!resp.ok) throw new Error(`download da mídia falhou (HTTP ${resp.status})`);
  const tipo = resp.headers.get("content-type") || "";
  if (tipo.includes("text/html")) {
    throw new Error("mídia do Drive não acessível neste Chrome: faça login no Google Drive neste perfil ou compartilhe o arquivo");
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  let binario = "";
  const pedaco = 0x8000;
  for (let i = 0; i < bytes.length; i += pedaco) {
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i + pedaco));
  }
  return {
    base64: btoa(binario),
    tipo: tipo.split(";")[0] ||
      ((item.arquivo || "").endsWith(".mp4") ? "video/mp4" : "image/jpeg"),
  };
}

async function publicados() {
  const salvo = await chrome.storage.local.get("publicados");
  return salvo.publicados || {};
}

async function marcarPublicado(codigo, info) {
  const mapa = await publicados();
  mapa[codigo] = { ...info, quando: new Date().toISOString() };
  await chrome.storage.local.set({ publicados: mapa });
}

function dormir(ms) { return new Promise(r => setTimeout(r, ms)); }
async function estaPausado() { return !!(await config()).pausado; }
// Pausa entre itens interrompível: confere a cada segundo se o usuário
// pausou, para a rodada parar entre itens sem esperar a pausa inteira.
// Retorna true se foi interrompida pela pausa.
async function dormirAtePausar(ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await estaPausado()) return true;
    await dormir(Math.min(1000, fim - Date.now()));
  }
  return estaPausado();
}
function aleatorio(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}
function dentroDoHorario(cfg) {
  const hora = new Date().getHours();
  return hora >= cfg.horaInicio && hora < cfg.horaFim;
}

async function publicarItem(itemOriginal) {
  const item = { ...itemOriginal, titulo: truncarTitulo(itemOriginal.titulo) };
  const midia = await baixarMidia(item);
  const aba = await chrome.tabs.create({
    url: "https://www.instagram.com/", // home logada; o content script aciona Criar/Nova publicação
    active: true,
  });
  try {
    // espera a página carregar
    await new Promise((resolve) => {
      const ouvinte = (tabId, info) => {
        if (tabId === aba.id && info.status === "complete") {
          chrome.tabs.onUpdated.removeListener(ouvinte);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(ouvinte);
      setTimeout(resolve, 20000);
    });
    await dormir(3000);
    const mensagem = { tipo: "publicar", item, midia };
    try {
      return await chrome.tabs.sendMessage(aba.id, mensagem);
    } catch {
      // Content script não respondeu (página redirecionou, aba aberta antes
      // da instalação, domínio regional): injeta e tenta uma vez.
      await chrome.scripting.executeScript({
        target: { tabId: aba.id },
        files: ["content.js"],
      });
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
  if (!cfg.filaDriveId) return { ok: false, motivo: "fila não configurada" };
  if (!dentroDoHorario(cfg)) return { ok: false, motivo: "fora do horário de publicação" };
  rodando = true;
  // O serviço de fundo (MV3) é encerrado após ~30s sem atividade e as
  // pausas entre posts passam disso; chamar uma API da extensão a cada 20s
  // mantém a rodada viva até o fim.
  const manterVivo = setInterval(() => {
    chrome.storage.local.get("config").catch(() => {});
  }, 20000);
  const resumo = { publicados: 0, erros: [] };
  try {
    const fila = await baixarFila(cfg);
    const feitos = await publicados();
    // teto diário: conta o que a extensão já publicou hoje (data local)
    const hoje = new Date().toDateString();
    const publicadosHoje = Object.values(feitos)
      .filter(i => i.quando && new Date(i.quando).toDateString() === hoje).length;
    const restanteHoje = Math.max(0, Math.min(cfg.maxPorDia || 5, 20) - publicadosHoje);
    if (restanteHoje === 0) {
      resumo.erros.push("teto diário da extensão atingido");
      return { ok: true, ...resumo };
    }
    const semLink = fila.filter(i => i.status !== "publicado" && !feitos[i.codigo] && !i.link);
    if (semLink.length) {
      resumo.erros.push(`${semLink.length} item(ns) sem link de afiliado ignorado(s): ${semLink.map(i => i.codigo).join(", ")}`);
    }
    const pendentes = fila
      .filter(i => i.status !== "publicado" && !feitos[i.codigo] && i.link)
      .slice(0, Math.min(cfg.maxPorRodada, restanteHoje, 20));
    for (const item of pendentes) {
      // Pausa pedida durante a rodada: para ENTRE itens. O item anterior
      // já foi concluído e marcado, então nada duplica ao retomar.
      if (await estaPausado()) {
        resumo.pausada = true;
        resumo.erros.push("rodada interrompida: automação pausada");
        break;
      }
      try {
        const r = await publicarItem(item);
        if (r && r.ok) {
          await marcarPublicado(item.codigo, { titulo: truncarTitulo(item.titulo) });
          resumo.publicados++;
        } else {
          resumo.erros.push(`${item.codigo}: ${(r && r.erro) || "falha desconhecida"}`);
          if (r && r.parar) break; // aviso do Instagram: para a rodada
        }
      } catch (e) {
        resumo.erros.push(`${item.codigo}: ${e.message}`);
      }
      if (await dormirAtePausar(aleatorio(cfg.pausaMinSeg, cfg.pausaMaxSeg) * 1000)) {
        resumo.pausada = true;
        resumo.erros.push("rodada interrompida: automação pausada");
        break;
      }
    }
  } catch (e) {
    resumo.erros.push(e.message);
  } finally {
    clearInterval(manterVivo);
    rodando = false;
    await chrome.storage.local.set({ ultimaRodada: { ...resumo, quando: new Date().toISOString() } });
  }
  return { ok: true, ...resumo };
}

async function agendar() {
  const cfg = await config();
  await chrome.alarms.clear("verificar-fila");
  if (cfg.ativo && !cfg.pausado) {
    // próximo horário aleatório, para não publicar sempre no mesmo minuto
    const minutos = aleatorio(cfg.intervaloMin, cfg.intervaloMax);
    chrome.alarms.create("verificar-fila", { delayInMinutes: minutos });
    await chrome.storage.local.set({
      proximaVerificacao: new Date(Date.now() + minutos * 60000).toISOString(),
    });
  }
}

chrome.alarms.onAlarm.addListener(async (alarme) => {
  if (alarme.name === "verificar-fila") {
    await rodada();
    await agendar(); // sorteia o próximo horário
  }
});
chrome.runtime.onInstalled.addListener(agendar);
chrome.runtime.onStartup.addListener(agendar);

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg.tipo === "rodar-agora") {
    rodada().then(responder);
    return true;
  }
  if (msg.tipo === "salvar-config") {
    // Mescla com a config atual para salvar não desfazer a pausa.
    config().then(atual =>
      chrome.storage.local.set({ config: { ...atual, ...msg.config } })
    ).then(async () => {
      await agendar();
      responder({ ok: true });
    });
    return true;
  }
  if (msg.tipo === "pausar" || msg.tipo === "retomar") {
    (async () => {
      const cfg = await config();
      cfg.pausado = msg.tipo === "pausar";
      await chrome.storage.local.set({ config: cfg });
      // Pausar cancela o próximo alarme; retomar reagenda se o
      // automático estava ligado (cfg.ativo não muda na pausa).
      await agendar();
      responder({ ok: true, pausado: cfg.pausado, ativo: cfg.ativo, rodando });
    })();
    return true;
  }
  if (msg.tipo === "estado") {
    Promise.all([config(), publicados(),
      chrome.storage.local.get("ultimaRodada")]).then(([cfg, feitos, ult]) => {
      responder({ config: cfg, pausado: !!cfg.pausado, rodando,
                  totalPublicados: Object.keys(feitos).length,
                  ultimaRodada: ult.ultimaRodada || null });
    });
    return true;
  }
});
