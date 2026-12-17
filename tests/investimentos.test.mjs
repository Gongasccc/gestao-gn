import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valorAtual, ganho, resumoCarteira, comPonto, evolucaoCarteira, variacaoPeriodo, valorComTaxa, idCripto, pareceIsin } from '../js/modules/investimentos/calculos.js';

test('valor atual: cotação x quantidade, juros ou manual', () => {
  assert.equal(valorAtual({ tipo: 'etf', simbolo: 'VWCE.DE', preco: 120.5, quantidade: 10, investido: 1000 }), 1205);
  assert.equal(valorAtual({ tipo: 'etf', quantidade: 10, investido: 1000 }), 1000); // ainda sem preço
  assert.equal(valorAtual({ tipo: 'fundo', valorManual: 2300, investido: 2000 }), 2300);
  const umAno = new Date('2026-01-01T12:00').getTime() + 365 * 86400000;
  assert.equal(valorAtual({ tipo: 'deposito', investido: 1000, taxa: 3, desde: '2026-01-01' }, umAno), 1030);
  assert.equal(valorComTaxa(1000, 0, '2026-01-01'), 1000);
});

test('ganho e resumo da carteira', () => {
  const lista = [
    { tipo: 'etf', simbolo: 'VWCE.DE', preco: 110, quantidade: 10, investido: 1000, variacaoDia: 10 },
    { tipo: 'cripto', simbolo: 'BTC', preco: 50, quantidade: 2, investido: 200 },
  ];
  assert.deepEqual(ganho(lista[0]), { investido: 1000, valor: 1100, ganho: 100, pct: 0.1 });
  const r = resumoCarteira(lista);
  assert.equal(r.valor, 1200);
  assert.equal(r.investido, 1200);
  assert.equal(r.ganho, 0);
  assert.equal(r.hoje, 100); // 1100 / 1,10 = 1000 ontem
  assert.equal(r.porTipo[0].tipo, 'etf');
});

test('histórico: um ponto por dia e evolução da carteira', () => {
  let h = comPonto([], '2026-12-01', 100, 100);
  h = comPonto(h, '2026-12-02', 105, 100);
  h = comPonto(h, '2026-12-02', 106, 100); // substitui o do mesmo dia
  assert.deepEqual(h, [{ d: '2026-12-01', v: 100, i: 100 }, { d: '2026-12-02', v: 106, i: 100 }]);
  const evol = evolucaoCarteira([
    { investido: 100, historico: h },
    { investido: 50, historico: [{ d: '2026-12-02', v: 40, i: 50 }] },
  ]);
  assert.deepEqual(evol, [
    { d: '2026-12-01', valor: 100, investido: 100 },
    { d: '2026-12-02', valor: 146, investido: 150 },
  ]);
  // Os 50 € novos não contam como valorização: 146 - 100 - 50 = -4.
  const v = variacaoPeriodo(evol, 1, new Date('2026-12-02T12:00'));
  assert.equal(v.valor, -4);
});

test('símbolos de cripto e ISIN', () => {
  assert.equal(idCripto('BTC'), 'bitcoin');
  assert.equal(idCripto('solana'), 'solana');
  assert.equal(pareceIsin('IE00BK5BQT80'), true);
  assert.equal(pareceIsin('VWCE.DE'), false);
});

