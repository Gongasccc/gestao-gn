// Despensa inteligente: o que há em casa, quanto, o mínimo e a validade.
//  - Entra sozinha: ao guardar uma fatura do supermercado, os produtos somam-se aqui (dá para desligar).
//  - Sai ao cozinhar: ao concluir uma receita, propõe tirar os ingredientes usados (confirmas antes).
//  - Abaixo do mínimo vai para a Lista de compras; validades a acabar aparecem no Início e como aviso.
// Dados em sharedCol('despensa') e config/despensa; a lista de compras é sharedCol('semanais').
import { html, byId, render, emptyState } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { createScope, session, on } from '../../core/state.js';
import { toast, withLoading, modalTemplate, openModal, closeModal } from '../../core/ui.js';
import { countdownLabel } from '../../core/dates.js';
import { createRecordList } from '../../components/record-list.js';
import { actionSheet } from '../../components/action-sheet.js';
import { addDoc, updateDoc, setDoc, onSnapshot } from '../../services/firebase.js';
import { sharedCol, sharedDoc, snapToList } from '../../services/paths.js';
import { registarAtividade } from '../../services/atividade.js';
import { verificarAvisos } from '../../services/avisos.js';
import { listaFaturas } from '../faturas/index.js';
import { parseIngredients } from '../recipes/parse.js';
import {
  UNIDADES, estadoDespensa, juntarFatura, chaveProduto, consumoReceita, aCaducar,
} from './logica.js';

export const PAG_DESPENSA = 'menu-despensa';
const COL = 'despensa';
const LISTA = 'semanais';
const scope = createScope();

const LOCAIS = [
  { value: 'despensa', label: 'Despensa' },
  { value: 'frigorifico', label: 'Frigorífico' },
  { value: 'congelador', label: 'Congelador' },
  { value: 'limpeza', label: 'Limpeza' },
  { value: 'higiene', label: 'Higiene' },
  { value: 'outro', label: 'Outro' },
];
const nomeLocal = (v) => LOCAIS.find((l) => l.value === v)?.label || 'Despensa';
const fmtQ = (q, u) => `${String(Math.round((Number(q) || 0) * 100) / 100).replace('.', ',')}${u && u !== 'un' ? ` ${u}` : ''}`;
const passo = (u) => ({ g: 100, ml: 100, kg: 0.5, L: 0.5 }[u] || 1);

let listaCompras = [];
let cfg = { autoLista: true, autoFatura: true, autoReceita: true };
let proposta = [];

const produtos = createRecordList({
  key: COL,
  col: () => sharedCol(COL),
  docRef: (id) => sharedDoc(COL, id),
  addTitle: 'Novo produto',
  editTitle: 'Editar produto',
  addedToast: 'Produto guardado',
  fields: [
    { name: 'nome', label: 'Produto', placeholder: 'Ex.: Azeite', required: true },
    { name: 'quantidade', label: 'Quantidade', type: 'number', default: 1 },
    { name: 'unidade', label: 'Unidade', type: 'select', options: UNIDADES },
    { name: 'minimo', label: 'Mínimo (abaixo disto vai para a lista)', type: 'number', default: 1 },
    { name: 'validade', label: 'Validade', type: 'date', hint: 'Avisamos 3 dias antes e no próprio dia.' },
    { name: 'local', label: 'Onde está', type: 'select', options: LOCAIS },
  ],
  item: () => '',
  onChange: (itens) => { desenhar(); verificarAvisos(COL, itens); },
});

const naLista = (nome) => listaCompras.some((i) => !i.feita && chaveProduto(i.texto) === chaveProduto(nome));

async function porNaLista(item, { avisar = true } = {}) {
  if (naLista(item.nome)) { if (avisar) toast(`${item.nome} já está na lista`); return false; }
  await addDoc(sharedCol(LISTA), { texto: item.nome, feita: false, timestamp: Date.now(), createdBy: session.uid, origem: 'despensa' });
  if (avisar) toast(`${item.nome} foi para a lista de compras`);
  return true;
}

