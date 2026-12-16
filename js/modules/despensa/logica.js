// Despensa inteligente: contas sem DOM nem Firebase (testadas em tests/despensa.test.mjs).
//  - juntarFatura: os produtos de uma fatura entram na despensa (somam aos que já existem).
//  - consumoReceita: o que uma receita gasta, para tirar da despensa ao cozinhar.
// Unidades: 'un', 'g', 'kg', 'ml', 'L'.

export const UNIDADES = [
  { value: 'un', label: 'unidades' },
  { value: 'g', label: 'g' },
  { value: 'kg', label: 'kg' },
  { value: 'ml', label: 'ml' },
  { value: 'L', label: 'L' },
];

/** 'acabou' | 'pouco' (no mínimo ou abaixo) | 'ok'. */
export function estadoDespensa(item) {
  const q = Number(item?.quantidade) || 0;
  const min = Number(item?.minimo) || 0;
  if (q <= 0) return 'acabou';
  if (min && q <= min) return 'pouco';
  return 'ok';
}

export const chaveProduto = (t) => String(t || '').toLocaleLowerCase('pt').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'sem', 'e', 'em', 'para', 'a', 'o', 'as', 'os', 'q', 'b', 'qb', 'gosto',
  'picado', 'picada', 'picados', 'picadas', 'ralado', 'ralada', 'fresco', 'fresca', 'frescos', 'frescas', 'pequeno', 'pequena', 'grande',
  'grandes', 'medio', 'media', 'medios', 'medias', 'inteiro', 'inteira', 'cortado', 'cortada', 'fatias', 'cubos', 'aprox', 'cerca',
  'un', 'kg', 'g', 'gr', 'l', 'lt', 'ml', 'cl', 'pack', 'emb', 'continente', 'pingo', 'doce', 'auchan', 'lidl', 'mercadona']);

/** Palavras que contam para comparar nomes ("Leite Mimosa Meio Gordo 1L" -> leite, mimosa, meio, gordo). */
export function palavras(nome) {
  return chaveProduto(nome).split(' ')
    .filter((p) => p.length >= 3 && !VAZIAS.has(p) && !/^\d/.test(p))
    .map((p) => (p.length > 4 && p.endsWith('s') ? p.slice(0, -1) : p));
}

/**
 * Quão parecidos são dois nomes (0 a 1). Todas as palavras do nome mais curto têm de estar no outro;
 * a primeira palavra (o produto em si) conta a dobrar.
 */
export function parecenca(a, b) {
  const pa = palavras(a);
  const pb = palavras(b);
  if (!pa.length || !pb.length) return 0;
  const [curto, longo] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  const set = new Set(longo);
  if (!curto.every((p) => set.has(p))) return 0;
  return (curto.length + (pa[0] === pb[0] ? 1 : 0)) / (longo.length + 1);
}

/** Melhor correspondência na despensa para um nome (ou null). */
export function procurarNaDespensa(despensa, nome, minimo = 0.2) {
  const k = chaveProduto(nome);
  const exato = despensa.find((d) => chaveProduto(d.nome) === k);
  if (exato) return exato;
  let melhor = null;
  let nota = minimo;
  for (const d of despensa) {
    const n = parecenca(d.nome, nome);
    if (n > nota) { melhor = d; nota = n; }
  }
  return melhor;
}

const FAMILIA = { g: ['massa', 1], kg: ['massa', 1000], mg: ['massa', 0.001], ml: ['vol', 1], cl: ['vol', 10], dl: ['vol', 100], l: ['vol', 1000], un: ['un', 1] };
/** Unidade de uma receita ou fatura -> chave de FAMILIA ('' se não for convertível, ex.: colheres). */
export function normalizarUnidade(u) {
  const s = chaveProduto(u).replace(/\s/g, '');
  if (!s || /^(un|unid|unidade|unidades|dente|dentes|ovo|ovos|lata|latas|pacote|pacotes|embalagem|embalagens|frasco|frascos)$/.test(s)) return 'un';
  if (/^(g|gr|grs|grama|gramas)$/.test(s)) return 'g';
  if (/^(kg|quilo|quilos)$/.test(s)) return 'kg';
  if (s === 'mg') return 'mg';
  if (/^(ml|mililitros?)$/.test(s)) return 'ml';
  if (s === 'cl') return 'cl';
  if (s === 'dl') return 'dl';
  if (/^(l|lt|lts|litro|litros)$/.test(s)) return 'l';
  return '';
}

