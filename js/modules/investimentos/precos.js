// Cotações automáticas, sem contas nem chaves:
//   cripto -> CoinGecko (API pública, deixa o browser ler diretamente);
//   ações, ETF e fundos -> Yahoo Finance (através de proxies, porque o Yahoo não deixa o browser ler diretamente);
//   câmbio -> Frankfurter (taxas do BCE), para converter USD/GBP/CHF… em euros.
// Só se envia o símbolo (ex.: "VWCE.DE") e datas, nunca quantidades nem valores.
//
// Preço "ao minuto": um ETF europeu cota em várias bolsas. Milão, Amesterdão e a Xetra fecham às 17h30,
// mas as bolsas alemãs regionais (Estugarda, Frankfurt, Berlim, Munique…) negociam até às 22h, como as
// corretoras tipo Trade Republic. Por isso, quando há ISIN, pede-se o preço em várias bolsas em euros e
// fica o mais recente.
import { idCripto, pareceIsin } from './calculos.js';

const PROXIES = [
  (u) => u,
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
];

/** Versão da escolha de bolsas: os investimentos com uma versão antiga voltam a procurar as bolsas. */
export const FONTE_V = 2;

// O proxy que funcionou da última vez é o primeiro a tentar (os outros podem estar lentos ou bloqueados).
let proxyBom = Number(globalThis.localStorage?.getItem('inv:proxy')) || 0;
let ultimoErro = '';
export const erroRecente = () => ultimoErro;

// No servidor (Node) não há a limitação do browser, mas a Yahoo recusa pedidos sem um User-Agent de browser.
const NO_SERVIDOR = typeof window === 'undefined';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Prazo total da atualização na app (para o botão não ficar minutos à espera de proxies lentos).
let prazoGlobal = 0;

async function json(url, { proxies = false, timeout = 9000 } = {}) {
  if (prazoGlobal && Date.now() > prazoGlobal) throw new Error('demorou demasiado');
  const ordem = proxies ? [proxyBom, ...PROXIES.keys()].filter((k, i, a) => a.indexOf(k) === i && PROXIES[k]) : [0];
  const erros = [];
  for (const k of ordem) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), k === 0 && proxies ? 4000 : timeout);
    try {
      const r = await fetch(PROXIES[k](url), { signal: ctrl.signal, ...(NO_SERVIDOR ? { headers: { 'User-Agent': UA, Accept: 'application/json' } } : {}) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const dados = JSON.parse(await r.text());
      if (proxies && k !== proxyBom) { proxyBom = k; try { globalThis.localStorage?.setItem('inv:proxy', String(k)); } catch { /* sem localStorage */ } }
      return dados;
    } catch (e) {
      erros.push(`${k === 0 ? 'direto' : new URL(PROXIES[k]('https://x.y')).hostname}: ${e.name === 'AbortError' ? 'sem resposta' : e.message}`);
    } finally {
      clearTimeout(t);
    }
  }
  ultimoErro = erros.join('; ');
  throw new Error(ultimoErro || 'sem resposta');
}

const diaDe = (seg) => new Date(seg * 1000).toISOString().slice(0, 10);
const segDe = (d) => Math.floor(new Date(`${d}T00:00:00Z`).getTime() / 1000);

const cambios = new Map();
/** Quantos euros vale 1 unidade da moeda (EUR = 1), hoje ou num dia (AAAA-MM-DD). */
export async function paraEuros(moeda, dia = '') {
  let m = String(moeda || 'EUR');
  let fator = 1;
  // A bolsa de Londres cota em pence (GBp / GBX).
  if (m === 'GBp' || m === 'GBX') { fator = 0.01; m = 'GBP'; }
  m = m.toUpperCase();
  if (m === 'EUR') return fator;
  const chave = `${m}@${dia}`;
  if (!cambios.has(chave)) {
    const r = await json(`https://api.frankfurter.app/${dia || 'latest'}?from=${encodeURIComponent(m)}&to=EUR`);
    const taxa = Number(r?.rates?.EUR);
    if (!(taxa > 0)) throw new Error(`sem câmbio ${m}`);
    cambios.set(chave, taxa);
  }
  return cambios.get(chave) * fator;
}

