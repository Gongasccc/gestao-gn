// Investimentos: tipos, valor atual, ganho/perda e evolução do total ao longo do tempo.
// Puro (testado em tests/investimentos.test.mjs).

export const TIPOS = [
  { value: 'etf', label: 'ETF', icon: 'layers', auto: 'bolsa', dica: 'Ticker da Yahoo Finance (ex.: VWCE.DE, IWDA.AS) ou ISIN' },
  { value: 'acoes', label: 'Ações', icon: 'trendUp', auto: 'bolsa', dica: 'Ticker (ex.: AAPL, EDP.LS, GALP.LS) ou ISIN' },
  { value: 'cripto', label: 'Cripto', icon: 'coin', auto: 'cripto', dica: 'Símbolo (BTC, ETH, SOL…) ou id da CoinGecko' },
  { value: 'fundo', label: 'Fundo / PPR', icon: 'piggy', auto: 'bolsa', dica: 'ISIN ou ticker, se tiver cotação; senão atualiza o valor à mão' },
  { value: 'certificados', label: 'Certificados de Aforro / Tesouro', curto: 'Certificados', icon: 'shield', auto: 'taxa', dica: '' },
  { value: 'deposito', label: 'Depósito a prazo / poupança', curto: 'Depósitos', icon: 'wallet', auto: 'taxa', dica: '' },
  { value: 'imobiliario', label: 'Imobiliário / crowdfunding', curto: 'Imobiliário', icon: 'home', auto: '', dica: '' },
  { value: 'outro', label: 'Outro', icon: 'star', auto: '', dica: '' },
];
export const tipoDe = (v) => TIPOS.find((t) => t.value === v) || TIPOS[TIPOS.length - 1];

const arred = (n) => Math.round(n * 100) / 100;
const DIA = 86400000;

/** Símbolos de cripto mais comuns -> id da CoinGecko. */
const CRIPTO = {
  btc: 'bitcoin', eth: 'ethereum', sol: 'solana', ada: 'cardano', xrp: 'ripple', dot: 'polkadot', doge: 'dogecoin',
  bnb: 'binancecoin', usdt: 'tether', usdc: 'usd-coin', avax: 'avalanche-2', link: 'chainlink', matic: 'matic-network',
  pol: 'polygon-ecosystem-token', ltc: 'litecoin', trx: 'tron', shib: 'shiba-inu', atom: 'cosmos', xlm: 'stellar',
  near: 'near', uni: 'uniswap', apt: 'aptos', arb: 'arbitrum', op: 'optimism', sui: 'sui', ton: 'the-open-network', pepe: 'pepe',
};
export const idCripto = (s) => CRIPTO[String(s || '').trim().toLowerCase()] || String(s || '').trim().toLowerCase();

export const pareceIsin = (s) => /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(s || '').trim().toUpperCase());

/** Valor estimado de um depósito/certificado com juro composto anual (bruto, antes de impostos). */
export function valorComTaxa(investido, taxa, desde, hoje = Date.now()) {
  const inicio = new Date(`${desde}T12:00`).getTime();
  if (!(investido > 0) || !(taxa > 0) || !Number.isFinite(inicio)) return investido || 0;
  const anos = Math.max(0, (hoje - inicio) / (365 * DIA));
  return arred(investido * (1 + taxa / 100) ** anos);
}

/** Valor atual de um investimento: cotação x quantidade, juro, ou o valor que escreveste. */
export function valorAtual(inv, hoje = Date.now()) {
  const t = tipoDe(inv.tipo);
  const q = Number(inv.quantidade) || 0;
  if ((t.auto === 'bolsa' || t.auto === 'cripto') && Number(inv.preco) > 0 && q > 0) return arred(inv.preco * q);
  if (t.auto === 'taxa' && Number(inv.taxa) > 0 && inv.desde) return valorComTaxa(Number(inv.investido) || 0, Number(inv.taxa), inv.desde, hoje);
  if (Number(inv.valorManual) > 0) return arred(Number(inv.valorManual));
  return arred(Number(inv.investido) || 0);
}

export function ganho(inv, hoje) {
  const investido = Number(inv.investido) || 0;
  const valor = valorAtual(inv, hoje);
  return { investido, valor, ganho: arred(valor - investido), pct: investido ? (valor - investido) / investido : 0 };
}

/** Totais da carteira e distribuição por tipo. */
export function resumoCarteira(lista, hoje) {
  let investido = 0;
  let valor = 0;
  let valorOntem = 0;
  const porTipo = {};
  for (const inv of lista) {
    const g = ganho(inv, hoje);
    investido += g.investido;
    valor += g.valor;
    const vd = Number(inv.variacaoDia);
    valorOntem += Number.isFinite(vd) && vd > -100 ? g.valor / (1 + vd / 100) : g.valor;
    porTipo[inv.tipo || 'outro'] = (porTipo[inv.tipo || 'outro'] || 0) + g.valor;
  }
  return {
    investido: arred(investido),
    valor: arred(valor),
    ganho: arred(valor - investido),
    pct: investido ? (valor - investido) / investido : 0,
    hoje: arred(valor - valorOntem),
    hojePct: valorOntem ? (valor - valorOntem) / valorOntem : 0,
    porTipo: Object.entries(porTipo).map(([tipo, v]) => ({ tipo, valor: arred(v), pct: valor ? v / valor : 0 })).sort((a, b) => b.valor - a.valor),
  };
}

/**
 * Junta (ou substitui) o valor de hoje no histórico: { d: dia, v: valor, i: investido até aí }.
 * Guarda no máximo ~2 anos de pontos diários.
 */
export function comPonto(historico = [], dia, valor, investido, max = 730) {
  const lista = (Array.isArray(historico) ? historico : []).filter((p) => p && p.d && p.d !== dia);
  lista.push({ d: dia, v: arred(valor), ...(Number.isFinite(investido) ? { i: arred(investido) } : {}) });
  lista.sort((a, b) => a.d.localeCompare(b.d));
  return lista.slice(-max);
}

/**
 * Evolução do valor total da carteira: em cada dia com registo soma o último valor conhecido de cada
 * investimento (0 antes do primeiro registo). Também devolve o investido acumulado nesse dia.
 */
export function evolucaoCarteira(lista) {
  const dias = [...new Set(lista.flatMap((i) => (i.historico || []).map((p) => p.d)))].sort();
  return dias.map((d) => {
    let valor = 0;
    let investido = 0;
    for (const inv of lista) {
      const pontos = (inv.historico || []).filter((p) => p.d <= d);
      if (!pontos.length) continue;
      const p = pontos[pontos.length - 1];
      valor += p.v;
      investido += Number.isFinite(p.i) ? p.i : Number(inv.investido) || 0;
    }
    return { d, valor: arred(valor), investido: arred(investido) };
  });
}

/** Variação num período (ex.: 30 dias) a partir da evolução. */
export function variacaoPeriodo(evolucao, dias, hoje = new Date()) {
  if (evolucao.length < 2) return null;
  const limite = new Date(hoje.getTime() - dias * DIA).toISOString().slice(0, 10);
  const base = [...evolucao].reverse().find((p) => p.d <= limite) || evolucao[0];
  const fim = evolucao[evolucao.length - 1];
  if (base === fim || !base.valor) return null;
  // Descontar dinheiro novo que entrou no período, para não parecer valorização.
  const novo = fim.investido - base.investido;
  const v = fim.valor - base.valor - novo;
  return { valor: arred(v), pct: v / (base.valor + Math.max(0, novo)) };
}
