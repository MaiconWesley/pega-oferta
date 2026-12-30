import { jaExisteRecente } from "./coletor";
import { gerarId, getDb, type Marca, type Oferta } from "./db";
import { registrarPrecoHistorico } from "./db-v3";
import { getDbV4 } from "./db-v4";
import { subirFotoImgbb } from "./imgbb";
import { classificarNichos } from "./nichos";
import { parsearTextoOferta } from "./parser";
import { registrarCupomAutomatico } from "./scraper-og";

/** Um texto ou link vira oferta: colado no painel, vindo da extensao, da API, do espelho de grupo ou de um agente. */
export async function criarOferta(b: { texto: string; marcaId?: string; fonteId?: string; origem?: string; imagem?: string; imagemBase64?: string; criadoEm?: string; aprovada?: boolean; forcar?: boolean; prioridade?: boolean }) {
  getDbV4();
  const db = getDb();
  const marca = (b.marcaId ? db.prepare("SELECT * FROM marcas WHERE id = ?").get(b.marcaId) : db.prepare("SELECT * FROM marcas ORDER BY criado_em ASC LIMIT 1").get()) as Marca | undefined;
  if (!marca) return { erro: "sem_marca" as const };
  const origem = b.origem || "";
  const espelhada = /^(WhatsApp|Telegram) · /.test(origem);
  const p = await parsearTextoOferta(b.texto, marca, espelhada);
  // Prioritaria (extensao oficial): se o produto ja existe, nao duplica nem
  // descarta — promove a existente pro comeco da fila e reabre a triagem.
  if (b.prioridade) {
    const ja = db.prepare("SELECT id FROM ofertas WHERE hash_dedup = ? AND exemplo = 0 ORDER BY criado_em DESC LIMIT 1").get(p.hash_dedup) as { id: string } | undefined;
    if (ja) {
      const agora = new Date().toISOString();
      db.prepare(
        `UPDATE ofertas SET prioridade = 1, criado_em = ?, status = CASE WHEN status = 'descartada' THEN 'nova' ELSE status END,
           imagem_url = CASE WHEN imagem_url = '' THEN ? ELSE imagem_url END WHERE id = ?`
      ).run(agora, (b.imagem || "").trim() || p.imagem_url, ja.id);
      try { db.prepare("DELETE FROM grupo_esteira WHERE oferta_id = ? AND status = 'descartada'").run(ja.id); } catch { /* esteira ainda nao existe */ }
      return { oferta: db.prepare("SELECT * FROM ofertas WHERE id = ?").get(ja.id) as unknown as Oferta, parseada: p, promovida: true as const };
    }
  }
  if (!b.forcar && jaExisteRecente(p.hash_dedup, undefined, undefined, origem ? { origem, preco: p.preco, cupom: p.cupom } : undefined)) return { erro: "repetida" as const, parseada: p };
  // Foto que veio junto da mensagem do grupo e a foto do produto: sobe para o
  // ImgBB no album da categoria e vira a foto do anuncio. Se o upload falhar,
  // cai para a foto da pagina da loja — a oferta nunca trava por causa da foto.
  let fotoGrupo = "";
  if (b.imagemBase64) {
    try {
      const bytes = Buffer.from(b.imagemBase64, "base64");
      const categoria = classificarNichos(p.titulo)[0] || "geral";
      fotoGrupo = (await subirFotoImgbb(bytes, categoria, p.titulo))?.url || "";
    } catch {
      fotoGrupo = "";
    }
  }
  const id = gerarId("ofr");
  const em = b.criadoEm && !Number.isNaN(Date.parse(b.criadoEm)) ? new Date(b.criadoEm) : new Date();
  db.prepare(
    `INSERT INTO ofertas (
      id, marca_id, fonte_id, titulo, loja, preco, preco_antigo, desconto_pct,
      cupom, url_original, url_afiliado, imagem_url, hash_dedup, status,
      cliques, exemplo, texto_original, origem_label, criado_em, enviada_em, prioridade
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, NULL, ?)`
  ).run(
    id,
    marca.id,
    b.fonteId || "fnt_manual",
    p.titulo,
    p.loja,
    p.preco,
    p.preco_antigo,
    p.desconto_pct,
    p.cupom,
    p.url_original,
    p.url_afiliado,
    fotoGrupo || (espelhada ? "" : (b.imagem || "").trim()) || p.imagem_url,
    p.hash_dedup,
    b.aprovada ? "aprovada" : "nova",
    b.texto.trim(),
    origem,
    em.toISOString(),
    b.prioridade ? 1 : 0
  );
  if (p.cupom) registrarCupomAutomatico(p.cupom, p.loja, p.titulo);
  registrarPrecoHistorico(p.hash_dedup, p.preco);
  return { oferta: db.prepare("SELECT * FROM ofertas WHERE id = ?").get(id) as unknown as Oferta, parseada: p };
}
