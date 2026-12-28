import crypto from "node:crypto";
import { segredoInterno } from "./segredo-interno";

/**
 * Cofre de segredos em repouso: cifra com AES-256-GCM usando chave derivada do segredo
 * interno local (dados/segredo-interno, so os processos desta maquina leem).
 * Formato: "enc1:<iv>:<tag>:<dados>" (base64url). Valor sem o prefixo e legado em texto
 * puro: decifrar devolve como esta, e quem grava de novo passa a gravar cifrado.
 * Protege contra vazamento do banco isolado; quem copiar a pasta dados inteira leva junto
 * o segredo interno — por isso backup continua precisando de cuidado (ver /api/backup).
 */
const PREFIXO = "enc1:";

function chaveDoCofre(): Buffer {
  return crypto.createHash("sha256").update(segredoInterno()).digest();
}

export function cifrarSegredo(texto: string): string {
  const chave = chaveDoCofre();
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const corpo = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
  const tag = cifra.getAuthTag();
  return `${PREFIXO}${iv.toString("base64url")}:${tag.toString("base64url")}:${corpo.toString("base64url")}`;
}

/** Cifra se der; se o segredo interno nao abrir, devolve o texto (nunca perde o valor). */
export function cifrarSegredoSeguro(texto: string): string {
  if (!texto) return texto;
  try {
    return texto.startsWith(PREFIXO) ? texto : cifrarSegredo(texto);
  } catch {
    return texto;
  }
}

export function decifrarSegredo(valor: string | null | undefined): string {
  const bruto = valor || "";
  if (!bruto.startsWith(PREFIXO)) return bruto;
  try {
    const [ivB, tagB, corpoB] = bruto.slice(PREFIXO.length).split(":");
    const decifra = crypto.createDecipheriv("aes-256-gcm", chaveDoCofre(), Buffer.from(ivB, "base64url"));
    decifra.setAuthTag(Buffer.from(tagB, "base64url"));
    return Buffer.concat([decifra.update(Buffer.from(corpoB, "base64url")), decifra.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function ehCifrado(valor: string | null | undefined): boolean {
  return (valor || "").startsWith(PREFIXO);
}
