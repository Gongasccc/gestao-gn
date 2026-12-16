import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valorAtual, ganho, resumoCarteira, comPonto, evolucaoCarteira, variacaoPeriodo, valorComTaxa, idCripto, pareceIsin } from '../js/modules/investimentos/calculos.js';

test('valor atual: cotação x quantidade, juros ou manual', () => {
  assert.equal(valorAtual({ tipo: 'etf', preco: 120.5, quantidade: 10, investido: 1000 }), 1205);
  assert.equal(valorAtual({ tipo: 'etf', quantidade: 10, investido: 1000 }), 1000); // ainda sem preço
  assert.equal(valorAtual({ tipo: 'fundo', valorManual: 2300, investido: 2000 }), 2300);
  const umAno = new Date('2026-01-01T12:00').getTime() + 365 * 86400000;
  assert.equal(valorAtual({ tipo: 'deposito', investido: 1000, taxa: 3, desde: '2026-01-01' }, umAno), 1030);
  assert.equal(valorComTaxa(1000, 0, '2026-01-01'), 1000);
});

test('ganho e resumo da carteira', () => {
  const lista = [
    { tipo: 'etf', preco: 110, quantidade: 10, investido: 1000, variacaoDia: 10 },
    { tipo: 'cripto', preco: 50, quantidade: 2, investido: 200 },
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