test('reforços e plano: totais, unidades e valor', async () => {
  const { totais, aportesEmFalta, datasDoPlano, aplicacoes, proximaDoPlano } = await import('../js/modules/investimentos/calculos.js');
  // Plano de 80 € ao dia 2 desde outubro, sem compra inicial (como no Trade Republic).
  const inv = { tipo: 'etf', simbolo: 'IE00B5BMR087', investido: 0, plano: { ativo: true, valor: 80, dia: 2, desde: '2026-10-02' }, aportes: [] };
  assert.deepEqual(datasDoPlano(inv.plano, '2026-12-16'), ['2026-10-02', '2026-11-02', '2026-12-02']);
  const novos = aportesEmFalta(inv, '2026-12-16');
  assert.equal(novos.length, 3);
  inv.aportes = novos;
  assert.equal(aportesEmFalta(inv, '2026-12-16').length, 0);
  // Mudar o dia do plano não repete meses.
  assert.equal(aportesEmFalta({ ...inv, plano: { ...inv.plano, dia: 5 } }, '2026-12-16').length, 0);
  assert.deepEqual(totais(inv), { investido: 240, quantidade: 0, porCalcular: true });
  // Sem unidades ainda: vale o que se investiu.
  assert.equal(valorAtual({ ...inv, preco: 700 }), 240);
  // Unidades calculadas com o preço de cada dia: 80/640 + 80/700 + 80/720.
  inv.aportes = inv.aportes.map((a, k) => ({ ...a, unidades: 80 / [640, 700, 720][k] }));
  const t = totais(inv);
  assert.equal(t.porCalcular, false);
  assert.ok(Math.abs(t.quantidade - (0.125 + 0.114286 + 0.111111)) < 1e-5);
  assert.equal(valorAtual({ ...inv, preco: 700 }), Math.round(700 * t.quantidade * 100) / 100);
  assert.equal(ganho({ ...inv, preco: 700 }).investido, 240);
  // Apagada uma do plano: fica marcada e não volta.
  inv.aportes[0] = { ...inv.aportes[0], valor: 0, cancelado: true };
  assert.equal(aportesEmFalta(inv, '2026-12-16').length, 0);
  assert.equal(totais(inv).investido, 160);
  assert.equal(aplicacoes(inv).length, 2);
  assert.equal(proximaDoPlano(inv.plano, '2026-12-16'), '2027-01-02');
  assert.equal(proximaDoPlano({ ...inv.plano, ativo: false }, '2026-12-16'), null);
});

test('compra inicial sem unidades + reforço manual', async () => {
  const { totais } = await import('../js/modules/investimentos/calculos.js');
  const inv = { tipo: 'etf', simbolo: 'VWCE.DE', investido: 1000, desde: '2026-01-10', preco: 120, aportes: [{ d: '2026-06-01', valor: 200, unidades: 2, origem: 'manual' }] };
  // A inicial ainda sem unidades conta pelo valor; o reforço pelo preço.
  assert.equal(valorAtual(inv), 1000 + 240);
  assert.equal(totais(inv).porCalcular, true);
  assert.equal(valorAtual({ ...inv, unidadesBase: 10 }), 1440);
  // Escrever a quantidade à mão ganha às calculadas.
  assert.equal(totais({ ...inv, quantidade: 9, unidadesBase: 10 }).quantidade, 11);
  // Sem ticker não há preço automático: não fica "por calcular".
  assert.equal(totais({ tipo: 'fundo', investido: 500 }).porCalcular, false);
});

test('evolução de um só investimento a partir dos preços', async () => {
  const { evolucaoInvestimento } = await import('../js/modules/investimentos/calculos.js');
  const inv = { tipo: 'etf', simbolo: 'X', investido: 100, desde: '2026-12-01', unidadesBase: 1, aportes: [{ d: '2026-12-03', valor: 50, unidades: 0.5, origem: 'manual' }] };
  const serie = [{ d: '2026-11-30', p: 90 }, { d: '2026-12-01', p: 100 }, { d: '2026-12-02', p: 110 }, { d: '2026-12-03', p: 100 }];
  assert.deepEqual(evolucaoInvestimento(inv, serie), [
    { d: '2026-12-01', valor: 100, investido: 100 },
    { d: '2026-12-02', valor: 110, investido: 100 },
    { d: '2026-12-03', valor: 150, investido: 150 },
  ]);
});

test('preços: bolsas candidatas, cotação mais recente, fecho de ontem e preço num dia', async () => {
  const { candidatosDoIsin, maisRecente, lerGrafico, precoNaData, nomeBolsa } = await import('../js/modules/investimentos/precos.js');
  const c = candidatosDoIsin([{ symbol: 'CSSPX.MI' }, { symbol: 'SXR8.DE' }, { symbol: 'CSPX.L' }]);
  assert.deepEqual(c.slice(0, 3), ['SXR8.SG', 'SXR8.F', 'SXR8.DE']);
  assert.ok(c.includes('CSSPX.MI'));
  assert.equal(nomeBolsa('SXR8.SG'), 'Estugarda');
  const m = maisRecente([{ simbolo: 'CSSPX.MI', preco: 700, hora: 100 }, { simbolo: 'SXR8.SG', preco: 707, hora: 200 }, null]);
  assert.equal(m.simbolo, 'SXR8.SG');
  // Hoje = 16 dez; o fecho de ontem (15 dez) é 700, não o de há 5 dias.
  const dia = (d) => new Date(`${d}T16:00:00Z`).getTime() / 1000;
  const r = lerGrafico({
    meta: { regularMarketPrice: 707, regularMarketTime: dia('2026-12-16') + 3600, currency: 'EUR', chartPreviousClose: 650 },
    timestamp: [dia('2026-12-10'), dia('2026-12-11'), dia('2026-12-14'), dia('2026-12-15'), dia('2026-12-16')],
    indicators: { quote: [{ close: [650, 660, 690, 700, 707] }] },
  });
  assert.ok(Math.abs(r.variacaoDia - 1) < 1e-9);
  const serie = [{ d: '2026-10-01', p: 600 }, { d: '2026-10-05', p: 610 }];
  assert.equal(precoNaData(serie, '2026-10-01'), 600);
  assert.equal(precoNaData(serie, '2026-10-03'), 610); // fim de semana: compra no dia útil seguinte
  assert.equal(precoNaData(serie, '2026-12-01'), 610); // sem dados depois: o último
});

