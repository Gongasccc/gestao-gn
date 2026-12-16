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

export const aportesDe = (inv) => (Array.isArray(inv.aportes) ? inv.aportes : []).filter((a) => a && Number(a.valor) > 0);
export const temPreco = (inv) => ['bolsa', 'cripto'].includes(tipoDe(inv.tipo).auto) && !!String(inv.simbolo || '').trim();

/**
 * Totais de um investimento: o valor inicial (investido/quantidade que escreveste) mais os reforços
 * e as aplicações do plano automático. Se não escreveste a quantidade, calcula-a com o preço do dia
 * da aplicação (unidadesBase / unidades de cada reforço, preenchidas pela atualização de preços).
 */
export function totais(inv) {
  const aportes = aportesDe(inv);
  const baseInv = Number(inv.investido) || 0;
  const baseQ = Number(inv.quantidade) > 0 ? Number(inv.quantidade) : Number(inv.unidadesBase) || 0;
  const investido = baseInv + aportes.reduce((s, a) => s + Number(a.valor), 0);
  const quantidade = baseQ + aportes.reduce((s, a) => s + (Number(a.unidades) || 0), 0);
  // Falta calcular unidades (a atualização de preços trata disso).
  const porCalcular = temPreco(inv) && ((baseInv > 0 && !baseQ) || aportes.some((a) => !(Number(a.unidades) > 0)));
  return { investido: arred(investido), quantidade: Math.round(quantidade * 1e6) / 1e6, porCalcular };
}

/** Valor atual de um investimento: cotação x quantidade, juro, ou o valor que escreveste. */
export function valorAtual(inv, hoje = Date.now()) {
  const t = tipoDe(inv.tipo);
  const { quantidade } = totais(inv);
  const { investido } = totais(inv);
  const aportes = aportesDe(inv);
  if (temPreco(inv) && Number(inv.preco) > 0 && quantidade > 0) {
    // Dinheiro cujas unidades ainda não se conhecem conta pelo valor investido.
    const baseSemUnidades = Number(inv.quantidade) > 0 || Number(inv.unidadesBase) > 0 ? 0 : Number(inv.investido) || 0;
    const semUnidades = aportes.filter((a) => !(Number(a.unidades) > 0)).reduce((s, a) => s + Number(a.valor), baseSemUnidades);
    return arred(inv.preco * quantidade + semUnidades);
  }
  if (t.auto === 'taxa' && Number(inv.taxa) > 0 && inv.desde) {
    return arred(valorComTaxa(Number(inv.investido) || 0, Number(inv.taxa), inv.desde, hoje)
      + aportes.reduce((s, a) => s + valorComTaxa(Number(a.valor), Number(inv.taxa), a.d, hoje), 0));
  }
  if (Number(inv.valorManual) > 0) {
    // Reforços feitos depois da última vez que escreveste o valor somam-se a ele.
    const depois = aportes.filter((a) => !inv.valorManualEm || a.d > inv.valorManualEm).reduce((s, a) => s + Number(a.valor), 0);
    return arred(Number(inv.valorManual) + depois);
  }
  return arred(investido);
}

// ---------------------------------------------------------------------------------------------
// Plano automático (ex.: 80 € todos os dias 2, como os planos de poupança do Trade Republic)

const pad2 = (n) => String(n).padStart(2, '0');

/** Datas do plano (mensal, no dia escolhido) entre o início e hoje, inclusive. */
export function datasDoPlano(plano, hoje) {
  const dia = Math.min(28, Math.max(1, Number(plano?.dia) || 1));
  if (!(Number(plano?.valor) > 0) || !plano?.desde) return [];
  const out = [];
  let [y, m] = plano.desde.split('-').map(Number);
  for (let n = 0; n < 600; n += 1) {
    const d = `${y}-${pad2(m)}-${pad2(dia)}`;
    if (d > hoje) break;
    if (d >= plano.desde) out.push(d);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** Aplicações do plano que já deviam ter acontecido e ainda não estão registadas. */
export function aportesEmFalta(inv, hoje) {
  const plano = inv.plano;
  if (!plano?.ativo) return [];
  // Um por mês: conta o mês (mudar o dia do plano não repete meses), incluindo os que apagaste.
  const feitos = new Set((Array.isArray(inv.aportes) ? inv.aportes : []).filter((a) => a?.origem === 'plano' && a.d).map((a) => a.d.slice(0, 7)));
  return datasDoPlano(plano, hoje).filter((d) => !feitos.has(d.slice(0, 7))).map((d) => ({ d, valor: Number(plano.valor), origem: 'plano', unidades: null }));
}

/** Próxima data do plano a partir de amanhã (ou null se não houver plano ativo). */
export function proximaDoPlano(plano, hoje) {
  if (!plano?.ativo || !(Number(plano.valor) > 0)) return null;
  const dia = Math.min(28, Math.max(1, Number(plano.dia) || 1));
  let [y, m] = hoje.split('-').map(Number);
  for (let n = 0; n < 3; n += 1) {
    const d = `${y}-${pad2(m)}-${pad2(dia)}`;
    if (d > hoje && d >= (plano.desde || '')) return d;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return null;
}

/**
 * Todas as aplicações de um investimento por ordem: a inicial (se houver) e os reforços/plano.
 * [{ d, valor, unidades, origem: 'inicial' | 'plano' | 'manual', idx (posição em aportes) }]
 */
export function aplicacoes(inv) {
  const out = [];
  if (Number(inv.investido) > 0) {
    out.push({ d: inv.desde || '', valor: Number(inv.investido), unidades: Number(inv.quantidade) > 0 ? Number(inv.quantidade) : Number(inv.unidadesBase) || null, origem: 'inicial', idx: -1 });
  }
  (Array.isArray(inv.aportes) ? inv.aportes : []).forEach((a, idx) => {
    if (a && Number(a.valor) > 0) out.push({ d: a.d, valor: Number(a.valor), unidades: Number(a.unidades) > 0 ? Number(a.unidades) : null, origem: a.origem === 'plano' ? 'plano' : 'manual', idx });
  });
  return out.sort((a, b) => (a.d || '').localeCompare(b.d || ''));
}

/**
 * Evolução de um só investimento: com uma série de preços diários [{ d, p }] calcula, em cada dia,
 * quanto valiam as unidades que tinhas nesse dia e quanto tinhas investido até aí.
 * Sem série (ou sem unidades), usa o histórico guardado pela app.
 */
export function evolucaoInvestimento(inv, serie = []) {
  const apps = aplicacoes(inv);
  if (serie.length && apps.length && apps.some((a) => a.unidades)) {
    const inicio = apps[0].d || serie[0].d;
    return serie.filter((p) => p.d >= inicio).map((p) => {
      let unidades = 0;
      let investido = 0;
      let semUnidades = 0;
      for (const a of apps) {
        if ((a.d || '') > p.d) continue;
        investido += a.valor;
        if (a.unidades) unidades += a.unidades; else semUnidades += a.valor;
      }
      return { d: p.d, valor: arred(unidades * p.p + semUnidades), investido: arred(investido) };
    });
  }
  return (inv.historico || []).map((p) => ({ d: p.d, valor: p.v, investido: Number.isFinite(p.i) ? p.i : totais(inv).investido }));
}

export function ganho(inv, hoje) {
  const { investido } = totais(inv);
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
      investido += Number.isFinite(p.i) ? p.i : totais(inv).investido;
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
