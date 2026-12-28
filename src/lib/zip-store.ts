/** ZIP no metodo STORE (sem compressao), so para o backup de um clique. Sem dependencias. */

const TABELA_CRC: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(dados: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < dados.length; i++) crc = TABELA_CRC[(crc ^ dados[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDataHora(d: Date): { hora: number; data: number } {
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const data = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { hora, data };
}

export interface ArquivoZip {
  nome: string;
  dados: Buffer;
}

export function zipStore(arquivos: ArquivoZip[]): Buffer {
  const partes: Buffer[] = [];
  const central: Buffer[] = [];
  let desloc = 0;
  const agora = dosDataHora(new Date());
  for (const arq of arquivos) {
    const nomeB = Buffer.from(arq.nome.replace(/\\/g, "/"), "utf8");
    const crc = crc32(arq.dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nome em UTF-8
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(agora.hora, 10);
    local.writeUInt16LE(agora.data, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(arq.dados.length, 18);
    local.writeUInt32LE(arq.dados.length, 22);
    local.writeUInt16LE(nomeB.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nomeB, arq.dados);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(agora.hora, 12);
    cen.writeUInt16LE(agora.data, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(arq.dados.length, 20);
    cen.writeUInt32LE(arq.dados.length, 24);
    cen.writeUInt16LE(nomeB.length, 28);
    cen.writeUInt32LE(desloc, 42);
    central.push(cen, nomeB);

    desloc += local.length + nomeB.length + arq.dados.length;
  }
  const inicioCentral = desloc;
  const tamanhoCentral = central.reduce((s, b) => s + b.length, 0);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(tamanhoCentral, 12);
  fim.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([...partes, ...central, fim]);
}
