import { coletarFonteRss, type ResultadoColeta } from "./coletor";
import { escolherDaVez, esperaMs, folgaNoSiteMs, intervaloMs, siteDaFonte } from "./coleta-ritmo";
import { getDb, type Fonte } from "./db";
import { lerBuscaMin } from "./db-v4";
import { ehSemInternet } from "./rede-segura";
import { ehFonteDeTerceiro, fontesTerceirosLiberadas } from "./termos";

// O unico lugar que busca oferta nas fontes: uma pagina por site de cada vez, no ritmo certo. Site que barra descansa
// inteiro, e a tela Fontes mostra o motivo.

interface Site {
  site: string;
  erro: string;
  bloqueou: number;
  falhas: number;
  ate: string;
}

let pronta: unknown = null;
function banco() {
  const db = getDb();
  if (pronta !== db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS fontes_vez (fonte_id TEXT PRIMARY KEY, proxima_em TEXT NOT NULL DEFAULT '', erro TEXT NOT NULL DEFAULT '', falhas INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS fontes_sites (site TEXT PRIMARY KEY, erro TEXT NOT NULL, bloqueou INTEGER NOT NULL, falhas INTEGER NOT NULL, ate TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS fonte_apagada_sai_da_vez AFTER DELETE ON fontes BEGIN DELETE FROM fontes_vez WHERE fonte_id = OLD.id; END;
    `);
    pronta = db;
  }
  return db;
}

const sitesParados = () => banco().prepare("SELECT * FROM fontes_sites").all() as unknown as Site[];
/** So na memoria: quando o site foi aberto pela ultima vez. */
const ultimaNoSite = new Map<string, number>();
const abrindo = new Set<string>();

async function coletarUma(f: Fonte): Promise<ResultadoColeta> {
  const db = banco();
  const site = siteDaFonte(f.url);
  abrindo.add(site);
  let r: ResultadoColeta;
  try {
    r = await coletarFonteRss(f);
  } catch (e) {
    r = { fonte_id: f.id, fonte_nome: f.nome, lidas: 0, novas: 0, duplicadas: 0, filtradas: 0, erro: e instanceof Error ? e.message : "Erro inesperado na coleta." };
  } finally {
    abrindo.delete(site);
    ultimaNoSite.set(site, Date.now());
  }
  const daqui = (ms: number) => new Date(Date.now() + ms).toISOString();
  const vez = (proxima: string, erro: string, falhas: number) =>
    db
      .prepare("INSERT INTO fontes_vez (fonte_id, proxima_em, erro, falhas) VALUES (?, ?, ?, ?) ON CONFLICT(fonte_id) DO UPDATE SET proxima_em = excluded.proxima_em, erro = excluded.erro, falhas = excluded.falhas")
      .run(f.id, proxima, erro, falhas);
  const guardou = () => db.prepare("UPDATE fontes SET ultima_coleta = ?, total_coletadas = total_coletadas + ? WHERE id = ?").run(new Date().toISOString(), r.novas, f.id);

  if (r.bloqueou) {
    const antes = sitesParados().find((s) => s.site === site)?.falhas || 0;
    db.prepare("INSERT INTO fontes_sites (site, erro, bloqueou, falhas, ate) VALUES (?, ?, 1, ?, ?) ON CONFLICT(site) DO UPDATE SET erro = excluded.erro, falhas = excluded.falhas, ate = excluded.ate").run(
      site,
      r.erro || "O site barrou a leitura.",
      antes + 1,
      daqui(esperaMs(true, antes + 1))
    );
    if (r.novas) guardou();
    return r;
  }
  // Sem internet a culpa nao e da fonte: tenta logo e nao conta como falha
  if (r.erro && ehSemInternet(r.erro)) {
    vez(daqui(2 * 60_000), r.erro, 0);
    return r;
  }
  if (r.erro) {
    const falhas = ((db.prepare("SELECT falhas FROM fontes_vez WHERE fonte_id = ?").get(f.id) as { falhas: number } | undefined)?.falhas || 0) + 1;
    vez(daqui(esperaMs(false, falhas)), r.erro, falhas);
    return r;
  }
  db.prepare("DELETE FROM fontes_sites WHERE site = ?").run(site);
  vez(daqui(intervaloMs(site, lerBuscaMin())), "", 0);
  guardou();
  return r;
}

/** Uma volta do relogio: no maximo uma pagina de cada site. */
export async function rodadaDaColeta(): Promise<ResultadoColeta[]> {
  const fontes = banco()
    .prepare("SELECT f.*, COALESCE(v.proxima_em, '') AS proxima_em FROM fontes f LEFT JOIN fontes_vez v ON v.fonte_id = f.id WHERE f.tipo IN ('rss','csv') AND f.ativa = 1")
    .all() as unknown as Array<Fonte & { proxima_em: string }>;
  const descansa = new Map(sitesParados().map((s) => [s.site, Date.parse(s.ate)]));
  for (const [site, em] of ultimaNoSite) descansa.set(site, Math.max(descansa.get(site) || 0, em + folgaNoSiteMs(site)));
  for (const site of abrindo) descansa.set(site, Infinity);
  return Promise.all(escolherDaVez(fontes, descansa).map(coletarUma));
}

/** "Buscar novas": todas ficam na vez e a primeira volta sai agora. Site que barrou continua descansando. */
export async function buscarAgora() {
  const db = banco();
  db.exec("UPDATE fontes_vez SET proxima_em = '' WHERE falhas = 0");
  const resultados = await rodadaDaColeta();
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM fontes WHERE tipo IN ('rss','csv') AND ativa = 1").get() as { n: number };
  return { novas: resultados.reduce((t, r) => t + r.novas, 0), fontes: n, parados: sitesParados().filter((s) => Date.parse(s.ate) > Date.now()).map((s) => s.site) };
}

export interface DiagnosticoFonte {
  estado: "ligada" | "desligada" | "desligada_termos" | "descansando" | "erro" | "nunca_coletou";
  motivo: string;
  ultima_coleta: string | null;
  proxima_em: string;
}

/** Por que cada fonte esta como esta (ex.: Promobit desligado pelos termos em instalacao nova). */
export function diagnosticoDasFontes(): Record<string, DiagnosticoFonte> {
  const db = banco();
  const fontes = db.prepare("SELECT * FROM fontes WHERE tipo IN ('rss','csv')").all() as unknown as Fonte[];
  const vezes = new Map(
    (db.prepare("SELECT fonte_id, erro, proxima_em FROM fontes_vez").all() as Array<{ fonte_id: string; erro: string; proxima_em: string }>).map((v) => [v.fonte_id, v])
  );
  const parados = new Map(sitesParados().map((s) => [s.site, s]));
  const terceiros = fontesTerceirosLiberadas();
  const out: Record<string, DiagnosticoFonte> = {};
  for (const f of fontes) {
    const vez = vezes.get(f.id);
    const parado = parados.get(siteDaFonte(f.url));
    let estado: DiagnosticoFonte["estado"] = "ligada";
    let motivo = f.ultima_coleta ? "Coletando normalmente." : "Ligada, aguardando a primeira coleta.";
    if (f.ativa !== 1) { estado = "desligada"; motivo = "Desligada por você."; }
    else if (ehFonteDeTerceiro(f.url) && !terceiros) {
      estado = "desligada_termos";
      motivo = "Site de terceiro desligado pelos termos: ligue em Fontes assumindo a responsabilidade para coletar.";
    } else if (parado && Date.parse(parado.ate) > Date.now()) {
      estado = "descansando";
      motivo = `${parado.erro} O site inteiro descansa até ${new Date(parado.ate).toLocaleString("pt-BR")}.`;
    } else if (vez?.erro) { estado = "erro"; motivo = vez.erro; }
    else if (!f.ultima_coleta) estado = "nunca_coletou";
    out[f.id] = { estado, motivo, ultima_coleta: f.ultima_coleta, proxima_em: vez?.proxima_em || parado?.ate || "" };
  }
  return out;
}

/** Testa uma fonte agora, sem esperar a vez. Respeita termos e descanso do site. */
export async function testarFonte(id: string): Promise<ResultadoColeta & { diagnostico?: DiagnosticoFonte }> {
  const f = banco().prepare("SELECT * FROM fontes WHERE id = ?").get(id) as Fonte | undefined;
  if (!f) return { fonte_id: id, fonte_nome: "", lidas: 0, novas: 0, duplicadas: 0, filtradas: 0, erro: "Fonte não encontrada." };
  const diag = diagnosticoDasFontes()[id];
  if (diag && (diag.estado === "desligada_termos" || diag.estado === "descansando" || diag.estado === "desligada")) {
    return { fonte_id: f.id, fonte_nome: f.nome, lidas: 0, novas: 0, duplicadas: 0, filtradas: 0, erro: diag.motivo, diagnostico: diag };
  }
  const r = await coletarUma(f);
  return { ...r, diagnostico: diagnosticoDasFontes()[id] };
}

/** O que a tela Fontes mostra: quem parou, por que e quando tenta de novo. */
export function comoEstaoAsFontes(): { sites: Array<{ site: string; erro: string; volta_em: string; fontes: number }>; fontes: Record<string, { erro: string; volta_em: string }>; diagnostico: Record<string, DiagnosticoFonte> } {
  const db = banco();
  const urls = (db.prepare("SELECT url FROM fontes WHERE tipo IN ('rss','csv') AND ativa = 1").all() as Array<{ url: string }>).map((f) => siteDaFonte(f.url));
  const vezes = db
    .prepare("SELECT v.fonte_id, v.erro, v.proxima_em FROM fontes_vez v JOIN fontes f ON f.id = v.fonte_id WHERE v.erro != '' AND f.ativa = 1")
    .all() as Array<{ fonte_id: string; erro: string; proxima_em: string }>;
  return {
    sites: sitesParados()
      .map((s) => ({ site: s.site, erro: s.erro, volta_em: s.ate, fontes: urls.filter((u) => u === s.site).length }))
      .filter((s) => s.fontes > 0),
    fontes: Object.fromEntries(vezes.map((v) => [v.fonte_id, { erro: v.erro, volta_em: v.proxima_em }])),
    diagnostico: diagnosticoDasFontes(),
  };
}
