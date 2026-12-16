import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classificar, separar, juntar, CATEGORIAS, REGRAS, VALORES_CATEGORIA } from '../js/modules/financas/categorias.js';
import { analisar, tetoBonito, valorNaVista } from '../js/modules/financas/analise.js';
import { propagarAlteracao } from '../js/modules/financas/propagar.js';
import { categorizar, lerRespostaIa, regraAprendida } from '../js/modules/extrato/ler.js';

test('categorias e subcategorias por palavras-chave', () => {
  const casos = {
    'COMPRA 1234 CONTINENTE BRAGA': 'supermercado/super',
    'DD EDP COMERCIAL': 'contas/luz',
    'GALP ENERGIA SA': 'contas/luz',
    'COMPRA GALP AV LIBERDADE': 'transportes/combustivel',
    'NETFLIX.COM': 'subscricoes/video',
    'SPOTIFY P1234': 'subscricoes/musica',
    'AMAZON PRIME': 'subscricoes/video',
    'AMAZON MKTPLACE': 'compras/online',
    'UBER *EATS': 'restaurante/entregas',
    'UBER *TRIP': 'transportes/tvde',
    'VIA VERDE PORTUGAL': 'transportes/portagens',
    'FARMACIA CENTRAL': 'saude/farmacia',
    'CLINICA VETERINARIA DO PARQUE': 'animais/veterinario',
    'BARBEARIA DO ZE': 'pessoal/cabeleireiro',
    'VODAFONE PORTUGAL': 'contas/telecom',
    'NOS LUSOMUNDO CINEMAS': 'lazer/espetaculos',
    'RYANAIR': 'viagens/voos',
    'LEV ATM 1234': 'outros/levantamentos',
    'XPTO QUALQUER': 'outros',
  };
  for (const [texto, esperado] of Object.entries(casos)) {
    const r = classificar(texto);
    assert.equal(juntar(r.categoria, r.subcategoria), esperado, texto);
  }
});

test('todas as regras apontam para subcategorias que existem', () => {
  for (const [c, s] of REGRAS) assert.ok(CATEGORIAS.find((x) => x.value === c)?.subs.some((x) => x.value === s), `${c}/${s}`);
  assert.equal(VALORES_CATEGORIA.at(-1), 'outros');
});

test('separar/juntar validam valores', () => {
  assert.deepEqual(separar('contas/luz'), { categoria: 'contas', subcategoria: 'luz' });
  assert.deepEqual(separar('contas/xpto'), { categoria: 'contas', subcategoria: '' });
  assert.deepEqual(separar('inventada'), { categoria: 'outros', subcategoria: '' });
  assert.equal(juntar('casa', ''), 'casa');
});

test('regras aprendidas com subcategoria vencem as palavras-chave', () => {
  const [m] = categorizar([{ data: '2026-10-10', descricao: 'COMPRA 4321 GALP BRAGA', valor: 60, tipo: 'debito' }], { 'galp braga': 'casa/obras' });
  assert.equal(m.categoria, 'casa');
  assert.equal(m.subcategoria, 'obras');
});

test('a resposta da IA aceita subcategorias e ignora as inválidas', () => {
  const itens = [{ chave: 'a' }, { chave: 'b' }, { chave: 'c' }];
  const r = lerRespostaIa({ itens: { 0: { categoria: 'contas', subcategoria: 'agua' }, 1: { categoria: 'lazer/xpto' }, 2: { categoria: 'nada' } } }, itens);
  assert.deepEqual(r.categorias, { a: 'contas/agua', b: 'lazer' });
});

const membros = ['eu', 'ana'];
const D = [
  { id: '1', data: '2026-12-02', valor: 100, categoria: 'supermercado', subcategoria: 'super', descricao: 'Continente', pagoPor: 'eu', divisao: 'metade' },
  { id: '2', data: '2026-12-05', valor: 40, categoria: 'restaurante', subcategoria: 'cafe', descricao: 'Café', pagoPor: 'ana', divisao: 'metade' },
  { id: '3', data: '2026-12-06', valor: 60, categoria: 'supermercado', subcategoria: 'super', descricao: 'Continente', pagoPor: 'eu', divisao: 'pagador' },
  { id: '4', data: '2026-11-10', valor: 80, categoria: 'supermercado', descricao: 'Lidl', pagoPor: 'eu' },
  { id: '5', data: '2026-12-07', valor: 30, tipo: 'acerto', pagoPor: 'ana', para: 'eu', descricao: 'Acerto' },
];

