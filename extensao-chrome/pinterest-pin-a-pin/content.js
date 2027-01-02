// Automação da tela "Criar Pin" do Pinterest (v1.1.2).
// Fluxo conferido na tela real (br.pinterest.com/pin-creation-tool/):
//   1. fecha a barra de Rascunhos, se estiver aberta;
//   2. upload da imagem PRIMEIRO e espera a prévia aparecer e os
//      campos/pasta habilitarem (antes disso tudo fica desabilitado);
//   3. título: placeholder "Conte sobre..." (NÃO é "Adicione um título");
//   4. descrição: contenteditable "Descreva seu Pin";
//   5. link: placeholder "Adicione um link";
//   6. pasta: vem a padrão da conta (ex.: "Moda") — troca para a pasta
//      alvo (Papelaria) e relê o seletor para confirmar;
//   7. Publicar: botão exato "Publicar", só depois do upload aceito,
//      NUNCA "Publicar em outra data" (agendamento).
// Se o Pinterest mostrar aviso/limite, para e avisa o serviço de fundo.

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

function normalizar(texto) {
  return (texto || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ").trim();
}

function visivel(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const estilo = getComputedStyle(el);
  return r.width > 0 && r.height > 0 &&
    estilo.visibility !== "hidden" && estilo.display !== "none";
}

// Habilitado de verdade: o Pinterest desabilita via aria-disabled em
// <div role="button"> (sem a propriedade .disabled). A v1.1.1 lia só
// .disabled e achava que o upload já tinha sido aceito na hora.
function habilitado(el) {
  return !!el && !el.disabled &&
    el.getAttribute("aria-disabled") !== "true" &&
    !el.hasAttribute("disabled");
}

// ---------- preenchimento compatível com React ----------
// Setar .value direto não dispara o onChange do React: ele compara com
// o _valueTracker e ignora. Jeito certo: setter nativo do protótipo,
// zerar o tracker para o React enxergar mudança e disparar beforeinput/
// input (InputEvent com inputType/data) + change.
function definirValor(elemento, valor, semBlur = false) {
  const proto = elemento.tagName === "TEXTAREA"
    ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  elemento.focus();
  try {
    elemento.dispatchEvent(new InputEvent("beforeinput",
      { bubbles: true, cancelable: true, inputType: "insertText", data: valor }));
  } catch {}
  setter.call(elemento, valor);
  if (elemento._valueTracker) elemento._valueTracker.setValue("");
  elemento.dispatchEvent(new InputEvent("input",
    { bubbles: true, inputType: "insertText", data: valor }));
  elemento.dispatchEvent(new Event("change", { bubbles: true }));
  if (!semBlur) elemento.blur();
}

// Preenche e CONFERE se o valor ficou (o React pode re-renderizar e
// limpar). Se não ficou, tenta de novo selecionando tudo e inserindo.
async function preencherCampo(campo, valor, semBlur = false) {
  if (!campo || valor == null || valor === "") return false;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    definirValor(campo, valor, semBlur);
    await dormir(400);
    if (campo.value === valor) return true;
    campo.focus();
    try {
      campo.select();
      document.execCommand("insertText", false, valor);
      campo.dispatchEvent(new InputEvent("input",
        { bubbles: true, inputType: "insertText", data: valor }));
    } catch {}
    await dormir(400);
    if (campo.value === valor) return true;
  }
  return campo.value === valor;
}

// Descrição é contenteditable ("Descreva seu Pin"): selecionar tudo,
// inserir via execCommand (gera os eventos que o editor escuta) e
// conferir o texto; fallback textContent + eventos.
async function preencherEditavel(elemento, texto) {
  if (!elemento || !texto) return false;
  const inicio = texto.slice(0, 30);
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    elemento.focus();
    const selecao = window.getSelection();
    const faixa = document.createRange();
    faixa.selectNodeContents(elemento);
    selecao.removeAllRanges();
    selecao.addRange(faixa);
    try {
      elemento.dispatchEvent(new InputEvent("beforeinput",
        { bubbles: true, cancelable: true, inputType: "insertText", data: texto }));
    } catch {}
    let inseriu = false;
    try { inseriu = document.execCommand("insertText", false, texto); } catch {}
    if (!inseriu) elemento.textContent = texto;
    elemento.dispatchEvent(new InputEvent("input",
      { bubbles: true, inputType: "insertText", data: texto }));
    elemento.dispatchEvent(new Event("change", { bubbles: true }));
    await dormir(400);
    if ((elemento.innerText || "").includes(inicio)) { elemento.blur(); return true; }
  }
  elemento.blur();
  return (elemento.innerText || "").includes(inicio);
}