// Bolsas na Yahoo: sufixo -> nome curto. As alemãs regionais negociam até às 22h.
const BOLSAS = {
  SG: 'Estugarda', F: 'Frankfurt', BE: 'Berlim', MU: 'Munique', DU: 'Düsseldorf', HM: 'Hamburgo', HA: 'Hanôver',
  DE: 'Xetra', AS: 'Amesterdão', MI: 'Milão', PA: 'Paris', LS: 'Lisboa', BR: 'Bruxelas', MC: 'Madrid', VI: 'Viena', L: 'Londres', SW: 'Suíça',
};
const ORDEM = ['SG', 'F', 'BE', 'MU', 'DE', 'DU', 'HM', 'HA', 'AS', 'MI', 'PA', 'LS', 'BR', 'MC', 'VI'];
const sufixo = (s) => (String(s).match(/\.([A-Z]+)$/) || [])[1] || '';
export const nomeBolsa = (s) => BOLSAS[sufixo(s)] || (sufixo(s) ? sufixo(s) : 'EUA');

/**
 * Dos resultados da pesquisa de um ISIN na Yahoo, os símbolos onde vale a pena pedir o preço:
 * primeiro as bolsas alemãs (abertas até às 22h), depois as outras bolsas europeias em euros. No máximo 5.
 */
export function candidatosDoIsin(quotes = []) {
  const simbolos = [...new Set(quotes.map((q) => q?.symbol).filter(Boolean))];
  // O mesmo ticker existe nas várias bolsas alemãs (ex.: SXR8.DE, SXR8.SG, SXR8.F), mesmo que a pesquisa só mostre uma.
  const alemao = simbolos.find((s) => ['DE', 'F', 'SG', 'BE', 'MU', 'DU', 'HM'].includes(sufixo(s)));
  if (alemao) {
    const base = alemao.replace(/\.[A-Z]+$/, '');
    ['SG', 'F', 'DE'].forEach((x) => { if (!simbolos.includes(`${base}.${x}`)) simbolos.push(`${base}.${x}`); });
  }
  const europeus = simbolos.filter((s) => ORDEM.includes(sufixo(s))).sort((a, b) => ORDEM.indexOf(sufixo(a)) - ORDEM.indexOf(sufixo(b)));
  const lista = europeus.length ? europeus : simbolos;
  return lista.slice(0, 5);
}

/** ISIN -> símbolos da Yahoo (ex.: IE00B5BMR087 -> ["SXR8.SG", "SXR8.F", "SXR8.DE", "CSSPX.MI"]). */
export async function simbolosDoIsin(isin) {
  const r = await json(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(isin)}&quotesCount=15&newsCount=0`, { proxies: true });
  return candidatosDoIsin(r?.quotes || []);
}

/**
 * Lê a resposta do gráfico da Yahoo: preço atual, hora, moeda e o fecho do último dia de negociação
 * antes de hoje (para a variação do dia; o "chartPreviousClose" de um gráfico de 5 dias é de há 5 dias).
 */
export function lerGrafico(resultado) {
  const meta = resultado?.meta || {};
  const preco = Number(meta.regularMarketPrice);
  const hora = Number(meta.regularMarketTime) || 0;
  const ts = resultado?.timestamp || [];
  const fechos = resultado?.indicators?.quote?.[0]?.close || [];
  const hoje = hora ? diaDe(hora) : '';
  let anterior = null;
  for (let k = ts.length - 1; k >= 0; k -= 1) {
    if (diaDe(ts[k]) < hoje && Number(fechos[k]) > 0) { anterior = Number(fechos[k]); break; }
  }
  if (!anterior) anterior = Number(meta.previousClose) || null;
  return {
    preco,
    hora,
    moeda: meta.currency || 'EUR',
    variacaoDia: anterior > 0 && preco > 0 ? ((preco - anterior) / anterior) * 100 : null,
  };
}

/** Das cotações de várias bolsas, a mais recente (empate: a primeira da lista, a preferida). */
export function maisRecente(cotacoes) {
  return cotacoes.filter((c) => c && c.preco > 0).reduce((m, c) => (!m || c.hora > m.hora ? c : m), null);
}

async function cotacaoDeUm(simbolo) {
  const r = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=5d&interval=1d`, { proxies: true });
  const c = lerGrafico(r?.chart?.result?.[0]);
  if (!(c.preco > 0)) throw new Error(`sem cotação para ${simbolo}`);
  return { ...c, simbolo };
}

