import crypto from "node:crypto";
import { getDb, gravarChave, lerChave } from "./db";
import { NICHOS_POR_ID } from "./nichos";

/**
 * Foto da oferta hospedada no ImgBB, organizada por categoria (nicho).
 *
 * A oferta que vem de grupo de WhatsApp ja traz a foto do produto: o servico
 * baixa a foto da mensagem e manda os bytes para o painel, que sobe aqui e
 * usa a URL direta no anuncio. Assim a oferta nao depende da foto da pagina
 * da loja (que muitas vezes nao vem).
 *
 * Albuns: a API oficial do ImgBB (api.imgbb.com/1/upload) nao cria album nem
 * aceita nome de album — so sobe a foto. Album de verdade so existe se for
 * criado no site do ImgBB; com o id dele (env IMGBB_ALBUNS ou chave
 * imgbb_album_<categoria> nas configuracoes), o upload vai para dentro do
 * album pelo endereco que o proprio site usa (ibb.co/json). Sem id, a foto
 * sobe com o nome prefixado pela categoria e fica registrada no album logico
 * da categoria aqui no banco (imgbb_albuns), com contagem e ultima foto.
 * Uma vez por categoria (com descanso de 7 dias se falhar) tentamos criar o
 * album pelo ibb.co/json: se um dia o ImgBB aceitar, o id fica gravado e as
 * proximas fotos ja entram no album sozinhas.
 *
 * Chave: env IMGBB_API_KEY (nunca no codigo/Git) ou configuracao
 * imgbb_api_key. Sem chave, nada sobe e a oferta usa a foto da loja.
 */

const MAX_BYTES = 16 * 1024 * 1024;
const DESCANSO_CRIAR_ALBUM_MS = 7 * 24 * 3600_000;