// ---------- localização dos campos da tela real ----------
function rotuloCampo(c) {
  return normalizar([
    c.placeholder, c.getAttribute("aria-label"),
    c.getAttribute("data-placeholder"), c.getAttribute("data-test-id"),
    c.getAttribute("name"), c.id,
  ].filter(Boolean).join(" "));
}

function editavel(el) {
  return !!el && (el.isContentEditable ||
    ["true", ""].includes(el.getAttribute("contenteditable")));
}

function campos() {
  return [...document.querySelectorAll(
    "input, textarea, [contenteditable='true']")].filter(visivel);
}

// Título: placeholder real é "Conte sobre..." (a v1.1.1 procurava
// "título" e não achava; pior, a descrição procurava "conte" e caía
// NESTE campo). Aceita também os placeholders antigos/inglês.
function campoTitulo() {
  const lista = campos().filter(c => !editavel(c) &&
    c.type !== "file" && c.type !== "search");
  return lista.find(c => rotuloCampo(c).startsWith("conte sobre")) ||
    lista.find(c => /adicione um titulo|add a title|conte sobre/.test(rotuloCampo(c))) ||
    lista.find(c => /(^| )(titulo|title)( |$)/.test(rotuloCampo(c)) &&
      !/pesquis|search/.test(rotuloCampo(c)));
}

// Descrição: contenteditable "Descreva seu Pin". Nunca o campo de título.
function campoDescricao() {
  const titulo = campoTitulo();
  const lista = campos().filter(c => c !== titulo);
  return lista.find(c => editavel(c) &&
      /descreva seu pin|descreva|describe your pin|description/.test(rotuloCampo(c))) ||
    lista.find(c => editavel(c)) ||
    lista.find(c => /descricao|description|descreva/.test(rotuloCampo(c)));
}

// Link de destino: placeholder real "Adicione um link".
function campoLink() {
  const titulo = campoTitulo();
  const lista = campos().filter(c => !editavel(c) &&
    c !== titulo && c.type !== "file" && c.type !== "search");
  return lista.find(c => rotuloCampo(c).includes("adicione um link")) ||
    lista.find(c => /add a link|link de destino|destination/.test(rotuloCampo(c))) ||
    lista.find(c => /(^| )link( |$)/.test(rotuloCampo(c)) &&
      !/pesquis|search/.test(rotuloCampo(c)));
}

function botoes() {
  return [...document.querySelectorAll("button, [role='button']")].filter(visivel);
}

// Publicar: texto EXATO "Publicar"/"Publish". A v1.1.1 casava por
// startsWith e podia clicar em "Publicar em outra data" (agendar).
// "Salvar" exato é o último recurso; agendamento nunca.
function botaoPublicar() {
  const lista = botoes().filter(b => {
    const t = normalizar(b.innerText);
    return !/outra data|agendar|programar|schedule|later/.test(t);
  });
  return lista.find(b => ["publicar", "publish"].includes(normalizar(b.innerText))) ||
    lista.find(b =>
      b.getAttribute("data-test-id") === "board-dropdown-save-button" &&
      ["publicar", "publish", "salvar", "save"].includes(normalizar(b.innerText))) ||
    lista.find(b => ["salvar", "save"].includes(normalizar(b.innerText)));
}

function avisoNaTela() {
  const texto = document.body.innerText.toLowerCase();
  const sinais = ["você atingiu", "limite", "spam", "atividade incomum",
                  "you've reached", "rate limit", "suspensa", "blocked"];
  return sinais.some(s => texto.includes(s));
}