/**
 * Cotação em euros: { preco, moeda, variacaoDia (%), hora (ms), simbolo, bolsa }.
 * Com vários símbolos (a mesma coisa em várias bolsas) fica a cotação mais recente.
 */
export async function cotacaoBolsa(simbolos) {
  const lista = (Array.isArray(simbolos) ? simbolos : [simbolos]).filter(Boolean);
  // Um de cada vez (os proxies gratuitos bloqueiam muitos pedidos ao mesmo tempo). Se uma bolsa que
  // negoceia até às 22h já deu um preço dos últimos 20 minutos, não vale a pena perguntar às outras.
  const res = [];
  for (const s of lista) {
    const c = await cotacaoDeUm(s).catch(() => null);
    if (c) res.push(c);
    if (c && ['SG', 'F', 'BE', 'MU'].includes(sufixo(s)) && Date.now() / 1000 - c.hora < 20 * 60) break;
  }
  const c = maisRecente(res);
  if (!c) throw new Error(`sem cotação para ${lista.join(', ')} (${ultimoErro})`);
  const taxa = await paraEuros(c.moeda);
  return { preco: c.preco * taxa, moeda: c.moeda, variacaoDia: c.variacaoDia, hora: c.hora * 1000, simbolo: c.simbolo, bolsa: nomeBolsa(c.simbolo) };
}

/** Lê a resposta da justETF (plano B para ETF com ISIN quando a Yahoo não responde). */
export function lerJustEtf(r) {
  const preco = Number(r?.latestQuote?.raw);
  const anterior = Number(r?.previousQuote?.raw);
  const quando = r?.latestQuoteDate ? new Date(r.latestQuoteDate).getTime() : 0;
  if (!(preco > 0)) return null;
  return { preco, variacaoDia: anterior > 0 ? ((preco - anterior) / anterior) * 100 : null, hora: Number.isFinite(quando) && quando ? quando : Date.now() };
}

async function cotacaoJustEtf(isin) {
  const r = await json(`https://www.justetf.com/api/etfs/${encodeURIComponent(isin)}/quote?locale=pt&currency=EUR&isin=${encodeURIComponent(isin)}`, { proxies: true });
  const c = lerJustEtf(r);
  if (!c) throw new Error('justETF sem preço');
  return { ...c, moeda: 'EUR', simbolo: isin, bolsa: 'justETF' };
}

/**
 * Preço num dia a partir de uma série [{ d, p }] ordenada: o fecho desse dia; se a bolsa estava
 * fechada (fim de semana, feriado), o do dia de negociação seguinte (é quando a compra acontece);
 * se ainda não há, o último antes.
 */