test('análise do mês: totais, categorias, evolução, lojas e previsão', () => {
  const a = analisar(D, '2026-12', { hoje: '2026-12-10' });
  assert.equal(a.total, 200);
  assert.equal(a.n, 3);
  assert.equal(a.anterior, 80);
  assert.equal(a.variacao, 1.5);
  assert.equal(a.porCategoria[0].categoria, 'supermercado');
  assert.equal(a.porCategoria[0].total, 160);
  assert.equal(a.porCategoria[0].media, 80);
  assert.deepEqual(a.evolucao.map((p) => p.ym), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(a.topLojas[0].nome, 'Continente');
  assert.equal(a.topLojas[0].n, 2);
  assert.equal(a.mediaDiaria, 20);
  assert.equal(a.previsao, 620);
  assert.equal(a.maiores[0].id, '1');
});

test('"só a minha parte" conta a minha quota de cada despesa', () => {
  assert.equal(valorNaVista(D[1], { modo: 'eu', uid: 'eu', members: membros }), 20);
  const a = analisar(D, '2026-12', { modo: 'eu', uid: 'eu', members: membros, hoje: '2026-12-31' });
  assert.equal(a.total, 50 + 20 + 60);
});

test('tetoBonito', () => {
  assert.equal(tetoBonito(1234), 1500);
  assert.equal(tetoBonito(80), 80);
  assert.equal(tetoBonito(0), 100);
});

test('mudar a categoria de uma despesa muda as da mesma loja', () => {
  const despesas = [
    { id: 'a', descricao: 'Continente', chave: 'continente', categoria: 'supermercado', subcategoria: 'super' },
    { id: 'b', descricao: 'Continente', chave: 'continente', categoria: 'supermercado', subcategoria: 'super' },
    { id: 'c', descricao: 'Continente Online', descricaoBanco: 'CONTINENTE', categoria: 'supermercado', subcategoria: 'super' },
    { id: 'd', descricao: 'Lidl', categoria: 'supermercado', subcategoria: 'super' },
  ];
  const r = propagarAlteracao(despesas, despesas[0], { descricao: 'Continente', categoria: 'casa', subcategoria: 'limpeza' });
  assert.equal(r.regra, 'casa/limpeza');
  assert.deepEqual(r.atualizacoes.map((u) => u.id), ['b', 'c']);
  assert.equal(r.atualizacoes[1].campos.chave, 'continente');
  assert.equal(r.atualizacoes[1].campos.descricao, undefined);
});

test('mudar o nome renomeia as que tinham o mesmo nome antigo', () => {
  const despesas = [
    { id: 'a', descricao: 'Pd Braga', chave: 'pd braga', categoria: 'supermercado' },
    { id: 'b', descricao: 'Pd Braga', chave: 'pd braga', categoria: 'supermercado' },
    { id: 'c', descricao: 'Compras do mês', chave: 'pd braga', categoria: 'supermercado' },
  ];
  const r = propagarAlteracao(despesas, despesas[0], { descricao: 'Pingo Doce', categoria: 'supermercado', subcategoria: '' });
  assert.equal(r.nome, 'Pingo Doce');
  assert.equal(r.regra, null);
  assert.deepEqual(r.atualizacoes, [{ id: 'b', campos: { descricao: 'Pingo Doce' } }]);
});

test('sem mudanças não propaga nada', () => {
  const e = { id: 'a', descricao: 'Lidl', categoria: 'supermercado', subcategoria: 'super' };
  assert.deepEqual(propagarAlteracao([e], e, { descricao: 'Lidl', categoria: 'supermercado', subcategoria: 'super' }).atualizacoes, []);
});

test('regra aprendida vale para outras lojas da mesma marca, se não houver dúvidas', () => {
  assert.equal(regraAprendida('continente porto', { 'continente braga': 'supermercado/super' }), 'supermercado/super');
  assert.equal(regraAprendida('continente porto', { 'continente braga': 'supermercado/super', 'continente bom': 'casa/mobilia' }), '');
  assert.equal(regraAprendida('pd porto', { 'pd braga': 'supermercado/super' }), ''); // palavra curta demais
});