// ---------- barra de Rascunhos ----------
// A tela abre com a barra lateral "Rascunhos" por cima da área de
// criação; ela intercepta cliques e confunde os seletores. Fecha pelo
// botão de fechar (aria-label Fechar/Close ou botão só-ícone no
// cabeçalho da barra). Nunca clica em rascunho, "Criar novo" ou lixeira.
function barraRascunhos() {
  const cabecalho = [...document.querySelectorAll("div, span, h1, h2, h3")]
    .find(el => visivel(el) &&
      ["rascunhos", "rascunhos de pins", "drafts", "pin drafts"]
        .includes(normalizar(el.innerText)));
  if (!cabecalho) return null;
  let barra = cabecalho;
  for (let i = 0; i < 6 && barra.parentElement; i++) {
    barra = barra.parentElement;
    const r = barra.getBoundingClientRect();
    if (r.width > 150 && r.height > 200) break;
  }
  return { cabecalho, barra };
}

async function fecharBarraRascunhos() {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const achado = barraRascunhos();
    if (!achado) return true;
    const { cabecalho, barra } = achado;
    const candidatos = [...barra.querySelectorAll("button, [role='button']")]
      .filter(visivel);
    const fechar = candidatos.find(b =>
        /fechar|close|ocultar|recolher|dismiss/.test(
          normalizar(b.getAttribute("aria-label") || b.title || "")) ||
        /close|dismiss/.test(normalizar(b.getAttribute("data-test-id") || ""))) ||
      // botão só-ícone (sem texto) na mesma faixa vertical do título
      candidatos.find(b => {
        if ((b.innerText || "").trim()) return false;
        const rb = b.getBoundingClientRect();
        const rc = cabecalho.getBoundingClientRect();
        return Math.abs(rb.top - rc.top) < 60 && rb.width <= 64;
      });
    if (!fechar) return false;
    fechar.click();
    await dormir(700);
    if (!barraRascunhos()) return true;
  }
  return !barraRascunhos();
}

// ---------- pasta ----------
// Categoria do app -> nome exato da pasta no Pinterest.
const MAPA_PASTAS = {
  "papelaria": "Papelaria",
  "papelaria personalizada": "Papelaria",
  "ferramentas": "Ferramentas e Oficina",
  "automotivo": "Carro e Moto",
  "eletronicos": "Eletrônicos e Áudio",
  "eletronicos e audio": "Eletrônicos e Áudio",
  "casa": "Casa e Cozinha",
  "beleza": "Beleza e Cuidados",
  "moda": "Moda",
};

function pastaDoItem(item) {
  const bruto = item.pastaPinterest || item.categoria || "";
  return MAPA_PASTAS[normalizar(bruto)] || bruto;
}

// O seletor já vem preenchido com a pasta padrão da conta (ex.: "Moda"),
// desabilitado (aria-disabled) até o upload da mídia.
// Nome acessível: "Pasta <nome da pasta selecionada>".
function seletorDePasta() {
  return document.querySelector("[data-test-id='board-dropdown-select-button']") ||
    botoes().find(b => {
      const rotulo = normalizar(b.getAttribute("aria-label") || "");
      return rotulo.startsWith("pasta ") || rotulo === "pasta" ||
        ["escolher pasta", "choose a board", "selecionar pasta"]
          .some(t => normalizar(b.innerText).startsWith(t));
    });
}

function pastaSelecionada(seletor) {
  if (!seletor) return "";
  const rotulo = (seletor.getAttribute("aria-label") || "").trim();
  if (/^pasta\s+/i.test(rotulo)) return rotulo.replace(/^pasta\s+/i, "").trim();
  // texto visível: rótulo pequeno "Pasta" + nome da pasta na linha seguinte
  const linhas = (seletor.innerText || "").split("\n").map(l => l.trim()).filter(Boolean);
  const nome = linhas.filter(l => normalizar(l) !== "pasta").pop();
  return nome || "";
}