function itemTpl(p) {
  const est = estadoDespensa(p);
  const val = p.validade && (Number(p.quantidade) || 0) > 0 ? aCaducar([p], 3)[0] : null;
  const info = est === 'acabou' ? 'Acabou' : est === 'pouco' ? 'A acabar' : nomeLocal(p.local);
  return html`
    <div class="record glass-soft desp-item desp-item--${est} ${val ? 'desp-item--validade' : ''}" data-id="${p.id}">
      <span class="desp-item__nome pressable" data-action="rl:edit" data-list="${COL}" data-id="${p.id}">
        <strong>${p.nome}</strong>
        <small>${info}${val ? ` · ${val.dias < 0 ? 'fora de validade' : `validade: ${countdownLabel(val.dias).toLowerCase()}`}` : ''}${naLista(p.nome) ? ' · na lista' : ''}</small>
      </span>
      ${est !== 'ok' && !naLista(p.nome) ? html`<button class="icon-btn icon-btn--subtle" data-action="desp:lista" data-id="${p.id}" aria-label="Pôr na lista">${icon('cart', 16)}</button>` : ''}
      <span class="desp-step">
        <button data-action="desp:menos" data-id="${p.id}" aria-label="Menos">−</button>
        <span id="desp-q-${p.id}">${fmtQ(p.quantidade, p.unidade)}</span>
        <button data-action="desp:mais" data-id="${p.id}" aria-label="Mais">+</button>
      </span>
    </div>`;
}

