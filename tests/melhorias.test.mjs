import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertaPara, nivelAviso, proximaOcorrencia } from '../js/core/alertas.js';
import { avisosOrcamento } from '../js/core/orcamento.js';
import { validarBackup, paraCsv, criarZip, FORMATO } from '../js/core/backup-formato.js';
import { datasEntre, proximos, gerarIcs } from '../js/modules/calendario/logica.js';
import {
  juntarFatura, consumoReceita, estadoDespensa, converter, parecenca, aCaducar,
} from '../js/modules/despensa/logica.js';
import { parseIngredients } from '../js/modules/recipes/parse.js';

const hoje = new Date(2026, 11, 16, 10);

test('avisos 30/7/1: nível certo e id estável', () => {
  assert.equal(nivelAviso(40, [30, 7, 1]), null);
  assert.equal(nivelAviso(30, [30, 7, 1]), 30);
  assert.equal(nivelAviso(5, [30, 7, 1]), 7);
  assert.equal(nivelAviso(0, [30, 7, 1]), 1);
  assert.equal(nivelAviso(-1, [30, 7, 1]), null);
  const a = alertaPara('docs_casa', 'x1', { nome: 'Seguro casa', tipo: 'seguro', vence: '2026-12-23' }, hoje);
  assert.equal(a.dias, 7);
  assert.equal(a.id, 'alerta_docs_casa_x1_2026-12-23_7');
  assert.match(a.texto, /Seguro «Seguro casa» vence daqui a 7 dias/);
  assert.equal(alertaPara('docs_casa', 'x1', { nome: 'IMI', vence: '2027-03-01' }, hoje), null);
});

test('calendário: aniversários repetem todos os anos e eventos avisam na véspera', () => {
  assert.equal(proximaOcorrencia('1990-12-20', 'anual', hoje), '2026-12-20');
  assert.equal(proximaOcorrencia('1990-01-05', 'anual', hoje), '2027-01-05');
  assert.equal(proximaOcorrencia('2026-01-31', 'mensal', hoje), '2026-12-31');
  const ani = alertaPara('agenda', 'a', { titulo: 'Avó', tipo: 'aniversario', data: '1950-12-17' }, hoje);
  assert.match(ani.texto, /Amanhã é o aniversário de Avó/);
  assert.equal(alertaPara('agenda', 'b', { titulo: 'Dentista', data: '2026-12-16', lembrar: false }, hoje), null);
  assert.deepEqual(datasEntre({ data: '2026-12-01', repete: 'semanal' }, '2026-12-01', '2026-12-31'), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  const p = proximos([{ id: '1', titulo: 'A', data: '2026-12-20' }, { id: '2', titulo: 'B', data: '2026-12-17', hora: '09:00' }], 30, hoje);
  assert.deepEqual(p.map((e) => [e.titulo, e.dias]), [['B', 1], ['A', 4]]);
});

test('.ics válido com dia inteiro, hora e repetição', () => {
  const ics = gerarIcs([
    { id: 'e1', titulo: 'Jantar, avós', data: '2026-12-24', hora: '20:00' },
    { id: 'e2', titulo: 'Ana', tipo: 'aniversario', data: '1995-03-02' },
  ], new Date(Date.UTC(2026, 11, 16)));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART;TZID=Europe\/Lisbon:20261224T200000/);
  assert.match(ics, /SUMMARY:Jantar\\, avós/);
  assert.match(ics, /DTSTART;VALUE=DATE:19950302\r\nDTEND;VALUE=DATE:19950303/);
  assert.match(ics, /RRULE:FREQ=YEARLY/);
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
});

test('orçamento: avisa aos 80% e 100% uma só vez', () => {
  const desp = [
    { valor: 85, categoria: 'casa', data: '2026-12-02' },
    { valor: 30, categoria: 'lazer', data: '2026-12-03' },
    { valor: 500, categoria: 'casa', data: '2026-11-03' },
    { valor: 40, tipo: 'acerto', data: '2026-12-04' },
  ];
  const a = avisosOrcamento(desp, { casa: 100, lazer: 20, total: 500 }, '2026-12', {}, { casa: 'Casa', lazer: 'Lazer' });
  assert.deepEqual(a.map((x) => [x.chave, x.nivel]), [['2026-12_casa_80', 80], ['2026-12_lazer_100', 100]]);
  assert.match(a[0].texto, /Já gastaram 85% do orçamento de Casa/);
  assert.match(a[1].texto, /ultrapassado/);
  assert.deepEqual(avisosOrcamento(desp, { casa: 100 }, '2026-12', { '2026-12_casa_80': 1 }), []);
});

