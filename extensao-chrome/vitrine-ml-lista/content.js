// Vitrine Ofertas → Lista ML — content script (vitrine do site de ofertas
// + páginas do Mercado Livre logado).
// Lista destino: "Minhas Recomendações" (correção dele em 29/12).
// Caminho principal (descoberto por ele em 29/12): abrindo o produto
// pelo link direto da vitrine, abaixo da caixa "Comprar agora" /
// "Adicionar ao carrinho" tem um botão direto "Adicionar a Minhas
// Recomendações" — um clique e o produto entra na lista, sem passar
// pelo diálogo de listas nem pelos Favoritos.
// Trecho real dele (29/12): o botão NÃO é <button> nem <a> — é um
// <div class="ui-vpp-gift-registry-wishlist-new-experience--mobile">
// com <span class="...__label">Adicionar a <strong
// class="...__name">MinhasRecomendações</strong></span>. A v1.3.0 só
// procurava button/[role]/a, então nunca achava esse botão e caía no
// coração (Favoritos). Agora a classe exata é o seletor principal.
// Se esse botão não aparecer, só tenta "Adicionar a uma lista" já
// visível ou revelado por hover — NUNCA clica no coração/favorito,
// porque o produto NÃO pode ser adicionado aos favoritos.
(() => {
  if (window.__mlListasCopiador) return;
  window.__mlListasCopiador = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const textOf = (el) => (el?.innerText || el?.textContent || el?.getAttribute?.('aria-label') || el?.getAttribute?.('title') || '').replace(/\s+/g, ' ').trim();

  // Bloqueio de verdade, sem falso positivo (correção 1.3.0):
  // o ML carrega iframe de reCAPTCHA/hCaptcha INVISÍVEL (score/badge) em
  // página normal de produto/lista — a versão anterior tratava qualquer
  // iframe desses como "pediu captcha" e pausava sem ter captcha nenhum.
  // Agora só conta desafio VISÍVEL na tela (checkbox/desafio aberto),
  // frase de verificação em título da página ou URL de desafio.
  function visibleCaptchaWidget() {
    const frames = [...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="captcha"]')];
    for (const f of frames) {
      const src = (f.getAttribute('src') || '').toLowerCase();
      if (src.includes('size=invisible')) continue; // score invisível, não é desafio
      if (f.closest('.grecaptcha-badge, [class*="grecaptcha-badge"]')) continue; // selo do canto
      if (!visible(f)) continue;
      const r = f.getBoundingClientRect();
      // Checkbox/desafio real é grande (~300×78 ou mais); iframe de
      // score/preload é 0×0, 1×1 ou faixa fina escondida.
      if (r.width < 200 || r.height < 50) continue;
      return f;
    }
    return null;
  }

  function detectBlockDetail() {
    const url = location.href.toLowerCase();
    const headings = norm([...document.querySelectorAll('h1, h2')].filter(visible).map(textOf).join(' '));
    const body = norm(document.body?.innerText || '').slice(0, 4000);
    const passwordVisible = [...document.querySelectorAll('input[type="password"]')].some(visible);
    if (url.includes('/login') || url.includes('registration') || passwordVisible) {
      if (url.includes('/login') || passwordVisible) return { type: 'login', evidence: url.includes('/login') ? 'URL de login' : 'campo de senha visível' };
    }
    const widget = visibleCaptchaWidget();
    if (widget) return { type: 'captcha', evidence: 'desafio de captcha visível na tela' };
    if (/captcha|challenge|verificacao-de-seguranca/.test(url)) return { type: 'captcha', evidence: 'URL de verificação: ' + location.pathname };
    if (/nao sou um robo|verifique que voce e humano|complete a verificacao|confirme que voce nao e um robo/.test(headings)) {
      return { type: 'captcha', evidence: 'título da página pede verificação' };
    }
    if (/acesso negado|muitas solicitacoes/.test(headings) ||
        (body.length < 600 && /acesso negado|muitas solicitacoes|tente novamente mais tarde/.test(body))) {
      return { type: 'bloqueio', evidence: 'página de bloqueio do ML' };
    }
    return null;
  }
  function detectBlock() { return detectBlockDetail()?.type || null; }

  function itemIdFrom(href) {
    if (!href) return null;
    let m = href.match(/\/p\/(MLB\d{6,})/i);
    if (m) return m[1].toUpperCase();
    m = href.match(/(MLB)-?(\d{6,})/i);
    if (m) return ('MLB' + m[2]).toUpperCase();
    return null;
  }

  function cleanUrl(href, id) {
    try {
      const u = new URL(href, location.origin);
      u.hash = '';
      ['tracking_id', 'matt_tool', 'matt_word', 'matt_source', 'matt_campaign', 'matt_medium', 'utm_source', 'utm_medium', 'utm_campaign'].forEach((p) => u.searchParams.delete(p));
      return u.toString();
    } catch {
      return 'https://www.mercadolivre.com.br/p/' + id;
    }
  }

  function collectAnchors() {
    const map = new Map();
    document.querySelectorAll('a[href]').forEach((a) => {
      const id = itemIdFrom(a.href);
      if (!id) return;
      // ignora links de navegação/categoria sem cara de produto
      if (!/\/p\/MLB|MLB-?\d{6,}/i.test(a.href)) return;
      const card = a.closest('li, article, [class*="card"], [class*="item"], [class*="product"]') || a;
      const img = card.querySelector?.('img') || a.querySelector('img');
      const title = (a.getAttribute('aria-label') || img?.alt || textOf(a) || '').slice(0, 180);
      const prev = map.get(id);
      const entry = { id, url: cleanUrl(a.href, id), title, image: img?.src || img?.dataset?.src || '' };
      if (!prev || (entry.title.length > prev.title.length)) map.set(id, entry);
    });
    return map;
  }

  async function extractProducts({ scroll = true } = {}) {
    let map = collectAnchors();
    // Página que já mostra produtos está funcionando: não pausa por
    // sinal fraco de bloqueio (iframe invisível, frase solta etc.).
    const block = map.size ? null : detectBlockDetail();
    if (block) return { ok: false, block: block.type, blockEvidence: block.evidence, items: [], url: location.href, title: document.title };
    if (scroll) {
      let stable = 0, lastCount = map.size, lastHeight = 0;
      for (let step = 0; step < 16 && stable < 3; step++) {
        // botão "ver mais" se existir
        const more = [...document.querySelectorAll('button, a')].filter(visible)
          .find((el) => /^(ver mais|mostrar mais|carregar mais|ver todos)/.test(norm(textOf(el))));
        if (more) { more.click(); await sleep(1200); }
        window.scrollTo(0, document.body.scrollHeight);
        await sleep(900);
        map = collectAnchors();
        const h = document.body.scrollHeight;
        if (map.size === lastCount && h === lastHeight) stable++; else stable = 0;
        lastCount = map.size; lastHeight = h;
      }
      window.scrollTo(0, 0);
    }
    // Fallback: IDs no JSON embutido (só se a tela rendeu quase nada)
    if (map.size < 3) {
      const html = document.documentElement.innerHTML;
      const ids = new Set([...html.matchAll(/MLB\d{8,}/g)].map((m) => m[0]));
      ids.forEach((id) => { if (!map.has(id)) map.set(id, { id, url: 'https://www.mercadolivre.com.br/p/' + id, title: '', image: '', viaJson: true }); });
    }
    return { ok: true, items: [...map.values()], url: location.href, title: document.title };
  }

  const labelOf = (el) => norm([el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-testid'), textOf(el)].join(' '));
  // Opção explícita do ML: "Adicionar a uma lista" (pode estar na página,
  // no menu do coração/favorito ou no aviso depois de favoritar).
  const ADD_TO_LIST_RE = /adicionar (a|em|para) (uma )?lista|salvar (em|na|para) (uma )?lista|escolher (uma )?lista|mover para (uma )?lista/;
  function addToListCandidates() {
    const els = [...document.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], a')].filter(visible);
    const out = [];
    let order = 0;
    for (const el of els) {
      order++;
      const label = labelOf(el);
      if (!ADD_TO_LIST_RE.test(label)) continue;
      // Título do diálogo ("Adicionar a uma lista" como cabeçalho) e
      // contêineres com muito texto não são a opção clicável.
      if (/^H[1-6]$/.test(el.tagName)) continue;
      if (norm(textOf(el)).length > 60) continue;
      const r = el.getBoundingClientRect();
      out.push({ el, label: textOf(el) || el.getAttribute('aria-label') || '', area: r.width * r.height, clickable: true });
    }
    return out.sort((a, b) => a.area - b.area);
  }

  // Botão direto da caixa de compra: "Adicionar a Minhas
  // Recomendações" (aceita variações: "Adicionar à lista Minhas
  // Recomendações", "Salvar em Minhas Recomendações", sem espaço em
  // "MinhasRecomendações"). Já adicionado, o mesmo botão vira
  // "Adicionado a Minhas Recomendações" / "Remover de Minhas
  // Recomendações" (ou aria-checked/pressed) — isso é o estado
  // "já está na lista", não um botão para clicar de novo.
  const DIRECT_ADD_RE = /(adicionar|salvar|incluir).{0,30}minhas ?recomendacoes|minhas ?recomendacoes.{0,30}(adicionar|salvar|incluir)/;
  const DIRECT_DONE_RE = /(adicionado|salvo|incluido|remover|tirar|excluir).{0,30}minhas ?recomendacoes|minhas ?recomendacoes.{0,30}(adicionado|salvo|incluido)|ja esta.{0,30}minhas ?recomendacoes/;
  function directListButtons() {
    // Seletor principal: a classe exata do trecho real do ML. O botão
    // é div+span (sem button/a/role), por isso a busca antiga por
    // button/[role="button"]/a nunca encontrava.
    const exact = [...document.querySelectorAll(
      '[class*="ui-vpp-gift-registry-wishlist"]'
    )];
    const generic = [...document.querySelectorAll('button, [role="button"], [role="switch"], [role="checkbox"], a')];
    const els = [...new Set([...exact, ...generic])].filter(visible);
    const buyRects = generic.filter(visible)
      .filter((el) => /^(comprar agora|adicionar ao carrinho)$/.test(norm(textOf(el))))
      .map((el) => el.getBoundingClientRect());
    const add = [], done = [];
    for (const el of els) {
      const cls = (el.className || '').toString();
      const isExact = cls.includes('ui-vpp-gift-registry-wishlist');
      // Dentro do bloco exato, quem recebe o clique é o span __label
      // (o div pai tem o mesmo texto; clicar no span borbulha pro div).
      // __icon/__name/__text-before sozinhos não são o botão.
      if (isExact && /__(icon|name|text-before)\b/.test(cls)) continue;
      const label = labelOf(el);
      if (!/minhas ?recomendacoes/.test(label)) continue;
      if (norm(textOf(el)).length > 80) continue;
      if (el.closest('[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]')) continue;
      if (el.closest('[class*="carousel"], [class*="Carousel"], [class*="similar"]')) continue;
      const r = el.getBoundingClientRect();
      let score = isExact ? 1000 : 0;
      if (cls.includes('__label')) score += 100;
      for (const b of buyRects) {
        const below = (r.top + window.scrollY) - (b.bottom + window.scrollY);
        const sameColumn = Math.abs(r.left - b.left) < 220;
        if (below >= -40 && below <= 1400) score = Math.max(score, (isExact ? 1000 : 0) + 100 - Math.round(below / 20) + (sameColumn ? 40 : 0));
      }
      const entry = { el, label: textOf(el) || el.getAttribute('aria-label') || '', score, exact: isExact, top: Math.round(r.top + window.scrollY), left: Math.round(r.left) };
      const marked = el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true' ||
        (isExact && /\b(added|selected|active|checked|is-added)\b/.test(cls.toLowerCase()) && !/adicionar/.test(label));
      if (marked || DIRECT_DONE_RE.test(label)) done.push(entry);
      else if (DIRECT_ADD_RE.test(label)) add.push(entry);
    }
    // Dedupe div+span do mesmo botão (mesmo texto/posição): fica o
    // de maior score (span __label da classe exata).
    const dedupe = (list) => {
      const seen = new Map();
      for (const e of list.sort((a,b)=>b.score-a.score)) {
        const key = norm(e.label) + '@' + Math.round(e.top/10) + ':' + Math.round(e.left/10);
        if (!seen.has(key)) seen.set(key, e);
      }
      return [...seen.values()];
    };
    return { add: dedupe(add), done: dedupe(done) };
  }

  async function findDirectListButton() {
    // Espera a caixa de compra renderizar, depois rola um pouco: o
    // botão fica mais para baixo e pode só aparecer ao rolar.
    let found = await waitFor(() => {
      const f = directListButtons();
      return (f.add.length || f.done.length) ? f : null;
    }, 3500);
    if (found) return found;
    const startY = window.scrollY;
    for (const y of [700, 1300, 1900, 2500]) {
      if (y > document.body.scrollHeight) break;
      window.scrollTo(0, y);
      await sleep(400);
      found = directListButtons();
      if (found.add.length || found.done.length) return found;
    }
    window.scrollTo(0, startY);
    return { add: [], done: [] };
  }

  function favoriteCandidates() {
    const els = [...document.querySelectorAll('button, [role="button"], a')].filter(visible);
    const h1 = [...document.querySelectorAll('h1')].filter(visible)[0];
    const hr = h1?.getBoundingClientRect();
    const scored = [];
    for (const el of els) {
      const label = labelOf(el);
      if (ADD_TO_LIST_RE.test(label)) continue; // esse é o passo seguinte, não o favorito
      let score = 0;
      if (/favorit/.test(label)) score += 40;
      if (/bookmark|wishlist/.test(label)) score += 40;
      if (/^salvar$/.test(label)) score += 10;
      if (!score) continue;
      // Coração de card de recomendação ("quem viu também viu" etc.)
      // NÃO é o do produto: clicar nele favorita/desfavorita outro item.
      if (el.closest('[class*="carousel"], [class*="Carousel"], [class*="recommend"], [class*="similar"], [data-testid*="carousel"]')) score -= 100;
      const r = el.getBoundingClientRect();
      // O coração do produto fica perto do título (h1), no topo da página.
      const dist = hr ? Math.abs((r.top + window.scrollY) - (hr.top + window.scrollY)) : r.top + window.scrollY;
      if (dist < 600) score += 30; else if (dist > 1500) score -= 60;
      scored.push({ el, score, dist, label: textOf(el) || el.getAttribute('aria-label') || '' });
    }
    return scored.sort((a, b) => (b.score - a.score) || (a.dist - b.dist));
  }

  async function clickEl(el) {
    el.scrollIntoView({ block: 'center' });
    await sleep(350);
    // O botão direto é span/div: dispara a sequência de mouse antes
    // do click (borbulha até o handler do ML no span/div pai).
    for (const type of ['mouseover','mouseenter','mousemove','mousedown','mouseup']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
  }
  function hoverEl(el) {
    for (const type of ['mouseover', 'mouseenter', 'mousemove']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function isAlreadySaved(el) {
    const label = norm([el.getAttribute('aria-label'), el.getAttribute('title')].join(' '));
    return el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('aria-checked') === 'true' ||
      /remover dos favoritos|tirar dos favoritos|excluir dos favoritos|desfavoritar|remover da lista|ja esta nos favoritos/.test(label) ||
      /\b(active|selected|filled|checked|is-favorite|favorited)\b/.test((el.className || '').toString().toLowerCase());
  }

  function dialogRoot() {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [class*="modal"], [class*="Modal"], [class*="bottom-sheet"], [class*="sheet"], [class*="popover"], [class*="dropdown"]')].filter(visible);
    const scored = dialogs.map((d) => {
      const options = listOptions(d);
      const heading = norm([...d.querySelectorAll('h1,h2,h3,[role="heading"]')].map(textOf).join(' '));
      let score = options.length * 10;
      if (ADD_TO_LIST_RE.test(heading) || /escolha|selecione|suas listas|minhas listas/.test(heading)) score += 100;
      if (d.getAttribute('role') === 'dialog' || d.getAttribute('aria-modal') === 'true') score += 50;
      if (options.some((o) => /minhas recomendacoes/.test(norm(o.text)))) score += 80;
      const r = d.getBoundingClientRect();
      return { d, options, score, area: r.width * r.height };
    }).filter((x) => x.options.length);
    // Maior pontuação; em empate, o menor contêiner (o diálogo, não o overlay).
    scored.sort((a, b) => (b.score - a.score) || (a.area - b.area));
    return scored[0]?.d || null;
  }

  function listOptions(root) {
    const scope = root || document;
    const selector = 'button, [role="button"], [role="option"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], label, li, a, div, span';
    const els = [...scope.querySelectorAll(selector)].filter(visible);
    const out = [];
    let order = 0;
    for (const el of els) {
      order++;
      if (el === scope) continue;
      const t = textOf(el);
      if (!t || t.length > 120) continue;
      const n = norm(t);
      if (/^(salvar|confirmar|adicionar|pronto|cancelar|fechar|criar|nova lista|criar lista|concluir)$/.test(n)) continue;
      if (ADD_TO_LIST_RE.test(n) && n.length <= 40) continue;
      // "Meus favoritos Predeterminada" (nome + descrição juntos) também é
      // Favoritos: a regex antiga exigia separador ·/- e não reconhecia.
      const isFavorites = /^(meus favoritos|favoritos)\b/.test(n) && !/recomendacoes/.test(n);
      // Contêiner que junta várias listas (ex.: "Favoritos Minhas
      // recomendações Criar lista") não é uma linha: clicar nele pode
      // marcar/desmarcar a lista errada.
      if (!isFavorites && /\bfavoritos\b/.test(n) && /(recomendacoes|melina|biel|criar lista|nova lista)/.test(n)) continue;
      if (!isFavorites && /(criar lista|nova lista)/.test(n) && n.length > 25) continue;
      if (/^(adicionar a uma lista|escolha uma lista|selecione uma lista|suas listas|minhas listas)$/.test(n)) continue;
      const checkbox = el.querySelector?.('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]');
      const r = el.getBoundingClientRect();
      if (r.height > 160) continue; // linha de lista, não o diálogo inteiro
      // Linha do diálogo do ML nem sempre é button/label nem tem cursor
      // pointer: pode ser um div largo com nome + descrição ("Minhas
      // recomendações Predeterminada"). Dentro de um diálogo, uma
      // faixa larga e baixa com texto curto é tratada como linha.
      const looksLikeRow = !!root && root !== document && t.length <= 90 &&
        r.width >= 140 && r.height >= 24 && r.height <= 120;
      const clickable = /^(BUTTON|A|LABEL|LI)$/.test(el.tagName) ||
        ['button','option','checkbox','radio','menuitem','menuitemcheckbox','menuitemradio'].includes(el.getAttribute('role')) ||
        !!checkbox || getComputedStyle(el).cursor === 'pointer' ||
        !!el.closest('label, [role="checkbox"], [role="radio"], [role="option"], [role="menuitemcheckbox"], [role="menuitemradio"]') ||
        looksLikeRow;
      if (!clickable) continue;
      out.push({ el, text: t, area: r.width * r.height, checkbox: !!checkbox, isFavorites, order });
    }
    // Dedupe por texto normalizado: mantém a menor linha clicável
    // (a linha da lista, não um contêiner pai com o mesmo texto).
    const seen = new Map();
    // Entre elementos com o mesmo texto, prefere a linha que contém a
    // caixinha (clicar no texto solto pode não marcar a lista).
    for (const o of out.sort((a, b) => ((b.checkbox ? 1 : 0) - (a.checkbox ? 1 : 0)) || (a.area - b.area))) {
      const key = norm(o.text);
      if (!seen.has(key)) seen.set(key, o);
    }
    return [...seen.values()];
  }

  async function waitFor(fn, timeout = 6000, step = 300) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(step); }
    return null;
  }

  function matchListOption(allOptions, destinationName, destinationId) {
    // 1) Pelo ID da lista (vem da URL destino): vale mesmo se a linha
    // do diálogo tiver outro rótulo — é a mesma lista, não Favoritos
    // genérico. Antes, linhas rotuladas Favoritos eram filtradas
    // antes dessa checagem e o ID nunca casava.
    if (destinationId) {
      const byId = allOptions.find((o) => (o.el.outerHTML || '').includes(destinationId));
      if (byId) { byId.matchedById = true; return byId; }
    }
    const wanted = norm(destinationName || 'Minhas Recomendações');
    const options = allOptions.filter((o) => !o.isFavorites || norm(o.text).includes(wanted));
    const byShortest = [...options].sort((a, b) => a.text.length - b.text.length);
    const exact = byShortest.find((o) => norm(o.text) === wanted);
    if (exact) return exact;
    const starts = byShortest.find((o) => norm(o.text).startsWith(wanted));
    if (starts) return starts;
    // Linha pode vir "Minhas recomendações Predeterminada" /
    // "Minhas recomendações · 12 produtos": exige TODAS as palavras
    // do nome (minhas + recomendacoes), vence a linha mais curta.
    const tokens = wanted.split(' ').filter((w) => w.length > 2);
    const byTokens = byShortest.filter((o) => tokens.length && tokens.every((w) => norm(o.text).includes(w)));
    if (byTokens.length) return byTokens[0];
    const contains = byShortest.filter((o) => norm(o.text).includes(wanted));
    if (contains.length) return contains[0];
    return null;
  }

  async function chooseList(destinationName, destinationId) {
    const root = await waitFor(() => {
      const d = dialogRoot();
      return d && listOptions(d).length ? d : null;
    }, 6000);
    if (!root) return { status: 'sem-dialogo', options: [] };
    const options = listOptions(root);
    const optionTexts = options.map((o) => o.text);
    let target = matchListOption(options, destinationName, destinationId);
    // Sem fallback: o produto tem que entrar em "Minhas
    // Recomendações". Se essa lista não aparecer no diálogo (nem pelo
    // nome, nem pelo ID), para sem confirmar nada — nada de jogar em
    // "Melina e Biel" ou só nos Favoritos. O registro mostra as
    // opções vistas para conferir o nome real da linha.
    if (!target || (target.isFavorites && !target.matchedById)) {
      return { status: 'lista-nao-encontrada', options: optionTexts };
    }

    const checkboxOf = (opt) => {
      if (!opt) return null;
      if (/^(INPUT)$/.test(opt.el.tagName)) return opt.el;
      const inside = opt.el.querySelector?.('input[type="checkbox"], input[type="radio"]');
      if (inside) return inside;
      const label = opt.el.closest?.('label');
      const inLabel = label?.querySelector('input[type="checkbox"], input[type="radio"]');
      if (inLabel) return inLabel;
      // A caixinha pode ser irmã do texto, dentro da linha da lista:
      // sobe até achar um ancestral com UMA caixinha só (a desta linha).
      let node = opt.el.parentElement;
      for (let i = 0; i < 5 && node && node !== root.parentElement; i++) {
        const boxes = node.querySelectorAll?.('input[type="checkbox"], input[type="radio"]') || [];
        if (boxes.length === 1) return boxes[0];
        if (boxes.length > 1) break;
        if (node === root) break;
        node = node.parentElement;
      }
      return null;
    };
    const optionChecked = (opt) => {
      if (!opt) return false;
      const cb = checkboxOf(opt);
      if (cb && cb.checked) return true;
      let node = opt.el;
      for (let i = 0; i < 4 && node; i++) {
        if (node.getAttribute?.('aria-checked') === 'true' ||
            node.getAttribute?.('aria-selected') === 'true' ||
            node.getAttribute?.('aria-pressed') === 'true') return true;
        if (/(checked|selected|is-checked|is-selected)/.test((node.className || '').toString().toLowerCase())) return true;
        if (node === root) break;
        node = node.parentElement;
      }
      return false;
    };
    const dialogOpen = () => document.contains(root) && visible(root);
    const successText = () => /adicionado (a|à|em) (sua )?lista|salvo (na|em) (sua )?lista|produto adicionado|item adicionado/.test(norm(document.body.innerText || ''));
    // O ML pode redesenhar o diálogo a cada clique: relê as opções
    // antes de conferir o estado, em vez de confiar no nó antigo.
    const refresh = (name) => {
      if (!dialogOpen()) return null;
      const fresh = listOptions(root);
      const hit = matchListOption(fresh, name || destinationName, destinationId) ||
        fresh.find((o) => norm(o.text) === norm(target.text)) || null;
      if (hit && target.matchedById) hit.matchedById = true;
      return hit;
    };
    const refreshFavorites = () => dialogOpen() ? (listOptions(root).find((o) => o.isFavorites) || null) : null;

    const alreadyInList = optionChecked(target);

    // Marca a lista destino e CONFERE que ela ficou marcada. Sem essa
    // conferência, um clique que não pegava na linha fazia a extensão
    // confirmar o diálogo só com "Meus favoritos" marcado (que já vem
    // marcado) e gravar como adicionado à lista — o defeito relatado.
    let clickedTarget = false;
    for (let attempt = 0; attempt < 3 && dialogOpen(); attempt++) {
      const cur = refresh() || target;
      if (optionChecked(cur)) { target = cur; break; }
      if (attempt === 1) {
        const cb = checkboxOf(cur);
        if (cb) { cb.scrollIntoView({ block: 'center' }); await sleep(300); cb.click(); clickedTarget = true; }
        else { await clickEl(cur.el); clickedTarget = true; }
      } else {
        await clickEl(cur.el);
        clickedTarget = true;
      }
      await sleep(900);
      target = refresh() || cur;
    }
    // Linha que seleciona e fecha o diálogo sozinha (escolha única):
    // clicou na destino e o diálogo fechou = entrou nela. Aviso de
    // sucesso com o diálogo ainda aberto NÃO basta: ainda falta
    // desmarcar "Meus favoritos" e confirmar.
    if (!dialogOpen()) {
      if (clickedTarget || alreadyInList) {
        return { status: 'escolhida', option: target.text, options: optionTexts, alreadyInList, confirmed: true, matchedById: !!target.matchedById };
      }
      return { status: 'sem-confirmacao', option: target.text, options: optionTexts, alreadyInList, matchedById: !!target.matchedById };
    }
    target = refresh() || target;
    if (!optionChecked(target)) {
      // NÃO confirma: confirmar aqui salvaria só os Favoritos.
      const states = listOptions(root).map((o) => o.text + (optionChecked(o) ? ' [marcada]' : ''));
      const cancel = [...root.querySelectorAll('button, [role="button"]')].filter(visible)
        .find((el) => /^(cancelar|fechar|voltar)$/.test(norm(textOf(el))));
      if (cancel) { cancel.click(); await sleep(600); }
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { status: 'sem-confirmacao', option: target.text, options: states, alreadyInList, matchedById: !!target.matchedById,
        detail: 'cliquei em "' + target.text + '" mas ela não ficou marcada; não confirmei para não salvar só nos Favoritos. Opções: ' + states.join(' | ') };
    }

    // "Meus favoritos" NÃO é o destino: se ele veio marcado (o clique
    // no coração marca) e é uma linha diferente da destino, desmarca
    // antes de confirmar — o produto entra em "Minhas Recomendações",
    // não nos favoritos. Se a linha destino for a própria linha
    // casada pelo ID da lista, não mexe nela.
    let favoritesUnchecked = false;
    const targetIsFavoritesRow = target.isFavorites && target.matchedById;
    if (!targetIsFavoritesRow && dialogOpen()) {
      let favNow = refreshFavorites();
      if (favNow && optionChecked(favNow)) {
        await clickEl(favNow.el);
        await sleep(700);
        favNow = refreshFavorites();
        if (favNow && optionChecked(favNow)) {
          const fcb = checkboxOf(favNow);
          if (fcb && fcb.checked) { fcb.click(); await sleep(500); }
          favNow = refreshFavorites();
        }
        favoritesUnchecked = !(favNow && optionChecked(favNow));
        // Desmarcar Favoritos pode ter desmarcado a destino (escolha
        // única disfarçada): a destino tem prioridade, remarca ela.
        target = refresh() || target;
        if (!optionChecked(target) && dialogOpen()) {
          await clickEl(target.el);
          await sleep(700);
          target = refresh() || target;
          const cb = checkboxOf(target);
          if (!optionChecked(target) && cb && !cb.checked) { cb.click(); await sleep(500); target = refresh() || target; }
        }
        favNow = refreshFavorites();
        if (favNow && optionChecked(favNow) && optionChecked(target)) {
          const states = listOptions(root).map((o) => o.text + (optionChecked(o) ? ' [marcada]' : ''));
          return { status: 'sem-confirmacao', option: target.text, options: states, alreadyInList, matchedById: !!target.matchedById,
            detail: '"' + target.text + '" marcou, mas "Meus favoritos" não desmarcou; não confirmei para não salvar nos favoritos. Opções: ' + states.join(' | ') };
        }
      } else {
        favoritesUnchecked = true;
      }
    }

    // Trava final: só confirma com a lista destino marcada na tela.
    target = refresh() || target;
    if (dialogOpen() && !optionChecked(target)) {
      const states = listOptions(root).map((o) => o.text + (optionChecked(o) ? ' [marcada]' : ''));
      return { status: 'sem-confirmacao', option: target.text, options: states, alreadyInList, matchedById: !!target.matchedById,
        detail: '"' + target.text + '" desmarcou antes de confirmar; não confirmei para não salvar só nos Favoritos. Opções: ' + states.join(' | ') };
    }
    const confirm = await waitFor(() => [...root.querySelectorAll('button, [role="button"]')].filter(visible)
      .find((el) => /^(salvar|confirmar|adicionar|pronto|concluir)$/.test(norm(textOf(el))) && !el.disabled && el.getAttribute('aria-disabled') !== 'true'), 3000);
    if (confirm) { confirm.click(); await sleep(1400); }
    const confirmed = successText() || !dialogOpen();
    if (!confirmed) return { status: 'sem-confirmacao', option: target.text, options: optionTexts, alreadyInList, matchedById: !!target.matchedById };
    return { status: 'escolhida', option: target.text, options: optionTexts, alreadyInList, favoritesUnchecked, confirmed: true, matchedById: !!target.matchedById, checkedBeforeConfirm: true };
  }

  // Fluxo certo no ML (correção dele): primeiro o botão direto
  // "Adicionar a Minhas Recomendações" abaixo da caixa de compra;
  // se ele não aparecer, "Adicionar a uma lista" e aí sim escolher a
  // lista configurada. Favoritar sozinho NÃO conta.
  async function addToList({ destinationName = 'Minhas Recomendações', destinationId = '' } = {}) {
    // Só pausa por bloqueio se a página não oferece o fluxo (sem botão
    // direto, sem opção de lista e sem favorito). Página de produto
    // funcionando vence.
    const block = detectBlockDetail();
    if (block) {
      const direct0 = directListButtons();
      if (!direct0.add.length && !direct0.done.length && !addToListCandidates().length && !favoriteCandidates().length) {
        return { ok: false, status: block.type, detail: 'Página pediu ' + block.type + ' (' + block.evidence + ')' };
      }
    }
    const steps = [];

    // 0) botão direto "Adicionar a Minhas Recomendações" (abaixo de
    // "Comprar agora" / "Adicionar ao carrinho", abrindo pelo link
    // direto da vitrine). Um clique, sem diálogo e sem Favoritos.
    const direct = await findDirectListButton();
    if (direct.done.length) {
      steps.push('botão direto já mostra "' + direct.done[0].label + '"');
      return { ok: true, status: 'copiado', detail: 'Já estava em "' + destinationName + '" (' + steps.join(' → ') + ')', already: true, steps, listUsed: destinationName, rowText: direct.done[0].label, directButton: true };
    }
    if (direct.add.length) {
      const btn = direct.add[0];
      const successBefore = /voce adicionou o produto a lista|adicionado a minhas ?recomendacoes/.test(norm(document.body.innerText || ''));
      await clickEl(btn.el);
      steps.push('cliquei no botão direto "' + btn.label + '"' + (btn.exact ? ' (classe ui-vpp-gift-registry-wishlist, abaixo da caixa de compra)' : ' (abaixo da caixa de compra)'));
      // Só grava como adicionado com confirmação na tela: botão vira
      // "Adicionado/Remover..." ou aparece o aviso do ML. Se abrir o
      // diálogo de listas, segue para escolher a lista nele.
      const outcome = await waitFor(() => {
        if (dialogRoot()) return 'dialogo';
        if (directListButtons().done.length) return 'marcado';
        if (!successBefore && /voce adicionou o produto a lista|adicionado a minhas ?recomendacoes|produto adicionado a (sua )?lista/.test(norm(document.body.innerText || ''))) return 'aviso';
        return null;
      }, 6000, 400);
      if (outcome === 'marcado' || outcome === 'aviso') {
        steps.push(outcome === 'marcado' ? 'botão direto mudou para adicionado (conferi)' : 'ML exibiu o aviso de produto adicionado à lista');
        return { ok: true, status: 'copiado', detail: 'Adicionado em "' + destinationName + '" (' + steps.join(' → ') + ')', already: false, steps, listUsed: destinationName, rowText: btn.label, directButton: true };
      }
      if (outcome !== 'dialogo') {
        // Sem confirmação não grava como adicionado (pode ter ido só
        // para Favoritos ou nada). Se entrou de verdade, a próxima
        // rodada relê a lista destino e pula sem duplicar.
        return { ok: false, status: 'sem-confirmacao', detail: 'Cliquei no botão direto "' + btn.label + '" mas não vi confirmação (botão não mudou nem apareceu aviso) — não gravei como adicionado (' + steps.join(' → ') + ')', steps };
      }
      steps.push('botão direto abriu o diálogo de listas');
      const chosenDirect = await chooseList(destinationName, destinationId);
      if (chosenDirect.status === 'escolhida') {
        steps.push((chosenDirect.alreadyInList ? 'já estava em "' : 'marquei "') + chosenDirect.option + '"' + (chosenDirect.checkedBeforeConfirm ? ' (conferi marcada) ' : ' ') + 'e confirmei');
        if (chosenDirect.favoritesUnchecked) steps.push('desmarquei "Meus favoritos"');
        return { ok: true, status: 'copiado', detail: 'Adicionado em "' + destinationName + '" (' + steps.join(' → ') + ')', already: false, steps, matchedById: !!chosenDirect.matchedById, listUsed: destinationName, rowText: chosenDirect.option, directButton: true };
      }
      return { ok: false, status: chosenDirect.status === 'lista-nao-encontrada' ? 'lista-nao-encontrada' : 'sem-confirmacao', detail: (chosenDirect.detail || ('Botão direto abriu as listas mas não achei "' + destinationName + '". Opções vistas: ' + (chosenDirect.options || []).join(' | '))) + ' (' + steps.join(' → ') + ')', options: chosenDirect.options, steps };
    }
    steps.push('botão direto "Adicionar a Minhas Recomendações" não apareceu; tentando "Adicionar a uma lista"');

    // 1) a opção "Adicionar a uma lista" já está visível na página?
    let addOpt = await waitFor(() => addToListCandidates()[0], 3000);
    let already = false;

    if (!addOpt) {
      // 2) senão, abre pelo coração/favorito: hover (menu) e, se preciso, clique.
      const cand = await waitFor(() => favoriteCandidates()[0], 8000);
      if (!cand) {
        return { ok: false, status: 'sem-botao-favorito', detail: 'Não achei "Adicionar a uma lista" nem botão de favorito nesta página', steps };
      }
      already = isAlreadySaved(cand.el);
      cand.el.scrollIntoView({ block: 'center' });
      await sleep(400);
      hoverEl(cand.el);
      // Hover também nos pais: o menu "Adicionar a uma lista" às vezes
      // abre pelo contêiner do coração, não pelo botão em si.
      let parent = cand.el.parentElement;
      for (let i = 0; i < 3 && parent; i++) { hoverEl(parent); parent = parent.parentElement; }
      addOpt = await waitFor(() => addToListCandidates()[0], 2500);
      if (!addOpt) {
        // NUNCA clicar no coração: isso adiciona aos Favoritos, o que
        // ele proibiu. Sem botão direto e sem "Adicionar a uma lista"
        // visível/hover, para sem tocar em nada.
        return { ok: false, status: 'sem-botao-direto', detail: 'Não achei o botão "Adicionar a MinhasRecomendações" (classe ui-vpp-gift-registry-wishlist) nem "Adicionar a uma lista" visível — não cliquei no coração para não adicionar aos favoritos (' + steps.join(' → ') + ')', already, steps };
      }
    }

    if (addOpt) {
      await clickEl(addOpt.el);
      steps.push('cliquei em "' + (addOpt.label || 'Adicionar a uma lista') + '"');
      await sleep(1400);
      // Se as listas abriram, segue; bloqueio só pausa sem diálogo.
      if (!dialogRoot()) {
        const block3 = detectBlockDetail();
        if (block3) return { ok: false, status: block3.type, detail: 'Página pediu ' + block3.type + ' após "Adicionar a uma lista" (' + block3.evidence + ')', steps };
      }
    } else {
      steps.push('não apareceu a opção "Adicionar a uma lista"');
    }

    // 3) com as listas abertas, escolhe a configurada e confirma
    const chosen = await chooseList(destinationName, destinationId);
    if (chosen.status === 'escolhida') {
      steps.push((chosen.alreadyInList ? 'já estava em "' : 'marquei "') + chosen.option + '"' + (chosen.checkedBeforeConfirm ? ' (conferi marcada) ' : ' ') + 'e confirmei');
      if (chosen.favoritesUnchecked) steps.push('desmarquei "Meus favoritos"');
      if (chosen.matchedById && norm(chosen.option) !== norm(destinationName)) steps.push('linha do diálogo "' + chosen.option + '" reconhecida pelo ID da lista destino');
      return { ok: true, status: 'copiado', detail: 'Adicionado em "' + destinationName + '"' + (norm(chosen.option) !== norm(destinationName) ? ' (linha "' + chosen.option + '")' : '') + ' (' + steps.join(' → ') + ')', already, steps, matchedById: !!chosen.matchedById, listUsed: destinationName, rowText: chosen.option };
    }
    if (chosen.status === 'sem-confirmacao') {
      return { ok: false, status: 'sem-confirmacao', detail: (chosen.detail || ('Escolhi "' + (chosen.option || destinationName) + '" mas o diálogo não confirmou')) + ' (' + steps.join(' → ') + ')', options: chosen.options, already, steps };
    }
    if (chosen.status === 'lista-nao-encontrada') {
      return { ok: false, status: 'lista-nao-encontrada', detail: 'Listas abriram mas não achei a destino' + (destinationName ? ' "' + destinationName + '"' : ' (nome da lista vazio no popup)') + '. Opções vistas: ' + chosen.options.join(' | '), options: chosen.options, already, steps };
    }
    const toast = norm(document.body.innerText || '');
    if (/adicionado aos favoritos|salvo nos favoritos/.test(toast)) {
      return { ok: false, status: 'so-favorito', detail: 'Só favoritou — a opção "Adicionar a uma lista" não abriu as listas (' + steps.join(' → ') + ')', already, steps };
    }
    if (already) return { ok: false, status: 'ja-favorito-sem-dialogo', detail: 'Já estava favoritado e "Adicionar a uma lista" não abriu as listas (' + steps.join(' → ') + ')', already, steps };
    return { ok: false, status: 'sem-confirmacao', detail: 'Não vi as listas abrirem (' + steps.join(' → ') + ')', already, steps };
  }

  // ---- Vitrine do site de ofertas (ofertas.mwms.com.br/vitrine) ----
  // A vitrine mostra 24 por vez ("Ver mais ofertas") entre as últimas
  // ofertas enviadas e tem filtro por loja. Para pegar TODOS os do
  // Mercado Livre: clica no filtro "Mercado Livre", clica em "Ver mais"
  // até acabar e lê os cards (link /ir/<id>, botão "Pegar no Mercado
  // Livre"). Produto marcado "Acabou" é pulado.
  async function extractVitrineMl() {
    const cards = () => [...document.querySelectorAll('a[href*="/ir/"]')];
    const ready = await waitFor(() => (cards().length ? true : null), 12000);
    if (!ready) return { ok: false, detail: 'Vitrine abriu sem nenhum produto (a[href*="/ir/"])', items: [], totalCards: 0, ended: 0 };
    const filterBtn = [...document.querySelectorAll('button')].filter(visible)
      .find((b) => norm(textOf(b)) === 'mercado livre');
    let filtered = false;
    if (filterBtn && filterBtn.getAttribute('aria-pressed') !== 'true') {
      filterBtn.click();
      filtered = true;
      await sleep(900);
    }
    for (let step = 0; step < 30; step++) {
      const more = [...document.querySelectorAll('button')].filter(visible)
        .find((b) => /^ver mais/.test(norm(textOf(b))));
      if (!more) break;
      more.click();
      await sleep(700);
    }
    const map = new Map();
    let ended = 0;
    for (const a of cards()) {
      const m = (a.getAttribute('href') || '').match(/\/ir\/([^/?#]+)/);
      if (!m) continue;
      const offerId = decodeURIComponent(m[1]);
      const li = a.closest('li');
      const text = norm(textOf(a));
      // Só Mercado Livre: pelo texto do botão do card. Com o filtro
      // clicado todos são ML, mas confere mesmo assim (filtro pode
      // não existir se só houver uma loja na vitrine).
      if (!/pegar no mercado livre/.test(text)) continue;
      if (li?.classList.contains('is-acabou') || /\bacabou\b/.test(text)) { ended++; continue; }
      if (map.has(offerId)) continue;
      const title = textOf(a.querySelector('strong')) || textOf(a).slice(0, 120);
      map.set(offerId, { offerId, irUrl: new URL(a.getAttribute('href'), location.origin).toString(), title });
    }
    return { ok: true, items: [...map.values()], totalCards: cards().length, ended, filtered, url: location.href };
  }

  async function diagnostic() {
    const blockDetail = detectBlockDetail();
    const block = blockDetail?.type || null;
    const cands = favoriteCandidates();
    const resources = performance.getEntriesByType('resource').map((r) => r.name)
      .filter((n) => /bookmark|wishlist|list/i.test(n)).slice(0, 10);
    return {
      ok: !block, block, blockEvidence: blockDetail?.evidence || null, url: location.href, title: document.title,
      favoriteButtons: cands.map((c) => ({ label: c.label, score: c.score, already: isAlreadySaved(c.el) })),
      directListButtons: (() => { const d = directListButtons(); return [...d.add.map((b) => b.label), ...d.done.map((b) => b.label + ' [já na lista]')]; })(),
      addToListButtons: addToListCandidates().map((c) => c.label),
      networkHints: resources,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      try {
        if (msg?.type === 'VITRINE_EXTRACT_ML') sendResponse(await extractVitrineMl());
        else if (msg?.type === 'ML_EXTRACT') sendResponse(await extractProducts(msg));
        else if (msg?.type === 'ML_ADD') sendResponse(await addToList(msg));
        else if (msg?.type === 'ML_DIAGNOSTIC') sendResponse(await diagnostic());
        else if (msg?.type === 'ML_PING') sendResponse({ ok: true, url: location.href });
        else sendResponse({ ok: false, detail: 'mensagem desconhecida' });
      } catch (e) {
        sendResponse({ ok: false, status: 'erro', detail: String(e?.message || e) });
      }
    })();
    return true;
  });
})();
