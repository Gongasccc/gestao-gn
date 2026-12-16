// Análise dos gastos (separador "Análise" das Finanças): totais, categorias e subcategorias,
// evolução dos últimos meses, lojas onde se gasta mais e comparação com a média.
// Funções puras (testadas em tests/financas-analise.test.mjs).
import { shares } from '../../core/money.js';

const arred = (n) => Math.round(n * 100) / 100;
const pad2 = (n) => String(n).padStart(2, '0');

export function mesDeslocado(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export const diasNoMes = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };

/**
 * Valor que conta para a vista escolhida:
 *   'grupo' -> o valor total da despesa;
 *   'eu'    -> só a minha parte (o que me cabe pagar, quem quer que tenha pago).
 */
export function valorNaVista(e, { modo = 'grupo', uid, members = [] } = {}) {
  const valor = Number(e.valor) || 0;
  if (modo !== 'eu' || !uid || members.length < 2) return valor;
  return Number(shares(e, members)[uid]) || 0;
}

const gastos = (despesas) => despesas.filter((e) => e.tipo !== 'acerto' && Number(e.valor) > 0);
const doMes = (despesas, ym) => despesas.filter((e) => String(e.data || '').startsWith(ym));
const chaveLoja = (e) => String(e.chave || e.descricao || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** Totais de um mês na vista escolhida: { total, n, porCategoria: { cat: { total, n, subs: { sub: total } } } } */
export function totaisDoMes(despesas, ym, vista = {}) {
  const out = { total: 0, n: 0, porCategoria: {} };
  for (const e of doMes(gastos(despesas), ym)) {
    const v = valorNaVista(e, vista);
    if (!v) continue;
    out.total += v;
    out.n += 1;
    const c = e.categoria || 'outros';
    const cat = out.porCategoria[c] || (out.porCategoria[c] = { total: 0, n: 0, subs: {} });
    cat.total += v;
    cat.n += 1;
    const s = e.subcategoria || '';
    cat.subs[s] = (cat.subs[s] || 0) + v;
  }
  return out;
}

/**
 * Tudo o que o separador Análise mostra, para o mês ym.
 * hoje (YYYY-MM-DD) serve para a média diária e a previsão do mês corrente.
 */
/** Total das entradas de um mês; em 'eu' só as que recebi. */
export function entradasDoMes(entradas, ym, { modo = 'grupo', uid, members = [] } = {}) {
  return entradas
    .filter((e) => String(e.data || '').startsWith(ym) && Number(e.valor) > 0)
    .filter((e) => modo !== 'eu' || members.length < 2 || !e.recebidoPor || e.recebidoPor === uid)
    .reduce((s, e) => s + Number(e.valor), 0);
}

export function analisar(despesas, ym, { modo = 'grupo', uid, members = [], hoje, meses = 6, entradas = [] } = {}) {
  const vista = { modo, uid, members };
  const atual = totaisDoMes(despesas, ym, vista);
  const anterior = totaisDoMes(despesas, mesDeslocado(ym, -1), vista);
  const ultimos3 = [1, 2, 3].map((n) => totaisDoMes(despesas, mesDeslocado(ym, -n), vista));
  const comDados3 = ultimos3.filter((t) => t.n > 0);

  const mesCorrente = hoje && hoje.startsWith(ym);
  const diasPassados = mesCorrente ? Number(hoje.slice(8, 10)) : diasNoMes(ym);
  const mediaDiaria = diasPassados ? atual.total / diasPassados : 0;

  const porCategoria = Object.entries(atual.porCategoria)
    .map(([categoria, c]) => {
      const media = comDados3.length ? comDados3.reduce((s, t) => s + (t.porCategoria[categoria]?.total || 0), 0) / comDados3.length : 0;
      return {
        categoria,
        total: arred(c.total),
        n: c.n,
        pct: atual.total ? c.total / atual.total : 0,
        media: arred(media),
        variacao: media ? (c.total - media) / media : null,
        subs: Object.entries(c.subs).map(([sub, total]) => ({ sub, total: arred(total) })).sort((a, b) => b.total - a.total),
      };
    })
    .sort((a, b) => b.total - a.total);

  const evolucao = [];
  for (let i = meses - 1; i >= 0; i -= 1) {
    const m = mesDeslocado(ym, -i);
    evolucao.push({ ym: m, total: arred(i === 0 ? atual.total : totaisDoMes(despesas, m, vista).total), entradas: arred(entradasDoMes(entradas, m, vista)) });
  }

  const lojas = new Map();
  for (const e of doMes(gastos(despesas), ym)) {
    const v = valorNaVista(e, vista);
    const k = chaveLoja(e);
    if (!v || !k) continue;
    const l = lojas.get(k) || { nome: e.descricao, categoria: e.categoria || 'outros', total: 0, n: 0 };
    l.total += v;
    l.n += 1;
    lojas.set(k, l);
  }
  const topLojas = [...lojas.values()].map((l) => ({ ...l, total: arred(l.total) })).sort((a, b) => b.total - a.total).slice(0, 8);

  const maiores = doMes(gastos(despesas), ym)
    .map((e) => ({ ...e, visto: arred(valorNaVista(e, vista)) }))
    .filter((e) => e.visto > 0)
    .sort((a, b) => b.visto - a.visto)
    .slice(0, 5);

  const entrou = arred(entradasDoMes(entradas, ym, vista));
  const porTipoEntrada = {};
  entradas.filter((e) => String(e.data || '').startsWith(ym) && (modo !== 'eu' || members.length < 2 || !e.recebidoPor || e.recebidoPor === uid))
    .forEach((e) => { porTipoEntrada[e.categoria || 'outros'] = (porTipoEntrada[e.categoria || 'outros'] || 0) + (Number(e.valor) || 0); });

  return {
    entrou,
    sobrou: arred(entrou - atual.total),
    taxaPoupanca: entrou ? (entrou - atual.total) / entrou : null,
    entradasPorTipo: Object.entries(porTipoEntrada).map(([categoria, total]) => ({ categoria, total: arred(total) })).sort((a, b) => b.total - a.total),
    total: arred(atual.total),
    n: atual.n,
    anterior: arred(anterior.total),
    variacao: anterior.total ? (atual.total - anterior.total) / anterior.total : null,
    mediaDiaria: arred(mediaDiaria),
    previsao: mesCorrente && diasPassados >= 5 ? arred(mediaDiaria * diasNoMes(ym)) : null,
    mediaMeses: comDados3.length ? arred(comDados3.reduce((s, t) => s + t.total, 0) / comDados3.length) : null,
    porCategoria,
    evolucao,
    topLojas,
    maiores,
  };
}

/** Escala "bonita" para o eixo de um gráfico de barras (ex.: 1234 -> 1500). */
export function tetoBonito(max) {
  if (!(max > 0)) return 100;
  const p = 10 ** Math.floor(Math.log10(max));
  const passo = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((f) => f * p >= max);
  return passo * p;
}
