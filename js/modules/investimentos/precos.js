// Cotações automáticas, sem contas nem chaves:
//   cripto -> CoinGecko (API pública, deixa o browser ler diretamente);
//   ações, ETF e fundos -> Yahoo Finance (através de proxies, porque o Yahoo não deixa o browser ler diretamente);
//   câmbio -> Frankfurter (taxas do BCE), para converter USD/GBP/CHF… em euros.
// Só se envia o símbolo (ex.: "VWCE.DE"), nunca quantidades nem valores.
import { idCripto, pareceIsin } from './calculos.js';

const PROXIES = [
  (u) => u,
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
];

async function json(url, { proxies = false, timeout = 9000 } = {}) {
  const tentativas = proxies ? PROXIES : [PROXIES[0]];
  let erro;
  for (const via of tentativas) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(via(url), { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return JSON.parse(await r.text());
    } catch (e) {
      erro = e;
    } finally {
      clearTimeout(t);
    }
  }
  throw erro || new Error('sem resposta');
}

const cambios = new Map();
/** Quantos euros vale 1 unidade da moeda (EUR = 1). */
export async function paraEuros(moeda) {
  const m = String(moeda || 'EUR').toUpperCase();
  if (m === 'EUR') return 1;
  if (cambios.has(m)) return cambios.get(m);
  const r = await json(`https://api.frankfurter.app/latest?from=${encodeURIComponent(m)}&to=EUR`);
  const taxa = Number(r?.rates?.EUR);
  if (!(taxa > 0)) throw new Error(`sem câmbio ${m}`);
  cambios.set(m, taxa);
  return taxa;
}

/** ISIN -> símbolo da Yahoo (ex.: IE00BK5BQT80 -> VWCE.DE). */
export async function simboloDoIsin(isin) {
  const r = await json(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(isin)}&quotesCount=5&newsCount=0`, { proxies: true });
  const quotes = r?.quotes || [];
  // Prefere bolsas europeias em euros (Xetra, Amesterdão, Milão, Paris, Lisboa).
  const preferida = quotes.find((q) => /\.(DE|AS|MI|PA|LS|F)$/.test(q.symbol)) || quotes[0];
  return preferida?.symbol || '';
}

/** Cotação em euros de um ticker da Yahoo: { preco, moeda, variacaoDia (%) }. */
export async function cotacaoBolsa(simbolo) {
  const r = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=5d&interval=1d`, { proxies: true });
  const meta = r?.chart?.result?.[0]?.meta;
  let preco = Number(meta?.regularMarketPrice);
  let moeda = meta?.currency || 'EUR';
  const anterior = Number(meta?.chartPreviousClose ?? meta?.previousClose);
  if (!(preco > 0)) throw new Error(`sem cotação para ${simbolo}`);
  let fator = 1;
  // A bolsa de Londres cota em pence (GBp / GBX).
  if (moeda === 'GBp' || moeda === 'GBX') { fator = 0.01; moeda = 'GBP'; }
  const taxa = (await paraEuros(moeda)) * fator;
  const variacaoDia = anterior > 0 ? ((preco - anterior * 1) / anterior) * 100 : null;
  preco *= taxa;
  return { preco, moeda: meta?.currency || 'EUR', variacaoDia };
}

/** Cotações em euros de várias cripto: { id: { preco, variacaoDia } }. */
export async function cotacoesCripto(ids) {
  const unicos = [...new Set(ids.map(idCripto).filter(Boolean))];
  if (!unicos.length) return {};
  const r = await json(`https://api.coingecko.com/api/v3/simple/price?ids=${unicos.map(encodeURIComponent).join(',')}&vs_currencies=eur&include_24hr_change=true`);
  return Object.fromEntries(Object.entries(r || {}).map(([id, v]) => [id, { preco: Number(v.eur), variacaoDia: Number(v.eur_24h_change) }]));
}

/**
 * Atualiza as cotações de uma lista de investimentos.
 * Devolve [{ id, campos }] com os campos a guardar (preco, variacaoDia, precoEm, simboloYahoo) e
 * { erros: [nome] } dos que falharam.
 */
export async function atualizarCotacoes(lista) {
  const out = [];
  const erros = [];
  const cripto = lista.filter((i) => i.tipo === 'cripto' && i.simbolo);
  if (cripto.length) {
    try {
      const precos = await cotacoesCripto(cripto.map((i) => i.simbolo));
      for (const i of cripto) {
        const p = precos[idCripto(i.simbolo)];
        if (p?.preco > 0) out.push({ id: i.id, campos: { preco: p.preco, variacaoDia: Number.isFinite(p.variacaoDia) ? p.variacaoDia : null, precoEm: Date.now(), moeda: 'EUR' } });
        else erros.push(i.nome);
      }
    } catch {
      erros.push(...cripto.map((i) => i.nome));
    }
  }
  const bolsa = lista.filter((i) => ['etf', 'acoes', 'fundo'].includes(i.tipo) && (i.simboloYahoo || i.simbolo));
  await Promise.all(bolsa.map(async (i) => {
    try {
      let simbolo = i.simboloYahoo || String(i.simbolo).trim().toUpperCase();
      const campos = {};
      if (!i.simboloYahoo && pareceIsin(simbolo)) {
        simbolo = await simboloDoIsin(simbolo);
        if (!simbolo) throw new Error('ISIN não encontrado');
        campos.simboloYahoo = simbolo;
      }
      const c = await cotacaoBolsa(simbolo);
      out.push({ id: i.id, campos: { ...campos, preco: c.preco, moeda: c.moeda, variacaoDia: Number.isFinite(c.variacaoDia) ? c.variacaoDia : null, precoEm: Date.now() } });
    } catch {
      erros.push(i.nome);
    }
  }));
  return { atualizacoes: out, erros };
}
