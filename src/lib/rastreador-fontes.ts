// Rastreador de novas fontes: a partir de uma pagina, sugere candidatos (RSS/Atom,
// canal publico do Telegram e CSV). Nunca ativa nada sozinho: quem decide e o usuario.

export interface FonteCandidata {
  nome: string;
  url: string;
  tipo: "rss" | "csv";
  motivo: string;
}

function absoluta(base: string, href: string): string {
  try {
    return new URL(href.replace(/&amp;/g, "&"), base).toString();
  } catch {
    return "";
  }
}

export function descobrirFontes(html: string, urlPagina: string): FonteCandidata[] {
  const achadas = new Map<string, FonteCandidata>();
  const por = (nome: string, url: string, tipo: FonteCandidata["tipo"], motivo: string) => {
    if (url && !achadas.has(url.toLowerCase())) achadas.set(url.toLowerCase(), { nome, url, tipo, motivo });
  };

  // Autodiscovery RSS/Atom declarado no <head>
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel=["'][^"']*alternate/i.test(tag)) continue;
    if (!/application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1] || "";
    const titulo = tag.match(/title=["']([^"']+)["']/i)?.[1] || "Feed do site";
    por(titulo, absoluta(urlPagina, href), "rss", "Feed RSS/Atom declarado pela própria página.");
  }

  // Links diretos para feed/CSV e canais publicos do Telegram
  for (const m of html.matchAll(/href=["']([^"']+)["']/gi)) {
    const url = absoluta(urlPagina, m[1]);
    if (!url) continue;
    if (/\.(rss|atom|xml)(\?|#|$)/i.test(url) || /\/(feed|rss)(\/|$|\?)/i.test(url)) {
      por("Feed encontrado na página", url, "rss", "Link de feed na página. Confira antes de ligar.");
    } else if (/\.csv(\?|#|$)/i.test(url)) {
      por("CSV encontrado na página", url, "csv", "Arquivo CSV linkado na página.");
    } else {
      const tg = url.match(/^https?:\/\/(?:www\.)?(?:t|telegram)\.me\/([A-Za-z][A-Za-z0-9_]{3,31})\/?(?:[?#]|$)/i);
      if (tg && !/^(joinchat|addstickers|share|proxy)$/i.test(tg[1])) {
        por(`Telegram @${tg[1]}`, `https://t.me/${tg[1]}`, "rss", "Canal público do Telegram linkado na página.");
      }
    }
  }

  // A propria pagina pode ser um agregador conhecido
  try {
    const host = new URL(urlPagina).hostname.toLowerCase();
    if (/(^|\.)promobit\.com\.br$/.test(host)) por("Promobit", "https://www.promobit.com.br/", "rss", "Agregador de terceiros: só coleta com a liberação dos termos ligada.");
    if (/(^|\.)pechinchou\.com\.br$/.test(host)) por("Pechinchou", "https://www.pechinchou.com.br/", "rss", "Agregador de terceiros: só coleta com a liberação dos termos ligada.");
  } catch { /* url invalida: sem candidato */ }

  return [...achadas.values()].slice(0, 30);
}
