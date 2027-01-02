// Copiador de Listas ML — content script (roda nas páginas do Mercado Livre logado)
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
      if (options.some((o) => /melina/.test(norm(o.text)) && /biel/.test(norm(o.text)))) score += 80;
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
      const isFavorites = /^(meus favoritos|favoritos)\b/.test(n) && !/melina|biel/.test(n);
      // Contêiner que junta várias listas (ex.: "Favoritos Melina e Biel
      // Criar lista") não é uma linha: clicar nele pode desmarcar
      // Favoritos em vez de marcar a lista destino.
      if (!isFavorites && /\bfavoritos\b/.test(n) && /(melina|biel|criar lista|nova lista)/.test(n)) continue;
      if (!isFavorites && /(criar lista|nova lista)/.test(n) && n.length > 25) continue;
      if (/^(adicionar a uma lista|escolha uma lista|selecione uma lista|suas listas|minhas listas)$/.test(n)) continue;
      const checkbox = el.querySelector?.('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]');
      const r = el.getBoundingClientRect();
      if (r.height > 160) continue; // linha de lista, não o diálogo inteiro
      // Linha do diálogo do ML nem sempre é button/label nem tem cursor
      // pointer: pode ser um div largo com nome + descrição ("Melina e
      // Biel lista de afiliados, privada"). Dentro de um diálogo, uma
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
    const options = allOptions.filter((o) => !o.isFavorites);
    if (destinationId) {
      const byId = options.find((o) => (o.el.outerHTML || '').includes(destinationId));
      if (byId) return byId;
    }
    const wanted = norm(destinationName || 'Melina e Biel');
    const byShortest = [...options].sort((a, b) => a.text.length - b.text.length);
    const exact = byShortest.find((o) => norm(o.text) === wanted);
    if (exact) return exact;
    const starts = byShortest.find((o) => norm(o.text).startsWith(wanted));
    if (starts) return starts;
    // Linha pode vir "Melina e Biel · 12 produtos" / "Melina & Biel Achadinhos"
    const tokens = wanted.split(' ').filter((w) => w.length > 2);
    // Várias linhas podem conter o nome (linha + descrição, ex.:
    // "Melina e Biel" e "Melina e Biel lista de afiliados, privada"):
    // antes isso virava "lista não encontrada"; agora vence a mais curta.
    const byTokens = byShortest.filter((o) => tokens.length && tokens.every((w) => norm(o.text).includes(w)));
    if (byTokens.length) return byTokens[0];
    const contains = byShortest.filter((o) => norm(o.text).includes(wanted));
    if (contains.length) return contains[0];
    if (!destinationName && options.length === 1) return options[0];
    return null;
  }

  // Pedido dele: se a lista configurada não aparecer no diálogo, não
  // para com "lista não encontrada" — adiciona na lista que existir
  // (primeira lista própria na ordem da tela; Favoritos nunca conta).
  // Descrições soltas ("privada", "predeterminada"...) não são
  // lista e ficam por último.
  function fallbackListOption(options) {
    const descriptive = (o) => /^(lista de afiliados|privada|publica|predeterminada|\d+ produtos?)$/.test(norm(o.text)) ||
      (/\b(privada|predeterminada)\b/.test(norm(o.text)) && !/melina|biel/.test(norm(o.text)) && norm(o.text).length < 40);
    const byOrder = [...options].sort((a, b) => (a.order || 0) - (b.order || 0));
    // Favoritos não é fallback: adicionar aos favoritos não é
    // adicionar a uma lista (reclamação dele). Sem outra lista no
    // diálogo, devolve null e a rodada para sem confirmar nada.
    return byOrder.find((o) => !o.isFavorites && !descriptive(o)) ||
      byOrder.find((o) => !o.isFavorites) || null;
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
    let fallback = false;
    if (!target) {
      target = fallbackListOption(options);
      fallback = !!target;
    }
    // Favoritos NUNCA é destino nem fallback: se o diálogo só mostra
    // Favoritos, para sem confirmar (era a reclamação: a extensão
    // estava adicionando aos favoritos em vez de a uma lista).
    if (!target || target.isFavorites) {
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
      return matchListOption(fresh, name || destinationName, destinationId) ||
        fresh.find((o) => norm(o.text) === norm(target.text)) || null;
    };
    const refreshFavorites = () => dialogOpen() ? (listOptions(root).find((o) => o.isFavorites) || null) : null;

    const alreadyInList = optionChecked(target);
    const favoritesBefore = options.find((o) => o.isFavorites) || null;
    const favoritesWasChecked = optionChecked(favoritesBefore);
    const targetIsRadio = checkboxOf(target)?.type === 'radio';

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
    // clicou na destino e fechou/mostrou sucesso = entrou nela.
    if (!dialogOpen() || successText()) {
      if (clickedTarget || alreadyInList) {
        return { status: 'escolhida', option: target.text, options: optionTexts, alreadyInList, confirmed: true, fallback };
      }
      return { status: 'sem-confirmacao', option: target.text, options: optionTexts, alreadyInList, fallback };
    }
    target = refresh() || target;
    if (!optionChecked(target)) {
      // NÃO confirma: confirmar aqui salvaria só os Favoritos.
      const states = listOptions(root).map((o) => o.text + (optionChecked(o) ? ' [marcada]' : ''));
      const cancel = [...root.querySelectorAll('button, [role="button"]')].filter(visible)
        .find((el) => /^(cancelar|fechar|voltar)$/.test(norm(textOf(el))));
      if (cancel) { cancel.click(); await sleep(600); }
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { status: 'sem-confirmacao', option: target.text, options: states, alreadyInList, fallback,
        detail: 'cliquei em "' + target.text + '" mas ela não ficou marcada; não confirmei para não salvar só nos Favoritos. Opções: ' + states.join(' | ') };
    }

    // Favoritos marcado não pode ser desmarcado ao escolher a destino:
    // restaura antes de confirmar (checkbox; radio é escolha única).
    let favoritesRestored = false;
    if (favoritesWasChecked && !targetIsRadio && dialogOpen()) {
      const favNow = refreshFavorites();
      if (favNow && !optionChecked(favNow)) {
        await clickEl(favNow.el);
        await sleep(700);
        let favAfter = refreshFavorites();
        if (favAfter && !optionChecked(favAfter)) {
          const fcb = checkboxOf(favAfter);
          if (fcb && !fcb.checked) { fcb.click(); await sleep(500); }
          favAfter = refreshFavorites();
        }
        favoritesRestored = !!(favAfter && optionChecked(favAfter));
        // Se remarcar Favoritos desmarcou a destino (escolha única
        // disfarçada), a destino tem prioridade: remarca ela.
        target = refresh() || target;
        if (!optionChecked(target) && dialogOpen()) {
          await clickEl(target.el);
          await sleep(700);
          target = refresh() || target;
          const cb = checkboxOf(target);
          if (!optionChecked(target) && cb && !cb.checked) { cb.click(); await sleep(500); target = refresh() || target; }
        }
      }
    }
    // Trava final: só confirma com a lista destino marcada na tela.
    target = refresh() || target;
    if (dialogOpen() && !optionChecked(target)) {
      const states = listOptions(root).map((o) => o.text + (optionChecked(o) ? ' [marcada]' : ''));
      return { status: 'sem-confirmacao', option: target.text, options: states, alreadyInList, fallback,
        detail: '"' + target.text + '" desmarcou antes de confirmar; não confirmei para não salvar só nos Favoritos. Opções: ' + states.join(' | ') };
    }
    const confirm = await waitFor(() => [...root.querySelectorAll('button, [role="button"]')].filter(visible)
      .find((el) => /^(salvar|confirmar|adicionar|pronto|concluir)$/.test(norm(textOf(el))) && !el.disabled && el.getAttribute('aria-disabled') !== 'true'), 3000);
    if (confirm) { confirm.click(); await sleep(1400); }
    const confirmed = successText() || !dialogOpen();
    if (!confirmed) return { status: 'sem-confirmacao', option: target.text, options: optionTexts, alreadyInList, fallback };
    return { status: 'escolhida', option: target.text, options: optionTexts, alreadyInList, favoritesRestored, confirmed: true, fallback, checkedBeforeConfirm: true };
  }

  // Fluxo certo no ML (correção dele): clicar em "Adicionar a uma lista"
  // e aí sim escolher a lista configurada. Favoritar sozinho NÃO conta.
  async function addToList({ destinationName = 'Melina e Biel', destinationId = '' } = {}) {
    // Só pausa por bloqueio se a página não oferece o fluxo (sem opção
    // de lista e sem favorito). Página de produto funcionando vence.
    const block = detectBlockDetail();
    if (block && !addToListCandidates().length && !favoriteCandidates().length) {
      return { ok: false, status: block.type, detail: 'Página pediu ' + block.type + ' (' + block.evidence + ')' };
    }
    const steps = [];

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
      if (!addOpt && already) {
        // Já favoritado: clicar no coração DESMARCA o favorito (era o
        // defeito). Sem a opção visível, para aqui sem tocar no coração.
        return { ok: false, status: 'ja-favorito-sem-dialogo', detail: 'Já estava nos Favoritos e "Adicionar a uma lista" não apareceu no hover — não cliquei no coração para não desmarcar o favorito', already, steps };
      }
      if (!addOpt) {
        cand.el.click();
        steps.push('cliquei no favorito' + (cand.label ? ' ("' + cand.label + '")' : ''));
        await sleep(1200);
        // depois de favoritar, a opção costuma aparecer no aviso/menu;
        // ela aparecendo, o fluxo segue mesmo com sinal de bloqueio.
        addOpt = await waitFor(() => addToListCandidates()[0], 5000);
        if (!addOpt) {
          const block2 = detectBlockDetail();
          if (block2) return { ok: false, status: block2.type, detail: 'Página pediu ' + block2.type + ' após clicar no favorito (' + block2.evidence + ')', steps };
        }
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
      if (chosen.fallback) steps.push('lista configurada "' + destinationName + '" não apareceu no diálogo; usei a lista existente "' + chosen.option + '"');
      if (chosen.favoritesRestored) steps.push('Favoritos continuou marcado');
      return { ok: true, status: 'copiado', detail: 'Adicionado em "' + chosen.option + '"' + (chosen.fallback ? ' (fallback: "' + destinationName + '" não estava no diálogo)' : '') + ' (' + steps.join(' → ') + ')', already, steps, fallback: !!chosen.fallback, listUsed: chosen.option };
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

  async function diagnostic() {
    const blockDetail = detectBlockDetail();
    const block = blockDetail?.type || null;
    const cands = favoriteCandidates();
    const resources = performance.getEntriesByType('resource').map((r) => r.name)
      .filter((n) => /bookmark|wishlist|list/i.test(n)).slice(0, 10);
    return {
      ok: !block, block, blockEvidence: blockDetail?.evidence || null, url: location.href, title: document.title,
      favoriteButtons: cands.map((c) => ({ label: c.label, score: c.score, already: isAlreadySaved(c.el) })),
      addToListButtons: addToListCandidates().map((c) => c.label),
      networkHints: resources,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      try {
        if (msg?.type === 'ML_EXTRACT') sendResponse(await extractProducts(msg));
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