test('plano B justETF', async () => {
  const { lerJustEtf } = await import('../js/modules/investimentos/precos.js');
  const c = lerJustEtf({ latestQuote: { raw: 707.5 }, previousQuote: { raw: 700 }, latestQuoteDate: '2026-12-16' });
  assert.equal(c.preco, 707.5);
  assert.ok(Math.abs(c.variacaoDia - 1.0714) < 1e-3);
  assert.equal(lerJustEtf({}), null);
});

test('atualização (igual na app e no servidor): preço, plano e unidades', async () => {
  const { atualizarInvestimentos } = await import('../js/modules/investimentos/atualizar.js');
  const antes = globalThis.fetch;
  const ok = (o) => ({ ok: true, text: async () => JSON.stringify(o) });
  globalThis.fetch = async (url) => {
    if (url.includes('/search')) return ok({ quotes: [{ symbol: 'SXR8.DE' }] });
    if (url.includes('period1')) {
      const ts = []; const close = [];
      for (let t = new Date('2026-09-28T12:00Z'); t <= new Date('2026-12-16T12:00Z'); t.setUTCDate(t.getUTCDate() + 1)) { ts.push(Math.floor(t.getTime() / 1000)); close.push(700); }
      return ok({ chart: { result: [{ meta: { currency: 'EUR' }, timestamp: ts, indicators: { quote: [{ close }] } }] } });
    }
    if (!url.includes('SXR8.SG')) return { ok: false, status: 404, text: async () => '' };
    return ok({ chart: { result: [{ meta: { currency: 'EUR', regularMarketPrice: 770, regularMarketTime: Math.floor(Date.now() / 1000) }, timestamp: [], indicators: { quote: [{ close: [] }] } }] } });
  };
  try {
    const r = await atualizarInvestimentos([{ id: 'a', nome: 'S&P', tipo: 'etf', simbolo: 'IE00B5BMR087', investido: 0, plano: { ativo: true, valor: 70, dia: 2, desde: '2026-10-02' }, aportes: [] }], { hoje: '2026-12-16', origem: 'servidor' });
    const c = r.atualizacoes[0].campos;
    assert.equal(c.preco, 770);
    assert.equal(c.precoPor, 'servidor');
    assert.deepEqual(c.aportes.map((a) => a.unidades), [0.1, 0.1, 0.1]);
    assert.deepEqual(c.historico, [{ d: '2026-12-16', v: 231, i: 210 }]);
  } finally {
    globalThis.fetch = antes;
  }
});

test('fontes por ISIN: Tradegate e LS Exchange', async () => {
  const { numeroDe, lerTradegate, lerLs } = await import('../js/modules/investimentos/precos.js');
  assert.equal(numeroDe('1.234,56'), 1234.56);
  assert.equal(numeroDe('+0,80'), 0.8);
  assert.equal(numeroDe(707.54), 707.54);
  const t = lerTradegate({ bid: '704,40', last: 707.54, close: 692.42, delta: 2.18 });
  assert.equal(t.preco, 707.54);
  assert.ok(Math.abs(t.variacaoDia - 2.1836) < 1e-3);
  const l = lerLs({
    info: { plotlines: [{ id: 'previousDay', value: 692.52 }] },
    series: { history: { timeline: 'history', data: [[Date.UTC(2026, 11, 15), 692.52], [Date.UTC(2026, 11, 16), 707.03], [Date.UTC(2026, 11, 16, 21, 59), 707.11]] } },
  });
  assert.equal(l.preco, 707.11);
  assert.ok(Math.abs(l.variacaoDia - 2.1068) < 1e-3);
  assert.deepEqual(l.serie, [{ d: '2026-12-15', p: 692.52 }, { d: '2026-12-16', p: 707.11 }]);
});