export function precoNaData(serie, dia) {
  if (!serie?.length) return null;
  const depois = serie.find((p) => p.d >= dia);
  if (depois && depois.d <= addDias(dia, 6)) return depois.p;
  const antes = [...serie].reverse().find((p) => p.d <= dia);
  return antes ? antes.p : depois?.p ?? null;
}
function addDias(d, n) {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Série de fechos diários em euros de um símbolo da Yahoo entre duas datas. */
async function serieBolsa(simbolo, desde, ate) {
  const p1 = segDe(addDias(desde, -7));
  const p2 = segDe(addDias(ate, 8));
  const r = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?period1=${p1}&period2=${p2}&interval=1d`, { proxies: true });
  const res = r?.chart?.result?.[0];
  const ts = res?.timestamp || [];
  const fechos = res?.indicators?.quote?.[0]?.close || [];
  const moeda = res?.meta?.currency || 'EUR';
  const taxa = await paraEuros(moeda, moeda === 'EUR' ? '' : desde);
  return ts.map((t, k) => ({ d: diaDe(t), p: Number(fechos[k]) * taxa })).filter((x) => x.p > 0);
}

/** Série de preços diários em euros de uma cripto (CoinGecko só dá o último ano sem conta). */
async function serieCripto(simbolo, desde) {
  const id = idCripto(simbolo);
  const de = Math.max(segDe(addDias(desde, -2)), Math.floor(Date.now() / 1000) - 364 * 86400);
  const r = await json(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart/range?vs_currency=eur&from=${de}&to=${Math.floor(Date.now() / 1000)}`);
  const porDia = new Map();
  for (const [ms, p] of r?.prices || []) porDia.set(new Date(ms).toISOString().slice(0, 10), Number(p));
  return [...porDia].map(([d, p]) => ({ d, p })).sort((a, b) => a.d.localeCompare(b.d));
}

// ---------------------------------------------------------------------------------------------
// Fontes por ISIN (ETF e ações europeias), as mesmas que as corretoras alemãs usam:
//  - LS Exchange (Lang & Schwarz) — é onde o Trade Republic executa, por isso o preço é igual ao da app
//    deles. Só se consegue ler no servidor (não deixa o browser ler).
//  - Tradegate — aberta até às 22h e deixa o browser ler diretamente (funciona no iPhone sem proxies).

/** "1.234,56", "+0,80", 707.54 -> número. */
export function numeroDe(v) {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').trim().replace(/\s/g, '');
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
}

/** Lê a resposta da Tradegate: { preco, variacaoDia } (o "close" é o fecho de ontem). */
export function lerTradegate(r) {
  const preco = numeroDe(r?.last);
  const ontem = numeroDe(r?.close);
  if (!(preco > 0)) return null;
  return { preco, variacaoDia: ontem > 0 ? ((preco - ontem) / ontem) * 100 : numeroDe(r?.delta) };
}

export async function cotacaoTradegate(isin) {
  const c = lerTradegate(await json(`https://www.tradegate.de/refresh.php?isin=${encodeURIComponent(isin)}`));
  if (!c) throw new Error('Tradegate sem preço');
  return { ...c, moeda: 'EUR', hora: Date.now(), simbolo: isin, bolsa: 'Tradegate' };
}

/**
 * Lê o gráfico da LS Exchange: série diária [{ d, p }], o último preço (com a hora) e o fecho de ontem.
 * O último ponto da série "history" é o preço de agora.
 */
export function lerLs(r) {
  const series = Object.values(r?.series || {});
  const hist = series.find((x) => x?.timeline === 'history') || series[series.length - 1];
  const dados = (hist?.data || []).filter((x) => Array.isArray(x) && x[1] > 0);
  if (!dados.length) return null;
  const [ms, preco] = dados[dados.length - 1];
  const ontem = Number((r?.info?.plotlines || []).find((x) => x.id === 'previousDay')?.value);
  const porDia = new Map();
  for (const [t, p] of dados) porDia.set(new Date(t).toISOString().slice(0, 10), Number(p));
  return {
    preco: Number(preco),
    hora: Number(ms),
    variacaoDia: ontem > 0 ? ((preco - ontem) / ontem) * 100 : null,
    serie: [...porDia].map(([d, p]) => ({ d, p })),
  };
}

const lsIds = new Map();
async function lsInstrumento(isin) {
  if (!lsIds.has(isin)) {
    const r = await json(`https://www.ls-tc.de/_rpc/json/.lstc/instrument/search/main?q=${encodeURIComponent(isin)}&localeId=2`);
    const id = (Array.isArray(r) ? r : []).find((x) => x.isin === isin)?.instrumentId;
    if (!id) throw new Error('LS Exchange não tem este ISIN');
    lsIds.set(isin, id);
  }
  return lsIds.get(isin);
}