test('backup: valida, CSV e ZIP', () => {
  assert.equal(validarBackup({ formato: 'outro' }).ok, false);
  assert.equal(validarBackup({ formato: FORMATO, versao: 1, colecoes: { '../x': { a: {} } } }).ok, false);
  assert.equal(validarBackup({ formato: FORMATO, versao: 1, colecoes: { 'espaco/despesas': { a: [] } } }).ok, false);
  const v = validarBackup({ formato: FORMATO, versao: 1, colecoes: { 'espaco/despesas': { a: { valor: 1 } }, 'espaco/livros_receitas/l1/itens': { i: { t: 1 } } } });
  assert.equal(v.ok, true);
  assert.equal(v.total, 2);
  const csv = paraCsv({ a: { nome: 'Pão; e leite', valor: 2 }, b: { foto: 'data:image/png;base64,AAA', valor: 3 } });
  assert.equal(csv, '﻿id;foto;nome;valor\r\na;;"Pão; e leite";2\r\nb;[ficheiro];;3\r\n');
  const zip = criarZip([{ nome: 'a.csv', texto: 'ola' }], { comoBytes: true });
  assert.deepEqual([...zip.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual([...zip.slice(-22, -18)], [0x50, 0x4b, 0x05, 0x06]);
});

test('despensa: fatura entra com unidades e receita sai', () => {
  const desp = [
    { id: 'l', nome: 'Leite Mimosa', quantidade: 1, unidade: 'un', minimo: 2 },
    { id: 'f', nome: 'Farinha', quantidade: 1, unidade: 'kg' },
    { id: 'o', nome: 'Ovos', quantidade: 12, unidade: 'un' },
    { id: 'm', nome: 'Manteiga', quantidade: 250, unidade: 'g' },
  ];
  const { atualizar, novos } = juntarFatura(desp, [
    { produto: 'leite mimosa', quantidade: 6 }, { produto: 'Arroz Agulha', quantidade: 1 }, { produto: 'Arroz Agulha' },
    { produto: 'Farinha', quantidade: 1, unidade: 'kg' }, { produto: 'Bananas', quantidade: 1.234, unidade: 'kg' },
  ]);
  assert.deepEqual(atualizar, [{ id: 'l', quantidade: 7 }, { id: 'f', quantidade: 2 }]);
  assert.deepEqual(novos, [{ nome: 'Arroz Agulha', quantidade: 2, unidade: 'un' }, { nome: 'Bananas', quantidade: 1.234, unidade: 'kg' }]);

  const ings = parseIngredients('200 g de farinha\n3 ovos\n50 g de manteiga sem sal\n2 colheres de sopa de açúcar\nsal q.b.');
  const uso = consumoReceita(desp, ings, 2);
  const porId = Object.fromEntries(uso.map((u) => [u.id, u]));
  assert.equal(porId.f.tirar, 0.4);
  assert.equal(porId.o.tirar, 6);
  assert.equal(porId.m.tirar, 100);
  assert.ok(porId.f.marcado && porId.o.marcado && porId.m.marcado);
  assert.equal(porId.l, undefined);
  assert.equal(converter(500, 'g', 'kg'), 0.5);
  assert.equal(converter(1, 'colher de sopa', 'g'), null);
  assert.ok(parecenca('Leite Mimosa Meio Gordo', 'leite') > 0);
  assert.equal(parecenca('Leite', 'Leite de coco'), 0.6666666666666666);
  assert.equal(estadoDespensa({ quantidade: 2, minimo: 2 }), 'pouco');
  assert.deepEqual(aCaducar([{ nome: 'Iogurte', quantidade: 1, validade: '2026-12-18' }, { nome: 'Queijo', quantidade: 0, validade: '2026-12-16' }], 3, hoje).map((p) => [p.nome, p.dias]), [['Iogurte', 2]]);
});

test('despensa: fatura não mistura produtos diferentes', () => {
  const { atualizar, novos } = juntarFatura([{ id: 'l', nome: 'Leite', quantidade: 1 }], [{ produto: 'Leite de coco', quantidade: 1 }, { produto: 'leite 1L', quantidade: 2 }]);
  assert.deepEqual(atualizar, [{ id: 'l', quantidade: 3 }]);
  assert.deepEqual(novos.map((n) => n.nome), ['Leite de coco']);
});