/** Converte uma quantidade entre unidades da mesma família (g<->kg, ml<->L). null se não der. */
export function converter(q, de, para) {
  const a = FAMILIA[normalizarUnidade(de)];
  const b = FAMILIA[normalizarUnidade(para)];
  if (!a || !b || a[0] !== b[0]) return null;
  return (Number(q) * a[1]) / b[1];
}

const arred = (n) => Math.round(n * 1000) / 1000;

/**
 * Junta os produtos de uma fatura à despensa. itensFatura: [{ produto | nome, quantidade, unidade }].
 * Devolve { atualizar: [{ id, quantidade }], novos: [{ nome, quantidade, unidade }] }.
 */
export function juntarFatura(despensa, itensFatura) {
  const atualizar = new Map();
  const novos = new Map();
  const base = (d) => atualizar.get(d.id)?.quantidade ?? (Number(d.quantidade) || 0);
  for (const i of itensFatura || []) {
    const nome = String(i.produto || i.nome || i.descricao || i.texto || '').trim();
    if (!chaveProduto(nome)) continue;
    const uni = i.unidade === 'kg' || i.unidade === 'L' ? i.unidade : 'un';
    const qtd = uni === 'un' ? Math.max(1, Math.round(Number(i.quantidade) || 1)) : arred(Number(i.quantidade) || 0) || 1;
    const existente = procurarNaDespensa(despensa, nome, 0.74);
    if (existente) {
      const destino = existente.unidade || 'un';
      const somar = converter(qtd, uni, destino) ?? (destino === 'un' ? 1 : null);
      if (somar == null) continue;
      atualizar.set(existente.id, { id: existente.id, quantidade: arred(base(existente) + somar) });
    } else {
      const k = chaveProduto(nome);
      const n = novos.get(k);
      novos.set(k, { nome, quantidade: arred((n?.quantidade || 0) + qtd), unidade: uni });
    }
  }
  return { atualizar: [...atualizar.values()], novos: [...novos.values()] };
}

/**
 * O que uma receita gasta da despensa. ingredientes: [{ qty, unit, name }] (de recipes/parse.js).
 * Devolve [{ id, nome, unidade, atual, tirar, marcado, ingrediente }] — "marcado" quando se sabe a quantidade.
 */
export function consumoReceita(despensa, ingredientes, fator = 1) {
  const porItem = new Map();
  for (const ing of ingredientes || []) {
    if (!ing || ing.header || !ing.name) continue;
    const d = procurarNaDespensa(despensa, ing.name, 0.25);
    if (!d) continue;
    const destino = d.unidade || 'un';
    const q = ing.qty != null ? ing.qty * fator : null;
    const uniIng = normalizarUnidade(ing.unit);
    let tirar = null;
    if (q != null && uniIng) tirar = converter(q, uniIng === 'un' ? 'un' : ing.unit, destino);
    if (tirar == null && destino === 'un' && q == null) tirar = 1;
    const atual = porItem.get(d.id);
    porItem.set(d.id, {
      id: d.id,
      nome: d.nome,
      unidade: destino,
      atual: Number(d.quantidade) || 0,
      tirar: arred((atual?.tirar || 0) + (tirar || 0)),
      marcado: (atual?.marcado ?? true) && tirar != null,
      ingrediente: atual ? `${atual.ingrediente}, ${ing.name}` : ing.name,
    });
  }
  return [...porItem.values()];
}

/** Produtos com validade a acabar (até `dias` dias) ou já passada, ainda com quantidade. */
export function aCaducar(despensa, dias = 3, hoje = new Date()) {
  const h = new Date(hoje); h.setHours(0, 0, 0, 0);
  return despensa
    .filter((p) => p.validade && (Number(p.quantidade) || 0) > 0)
    .map((p) => ({ ...p, dias: Math.round((new Date(`${p.validade}T00:00:00`) - h) / 86400000) }))
    .filter((p) => p.dias <= dias)
    .sort((a, b) => a.dias - b.dias);
}
