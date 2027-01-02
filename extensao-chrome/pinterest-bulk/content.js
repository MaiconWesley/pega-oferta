// Roda em br.pinterest.com/settings/* — faz o passo a passo da tela:
// Configurações > Importar conteúdo > Carregar (ao lado de "Carregar arquivo .csv ou .txt")
// > seleciona o CSV no input de arquivo > envia e espera a confirmação/erro.
(() => {
  if (window.__bulkImportInstalado) return;
  window.__bulkImportInstalado = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const visivel = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden";

  async function esperar(fn, timeout, descricao) {
    const inicio = Date.now();
    while (Date.now() - inicio < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(400);
    }
    throw new Error("Não encontrei: " + descricao + " (tela mudou ou não está logado na conta business?). URL atual: " + location.href);
  }
  const clicaveis = () => [...document.querySelectorAll('a,button,[role="button"],[role="link"],[role="menuitem"]')].filter(visivel);
  const porTexto = (regex) => clicaveis().find((el) => regex.test(norm(el.innerText || el.getAttribute("aria-label") || "")));

  function secaoUpload() {
    // texto "Carregar arquivo .csv ou .txt" / "Upload .csv or .txt file"
    const els = [...document.querySelectorAll("div,span,p,h1,h2,h3,label")].filter(visivel);
    return els.find((el) => /(carregar|upload).{0,20}\.csv/.test(norm(el.innerText)) && el.innerText.length < 120);
  }
  function botaoCarregar() {
    const secao = secaoUpload();
    const botoes = clicaveis().filter((el) => /^(carregar|upload|enviar)$/.test(norm(el.innerText || el.getAttribute("aria-label") || "")));
    if (!botoes.length) return null;
    if (!secao) return botoes[0];
    // botão mais perto (verticalmente) do texto da seção
    const y = secao.getBoundingClientRect().top;
    return botoes.sort((a, b) => Math.abs(a.getBoundingClientRect().top - y) - Math.abs(b.getBoundingClientRect().top - y))[0];
  }
  const inputArquivo = () =>
    [...document.querySelectorAll('input[type="file"]')].find((i) => /csv|txt/i.test(i.accept || "") || !i.accept) ||
    document.querySelector('input[type="file"]');
  const dropzone = () =>
    [...document.querySelectorAll("div,label")].filter(visivel).find((el) =>
      /(arraste|drag).{0,40}(solte|drop)|solte o arquivo|drop (your )?file/.test(norm(el.innerText)) && el.innerText.length < 200);

  async function irParaImportarConteudo(etapas) {
    if (secaoUpload() || botaoCarregar()) { etapas.push("Já está na tela Importar conteúdo."); return; }
    const link = await esperar(
      () => porTexto(/^(importar conteudo|import content)$/) || porTexto(/importar conteudo|import content/),
      20000, 'menu "Importar conteúdo" em Configurações');
    link.click();
    etapas.push('Cliquei em "Importar conteúdo".');
    await esperar(() => secaoUpload() || botaoCarregar() || inputArquivo(), 20000, 'seção "Carregar arquivo .csv ou .txt"');
    etapas.push('Seção "Carregar arquivo .csv ou .txt" visível.');
  }

  function entregarArquivo(csvTexto, filename, etapas) {
    const arquivo = new File([csvTexto], filename, { type: "text/csv" });
    const dt = new DataTransfer();
    dt.items.add(arquivo);
    const input = inputArquivo();
    if (input) {
      input.files = dt.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      etapas.push(`Arquivo ${filename} selecionado no input (accept="${input.accept || "—"}").`);
      return true;
    }
    const dz = dropzone();
    if (dz) {
      for (const tipo of ["dragenter", "dragover", "drop"]) {
        dz.dispatchEvent(new DragEvent(tipo, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
      etapas.push(`Arquivo ${filename} solto na área de arrastar (drop).`);
      return true;
    }
    return false;
  }

  async function esperarResultado(etapas) {
    const inicio = Date.now();
    while (Date.now() - inicio < 90000) {
      const texto = norm(document.body.innerText);
      if (/(arquivo (foi )?carregado|upload (concluido|complete|successful)|sucesso|enviamos um e-?mail|confirmacao|processando|importacao (iniciada|em andamento))/.test(texto)) {
        etapas.push("Pinterest confirmou o recebimento (confirmação final por e-mail).");
        return;
      }
      const erro = [...document.querySelectorAll('[role="alert"],[class*="error" i],[class*="Error"]')].filter(visivel)
        .map((el) => el.innerText.trim()).find((t) => t && t.length < 300);
      if (erro) throw new Error("Pinterest recusou: " + erro);
      await sleep(1000);
    }
    etapas.push("Arquivo entregue; sem confirmação visível em 90s — confira o e-mail da conta e os Pins agendados.");
  }

  async function executar({ csvTexto, filename, dryRun }) {
    const etapas = [];
    await irParaImportarConteudo(etapas);
    let input = inputArquivo();
    const btn = botaoCarregar();
    etapas.push(`Diagnóstico: botão Carregar ${btn ? "encontrado" : "não encontrado"}, input de arquivo ${input ? "presente" : "ainda não"}, dropzone ${dropzone() ? "presente" : "não"}.`);
    if (dryRun) return { ok: true, etapas, diagnostico: { url: location.href, botao: !!btn, input: !!input } };

    if (!input && btn) {
      // Clicar em "Carregar" pode abrir o seletor nativo de arquivos: neutraliza
      // o clique do input durante esse clique e selecionamos o arquivo nós mesmos.
      const cliqueOriginal = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () { if (this.type !== "file") return cliqueOriginal.call(this); };
      try { btn.click(); } finally { setTimeout(() => { HTMLInputElement.prototype.click = cliqueOriginal; }, 3000); }
      etapas.push('Cliquei em "Carregar".');
      await esperar(() => inputArquivo() || dropzone(), 15000, "input de arquivo após clicar em Carregar");
    }
    if (!entregarArquivo(csvTexto, filename, etapas)) {
      throw new Error("Não achei input de arquivo nem área de arrastar depois de clicar em Carregar.");
    }
    await sleep(1500);
    // Algumas telas pedem um segundo clique (Enviar/Confirmar/Done) após selecionar.
    const confirmar = porTexto(/^(enviar|confirmar|concluir|done|submit|carregar|upload)$/);
    if (confirmar && !inputArquivo()?.files?.length) { confirmar.click(); etapas.push("Cliquei no botão de confirmar envio."); }
    await esperarResultado(etapas);
    return { ok: true, etapas };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.tipo !== "BULK_IMPORT") return;
    executar(msg)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, erro: e.message }));
    return true;
  });
})();
