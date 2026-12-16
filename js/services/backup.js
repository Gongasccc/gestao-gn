// Cópia de segurança: exporta tudo o que vejo no espaço ativo (grupo ou pessoal, incluindo as páginas
// partilhadas), os amigos e as viagens, em JSON (para repor) e CSV (uma folha por coleção, num .zip).
// Repor nunca apaga nada: valida o ficheiro, mostra o resumo e só cria o que falta
// (ou, se pedido, atualiza também o que já existe com a versão da cópia).
import { getDocs, getDoc, setDoc, query, where, collection, doc, db, APP_ID } from './firebase.js';
import { sharedCol, sharedDoc, userCol, tripsCol, tripCol } from './paths.js';
import { session } from '../core/state.js';
import { validarBackup, paraCsv, criarZip, FORMATO } from '../core/backup-formato.js';

/** Coleções do espaço ativo e as subcoleções de cada documento. */
export const COLECOES_ESPACO = {
  semanais: [], rapidas: [], promocoes: [], faturas: [],
  receitas: [], receitas_colecoes: [], livros_receitas: ['itens'], receitas_meta: [], refeicoes: [],
  tarefas: [], rotinas: [], despesas: [], contas_fixas: [],
  carros: ['documentos', 'pastas'], carros_gastos: [], farmacia: [], tratamentos: [],
  atividade: [], votacoes: [], eventos_grupo: [], despensa: [], agenda: [], docs_casa: [],
};
/** Documentos de configuração (cada um pode viver numa página partilhada diferente). */
export const CONFIG_DOCS = ['orcamento', 'categorias_extrato', 'produtos', 'lojas_nif', 'lista_compras', 'despensa'];
export const COLECOES_PESSOAIS = { friends: [], investimentos: [] };
const SUB_VIAGEM = ['timeline', 'plano', 'despesas'];

async function lerColecao(ref, subs, caminho, saida) {
  const snap = await getDocs(ref);
  const docs = {};
  for (const d of snap.docs) {
    docs[d.id] = d.data();
    for (const sub of subs) {
      // eslint-disable-next-line no-await-in-loop
      await lerColecao(collection(d.ref, sub), [], `${caminho}/${d.id}/${sub}`, saida);
    }
  }
  if (snap.size) saida[caminho] = docs;
}

/** Junta tudo num objeto { formato, versao, criadoEm, espaco, colecoes: { 'caminho': { id: dados } } }. */
export async function gerarBackup(progresso = () => {}) {
  const colecoes = {};
  const passos = [...Object.entries(COLECOES_ESPACO).map(([n, s]) => ['espaco', n, s]), ...Object.entries(COLECOES_PESSOAIS).map(([n, s]) => ['pessoal', n, s])];
  let i = 0;
  for (const [onde, nome, subs] of passos) {
    progresso(Math.round((i++ / (passos.length + 1)) * 100), nome);
    try {
      const ref = onde === 'espaco' ? sharedCol(nome) : userCol(nome);
      // eslint-disable-next-line no-await-in-loop
      await lerColecao(ref, subs, `${onde}/${nome}`, colecoes);
    } catch (err) { console.warn('[backup] ler', nome, err?.code || err); }
  }
  const config = {};
  for (const nome of CONFIG_DOCS) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const s = await getDoc(sharedDoc('config', nome));
      if (s.exists()) config[nome] = s.data();
    } catch { /* sem acesso */ }
  }
  if (Object.keys(config).length) colecoes['espaco/config'] = config;
  progresso(95, 'viagens');
  try {
    const viagens = await getDocs(query(tripsCol(), where('membros_uids', 'array-contains', session.uid)));
    const docs = {};
    for (const v of viagens.docs) {
      docs[v.id] = v.data();
      for (const sub of SUB_VIAGEM) {
        // eslint-disable-next-line no-await-in-loop
        await lerColecao(tripCol(v.id, sub), [], `viagens/${v.id}/${sub}`, colecoes);
      }
    }
    if (viagens.size) colecoes['viagens'] = docs;
  } catch (err) { console.warn('[backup] viagens', err?.code || err); }
  progresso(100, '');
  return {
    formato: FORMATO,
    versao: 1,
    criadoEm: new Date().toISOString(),
    espaco: session.householdId ? { tipo: 'grupo', nome: session.household?.name || 'Grupo' } : { tipo: 'pessoal' },
    colecoes,
  };
}

const nomeFicheiro = (ext) => `nos-copia-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${ext}`;