// Opção da lista com o nome EXATO da pasta (primeira linha do texto,
// pois a opção pode trazer contagem de Pins embaixo). Fora do seletor
// (que mostra a pasta atual, ex.: "Moda") e fora da barra de rascunhos.
function opcaoDePasta(alvo) {
  const seletor = seletorDePasta();
  const rascunhos = barraRascunhos()?.barra;
  const candidatos = [...document.querySelectorAll(
    "[role='option'], [role='menuitem'], button, div, span")]
    .filter(el => {
      if (!visivel(el)) return false;
      if (seletor && seletor.contains(el)) return false;
      if (rascunhos && rascunhos.contains(el)) return false;
      const linhas = (el.innerText || "").split("\n")
        .map(l => normalizar(l)).filter(Boolean);
      if (linhas[0] === alvo) return true;
      // nome + contagem na mesma linha ("Papelaria 12 Pins"); o resto
      // só pode ser contagem, para "Papelaria Personalizada" não casar
      const inteiro = normalizar(el.innerText);
      return inteiro.startsWith(alvo) &&
        /^[\d\s]*(pins?)?$/.test(inteiro.slice(alvo.length).trim());
    });
  candidatos.sort((a, b) => {
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return (ra.width * ra.height) - (rb.width * rb.height);
  });
  return candidatos[0] || null;
}

async function escolherPasta(nomePasta) {
  if (!nomePasta) return { ok: false, erro: "item sem categoria/pasta" };
  const alvo = normalizar(nomePasta);

  // espera o seletor habilitar de verdade (só após o upload aceito)
  const seletor = await esperar(() => {
    const s = seletorDePasta();
    return s && habilitado(s) ? s : null;
  }, 60000);
  if (!seletor) return { ok: false, erro: "seletor de pasta não habilitou após o upload" };
  etapa(`pasta atual: "${pastaSelecionada(seletor) || "?"}"; alvo: "${nomePasta}"`);
  if (normalizar(pastaSelecionada(seletor)) === alvo) {
    return { ok: true, pasta: pastaSelecionada(seletor) };
  }

  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const atual = seletorDePasta(); // relê: o React re-renderiza o botão
    if (!atual) break;
    atual.click();
    await dormir(800);
    // 1ª tentativa busca pelo nome; nas seguintes, lista sem filtro
    if (tentativa === 1) {
      const busca = await esperar(() =>
        campos().find(c => !editavel(c) && (
          /pesquis|search/.test(rotuloCampo(c)) ||
          rotuloCampo(c).includes("suas pastas"))), 8000);
      if (busca) {
        await preencherCampo(busca, nomePasta, true); // sem blur: fecha a lista
        await dormir(1500);
      }
    }
    const opcao = await esperar(() => opcaoDePasta(alvo), 10000);
    if (opcao) {
      (opcao.closest("[role='option'], [role='menuitem'], button") || opcao).click();
      await dormir(800);
    }
    // relê o seletor (novo elemento pós-render) e confirma a troca
    const confirmou = await esperar(() =>
      normalizar(pastaSelecionada(seletorDePasta())) === alvo, 6000);
    if (confirmou) return { ok: true, pasta: pastaSelecionada(seletorDePasta()) };
    document.dispatchEvent(new KeyboardEvent("keydown",
      { key: "Escape", bubbles: true }));
    await dormir(800);
  }
  return { ok: false,
           erro: `pasta "${nomePasta}" não foi selecionada (atual: "${pastaSelecionada(seletorDePasta()) || "?"}")` };
}

