const SERVIDOR_PADRAO = "https://ofertas.mwms.com.br";
let urlAtual = "";
let imagemAtual = "";

async function lerPagina() {
  const saved = await chrome.storage.local.get(["servidor", "token"]);
  // Instalacao antiga apontava pro localhost: se nunca salvou servidor de
  // verdade, usa o painel oficial.
  document.getElementById("servidor").value =
    saved.servidor && !/^http:\/\/(localhost|127\.0\.0\.1):3000\/?$/.test(saved.servidor) ? saved.servidor : SERVIDOR_PADRAO;
  if (saved.token) document.getElementById("token").value = saved.token;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  urlAtual = tab.url || "";

  let result;
  try {
    [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const meta = (sel) => document.querySelector(sel)?.getAttribute("content")?.trim() || "";
        // JSON-LD do produto (preco/foto/nome estruturados da loja)
        let ld = {};
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
          try {
            const j = JSON.parse(s.textContent);
            const itens = Array.isArray(j) ? j : j["@graph"] || [j];
            const prod = itens.find((x) => /product/i.test(x?.["@type"] || ""));
            if (prod) { ld = prod; break; }
          } catch { /* ignora */ }
        }
        const ofertaLd = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers || {};
        const fotoLd = Array.isArray(ld.image) ? ld.image[0] : ld.image || "";
        const imagem =
          meta('meta[property="og:image"]') ||
          meta('meta[name="twitter:image"]') ||
          (typeof fotoLd === "string" ? fotoLd : fotoLd?.url || "") ||
          document.querySelector("img#landingImage")?.getAttribute("src") ||
          document.querySelector("img.ui-pdp-image")?.getAttribute("src") ||
          "";
        const titulo =
          meta('meta[property="og:title"]') ||
          ld.name ||
          document.querySelector("h1")?.textContent?.trim() ||
          document.title ||
          "";
        let preco =
          meta('meta[property="product:price:amount"]') ||
          meta('meta[itemprop="price"]') ||
          String(ofertaLd.price ?? ofertaLd.lowPrice ?? "");
        if (!preco) {
          const el = document.querySelector('[itemprop="price"], .a-price .a-offscreen, .andes-money-amount__fraction');
          const m = (el?.textContent || "").match(/([\d.]+(?:,\d{2})?)/);
          if (m) preco = m[1];
        }
        if (!preco) {
          const m = document.body.innerText.match(/R\$\s*([\d.]+,\d{2})/);
          if (m) preco = m[1];
        }
        // "1234.56" (meta/JSON-LD) vira "1.234,56" pro painel ler certo
        if (/^\d+\.\d{2}$/.test(preco)) {
          preco = Number(preco).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
        return { titulo: String(titulo).trim(), imagem, preco: String(preco).trim() };
      },
    });
  } catch {
    result = null;
  }

  if (result) {
    imagemAtual = result.imagem || "";
    document.getElementById("titulo").value = result.titulo || "";
    document.getElementById("preco").value = result.preco || "";
    document.getElementById("tituloPreview").textContent = result.titulo || urlAtual;
    document.getElementById("precoPreview").textContent = result.preco ? `R$ ${result.preco}` : "Preço não detectado";
    if (imagemAtual) document.getElementById("foto").src = imagemAtual;
  }
}

/** Servidor fora desta maquina: pede permissao so para aquele endereco. */
function pedirPermissaoServidor(servidor) {
  let origem;
  try {
    origem = new URL(servidor).origin;
  } catch {
    return Promise.resolve(false);
  }
  if (origem === SERVIDOR_PADRAO || /^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origem)) return Promise.resolve(true);
  return chrome.permissions.request({ origins: [`${origem}/*`] });
}

async function enviar(disparar) {
  const status = document.getElementById("status");
  const servidor = document.getElementById("servidor").value.trim().replace(/\/+$/, "") || SERVIDOR_PADRAO;
  const token = document.getElementById("token").value.trim();
  const permitido = await pedirPermissaoServidor(servidor);
  await chrome.storage.local.set({ servidor, token });
  if (!permitido) {
    status.className = "status err";
    status.textContent = "Sem permissão para acessar esse servidor.";
    return;
  }
  if (!token) {
    status.className = "status err";
    status.textContent = "Cole a chave da API (painel → Conexões → Chaves, nível Mexer na fila).";
    return;
  }
  if (!/^https?:\/\//i.test(urlAtual)) {
    status.className = "status err";
    status.textContent = "Abra a página do produto na loja e tente de novo.";
    return;
  }

  const titulo = document.getElementById("titulo").value.trim();
  const preco = document.getElementById("preco").value.trim();
  const cupom = document.getElementById("cupom").value.trim().toUpperCase();

  status.className = "status";
  status.textContent = disparar ? "Enviando e disparando..." : "Enviando pro começo da fila...";

  try {
    const res = await fetch(`${servidor}/api/v1/ofertas`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        titulo,
        preco,
        cupom,
        url: urlAtual,
        imagem_url: imagemAtual,
        prioridade: "inicio",
        origem_label: "Extensão oficial",
        disparar,
      }),
    });
    const textoRes = await res.text();
    let data = {};
    try { data = JSON.parse(textoRes); } catch { /* HTML do proxy/Cloudflare */ }
    if (!res.ok) {
      status.className = "status err";
      if (res.status === 401) status.textContent = "Chave inválida. Crie outra em Conexões → Chaves e cole de novo.";
      else if (res.status === 403) status.textContent = data.erro || "Essa chave não alcança isso. Para disparar na hora, nível Enviar.";
      else if (res.status === 409) status.textContent = "Esse produto já está no painel (duplicada).";
      else if (!data.erro) status.textContent = `O servidor respondeu ${res.status} sem ser a API. Confira o endereço do servidor.`;
      else status.textContent = data.erro;
      return;
    }
    const destinos = data.fila?.destinos;
    status.className = "status ok";
    if (disparar) status.textContent = data.disparo?.detalhe || "Disparado com a sua tag!";
    else if (data.fila?.promovida) status.textContent = `Já existia: promovi pro começo da fila${destinos ? ` (${destinos} destino${destinos > 1 ? "s" : ""})` : ""}.`;
    else status.textContent = `No começo da fila${destinos ? ` de ${destinos} destino${destinos > 1 ? "s" : ""}` : ""}, com a sua tag!`;
  } catch (e) {
    status.className = "status err";
    status.textContent = `Não alcançou ${servidor}. Confira o endereço e a internet.`;
  }
}

document.getElementById("btnFila").addEventListener("click", () => enviar(false));
document.getElementById("btnDisparar").addEventListener("click", () => enviar(true));
lerPagina();