let inicializado = false;
function garantirTabelas() {
  const db = getDb();
  if (inicializado) return db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS imgbb_albuns (
      categoria TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      album_id TEXT NOT NULL DEFAULT '',
      fotos INTEGER NOT NULL DEFAULT 0,
      ultima_url TEXT NOT NULL DEFAULT '',
      atualizado_em TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS imgbb_fotos (
      hash TEXT PRIMARY KEY,
      categoria TEXT NOT NULL,
      url TEXT NOT NULL,
      album_id TEXT NOT NULL DEFAULT '',
      criado_em TEXT NOT NULL
    );
  `);
  inicializado = true;
  return db;
}

function chaveImgbb(): string {
  return (process.env.IMGBB_API_KEY || lerChave("imgbb_api_key") || "").trim();
}

export function imgbbConfigurado(): boolean {
  return Boolean(chaveImgbb());
}

function nomeCategoria(categoria: string): string {
  return NICHOS_POR_ID.get(categoria)?.nome || (categoria === "geral" ? "Geral" : categoria);
}

function albumIdConhecido(categoria: string): string {
  const doEnv = (process.env.IMGBB_ALBUNS || "").trim();
  if (doEnv) {
    try {
      const mapa = JSON.parse(doEnv) as Record<string, string>;
      if (mapa[categoria]) return String(mapa[categoria]).trim();
    } catch {
      /* env quebrada nao derruba o upload */
    }
  }
  const db = garantirTabelas();
  const linha = db.prepare("SELECT album_id FROM imgbb_albuns WHERE categoria = ?").get(categoria) as
    | { album_id: string }
    | undefined;
  return (linha?.album_id || lerChave(`imgbb_album_${categoria}`) || "").trim();
}

/** Album logico da categoria: garante a linha e devolve o id real, se houver. */
function garantirAlbum(categoria: string): string {
  const db = garantirTabelas();
  db.prepare(
    "INSERT OR IGNORE INTO imgbb_albuns (categoria, nome, atualizado_em) VALUES (?, ?, ?)"
  ).run(categoria, `Melina e Biel · ${nomeCategoria(categoria)}`, new Date().toISOString());
  return albumIdConhecido(categoria);
}

function gravarAlbumId(categoria: string, albumId: string) {
  const db = garantirTabelas();
  garantirAlbum(categoria);
  db.prepare("UPDATE imgbb_albuns SET album_id = ?, atualizado_em = ? WHERE categoria = ?").run(
    albumId,
    new Date().toISOString(),
    categoria
  );
  gravarChave(`imgbb_album_${categoria}`, albumId);
}

/**
 * Tenta criar o album da categoria no ImgBB. Hoje o ibb.co/json responde
 * erro 500 para create-album com chave de API (so sessao do site cria), por
 * isso o descanso longo: nao martela a cada foto. Se funcionar, grava o id.
 */
async function tentarCriarAlbum(categoria: string, chave: string): Promise<string> {
  const ultima = Number(lerChave(`imgbb_album_tentativa_${categoria}`) || 0);
  if (Date.now() - ultima < DESCANSO_CRIAR_ALBUM_MS) return "";
  gravarChave(`imgbb_album_tentativa_${categoria}`, String(Date.now()));
  try {
    const corpo = new FormData();
    corpo.set("action", "create-album");
    corpo.set("auth_token", chave);
    corpo.set("name", `Melina e Biel · ${nomeCategoria(categoria)}`);
    corpo.set("description", `Ofertas da categoria ${nomeCategoria(categoria)}`);
    corpo.set("privacy", "public");
    const res = await fetch("https://ibb.co/json", {
      method: "POST",
      body: corpo,
      signal: AbortSignal.timeout(20_000),
      headers: { Accept: "application/json" },
    });
    const dados = (await res.json().catch(() => null)) as
      | { album?: { id_encoded?: string; id?: string } }
      | null;
    const id = dados?.album?.id_encoded || dados?.album?.id || "";
    if (id) {
      gravarAlbumId(categoria, String(id));
      return String(id);
    }
  } catch {
    /* sem album real: segue no album logico */
  }
  return "";
}

function tipoDaFoto(bytes: Buffer): { mime: string; ext: string } | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { mime: "image/png", ext: "png" };
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP")
    return { mime: "image/webp", ext: "webp" };
  if (bytes.subarray(0, 4).toString("ascii") === "GIF8") return { mime: "image/gif", ext: "gif" };
  return null;
}

function slug(texto: string): string {
  return (
    texto
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "oferta"
  );
}

/** Upload para dentro de um album real (endereco que o site do ImgBB usa). */
async function subirNoAlbum(
  bytes: Buffer,
  tipo: { mime: string; ext: string },
  nome: string,
  albumId: string,
  chave: string
): Promise<string> {
  const corpo = new FormData();
  corpo.set("action", "upload");
  corpo.set("auth_token", chave);
  corpo.set("album_id", albumId);
  corpo.set("type", "file");
  corpo.set("source", new Blob([new Uint8Array(bytes)], { type: tipo.mime }), `${nome}.${tipo.ext}`);
  const res = await fetch("https://ibb.co/json", {
    method: "POST",
    body: corpo,
    signal: AbortSignal.timeout(30_000),
    headers: { Accept: "application/json" },
  });
  const dados = (await res.json().catch(() => null)) as { image?: { url?: string } } | null;
  return dados?.image?.url || "";
}

/** Upload pela API oficial. Devolve a URL direta da foto. */
async function subirOficial(bytes: Buffer, nome: string, chave: string): Promise<string> {
  const corpo = new FormData();
  corpo.set("key", chave);
  corpo.set("image", bytes.toString("base64"));
  corpo.set("name", nome);
  const res = await fetch("https://api.imgbb.com/1/upload", {
    method: "POST",
    body: corpo,
    signal: AbortSignal.timeout(30_000),
    headers: { Accept: "application/json" },
  });
  const dados = (await res.json().catch(() => null)) as
    | { success?: boolean; data?: { url?: string; display_url?: string; image?: { url?: string } } }
    | null;
  if (!dados?.success) return "";
  return dados.data?.image?.url || dados.data?.url || dados.data?.display_url || "";
}

export interface FotoImgbb {
  url: string;
  categoria: string;
  albumId: string;
  reaproveitada: boolean;
}

/**
 * Sobe a foto (bytes) para o ImgBB na categoria certa e devolve a URL direta.
 * Mesma foto de novo nao sobe outra vez: reaproveita pela impressao digital.
 * null = nao deu (sem chave, foto invalida ou ImgBB fora): quem chama usa a
 * foto da loja como reserva, a oferta nunca trava por causa da foto.
 */
export async function subirFotoImgbb(
  bytes: Buffer,
  categoriaBruta: string,
  titulo: string
): Promise<FotoImgbb | null> {
  const chave = chaveImgbb();
  if (!chave || !bytes.length || bytes.length > MAX_BYTES) return null;
  const tipo = tipoDaFoto(bytes);
  if (!tipo) return null;
  const categoria = NICHOS_POR_ID.has(categoriaBruta) ? categoriaBruta : "geral";
  const db = garantirTabelas();
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const ja = db.prepare("SELECT url, categoria, album_id FROM imgbb_fotos WHERE hash = ?").get(hash) as
    | { url: string; categoria: string; album_id: string }
    | undefined;
  if (ja?.url) return { url: ja.url, categoria: ja.categoria, albumId: ja.album_id, reaproveitada: true };

  let albumId = garantirAlbum(categoria);
  if (!albumId) albumId = await tentarCriarAlbum(categoria, chave);
  const nome = `${categoria}-${slug(titulo)}`;

  let url = "";
  try {
    if (albumId) url = await subirNoAlbum(bytes, tipo, nome, albumId, chave);
    if (!url) url = await subirOficial(bytes, nome, chave);
  } catch {
    return null;
  }
  if (!url) return null;

  const agora = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO imgbb_fotos (hash, categoria, url, album_id, criado_em) VALUES (?, ?, ?, ?, ?)"
  ).run(hash, categoria, url, albumId, agora);
  db.prepare(
    "UPDATE imgbb_albuns SET fotos = fotos + 1, ultima_url = ?, atualizado_em = ? WHERE categoria = ?"
  ).run(url, agora, categoria);
  return { url, categoria, albumId, reaproveitada: false };
}

/** Albuns por categoria (logicos e reais), para conferir no painel/API. */
export function listarAlbunsImgbb() {
  const db = garantirTabelas();
  // Garante uma linha por categoria conhecida, mesmo antes da primeira foto.
  for (const id of [...NICHOS_POR_ID.keys(), "geral"]) garantirAlbum(id);
  return db
    .prepare("SELECT categoria, nome, album_id, fotos, ultima_url, atualizado_em FROM imgbb_albuns ORDER BY categoria")
    .all();
}

/** Cola o id de um album criado no site do ImgBB para a categoria. */
export function definirAlbumImgbb(categoria: string, albumId: string): boolean {
  if (!NICHOS_POR_ID.has(categoria) && categoria !== "geral") return false;
  gravarAlbumId(categoria, albumId.trim());
  return true;
}
