/**
 * Foto obrigatoria: nenhum post sai sem imagem de verdade.
 *
 * Antes, oferta sem foto (ou com foto quebrada/logo/placeholder) postava assim mesmo —
 * o Postiz tinha ate um "sem imagem tambem publica". Agora, na hora de enviar:
 * 1. a foto guardada precisa parecer foto de produto E abrir/baixar de verdade;
 * 2. se nao der, tenta recapturar na pagina da loja (original e afiliado), no
 *    Mercado Livre e na API da Shopee, validando cada candidata do mesmo jeito;
 * 3. achou, grava na oferta (vale para os proximos canais e para a fila);
 * 4. nao achou, devolve "" e quem chama bloqueia o envio com o motivo.
 */
import { getDb, type Oferta } from "./db";
import { baixarImagemPostagem, urlDeFotoPlausivel } from "./imagem-postagem";
import { extrairMetadadosUrl } from "./scraper-og";
import { extrairFotoProdutoMercadoLivre } from "./mercado-livre";
import { fotoProdutoShopee } from "./shopee-api";

/** Foto que ja provou que abre nao precisa baixar de novo a cada canal/rodada. */
const provadas = new Map<string, { ok: boolean; ate: number }>();
const PROVA_VALE_MS = 6 * 3600_000;
const FALHA_VALE_MS = 10 * 60_000;

/** A URL e foto de produto e baixa de verdade (imagem legivel, tamanho de post)? */
export async function fotoValida(url: string): Promise<boolean> {
  const valor = (url || "").trim().replace(/^http:\/\//i, "https://");
  if (!urlDeFotoPlausivel(valor)) return false;
  const prova = provadas.get(valor);
  if (prova && Date.now() < prova.ate) return prova.ok;
  const ok = Boolean(await baixarImagemPostagem(valor).catch(() => null));
  provadas.set(valor, { ok, ate: Date.now() + (ok ? PROVA_VALE_MS : FALHA_VALE_MS) });
  if (provadas.size > 2000) provadas.clear();
  return ok;
}

type OfertaFoto = Pick<Oferta, "id" | "imagem_url" | "url_original" | "url_afiliado">;

/**
 * Garante foto valida para a oferta, recapturando se precisar.
 * Devolve a URL da foto (e grava na oferta se mudou) ou "" se nao houver foto de verdade.
 */
export async function garantirFotoDaOferta(oferta: OfertaFoto): Promise<string> {
  const atual = (oferta.imagem_url || "").trim().replace(/^http:\/\//i, "https://");
  if (atual && (await fotoValida(atual))) return atual;

  const candidatas: string[] = [];
  const juntar = (url: string) => {
    const limpa = (url || "").trim().replace(/^http:\/\//i, "https://");
    if (limpa && limpa !== atual && !candidatas.includes(limpa)) candidatas.push(limpa);
  };
  // Pagina do produto na loja: foto estruturada/og/galeria (so aceita pagina de produto)
  for (const pagina of [oferta.url_original, oferta.url_afiliado]) {
    if (!pagina) continue;
    juntar((await extrairMetadadosUrl(pagina, true).catch(() => null))?.imagemUrl || "");
  }
  if (!candidatas.length) {
    juntar(await extrairFotoProdutoMercadoLivre(oferta.url_original || oferta.url_afiliado).catch(() => ""));
    juntar(await fotoProdutoShopee(oferta.url_original || oferta.url_afiliado).catch(() => ""));
  }

  for (const candidata of candidatas) {
    if (!(await fotoValida(candidata))) continue;
    try {
      getDb().prepare("UPDATE ofertas SET imagem_url = ? WHERE id = ?").run(candidata, oferta.id);
    } catch {
      /* a foto vale para este envio mesmo se a gravacao falhar */
    }
    return candidata;
  }
  return "";
}
