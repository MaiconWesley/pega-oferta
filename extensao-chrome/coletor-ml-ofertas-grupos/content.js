// Coletor ML — content script: extrai cards da página de busca/ofertas logada.
// Não burla captcha/bloqueio: se detectar verificação ou login, devolve o
// bloqueio e a coleta para.
(() => {
  if (window.__mlOfertasGrupos) return;
  window.__mlOfertasGrupos = true;

  const norm = (s) => (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };

  function detectBlock() {
    const url = location.href.toLowerCase();
    const headings = norm([...document.querySelectorAll('h1,h2')].filter(visible).map((e) => e.innerText || '').join(' '));
    const passwordVisible = [...document.querySelectorAll('input[type="password"]')].some(visible);
    if (url.includes('/login') || passwordVisible) return 'login: o Mercado Livre pediu login';
    const frames = [...document.querySelectorAll('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="captcha"]')];
    for (const f of frames) {
      const src = (f.getAttribute('src') || '').toLowerCase();
      if (src.includes('size=invisible') || f.closest('.grecaptcha-badge')) continue;
      if (!visible(f)) continue;
      const r = f.getBoundingClientRect();
      if (r.width >= 200 && r.height >= 50) return 'captcha: desafio visível na tela';
    }
    if (/captcha|challenge|verificacao-de-seguranca/.test(url)) return 'captcha: URL de verificação';
    if (/nao sou um robo|verifique que voce e humano|complete a verificacao/.test(headings)) return 'captcha: o Mercado Livre pediu verificação';
    return null;
  }

  function priceOf(card) {
    const frac = card.querySelector('.andes-money-amount__fraction, [class*="price__fraction"], .price-tag-fraction');
    if (!frac) return '';
    const cents = card.querySelector('.andes-money-amount__cents, [class*="price__cents"]');
    const f = (frac.innerText || '').replace(/[^\d]/g, '');
    const c = cents ? (cents.innerText || '').replace(/[^\d]/g, '').padStart(2, '0') : '00';
    return f ? `${f},${c}` : '';
  }

  function extract(limit) {
    const block = detectBlock();
    if (block) return { ok: false, block, items: [] };
    const seen = new Set();
    const items = [];
    const cards = document.querySelectorAll(
      'li.ui-search-layout__item, .ui-search-result, .poly-card, [class*="promotion-item"], .andes-card'
    );
    for (const card of cards) {
      if (items.length >= limit) break;
      const a = card.querySelector('a[href*="MLB"], a[href*="/p/"], a.poly-component__title, a.ui-search-link');
      if (!a) continue;
      const url = (a.href || '').split('#')[0];
      const m = url.match(/MLB-?(\d+)/i);
      if (!m) continue;
      const id = 'MLB' + m[1];
      if (seen.has(id)) continue;
      const titleEl = card.querySelector('.poly-component__title, .ui-search-item__title, h2, h3') || a;
      const title = (titleEl.innerText || a.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const img = card.querySelector('img');
      const image = img ? (img.getAttribute('data-src') || img.src || '') : '';
      seen.add(id);
      items.push({ id, title, url, image, price: priceOf(card) });
    }
    return { ok: true, block: null, items };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'ML_COLETAR') {
      // Espera um pouco para os cards renderizarem.
      setTimeout(() => sendResponse(extract(Number(msg.limit) || 8)), 2500);
      return true;
    }
  });
})();