/** Preço e histórico na LS Exchange (só no servidor). */
export async function cotacaoLs(isin) {
  if (!NO_SERVIDOR) throw new Error('LS Exchange só no servidor');
  const id = await lsInstrumento(isin);
  const c = lerLs(await json(`https://www.ls-tc.de/_rpc/json/instrument/chart/dataForInstrument?instrumentId=${id}`));
  if (!c) throw new Error('LS Exchange sem preço');
  return { ...c, moeda: 'EUR', simbolo: isin, bolsa: 'LS Exchange' };
}

/**
 * Preço em euros de um investimento em cada um dos dias pedidos: { 'AAAA-MM-DD': preço }.
 * Usado para calcular quantas unidades compraste com o dinheiro que puseste.
 */
export async function precosNosDias(inv, dias) {
  const unicos = [...new Set(dias.filter(Boolean))].sort();
  if (!unicos.length) return {};
  let serie = [];
  const isin = String(inv.simbolo || '').trim().toUpperCase();
  if (inv.tipo === 'cripto') serie = await serieCripto(inv.simbolo, unicos[0]);
  else if (NO_SERVIDOR && pareceIsin(isin) && (await cotacaoLs(isin).then((c) => { serie = c.serie; return true; }).catch(() => false))) {
    // série da LS Exchange (a mesma do Trade Republic)
  } else if (inv.serieLs?.length && inv.serieLs[0].d <= unicos[0]) serie = inv.serieLs;
  else {
    // Para o histórico, a Xetra (mais negociada) dá fechos mais fiáveis do que as bolsas regionais.
    const lista = inv.simbolosYahoo || [];
    const simbolo = lista.find((s) => s.endsWith('.DE')) || inv.simboloYahoo || lista[0] || String(inv.simbolo || '').trim().toUpperCase();
    serie = await serieBolsa(simbolo, unicos[0], unicos[unicos.length - 1]);
  }
  return Object.fromEntries(unicos.map((d) => [d, precoNaData(serie, d)]).filter(([, p]) => p > 0));
}

/** Série de preços diários em euros de um investimento desde um dia até hoje (para o gráfico). */
export async function serieDesde(inv, desde) {
  const hoje = new Date().toISOString().slice(0, 10);
  if (inv.tipo === 'cripto') return serieCripto(inv.simbolo, desde);
  // Guardada pelo servidor (LS Exchange): não é preciso pedir nada.
  if (inv.serieLs?.length && inv.serieLs[0].d <= desde) return inv.serieLs.filter((p) => p.d >= desde);
  const lista = inv.simbolosYahoo || [];
  const simbolo = lista.find((s) => s.endsWith('.DE')) || inv.simboloYahoo || lista[0] || String(inv.simbolo || '').trim().toUpperCase();
  return (await serieBolsa(simbolo, desde, hoje)).filter((p) => p.d >= desde);
}

/** Cotações em euros de várias cripto: { id: { preco, variacaoDia } }. */
export async function cotacoesCripto(ids) {
  const unicos = [...new Set(ids.map(idCripto).filter(Boolean))];
  if (!unicos.length) return {};
  const r = await json(`https://api.coingecko.com/api/v3/simple/price?ids=${unicos.map(encodeURIComponent).join(',')}&vs_currencies=eur&include_24hr_change=true&include_last_updated_at=true`);
  return Object.fromEntries(Object.entries(r || {}).map(([id, v]) => [id, { preco: Number(v.eur), variacaoDia: Number(v.eur_24h_change), hora: Number(v.last_updated_at) * 1000 || Date.now() }]));
}

/**
 * Atualiza as cotações de uma lista de investimentos.
 * Devolve { atualizacoes: [{ id, campos }], erros: [nome] }; os campos a guardar são preco, variacaoDia,
 * precoEm (quando foi pedido), precoHora (hora da cotação), bolsa, simbolosYahoo e fonteV.
 */
export async function atualizarCotacoes(lista, { prazo = 0 } = {}) {
  prazoGlobal = prazo;
  try {
    return await atualizarCotacoesSemPrazo(lista);
  } finally {
    prazoGlobal = 0;
  }
}

