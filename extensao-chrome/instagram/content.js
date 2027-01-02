// Automação do fluxo de publicação do Instagram (web): Postar, selecionar
// imagem/vídeo do computador, Avançar, Avançar, descrição (com "link na
// bio"), rótulo de IA e Compartilhar.
// Seletores por texto/aria-label PT/EN; erro claro se não encontrar.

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

function dormir(ms) { return new Promise(r => setTimeout(r, ms)); }

async function esperar(condicao, timeoutMs = 30000, passoMs = 500) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    const valor = condicao();
    if (valor) return valor;
    await dormir(passoMs);
  }
  return null;
}

function elementosClicaveis() {
  return [...document.querySelectorAll("button, [role='button'], a, svg[aria-label]")];
}

function rotulosDoElemento(el) {
  // Texto visível, aria-label e title são candidatos separados: assim um
  // botão com texto "Postar" e aria-label diferente ainda casa exato.
  return [el.innerText, el.getAttribute("aria-label"), el.getAttribute("title")]
    .map(s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);
}

function clicavelDe(el) {
  // Ícones SVG com aria-label: clicar no botão/link pai, não no desenho.
  return (el.closest && el.closest("button, [role='button'], a")) || el;
}

function porTextoOuAria(textos, exatoApenas = false) {
  const elementos = elementosClicaveis();
  // Prioridade pela ordem dos textos (ex.: "postar" antes de "criar") e
  // correspondência exata (texto/aria-label/title) antes de parcial.
  for (const t of textos) {
    const exato = elementos.find(el => rotulosDoElemento(el).includes(t));
    if (exato) return clicavelDe(exato);
  }
  if (exatoApenas) return null;
  for (const t of textos) {
    const parcial = elementos.find(el =>
      rotulosDoElemento(el).some(r => r.includes(t)));
    if (parcial) return clicavelDe(parcial);
  }
  return null;
}

function avisoNaTela() {
  const texto = document.body.innerText.toLowerCase();
  const sinais = ["atividade incomum", "tente novamente mais tarde", "ação bloqueada",
    "limite", "spam", "try again later", "action blocked", "suspensa", "blocked",
    "confirmar que é você", "challenge"];
  return sinais.some(s => texto.includes(s));
}