function descarregar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function descarregarJson(backup) {
  descarregar(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }), nomeFicheiro('json'));
}

export function descarregarCsv(backup) {
  const ficheiros = Object.entries(backup.colecoes).map(([caminho, docs]) => ({
    nome: `${caminho.replace(/\//g, '__')}.csv`,
    texto: paraCsv(docs),
  }));
  descarregar(criarZip(ficheiros), nomeFicheiro('zip'));
}

/** Caminho da cópia -> referência do documento no espaço atual (ou null se não for reconhecido). */
function refDe(caminho, id) {
  const p = caminho.split('/');
  if (caminho === 'espaco/config') return CONFIG_DOCS.includes(id) ? sharedDoc('config', id) : null;
  if (p[0] === 'espaco' && COLECOES_ESPACO[p[1]] !== undefined) {
    if (p.length === 2) return doc(sharedCol(p[1]), id);
    if (p.length === 4 && COLECOES_ESPACO[p[1]].includes(p[3])) return doc(sharedCol(p[1], p[2], p[3]), id);
    return null;
  }
  if (p[0] === 'pessoal' && p.length === 2 && COLECOES_PESSOAIS[p[1]] !== undefined) return doc(userCol(p[1]), id);
  if (p[0] === 'viagens' && p.length === 1) return doc(db, 'artifacts', APP_ID, 'viagens_partilhadas', id);
  if (p[0] === 'viagens' && p.length === 3 && SUB_VIAGEM.includes(p[2])) return doc(tripCol(p[1], p[2]), id);
  return null;
}

/** Lê e valida um ficheiro de cópia. Devolve { ok, erro, backup, resumo }. */
export async function lerFicheiroBackup(file) {
  let dados;
  try { dados = JSON.parse(await file.text()); } catch { return { ok: false, erro: 'O ficheiro não é um JSON válido.' }; }
  const v = validarBackup(dados);
  if (!v.ok) return v;
  const desconhecidos = Object.keys(dados.colecoes).filter((c) => !refDe(c, 'x'));
  return { ...v, backup: dados, desconhecidos };
}

const cacheIds = new Map();
/** Ids que já existem na coleção do documento (lido uma vez por coleção). */
async function idsExistentes(ref) {
  const k = ref.parent.path;
  if (!cacheIds.has(k)) {
    try {
      const ids = new Set();
      (await getDocs(ref.parent)).docs.forEach((d) => ids.add(d.id));
      cacheIds.set(k, ids);
    } catch {
      // Coleção que não se pode listar (ex.: viagens): pergunta documento a documento.
      try { return (await getDoc(ref)).exists() ? new Set([ref.id]) : new Set(); } catch { return new Set(); }
    }
  }
  return cacheIds.get(k);
}

/**
 * Repõe a cópia sem apagar nada. sobrescrever=false: só cria os documentos que não existem.
 * Viagens: só repõe as viagens de que faço parte (as regras não deixam mexer nas dos outros).
 */
export async function reporBackup(backup, { sobrescrever = false } = {}, progresso = () => {}) {
  const total = Object.values(backup.colecoes).reduce((s, d) => s + Object.keys(d).length, 0) || 1;
  let feitos = 0;
  cacheIds.clear();
  const r = { criados: 0, atualizados: 0, iguais: 0, ignorados: 0, erros: 0 };
  for (const [caminho, docs] of Object.entries(backup.colecoes)) {
    for (const [id, dados] of Object.entries(docs)) {
      progresso(Math.round((feitos++ / total) * 100));
      const ref = refDe(caminho, id);
      if (!ref || !dados || typeof dados !== 'object') { r.ignorados += 1; continue; }
      if (caminho === 'viagens' && !(dados.membros_uids || []).includes(session.uid)) { r.ignorados += 1; continue; }
      try {
        // eslint-disable-next-line no-await-in-loop
        const existentes = await idsExistentes(ref);
        if (existentes.has(id)) {
          if (!sobrescrever) { r.iguais += 1; continue; }
          // eslint-disable-next-line no-await-in-loop
          await setDoc(ref, dados, { merge: true });
          r.atualizados += 1;
        } else {
          // eslint-disable-next-line no-await-in-loop
          await setDoc(ref, dados);
          r.criados += 1;
        }
      } catch (err) {
        console.warn('[backup] repor', caminho, err?.code || err);
        r.erros += 1;
      }
    }
  }
  progresso(100);
  return r;
}