function desenhar() {
  if (!byId('desp-lista')) return;
  const itens = produtos.items();
  const ordem = { acabou: 0, pouco: 1, ok: 2 };
  const faltam = itens.filter((p) => estadoDespensa(p) !== 'ok').sort((a, b) => ordem[estadoDespensa(a)] - ordem[estadoDespensa(b)] || a.nome.localeCompare(b.nome, 'pt'));
  const caducar = aCaducar(itens, 3).filter((p) => estadoDespensa(p) === 'ok');
  const ids = new Set([...faltam, ...caducar].map((p) => p.id));
  const porLocal = new Map();
  itens.filter((p) => !ids.has(p.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).forEach((p) => {
    const k = nomeLocal(p.local);
    if (!porLocal.has(k)) porLocal.set(k, []);
    porLocal.get(k).push(p);
  });
  render('desp-lista', !itens.length
    ? emptyState('A despensa está vazia. Guarda uma fatura do supermercado e os produtos entram aqui sozinhos, ou junta-os à mão.', icon('bag', 28))
    : html`
      ${caducar.length ? html`<h4 class="section-title">Validade a acabar (${caducar.length})</h4>${caducar.map(itemTpl)}` : ''}
      ${faltam.length ? html`<h4 class="section-title">A acabar (${faltam.length})</h4>${faltam.map(itemTpl)}` : ''}
      ${[...porLocal].map(([local, arr]) => html`<h4 class="section-title">${local}</h4>${arr.map(itemTpl)}`)}`);
  const btn = byId('desp-faltam');
  if (btn) btn.hidden = !faltam.some((p) => !naLista(p.nome));
}

/** Depois de baixar a quantidade: se passou para baixo do mínimo, vai para a lista. */
async function verificarMinimo(p, antes) {
  if (antes !== 'ok' || estadoDespensa(p) === 'ok' || !cfg.autoLista) return;
  if (await porNaLista(p, { avisar: false })) {
    toast(`${p.nome} está a acabar: foi para a lista de compras`);
    registarAtividade(`viu que ${p.nome} está a acabar e pôs na lista`, { icon: 'bag', page: PAG_DESPENSA });
  }
}

async function mudarQuantidade(id, sinal) {
  const p = produtos.items().find((x) => x.id === id);
  if (!p) return;
  const antes = estadoDespensa(p);
  const quantidade = Math.max(0, Math.round(((Number(p.quantidade) || 0) + sinal * passo(p.unidade)) * 1000) / 1000);
  p.quantidade = quantidade;
  const el = byId(`desp-q-${id}`);
  if (el) { el.textContent = fmtQ(quantidade, p.unidade); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  await updateDoc(sharedDoc(COL, id), { quantidade });
  if (sinal < 0) await verificarMinimo(p, antes);
  desenhar();
}

/** Junta os produtos de uma fatura. Devolve { novos, repostos }. */
async function guardarFatura(f) {
  const { atualizar, novos } = juntarFatura(produtos.items(), f.itens);
  await Promise.all([
    ...atualizar.map((a) => updateDoc(sharedDoc(COL, a.id), { quantidade: a.quantidade })),
    ...novos.map((n) => addDoc(sharedCol(COL), {
      nome: n.nome, quantidade: n.quantidade, unidade: n.unidade, minimo: n.unidade === 'un' ? 1 : 0, local: 'despensa', validade: '',
      createdBy: session.uid, timestamp: Date.now(), origem: 'fatura',
    })),
  ]);
  return { novos: novos.length, repostos: atualizar.length };
}

// ---------- Cozinhar uma receita ----------

function desenharProposta() {
  render('desp-cozinhar-lista', proposta.map((p, i) => html`
    <label class="desp-uso">
      <input type="checkbox" data-i="${i}" ${p.marcado ? 'checked' : ''} data-change="desp:uso-marcar">
      <span class="desp-uso__nome"><strong>${p.nome}</strong><small>Para: ${p.ingrediente} · há ${fmtQ(p.atual, p.unidade)}</small></span>
      <input type="number" class="input input--small" min="0" step="any" inputmode="decimal" value="${p.tirar || ''}" placeholder="0" data-i="${i}" data-input="desp:uso-qtd">
      <span class="muted small">${p.unidade === 'un' ? 'un' : p.unidade}</span>
    </label>`));
}

function aoCozinhar({ receita, fator = 1 } = {}) {
  if (!receita || cfg.autoReceita === false || !produtos.items().length) return;
  proposta = consumoReceita(produtos.items(), parseIngredients(receita.ingredientes), fator || 1);
  if (!proposta.length) return;
  byId('desp-cozinhar-titulo').textContent = `Usaste isto em «${receita.titulo}»?`;
  desenharProposta();
  setTimeout(() => openModal('desp-cozinhar'), 400);
}

async function aplicarProposta(btn) {
  const usar = proposta.filter((p) => p.marcado && p.tirar > 0);
  await withLoading(btn, () => Promise.all(usar.map(async (u) => {
    const p = produtos.items().find((x) => x.id === u.id);
    if (!p) return;
    const antes = estadoDespensa(p);
    p.quantidade = Math.max(0, Math.round(((Number(p.quantidade) || 0) - u.tirar) * 1000) / 1000);
    await updateDoc(sharedDoc(COL, p.id), { quantidade: p.quantidade });
    await verificarMinimo(p, antes);
  })));
  closeModal('desp-cozinhar');
  if (usar.length) toast(`Despensa atualizada: ${usar.length} ${usar.length === 1 ? 'produto' : 'produtos'}`);
}

/** Para os Lembretes rápidos do Início: validades nos próximos 3 dias. */
export function despensaAlertas() {
  return aCaducar(produtos.items(), 3).slice(0, 3).map((p) => ({
    fonte: 'Despensa', icon: 'bag', tom: 'amber', titulo: `Validade: ${p.nome}`,
    quando: p.dias < 0 ? 'Passou' : countdownLabel(p.dias), peso: p.dias, page: PAG_DESPENSA,
  }));
}

const interruptor = (id, texto, acao) => html`
  <div class="setting-row"><span>${texto}</span>
    <label class="switch"><input type="checkbox" id="${id}" checked data-change="${acao}"><span class="switch__track"></span></label></div>`;

const template = () => html`
  <div class="desp-acoes">
    <button class="btn btn--glass pressable" data-action="desp:fatura">${icon('receipt', 16)} Importar fatura</button>
    <button class="btn btn--glass pressable" id="desp-faltam" data-action="desp:faltam" hidden>${icon('cart', 16)} Faltas para a lista</button>
  </div>
  <div class="input-row">
    <input class="input" id="desp-input" placeholder="Juntar produto…" data-enter="desp:add" autocomplete="off">
    <button class="btn btn--primary btn--icon pressable" data-action="desp:add" aria-label="Adicionar">${icon('plus', 20)}</button>
  </div>
  <div class="list" id="desp-lista" style="margin-top:6px"></div>
  <div class="card glass" style="margin-top:18px">
    ${interruptor('desp-auto-fatura', html`${icon('receipt', 16)} Juntar sozinho ao guardar uma fatura`, 'desp:cfg')}
    ${interruptor('desp-auto-receita', html`${icon('utensils', 16)} Propor tirar ao cozinhar uma receita`, 'desp:cfg')}
    ${interruptor('desp-auto', html`${icon('cart', 16)} Pôr na lista quando estiver a acabar`, 'desp:cfg')}
  </div>`;

export default {
  id: 'despensa',
  pages: [{ id: PAG_DESPENSA, title: 'Despensa', root: true, width: 'medium', template, onEnter: desenhar }],
  modals: () => html`${produtos.modals()}
    ${modalTemplate('desp-cozinhar', 'Tirar da despensa', html`
      <p class="muted small" id="desp-cozinhar-titulo"></p>
      <div class="list" id="desp-cozinhar-lista"></div>
      <div class="btn-row">
        <button class="btn" data-action="modal:close" data-modal="desp-cozinhar">Agora não</button>
        <button class="btn btn--primary" data-action="desp:uso-aplicar">Tirar</button>
      </div>`)}`,
  start() {
    produtos.subscribe(scope);
    scope.add(onSnapshot(sharedCol(LISTA), (s) => { listaCompras = snapToList(s); desenhar(); }, () => {}));
    scope.add(onSnapshot(sharedDoc('config', 'despensa'), (d) => {
      cfg = { autoLista: true, autoFatura: true, autoReceita: true, ...(d.data() || {}) };
      [['desp-auto', 'autoLista'], ['desp-auto-fatura', 'autoFatura'], ['desp-auto-receita', 'autoReceita']].forEach(([id, k]) => {
        const el = byId(id);
        if (el) el.checked = cfg[k] !== false;
      });
    }, () => {}));
    scope.add(on('household:update', desenhar));
    scope.add(on('receita:cozinhada', aoCozinhar));
    scope.add(on('fatura:guardada', async (f) => {
      if (cfg.autoFatura === false || !(f?.itens || []).length) return;
      try {
        const r = await guardarFatura(f);
        if (r.novos || r.repostos) toast(`Despensa: ${r.novos} novos, ${r.repostos} repostos`, 'success', 3500);
      } catch (e) { console.warn('[despensa] fatura', e?.code || e); }
    }));
  },
  stop() { scope.clear(); },
  actions: {
    'desp:add': async () => {
      const input = byId('desp-input');
      const nome = input.value.trim();
      if (!nome) return input.focus();
      input.value = '';
      const existe = produtos.items().find((p) => chaveProduto(p.nome) === chaveProduto(nome));
      if (existe) return mudarQuantidade(existe.id, 1);
      await addDoc(sharedCol(COL), { nome, quantidade: 1, unidade: 'un', minimo: 1, local: 'despensa', validade: '', createdBy: session.uid, timestamp: Date.now() });
    },
    'desp:mais': ({ data }) => mudarQuantidade(data.id, 1),
    'desp:menos': ({ data }) => mudarQuantidade(data.id, -1),
    'desp:lista': async ({ data }) => {
      const p = produtos.items().find((x) => x.id === data.id);
      if (p && await porNaLista(p)) desenhar();
    },
    'desp:faltam': async ({ el }) => {
      const faltam = produtos.items().filter((p) => estadoDespensa(p) !== 'ok' && !naLista(p.nome));
      await withLoading(el, () => Promise.all(faltam.map((p) => porNaLista(p, { avisar: false }))));
      toast(`${faltam.length} ${faltam.length === 1 ? 'produto foi' : 'produtos foram'} para a lista`);
    },
    'desp:cfg': async () => {
      cfg = {
        ...cfg,
        autoLista: !!byId('desp-auto')?.checked,
        autoFatura: !!byId('desp-auto-fatura')?.checked,
        autoReceita: !!byId('desp-auto-receita')?.checked,
      };
      await setDoc(sharedDoc('config', 'despensa'), { autoLista: cfg.autoLista, autoFatura: cfg.autoFatura, autoReceita: cfg.autoReceita }, { merge: true });
    },
    'desp:uso-marcar': ({ el }) => { const p = proposta[Number(el.dataset.i)]; if (p) p.marcado = el.checked; },
    'desp:uso-qtd': ({ el }) => {
      const p = proposta[Number(el.dataset.i)];
      if (!p) return;
      p.tirar = Number(String(el.value).replace(',', '.')) || 0;
      if (p.tirar > 0) { p.marcado = true; const c = el.parentElement.querySelector('input[type="checkbox"]'); if (c) c.checked = true; }
    },
    'desp:uso-aplicar': ({ el }) => aplicarProposta(el),
    'desp:fatura': async () => {
      const faturas = [...listaFaturas()].filter((f) => (f.itens || []).length)
        .sort((a, b) => String(b.data || '').localeCompare(String(a.data || ''))).slice(0, 6);
      if (!faturas.length) return toast('Ainda não há faturas lidas. Digitaliza uma em Supermercados.', 'error');
      const id = await actionSheet(faturas.map((f) => ({
        id: f.id, label: `${f.loja || 'Fatura'} · ${String(f.data || '').split('-').reverse().slice(0, 2).join('/')} · ${(f.itens || []).length} produtos`,
      })), { title: 'Que compras guardaste em casa?' });
      const f = faturas.find((x) => x.id === id);
      if (!f) return;
      const r = await guardarFatura(f);
      toast(`Despensa atualizada: ${r.novos} novos, ${r.repostos} repostos`);
      registarAtividade(`guardou as compras do ${f.loja || 'supermercado'} na despensa`, { icon: 'bag', page: PAG_DESPENSA });
    },
  },
};