function arquivoDaMidia(midia, nomeArquivo) {
  if (!midia || !midia.base64) throw new Error("mídia não recebida do serviço de fundo");
  const binario = atob(midia.base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const tipo = midia.tipo ||
    (nomeArquivo.endsWith(".mp4") ? "video/mp4" : "image/jpeg");
  return new File([bytes], nomeArquivo, { type: tipo });
}

const FRASE_LINK_BIO = "🔗 Link na bio para garantir o seu!";

function montarLegenda(item) {
  const partes = [];
  const titulo = truncarTitulo(item.titulo);
  if (titulo) partes.push(titulo);
  if (item.descricao) partes.push(item.descricao);
  // Instagram: link na legenda NÃO é clicável. A descrição sempre diz que
  // o link está na bio (sem duplicar se título/descrição já disserem).
  if (!/link na bio/i.test(partes.join(" "))) partes.push(FRASE_LINK_BIO);
  if (item.link) partes.push(item.link);
  const tags = Array.isArray(item.hashtags) ? item.hashtags.join(" ") : item.hashtags;
  if (tags) partes.push(tags);
  return partes.join("\n\n").slice(0, 2200);
}

// Rótulo de IA: procura o interruptor (switch/checkbox) associado ao texto
// PT/EN. Pode estar atrás de "Configurações avançadas". Só clica se estiver
// desligado; erro claro se não encontrar (não publica sem o rótulo).
const TEXTOS_ROTULO_IA = [
  "rótulo de ia", "rotulo de ia", "conteúdo gerado por ia",
  "conteudo gerado por ia", "gerado por ia", "ai label",
  "label as ai", "ai-generated", "ai generated", "made with ai",
];

function interruptorRotuloIA() {
  const candidatos = [...document.querySelectorAll(
    "[role='switch'], input[type='checkbox'], [role='checkbox']")];
  for (const el of candidatos) {
    const rotulo = [el.getAttribute("aria-label"), el.getAttribute("title")]
      .join(" ").toLowerCase();
    if (TEXTOS_ROTULO_IA.some(t => rotulo.includes(t))) return el;
    // Texto ao lado do interruptor (label/pai próximo).
    const vizinho = el.closest("label, div");
    const texto = vizinho ? vizinho.innerText.toLowerCase() : "";
    if (TEXTOS_ROTULO_IA.some(t => texto.includes(t))) return el;
  }
  // Linha de texto do rótulo com interruptor dentro dela.
  const linhas = [...document.querySelectorAll("label, div, span")];
  for (const linha of linhas) {
    const texto = String(linha.innerText || "").trim().toLowerCase();
    if (texto.length > 120) continue;
    if (!TEXTOS_ROTULO_IA.some(t => texto.includes(t))) continue;
    const dentro = linha.querySelector(
      "[role='switch'], input[type='checkbox'], [role='checkbox']");
    if (dentro) return dentro;
  }
  return null;
}

function interruptorLigado(el) {
  if (el.getAttribute("aria-checked") != null)
    return el.getAttribute("aria-checked") === "true";
  if (typeof el.checked === "boolean") return el.checked;
  return false;
}

async function ativarRotuloIA() {
  let interruptor = await esperar(interruptorRotuloIA, 5000);
  if (!interruptor) {
    const avancadas = porTextoOuAria(
      ["configurações avançadas", "configuracoes avancadas",
       "advanced settings"], true) ||
      porTextoOuAria(["configurações avançadas", "advanced settings"]);
    if (avancadas) {
      avancadas.click();
      await dormir(2000);
      interruptor = await esperar(interruptorRotuloIA, 8000);
    }
  }
  if (!interruptor)
    throw new Error("rótulo de IA não encontrado na tela de publicação — não publiquei sem o rótulo");
  if (!interruptorLigado(interruptor)) {
    clicavelDe(interruptor).click();
    await dormir(1200);
    const depois = interruptorRotuloIA() || interruptor;
    if (!interruptorLigado(depois))
      throw new Error("não consegui ativar o rótulo de IA — verifique manualmente antes de compartilhar");
  }
}

async function publicar(item, midia) {
  if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso/limite do Instagram na tela" };

  // 1) Abrir o fluxo de publicação. No Instagram o botão é "Postar"
  // (relato do usuário); ele vem primeiro, antes de Criar/Nova publicação.
  const criar = await esperar(() =>
    porTextoOuAria(["postar", "publicar", "post", "share",
                    "nova publicação", "criar", "new post", "create"]), 20000);
  if (!criar) throw new Error("botão Postar/Criar não encontrado — confira login no Instagram");
  criar.click();
  await dormir(2000);

  // Opção "Publicação"/"Post" no menu, se aparecer (só exata, para não
  // clicar de novo no botão Postar nem em itens da tela). Se o diálogo de
  // upload já abriu direto, não há menu e seguimos para o upload.
  if (!document.querySelector("input[type='file']")) {
    const opcaoPost = await esperar(() =>
      porTextoOuAria(["publicação", "post"], true), 5000);
    if (opcaoPost && opcaoPost !== criar) { opcaoPost.click(); await dormir(2000); }
  }

  // 2) Upload: input de arquivo (oculto) ou botão "Selecionar do computador"
  let input = await esperar(() =>
    document.querySelector("input[type='file']"), 15000);
  if (!input) {
    const selecionar = porTextoOuAria(
      ["selecionar do computador", "select from computer",
       "selecionar do dispositivo", "selecionar arquivos", "upload"]);
    if (selecionar) { selecionar.click(); await dormir(1500); }
    input = await esperar(() => document.querySelector("input[type='file']"), 10000);
  }
  if (!input) throw new Error("campo de upload não encontrado no fluxo de criação");

  const nome = item.arquivo || "produto.jpg";
  const arquivo = arquivoDaMidia(midia, nome);
  const dt = new DataTransfer();
  dt.items.add(arquivo);
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await dormir(4000);
  if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso do Instagram após upload" };

  // 3) Avançar, Avançar: duas etapas (cortar e filtros/edição) até a tela
  // da descrição. Espera o botão em cada etapa; erro claro se faltar.
  for (let etapa = 1; etapa <= 2; etapa++) {
    const avancar = await esperar(() =>
      porTextoOuAria(["avançar", "avancar", "next"], true) ||
      porTextoOuAria(["avançar", "avancar", "continuar", "next", "continue"]),
      20000);
    if (!avancar)
      throw new Error(`botão Avançar não encontrado (etapa ${etapa} de 2 após selecionar a mídia)`);
    avancar.click();
    await dormir(3000);
    if (avisoNaTela())
      return { ok: false, parar: true, erro: `aviso do Instagram após Avançar (etapa ${etapa} de 2)` };
  }

  // 4) Descrição (legenda, sempre com "link na bio")
  const campo = await esperar(() => document.querySelector(
    "textarea[aria-label*='legenda' i], textarea[placeholder*='legenda' i]," +
    "div[contenteditable='true'][aria-label*='legenda' i]," +
    "textarea[aria-label*='caption' i], div[contenteditable='true'][aria-label*='caption' i]," +
    "div[contenteditable='true']"), 15000);
  if (!campo) throw new Error("campo de descrição/legenda não encontrado após Avançar ×2");
  campo.focus();
  document.execCommand("selectAll", false, null);
  document.execCommand("insertText", false, montarLegenda(item));
  await dormir(1000);

  // 5) Rótulo de IA (conteúdo gerado por IA) — ativar antes de compartilhar
  await ativarRotuloIA();
  await dormir(1000);

  // 6) Compartilhar (o botão final pode vir como Compartilhar/Postar/Publicar)
  const compartilhar = await esperar(() =>
    porTextoOuAria(["compartilhar", "postar", "publicar", "share", "post"]), 10000);
  if (!compartilhar) throw new Error("botão Compartilhar/Postar não encontrado");
  compartilhar.click();

  // 7) Confirmar publicação
  const feito = await esperar(() => {
    const t = document.body.innerText.toLowerCase();
    return t.includes("publicação compartilhada") || t.includes("post shared") ||
           t.includes("sua publicação foi compartilhada");
  }, 60000);
  if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso do Instagram ao compartilhar" };
  if (!feito) throw new Error("não confirmei 'publicação compartilhada' — verifique o perfil antes de repetir");
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg.tipo === "publicar") {
    publicar(msg.item, msg.midia)
      .then(responder)
      .catch(e => responder({ ok: false, erro: e.message }));
    return true;
  }
});