// ---------- upload ----------
// A mídia chega pronta (base64) do serviço de fundo: buscar o Drive daqui,
// da página do Pinterest, é bloqueado por CORS.
function arquivoDaMidia(midia, nomeArquivo) {
  if (!midia || !midia.base64) throw new Error("mídia não recebida do serviço de fundo");
  const binario = atob(midia.base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const tipo = midia.tipo ||
    (nomeArquivo.endsWith(".mp4") ? "video/mp4" : "image/jpeg");
  return new File([bytes], nomeArquivo, { type: tipo });
}

// Prévia da mídia subida: imagem/vídeo grande na área de criação
// (blob: local ou CDN do Pinterest), fora da barra de rascunhos.
function previaUpload() {
  const rascunhos = barraRascunhos()?.barra;
  return [...document.querySelectorAll("img, video")].find(el => {
    if (!visivel(el) || (rascunhos && rascunhos.contains(el))) return false;
    const r = el.getBoundingClientRect();
    const src = el.currentSrc || el.src || "";
    return r.width >= 120 && r.height >= 120 &&
      (src.startsWith("blob:") || /pinimg|pinterest/.test(src));
  });
}

// Upload aceito = prévia visível E campos/pasta habilitados.
// Só prévia ou só habilitado não basta (a v1.1.1 preenchia cedo demais
// e o React limpava os campos ao terminar o upload).
async function esperarUploadAceito() {
  return esperar(() => {
    const texto = normalizar(document.body.innerText);
    if (/formato nao|arquivo muito|file too|unsupported|nao foi possivel enviar/.test(texto))
      return "erro-formato";
    const previa = previaUpload();
    const titulo = campoTitulo();
    const seletor = seletorDePasta();
    const camposOk = (titulo && habilitado(titulo)) ||
      (seletor && habilitado(seletor));
    return previa && camposOk ? "ok" : null;
  }, 60000);
}

function etapa(texto) {
  try { chrome.runtime.sendMessage({ tipo: "etapa", etapa: texto }); } catch {}
}

function diagnostico() {
  const titulo = campoTitulo(), descricao = campoDescricao(), link = campoLink();
  const publicar = botaoPublicar();
  const rotulo = (c) => c
    ? `${c.placeholder || c.getAttribute("aria-label") ||
         c.getAttribute("data-placeholder") || c.tagName}` +
      `${habilitado(c) ? "" : " [desabilitado]"}`
    : "(não achado)";
  return { ok: true, url: location.href,
    upload: !!document.querySelector("input[type='file']"),
    rascunhosAberto: !!barraRascunhos(),
    previa: !!previaUpload(),
    titulo: rotulo(titulo),
    descricao: descricao
      ? `${rotulo(descricao)}${editavel(descricao) ? " [contenteditable]" : ""}`
      : "(não achado)",
    link: rotulo(link),
    pastaAtual: pastaSelecionada(seletorDePasta()) || "(seletor não achado)",
    publicar: publicar
      ? `"${(publicar.innerText || "").trim()}"${habilitado(publicar) ? "" : " [desabilitado]"}`
      : "(não achado)",
    campos: campos().map(c =>
      c.placeholder || c.getAttribute("aria-label") ||
      c.getAttribute("data-placeholder") || c.type || c.tagName).slice(0, 12),
    botoes: botoes().map(b => (b.innerText || "").trim())
      .filter(Boolean).slice(0, 15),
    aviso: avisoNaTela() };
}

async function publicar(item, midia) {
  etapa(`na tela Criar Pin: ${location.pathname}`);
  if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso do Pinterest na tela" };
  if (/login|signup/i.test(location.pathname))
    return { ok: false, erro: "Pinterest pediu login — faça login nesta conta no Chrome e tente de novo" };

  // 1) fecha a barra de Rascunhos antes de qualquer clique
  etapa("fechando barra de rascunhos");
  await fecharBarraRascunhos();

  // 2) upload PRIMEIRO; título/descrição/link/pasta só depois da prévia
  const entradaArquivo = await esperar(() =>
    document.querySelector("input[type='file']"), 20000);
  if (!entradaArquivo) return { ok: false, erro: `campo de upload não encontrado em ${location.href} (login? tela mudou?)` };

  etapa("enviando imagem para o Pinterest");
  const arquivo = arquivoDaMidia(midia, item.arquivo || "midia.jpg");
  const transferencia = new DataTransfer();
  transferencia.items.add(arquivo);
  entradaArquivo.files = transferencia.files;
  entradaArquivo.dispatchEvent(new Event("input", { bubbles: true }));
  entradaArquivo.dispatchEvent(new Event("change", { bubbles: true }));

  etapa("aguardando prévia do upload e campos habilitarem");
  const aceitou = await esperarUploadAceito();
  if (aceitou === "erro-formato") return { ok: false, erro: "Pinterest recusou o formato/tamanho da imagem" };
  if (!aceitou) return { ok: false, erro: "upload não confirmou em 60s (sem prévia ou campos não habilitaram)" };
  etapa("upload aceito (prévia visível), preenchendo campos");
  await fecharBarraRascunhos();

  // 3) título ("Conte sobre..."), descrição (contenteditable) e link
  const tituloTexto = truncarTitulo(item.titulo);
  const descricaoTexto = [item.descricao || "", item.hashtags || ""]
    .join(" ").trim();
  async function preencherTudo() {
    const t = campoTitulo();
    if (!t) return "campo de título (Conte sobre...) não encontrado";
    if (!await preencherCampo(t, tituloTexto))
      return "título não ficou no campo (React limpou o valor)";
    const d = campoDescricao();
    if (d && descricaoTexto) {
      const ok = editavel(d)
        ? await preencherEditavel(d, descricaoTexto)
        : await preencherCampo(d, descricaoTexto);
      if (!ok) etapa("aviso: descrição não confirmou no campo");
    }
    const l = campoLink();
    if (l && item.link && !await preencherCampo(l, item.link))
      return "link não ficou no campo (Adicione um link)";
    return null;
  }
  let erroPreencher = await preencherTudo();
  if (erroPreencher) return { ok: false, erro: erroPreencher };

  // 4) pasta: padrão da conta (ex.: Moda) -> alvo (Papelaria), relendo
  const nomePasta = pastaDoItem(item);
  etapa(`selecionando pasta "${nomePasta}"`);
  const pasta = await escolherPasta(nomePasta);
  if (!pasta.ok) {
    return { ok: false, erro: `${pasta.erro}; Pin não publicado para não cair na categoria errada` };
  }
  await dormir(800);

  // a troca de pasta re-renderiza a tela e pode limpar campos: confere
  // título/link e repreenche o que tiver sumido antes de publicar
  if ((campoTitulo()?.value || "") !== tituloTexto ||
      (item.link && (campoLink()?.value || "") !== item.link)) {
    etapa("campos limpos após trocar a pasta; repreenchendo");
    erroPreencher = await preencherTudo();
    if (erroPreencher) return { ok: false, erro: erroPreencher };
    if (normalizar(pastaSelecionada(seletorDePasta())) !== normalizar(nomePasta))
      return { ok: false, erro: `pasta mudou ao repreencher (atual: "${pastaSelecionada(seletorDePasta()) || "?"}")` };
  }

  if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso do Pinterest antes de publicar" };

  // 5) Publicar exato, só com upload aceito e botão habilitado;
  //    "Publicar em outra data" está excluído em botaoPublicar()
  etapa(`pasta "${pasta.pasta}" ok, aguardando botão Publicar habilitar`);
  const botao = await esperar(() => {
    const b = botaoPublicar();
    return b && habilitado(b) ? b : null;
  }, 20000);
  if (!botao) {
    const existe = botaoPublicar();
    return { ok: false, erro: existe
      ? `botão "${(existe.innerText || "").trim()}" segue desabilitado (título="${campoTitulo()?.value || ""}", pasta="${pastaSelecionada(seletorDePasta()) || "?"}", prévia=${!!previaUpload()})`
      : "botão Publicar não encontrado (veja Diagnóstico no popup)" };
  }
  etapa("clicando Publicar");
  botao.click();

  // confirmação: sai da tela de criação ou mostra mensagem de sucesso
  const confirmou = await esperar(() => {
    const texto = normalizar(document.body.innerText);
    return texto.includes("pin publicado") || texto.includes("your pin was published") ||
           texto.includes("salvo em") || !location.pathname.includes("pin-creation");
  }, 30000);
  if (!confirmou) {
    if (avisoNaTela()) return { ok: false, parar: true, erro: "aviso do Pinterest ao publicar" };
    return { ok: false, erro: "sem confirmação de publicação" };
  }
  return { ok: true, pasta: pasta.pasta };
}

// Guarda contra injeção dupla (o fundo injeta de novo se a primeira
// mensagem não responder): sem isto, um item publicaria duas vezes.
if (!window.__publicadorPinterestAtivo) {
  window.__publicadorPinterestAtivo = true;
  chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
    if (msg.tipo === "diagnostico") { responder(diagnostico()); return; }
    if (msg.tipo === "publicar") {
      publicar(msg.item, msg.midia)
        .then(responder)
        .catch(e => responder({ ok: false, erro: e.message }));
      return true;
    }
  });
}
