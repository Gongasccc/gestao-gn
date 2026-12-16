// Formato da cópia de segurança, CSV e ZIP simples (sem compressão). Funções puras, testadas em
// tests/backup.test.mjs.
export const FORMATO = 'nos-backup';
const CAMINHO_VALIDO = /^(espaco|pessoal|viagens)(\/[\w-]+){0,3}$/;
const MAX_DOCS = 50000;

/** Verifica a estrutura antes de repor. Devolve { ok, erro } ou { ok, resumo: [{ caminho, n }], total }. */
export function validarBackup(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erro: 'O ficheiro não tem o formato de uma cópia do Nós.' };
  if (d.formato !== FORMATO) return { ok: false, erro: 'Este ficheiro não é uma cópia de segurança do Nós.' };
  if (typeof d.versao !== 'number' || d.versao > 1) return { ok: false, erro: 'Esta cópia foi feita por uma versão mais recente da app. Atualiza a app primeiro.' };
  if (!d.colecoes || typeof d.colecoes !== 'object' || Array.isArray(d.colecoes)) return { ok: false, erro: 'A cópia não tem dados.' };
  const resumo = [];
  let total = 0;
  for (const [caminho, docs] of Object.entries(d.colecoes)) {
    if (!CAMINHO_VALIDO.test(caminho)) return { ok: false, erro: `Caminho inválido na cópia: ${caminho.slice(0, 60)}` };
    if (!docs || typeof docs !== 'object' || Array.isArray(docs)) return { ok: false, erro: `Dados inválidos em ${caminho}.` };
    for (const [id, dados] of Object.entries(docs)) {
      if (!/^[^/]{1,1500}$/.test(id) || id === '.' || id === '..') return { ok: false, erro: `Documento com id inválido em ${caminho}.` };
      if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return { ok: false, erro: `Documento inválido em ${caminho}.` };
    }
    const n = Object.keys(docs).length;
    total += n;
    resumo.push({ caminho, n });
  }
  if (total > MAX_DOCS) return { ok: false, erro: 'A cópia é demasiado grande.' };
  if (!total) return { ok: false, erro: 'A cópia está vazia.' };
  return { ok: true, resumo, total };
}

const celula = (v) => {
  if (v == null) return '';
  const t = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Fotos e ficheiros em base64 ficam de fora do CSV (estão no JSON).
  const s = /^data:[^;]+;base64,/.test(t) ? '[ficheiro]' : t;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** { id: { campos } } -> CSV com uma coluna por campo (separador ";" para abrir bem no Excel em PT). */
export function paraCsv(docs) {
  const ids = Object.keys(docs);
  const campos = [...new Set(ids.flatMap((id) => Object.keys(docs[id] || {})))].sort();
  const linhas = [['id', ...campos].map(celula).join(';')];
  for (const id of ids) linhas.push([id, ...campos.map((c) => docs[id]?.[c])].map(celula).join(';'));
  return `﻿${linhas.join('\r\n')}\r\n`;
}

// ---------- ZIP (método "store") ----------
let tabela = null;
function crc32(bytes) {
  if (!tabela) {
    tabela = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      tabela[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = tabela[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** ficheiros: [{ nome, texto }] -> Blob .zip (ou Uint8Array em node, se não houver Blob). */
export function criarZip(ficheiros, { comoBytes = false } = {}) {
  const enc = new TextEncoder();
  const partes = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF];
  const u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
  for (const f of ficheiros) {
    const nome = enc.encode(f.nome);
    const dados = enc.encode(f.texto);
    const crc = crc32(dados);
    const cab = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0)];
    partes.push(new Uint8Array(cab), nome, dados);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), nome);
    offset += cab.length + nome.length + dados.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(ficheiros.length), ...u16(ficheiros.length), ...u32(tamCentral), ...u32(offset), ...u16(0)]);
  const tudo = [...partes, ...central, fim];
  if (comoBytes || typeof Blob === 'undefined') {
    const out = new Uint8Array(tudo.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of tudo) { out.set(p, o); o += p.length; }
    return out;
  }
  return new Blob(tudo, { type: 'application/zip' });
}