async function atualizarCotacoesSemPrazo(lista) {
  const out = [];
  const erros = [];
  const cripto = lista.filter((i) => i.tipo === 'cripto' && i.simbolo);
  if (cripto.length) {
    try {
      const precos = await cotacoesCripto(cripto.map((i) => i.simbolo));
      for (const i of cripto) {
        const p = precos[idCripto(i.simbolo)];
        if (p?.preco > 0) out.push({ id: i.id, campos: { preco: p.preco, variacaoDia: Number.isFinite(p.variacaoDia) ? p.variacaoDia : null, precoEm: Date.now(), precoHora: p.hora, bolsa: 'CoinGecko', moeda: 'EUR' } });
        else erros.push(i.nome);
      }
    } catch {
      erros.push(...cripto.map((i) => i.nome));
    }
  }
  const bolsa = lista.filter((i) => ['etf', 'acoes', 'fundo'].includes(i.tipo) && (i.simboloYahoo || i.simbolo));
  // Um investimento de cada vez, pela mesma razão (proxies gratuitos).
  for (const i of bolsa) {
    const escrito = String(i.simbolo || '').trim().toUpperCase();
    const isin = pareceIsin(escrito);
    const campos = {};
    try {
      // Com ISIN: LS Exchange no servidor (igual ao Trade Republic), Tradegate na app (lê-se sem proxies).
      if (isin) {
        const ordem = NO_SERVIDOR ? [cotacaoLs, cotacaoTradegate] : [cotacaoTradegate];
        let c = null;
        const falhas = [];
        for (const f of ordem) {
          try { c = await f(escrito); break; } catch (e) { falhas.push(e.message); }
        }
        if (c) {
          const desde = [i.desde, ...(i.aportes || []).map((a) => a.d)].filter(Boolean).sort()[0] || '';
          out.push({ id: i.id, campos: {
            bolsa: c.bolsa, preco: c.preco, moeda: 'EUR',
            variacaoDia: Number.isFinite(c.variacaoDia) ? c.variacaoDia : null,
            precoEm: Date.now(), precoHora: c.hora || Date.now(), erroPreco: null,
            // O servidor guarda o histórico diário desde a primeira compra (para o gráfico e as unidades na app).
            ...(c.serie?.length ? { serieLs: c.serie.filter((p) => !desde || p.d >= addDias(desde, -10)).slice(-800) } : {}),
          } });
          continue;
        }
        ultimoErro = falhas.join(' · ');
      }
      let simbolos = i.fonteV === FONTE_V && i.simbolosYahoo?.length ? i.simbolosYahoo : null;
      if (!simbolos && isin) {
        try {
          simbolos = await simbolosDoIsin(escrito);
          if (simbolos.length) Object.assign(campos, { simbolosYahoo: simbolos, fonteV: FONTE_V });
        } catch { simbolos = null; }
        // Pesquisa falhou: usa o que já se sabia, e volta a tentar a pesquisa da próxima vez.
        if (!simbolos?.length) simbolos = [...new Set([...(i.simbolosYahoo || []), i.simboloYahoo].filter(Boolean))];
      }
      if (!simbolos?.length) simbolos = [escrito || i.simboloYahoo];
      let c;
      try {
        c = await cotacaoBolsa(simbolos);
      } catch (e) {
        if (!isin) throw e;
        c = await cotacaoJustEtf(escrito).catch((e2) => { throw new Error(`${e.message} · plano B: ${e2.message}`); });
      }
      out.push({ id: i.id, campos: {
        ...campos,
        ...(c.simbolo !== escrito ? { simboloYahoo: c.simbolo } : {}),
        bolsa: c.bolsa,
        preco: c.preco,
        moeda: c.moeda,
        variacaoDia: Number.isFinite(c.variacaoDia) ? c.variacaoDia : null,
        precoEm: Date.now(),
        precoHora: c.hora || Date.now(),
        erroPreco: null,
      } });
    } catch (e) {
      erros.push(i.nome);
      out.push({ id: i.id, campos: { ...campos, erroPreco: String(e?.message || e).slice(0, 300), erroPrecoEm: Date.now() } });
    }
  }
  return { atualizacoes: out, erros };
}
