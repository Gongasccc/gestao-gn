// Finanças do grupo (casal, família, amigos, casa partilhada): despesas do dia a dia, quem deve a quem, contas fixas e orçamento mensal.
import { html, render, byId, setText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { createScope, session, memberName, on } from '../core/state.js';
import { toast, openModal, closeModal, modalTemplate, confirmDialog } from '../core/ui.js';
import { money, todayISO, isoToShort, pad2 } from '../core/format.js';
import { daysUntil } from '../core/dates.js';
import { balances, transfers, totalsByCategory, sum } from '../core/money.js';
import { avatar } from '../components/avatar.js';
import { addDoc, updateDoc, setDoc, onSnapshot, arrayUnion, arrayRemove } from '../services/firebase.js';
import { sharedCol, sharedDoc } from '../services/paths.js';
import { createRecordList } from '../components/record-list.js';
import { tabsTpl, selectTab } from '../components/tabs.js';
import { configurarExtrato, extratoModal, extratoActions } from './extrato/index.js';
import { configurarFatura, faturaModal, faturaActions } from './fatura-despesa/index.js';
import { avisosOrcamento } from '../core/orcamento.js';
import { notifyUser } from '../services/notifications.js';
import { getDoc } from '../services/firebase.js';
import { CATEGORIAS, categoriaDe, separar, juntar, rotulo, opcoesAgrupadas, classificar, CATEGORIAS_ENTRADA, categoriaEntradaDe, classificarEntrada } from './financas/categorias.js';
import { propagarAlteracao, chaveDaDespesa } from './financas/propagar.js';
import { analiseTpl, analiseActions, configurarAnalise, desenharAnalise } from './financas/analise-ui.js';
import { writeBatch, db } from '../services/firebase.js';

const scope = createScope();

// Categorias e subcategorias: ver financas/categorias.js.
export const CATEGORIES = CATEGORIAS.map(({ value, label, icon: ic }) => ({ value, label, icon: ic }));
const cat = (v) => categoriaDe(v);

let month = todayISO().slice(0, 7);
let budget = {};
let categoriasAprendidas = {};
let nomesAprendidos = {};
let vistaMov = 'gastos'; // separador Movimentos: 'gastos' ou 'entradas'
let filtroCat = null; // { categoria, subcategoria } — filtro da lista de despesas (vem da Análise)

const ym = () => month;
const monthLabel = (m) => capitalize(new Date(`${m}-01T12:00`).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }));
const capitalize = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const shiftMonth = (m, n) => { const d = new Date(`${m}-01T12:00`); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
const memberUids = () => session.members.map((m) => m.uid);

const expenses = createRecordList({
  key: 'despesas',
  col: () => sharedCol('despesas'),
  docRef: (id) => sharedDoc('despesas', id),
  addTitle: 'Nova despesa',
  editTitle: 'Editar despesa',
  addedToast: 'Despesa registada',
  atividade: (d) => ({ texto: `registou a despesa ${d.descricao} (${money(d.valor)})`, icon: 'wallet', page: 'menu-financas' }),
  empty: 'Sem despesas neste mês.',
  emptyIcon: 'wallet',
  swipe: true,
  fields: [
    { name: 'descricao', label: 'Descrição', placeholder: 'ex: Jantar fora', required: true },
    { name: 'valor', label: 'Valor (€)', type: 'money', required: true },
    {
      name: 'cat', label: 'Categoria', type: 'select', options: opcoesAgrupadas, default: 'outros',
      get: (e) => juntar(e.categoria || 'outros', e.subcategoria || ''),
      hint: 'Ao mudar a categoria, mudo também as outras despesas da mesma loja.',
    },
    { name: 'pagoPor', label: 'Quem pagou', type: 'member', both: false, default: () => session.uid },
    {
      name: 'divisao',
      label: 'Como se divide',
      type: 'select',
      options: () => [
        { value: 'metade', label: session.members.length > 2 ? 'Partes iguais' : 'A meias' },
        { value: 'pagador', label: 'Só de quem pagou (pessoal)' },
        { value: 'outro', label: session.members.length > 2 ? 'Toda dos outros (adiantei)' : 'Toda do outro (adiantei)' },
      ],
    },
    { name: 'entre', label: 'Dividir entre', type: 'members', hint: 'Desmarca quem não participou (ex.: o jantar em que a Ana não foi).' },
    { name: 'data', label: 'Data', type: 'date', default: todayISO },
  ],
  filter: (e) => String(e.data || '').startsWith(ym())
    && (!filtroCat || ((e.categoria || 'outros') === filtroCat.categoria && (!filtroCat.subcategoria || (e.subcategoria || '') === filtroCat.subcategoria))),
  beforeSave: (data, antes) => {
    const { cat: escolhida, ...resto } = data;
    let { categoria, subcategoria } = separar(escolhida);
    // Despesa nova sem categoria: tenta pelas lojas que já conheces e pelas palavras-chave.
    if (!antes && categoria === 'outros' && !subcategoria) {
      const chave = chaveDaDespesa(resto);
      const palpite = categoriasAprendidas[chave] ? separar(categoriasAprendidas[chave]) : classificar(resto.descricao);
      ({ categoria, subcategoria } = palpite);
    }
    return { ...resto, categoria, subcategoria };
  },
  afterSave: (depois, antes) => (antes ? propagar(antes, depois) : null),
  sort: (a, b) => String(b.data).localeCompare(String(a.data)) || (b.timestamp || 0) - (a.timestamp || 0),
  group: (e) => isoToShort(e.data),
  item: (e) => html`
    <span class="record__icon ${e.tipo === 'acerto' ? 'record__icon--green' : ''}">${icon(e.tipo === 'acerto' ? 'check' : cat(e.categoria).icon, 18)}</span>
    <span class="record__main">
      <span class="record__title">${e.descricao}</span>
      <span class="record__meta">${e.tipo !== 'acerto' ? rotulo(e.categoria, e.subcategoria) : ''}${session.members.length < 2 ? '' : `${e.tipo !== 'acerto' ? ' · ' : ''}${e.tipo === 'acerto' && e.para ? `${memberName(e.pagoPor)} pagou a ${memberName(e.para)}` : `${memberName(e.pagoPor)} pagou`}${e.divisao === 'pagador' ? ' · pessoal' : e.divisao === 'outro' && e.tipo !== 'acerto' ? ' · adiantado' : ''}${e.entre?.length && e.divisao !== 'pagador' ? ` · entre ${e.entre.map((u) => memberName(u)).join(', ')}` : ''}`}${e.combustivel?.litros ? ` · ${String(e.combustivel.litros).replace('.', ',')} L` : ''}${e.fatura ? ' · fatura' : ''}</span>
    </span>
    <span class="record__value">${money(e.valor)}</span>`,
  onChange: () => { drawSummary(); verificarOrcamento(); },
});

// ---------- Alertas do orçamento (80% e 100%) ----------
// O primeiro telemóvel a ver que se passou um nível avisa todas as pessoas do grupo; a marca fica em
// config/orcamento (avisos), por isso ninguém recebe o mesmo aviso duas vezes.
let verificarTimer = null;
let orcamentoCarregado = false;
function verificarOrcamento() {
  clearTimeout(verificarTimer);
  verificarTimer = setTimeout(async () => {
    if (!orcamentoCarregado || !Object.keys(budget).length) return;
    const ym = todayISO().slice(0, 7);
    const nomes = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label]));
    let avisados = {};
    try { const s = await getDoc(sharedDoc('config', 'orcamento')); avisados = s.exists() ? s.data().avisos || {} : {}; } catch { return; }
    const novos = avisosOrcamento(expenses.items(), budget, ym, avisados, nomes);
    if (!novos.length) return;
    await setDoc(sharedDoc('config', 'orcamento'), { avisos: Object.fromEntries(novos.map((a) => [a.chave, Date.now()])) }, { merge: true }).catch(() => {});
    const pessoas = session.members.length ? session.members.map((m) => m.uid) : [session.uid];
    for (const a of novos) {
      pessoas.forEach((uid) => notifyUser(uid, a.texto, { page: 'menu-financas' }).catch(() => {}));
      toast(a.texto, a.nivel >= 100 ? 'error' : 'info', 5000);
    }
  }, 1200);
}

// Entradas de dinheiro (salário, reembolsos, transferências recebidas…). Não entram em "quem deve a quem".
const entradas = createRecordList({
  key: 'entradas',
  col: () => sharedCol('entradas'),
  docRef: (id) => sharedDoc('entradas', id),
  addTitle: 'Nova entrada',
  editTitle: 'Editar entrada',
  addedToast: 'Entrada registada',
  empty: 'Sem entradas neste mês. Importa o extrato ou regista o salário à mão.',
  emptyIcon: 'trendUp',
  swipe: true,
  fields: [
    { name: 'descricao', label: 'Descrição', placeholder: 'ex: Salário', required: true },
    { name: 'valor', label: 'Valor (€)', type: 'money', required: true },
    { name: 'categoria', label: 'Tipo', type: 'select', options: CATEGORIAS_ENTRADA, default: 'salario' },
    { name: 'recebidoPor', label: 'Quem recebeu', type: 'member', both: false, default: () => session.uid },
    { name: 'data', label: 'Data', type: 'date', default: todayISO },
  ],
  beforeSave: (data, antes) => (!antes && data.categoria === 'salario' && !/salari|ordenad|vencimento/i.test(data.descricao)
    ? { ...data, categoria: classificarEntrada(data.descricao) === 'outros' ? 'salario' : classificarEntrada(data.descricao) } : data),
  filter: (e) => String(e.data || '').startsWith(ym()),
  sort: (a, b) => String(b.data).localeCompare(String(a.data)) || (b.timestamp || 0) - (a.timestamp || 0),
  group: (e) => isoToShort(e.data),
  item: (e) => html`
    <span class="record__icon record__icon--green">${icon(categoriaEntradaDe(e.categoria).icon, 18)}</span>
    <span class="record__main">
      <span class="record__title">${e.descricao}</span>
      <span class="record__meta">${categoriaEntradaDe(e.categoria).label}${session.members.length > 1 ? ` · ${memberName(e.recebidoPor)}` : ''}</span>
    </span>
    <span class="record__value fin-entrada__valor">+${money(e.valor)}</span>`,
  onChange: () => drawSummary(),
});

function desenharVistaMov() {
  document.querySelectorAll('[data-mov-vista]').forEach((el) => { el.hidden = el.dataset.movVista !== vistaMov; });
  document.querySelectorAll('[data-action="fin:mov-vista"]').forEach((b) => {
    b.classList.toggle('chip--accent', b.dataset.v === vistaMov);
    b.classList.toggle('chip--muted', b.dataset.v !== vistaMov);
  });
}

/**
 * Mudaste a categoria ou o nome de uma despesa: aplica o mesmo às outras da mesma loja
 * e guarda a regra para os próximos extratos. Devolve a mensagem a mostrar.
 */
async function propagar(antes, depois) {
  const r = propagarAlteracao(expenses.items(), antes, depois);
  if (!r.regra && !r.nome) return null;
  for (let i = 0; i < r.atualizacoes.length; i += 450) {
    const lote = writeBatch(db);
    r.atualizacoes.slice(i, i + 450).forEach((u) => lote.update(sharedDoc('despesas', u.id), u.campos));
    await lote.commit();
  }
  if (!antes.chave && r.chave) await updateDoc(sharedDoc('despesas', antes.id), { chave: r.chave });
  await setDoc(sharedDoc('config', 'categorias_extrato'), {
    ...(r.regra ? { regras: { [r.chave]: r.regra } } : {}),
    ...(r.nome ? { nomes: { [r.chave]: r.nome } } : {}),
  }, { merge: true });
  const n = r.atualizacoes.length;
  return n ? `Guardado. Também atualizei ${n} despesa(s) da mesma loja.` : 'Guardado. Vou lembrar-me disto nos próximos extratos.';
}

function desenharFiltro() {
  render('fin-filtro', filtroCat ? html`
    <button class="chip chip--accent pressable fin-filtro" data-action="fin:filtro-limpar">${icon(cat(filtroCat.categoria).icon, 14)} ${rotulo(filtroCat.categoria, filtroCat.subcategoria)} ${icon('close', 12)}</button>` : '');
}

const bills = createRecordList({
  key: 'contas_fixas',
  col: () => sharedCol('contas_fixas'),
  docRef: (id) => sharedDoc('contas_fixas', id),
  addTitle: 'Nova conta fixa',
  editTitle: 'Editar conta fixa',
  empty: 'Adiciona a renda, luz, água, internet, streaming…',
  emptyIcon: 'bolt',
  fields: [
    { name: 'nome', label: 'Nome', placeholder: 'ex: Renda, EDP, Netflix', required: true },
    { name: 'valor', label: 'Valor aproximado (€)', type: 'money' },
    { name: 'dia', label: 'Dia de pagamento (1-31)', type: 'number', default: 1 },
    { name: 'categoria', label: 'Categoria', type: 'select', options: CATEGORIES, default: 'contas' },
    { name: 'pagoPor', label: 'Quem costuma pagar', type: 'member', both: false, default: () => session.uid },
    { name: 'entre', label: 'Dividir entre', type: 'members', hint: 'Ao marcar como paga, a despesa divide-se por estas pessoas.' },
    { name: 'debito', label: 'Débito direto', type: 'checkbox' },
  ],
  sort: (a, b) => (a.dia || 0) - (b.dia || 0),
  item: (b) => {
    const paid = (b.pagoMeses || []).includes(ym());
    const due = billDueDate(b);
    const d = daysUntil(due);
    const state = paid ? 'Paga' : d < 0 ? `Atrasada ${-d} dia(s)` : d === 0 ? 'Vence hoje' : `Vence em ${d} dia(s)`;
    return html`
      <span class="record__icon">${icon(cat(b.categoria).icon, 18)}</span>
      <span class="record__main">
        <span class="record__title">${b.nome}</span>
        <span class="record__meta">Dia ${b.dia || 1} · ${memberName(b.pagoPor)}${b.debito ? ' · débito direto' : ''}</span>
      </span>
      <span class="record__side">
        <span class="record__value">${b.valor ? money(b.valor) : ''}</span>
        <button class="chip ${paid ? 'chip--accent' : d <= 3 ? 'chip--warn' : 'chip--muted'} pressable" data-action="fin:bill-toggle" data-id="${b.id}">${paid ? icon('check', 12) : ''} ${state}</button>
      </span>`;
  },
  onChange: () => drawSummary(),
});

function billDueDate(b) {
  const [y, m] = ym().split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(Number(b.dia) || 1, last));
}

/** Contas fixas por pagar este mês (usado também no Início). */
export function pendingBills(items = bills.items()) {
  const cur = todayISO().slice(0, 7);
  return items.filter((b) => !(b.pagoMeses || []).includes(cur));
}

/** Saldo de cada pessoa e os pagamentos que faltam para ficarem quites. */
function balanceTpl(bal) {
  const pagamentos = transfers(bal);
  const pessoas = session.members.filter((m) => Math.abs(bal[m.uid] || 0) >= 0.01);
  if (!pagamentos.length) return html`<div class="balance"><span>${icon('check', 16)} ${session.members.length > 2 ? 'Estão todos quites!' : 'Estão quites!'}</span></div>`;
  return html`
    ${session.members.length > 2 ? html`<div class="saldos">
      ${pessoas.map((m) => {
        const v = bal[m.uid];
        return html`<div class="saldo">${avatar(m.name, m.avatar, 'sm')}
          <span class="saldo__nome">${m.uid === session.uid ? 'Eu' : m.name.split(' ')[0]}</span>
          <span class="saldo__valor ${v > 0 ? 'is-pos' : 'is-neg'}">${v > 0 ? 'recebe' : 'deve'} ${money(Math.abs(v))}</span></div>`;
      })}
    </div>` : ''}
    ${pagamentos.map((t) => html`<div class="balance">
      <span><strong>${t.from === session.uid ? 'Eu' : memberName(t.from)}</strong> ${t.from === session.uid ? 'devo' : 'deve'} <strong class="accent">${money(t.valor)}</strong> a <strong>${t.to === session.uid ? 'mim' : memberName(t.to)}</strong></span>
      <button class="btn btn--small btn--primary pressable" data-action="fin:settle" data-from="${t.from}" data-to="${t.to}" data-valor="${t.valor}">${icon('check', 14)} Acertar</button>
    </div>`)}`;
}

function drawSummary() {
  const all = expenses.items();
  const monthItems = all.filter((e) => String(e.data || '').startsWith(ym()) && e.tipo !== 'acerto');
  setText('fin-month', monthLabel(ym()));
  setText('fin-total', money(sum(monthItems)));
  const entMes = entradas.items().filter((e) => String(e.data || '').startsWith(ym()));
  const totalEnt = sum(entMes);
  setText('fin-count', `${monthItems.length} despesa(s)${totalEnt ? ` · entrou ${money(totalEnt)}` : ''}`);

  // Saldo do grupo (todas as despesas, não só do mês).
  render('fin-balance', session.members.length < 2
    ? html`<p class="muted small">Cria ou entra num grupo em "Grupos" para dividirem despesas.</p>`
    : balanceTpl(balances(all, memberUids())));

  const limiteTotal = Number(budget.total) || 0;
  const gastoMes = sum(monthItems);
  render('fin-total-budget', limiteTotal ? html`
    <div class="progress ${gastoMes > limiteTotal ? 'progress--over' : gastoMes >= limiteTotal * 0.8 ? 'progress--warn' : ''}"><span style="width:${Math.min(100, (gastoMes / limiteTotal) * 100).toFixed(1)}%"></span></div>
    <span class="muted small">${Math.round((gastoMes / limiteTotal) * 100)}% do orçamento de ${money(limiteTotal)}</span>` : '');
  const totals = totalsByCategory(all, ym());
  const rows = CATEGORIES.filter((c) => totals[c.value] || budget[c.value]).map((c) => {
    const spent = totals[c.value] || 0;
    const limit = Number(budget[c.value]) || 0;
    const pct = limit ? Math.min(100, (spent / limit) * 100) : 0;
    return html`
      <div class="budget-row">
        <div class="budget-row__head"><span>${icon(c.icon, 16)} ${c.label}</span><span>${money(spent)}${limit ? html` <span class="muted">/ ${money(limit)}</span>` : ''}</span></div>
        ${limit ? html`<div class="progress ${spent > limit ? 'progress--over' : spent > limit * 0.8 ? 'progress--warn' : ''}"><span style="width:${pct.toFixed(1)}%"></span></div>` : ''}
      </div>`;
  });
  render('fin-categories', rows.length ? rows : html`<p class="muted small">Sem gastos neste mês.</p>`);

  const pend = pendingBills(bills.items());
  setText('fin-bills-pending', pend.length ? `${pend.length} por pagar (${money(sum(pend))})` : 'Todas pagas');
  desenharAnalise();
}

const importarTpl = () => html`
  <div class="fin-importar">
    <button class="btn btn--glass pressable" data-action="fin:fatura">${icon('receipt', 18)} Ler fatura</button>
    <button class="btn btn--glass pressable" data-action="fin:extrato">${icon('file', 18)} Importar extrato</button>
  </div>`;

function budgetModal() {
  return modalTemplate('fin-budget-modal', 'Orçamento mensal', html`
    <p class="muted small">Limite por mês. Deixa em branco para não definir. Avisamos todos do grupo aos 80% e aos 100%.</p>
    <div class="field field--inline">
      <label class="field__label" for="fin-budget-total">${icon('wallet', 16)} <strong>Total do mês</strong></label>
      <input type="number" step="1" inputmode="decimal" id="fin-budget-total" class="input input--small" placeholder="—">
    </div>
    ${CATEGORIES.map((c) => html`
      <div class="field field--inline">
        <label class="field__label" for="fin-budget-${c.value}">${icon(c.icon, 16)} ${c.label}</label>
        <input type="number" step="1" inputmode="decimal" id="fin-budget-${c.value}" class="input input--small" placeholder="—">
      </div>`)}
    <div class="btn-row">
      <button class="btn" data-action="modal:close" data-modal="fin-budget-modal">Cancelar</button>
      <button class="btn btn--primary" data-action="fin:budget-save">Guardar</button>
    </div>`);
}

export default {
  id: 'finances',
  pages: [{
    id: 'menu-financas',
    width: 'medium',
    title: 'Finanças',
    root: true,
    template: () => html`
      <div class="month-switch">
        <button class="icon-btn glass-chip pressable" data-action="fin:month" data-step="-1" aria-label="Mês anterior">${icon('chevronLeft', 18)}</button>
        <span id="fin-month" class="month-switch__label"></span>
        <button class="icon-btn glass-chip pressable" data-action="fin:month" data-step="1" aria-label="Mês seguinte">${icon('chevronRight', 18)}</button>
      </div>
      ${tabsTpl('fin', [{ id: 'resumo', label: 'Resumo' }, { id: 'analise', label: 'Análise' }, { id: 'despesas', label: 'Movimentos' }, { id: 'contas', label: 'Contas' }])}
      <div data-tab-panel="fin:resumo">
        <div class="card glass fin-hero">
          <span class="eyebrow">Gasto este mês</span>
          <span class="fin-hero__total" id="fin-total">0,00 €</span>
          <span class="muted small" id="fin-count"></span>
          <div class="fin-hero__budget" id="fin-total-budget"></div>
        </div>
        <div class="card glass">
          <h3 class="card__title">${icon('users', 18)} Quem deve a quem</h3>
          <div id="fin-balance"></div>
        </div>
        <div class="card glass">
          <div class="section-head">
            <h3 class="card__title">${icon('wallet', 18)} Por categoria</h3>
            <button class="btn btn--small btn--glass pressable" data-action="fin:budget">Orçamento</button>
          </div>
          <div id="fin-categories"></div>
        </div>
        <button class="row-link glass pressable" data-action="tabs:select" data-group="fin" data-tab="contas">
          <span>${icon('bolt', 18)} Contas fixas</span><span class="muted small" id="fin-bills-pending"></span>
        </button>
        ${expenses.addButton('Registar despesa')}
        ${importarTpl()}
      </div>
      <div data-tab-panel="fin:analise" hidden>
        ${analiseTpl()}
      </div>
      <div data-tab-panel="fin:despesas" hidden>
        <div class="fa-vista fin-mov-vista">
          <button class="chip pressable chip--accent" data-action="fin:mov-vista" data-v="gastos">${icon('trendDown', 13)} Gastos</button>
          <button class="chip pressable chip--muted" data-action="fin:mov-vista" data-v="entradas">${icon('trendUp', 13)} Entradas</button>
          <span class="muted small fin-mov-dica">Arrasta para a esquerda para apagar</span>
        </div>
        <div data-mov-vista="gastos">
          ${expenses.addButton('Registar despesa')}
          ${importarTpl()}
          <div id="fin-filtro" class="fin-filtro-wrap"></div>
          ${expenses.template()}
        </div>
        <div data-mov-vista="entradas" hidden>
          ${entradas.addButton('Registar entrada')}
          ${importarTpl()}
          ${entradas.template()}
        </div>
      </div>
      <div data-tab-panel="fin:contas" hidden>
        ${bills.addButton('Adicionar conta fixa')}
        ${bills.template()}
      </div>`,
    onEnter: () => { drawSummary(); desenharFiltro(); desenharVistaMov(); expenses.draw(); entradas.draw(); bills.draw(); },
  }],
  modals: () => html`${expenses.modals()}${entradas.modals()}${bills.modals()}${budgetModal()}${extratoModal()}${faturaModal()}`,
  actions: {
    ...extratoActions,
    ...faturaActions,
    ...analiseActions,
    'fin:month': ({ data }) => {
      month = shiftMonth(month, Number(data.step));
      expenses.draw();
      entradas.draw();
      bills.draw();
      drawSummary(); // antes o resumo ficava com o mês anterior
    },
    'fin:mov-vista': ({ data }) => { vistaMov = data.v === 'entradas' ? 'entradas' : 'gastos'; desenharVistaMov(); },
    'fin:filtro-limpar': () => { filtroCat = null; desenharFiltro(); expenses.draw(); },
    'fin:bill-toggle': async ({ data }) => {
      const b = bills.items().find((x) => x.id === data.id);
      if (!b) return;
      const paid = (b.pagoMeses || []).includes(ym());
      await updateDoc(sharedDoc('contas_fixas', b.id), { pagoMeses: paid ? arrayRemove(ym()) : arrayUnion(ym()) });
      if (!paid && b.valor) {
        const day = billDueDate(b);
        const categoria = b.categoria || 'contas';
        const palpite = categoriasAprendidas[chaveDaDespesa({ descricao: b.nome })] ? separar(categoriasAprendidas[chaveDaDespesa({ descricao: b.nome })]) : classificar(b.nome);
        await addDoc(sharedCol('despesas'), {
          descricao: b.nome, valor: Number(b.valor), categoria, subcategoria: palpite.categoria === categoria ? palpite.subcategoria : '',
          pagoPor: b.pagoPor || session.uid,
          divisao: 'metade', entre: b.entre || [], data: `${ym()}-${pad2(day.getDate())}`, contaFixaId: b.id, createdBy: session.uid, timestamp: Date.now(),
        });
        toast(`${b.nome} marcada como paga e registada nas despesas`);
      }
    },
    'fin:settle': async ({ data }) => {
      const s = { from: data.from, to: data.to, valor: Number(data.valor) };
      if (!s.from || !s.to || !s.valor) return;
      const ok = await confirmDialog(`${memberName(s.from)} pagou ${money(s.valor)} a ${memberName(s.to)}?`, { title: 'Acertar contas', confirmLabel: 'Sim, acertar' });
      if (!ok) return;
      await addDoc(sharedCol('despesas'), {
        descricao: 'Acerto de contas', valor: s.valor, pagoPor: s.from, para: s.to, divisao: 'outro', tipo: 'acerto',
        categoria: 'outros', data: todayISO(), createdBy: session.uid, timestamp: Date.now(),
      });
      toast('Contas acertadas');
    },
    'fin:budget': () => {
      CATEGORIES.forEach((c) => { const el = byId(`fin-budget-${c.value}`); if (el) el.value = budget[c.value] || ''; });
      byId('fin-budget-total').value = budget.total || '';
      openModal('fin-budget-modal');
    },
    'fin:budget-save': async () => {
      const next = {};
      CATEGORIES.forEach((c) => { const v = Number(byId(`fin-budget-${c.value}`).value); if (v > 0) next[c.value] = v; });
      const tot = Number(byId('fin-budget-total').value);
      if (tot > 0) next.total = tot;
      // merge: mantém os avisos já enviados (não repetir o aviso dos 80% ao mudar o orçamento).
      await setDoc(sharedDoc('config', 'orcamento'), { limites: next }, { mergeFields: ['limites'] });
      closeModal('fin-budget-modal');
      toast('Orçamento guardado');
    },
  },
  start() {
    month = todayISO().slice(0, 7);
    expenses.subscribe(scope);
    entradas.subscribe(scope);
    bills.subscribe(scope);
    orcamentoCarregado = false;
    scope.add(onSnapshot(sharedDoc('config', 'orcamento'), (s) => {
      budget = s.exists() ? s.data().limites || {} : {};
      orcamentoCarregado = true;
      drawSummary();
      verificarOrcamento();
    }));
    scope.add(on('household:update', drawSummary));
    scope.add(onSnapshot(sharedDoc('config', 'categorias_extrato'), (s) => {
      categoriasAprendidas = s.exists() ? s.data().regras || {} : {};
      nomesAprendidos = s.exists() ? s.data().nomes || {} : {};
    }));
    configurarAnalise({
      despesas: () => expenses.items(),
      mes: () => month,
      irParaMes: (m) => { month = m; expenses.draw(); entradas.draw(); bills.draw(); drawSummary(); },
      entradas: () => entradas.items(),
      filtrar: (f) => { filtroCat = f; vistaMov = 'gastos'; desenharFiltro(); desenharVistaMov(); expenses.draw(); selectTab('fin', 'despesas'); },
      verEntradas: () => { vistaMov = 'entradas'; desenharVistaMov(); selectTab('fin', 'despesas'); },
      orcamento: () => budget,
    });
    configurarFatura({
      categorias: CATEGORIES,
      despesas: () => expenses.items(),
      aoGuardar: (m) => {
        if (m) month = m;
        expenses.draw();
        entradas.draw();
        bills.draw();
        drawSummary();
      },
    });
    configurarExtrato({
      categorias: CATEGORIES,
      despesas: () => expenses.items(),
      entradas: () => entradas.items(),
      aprendidas: () => categoriasAprendidas,
      nomesAprendidos: () => nomesAprendidos,
      aoImportar: (m) => {
        if (m) month = m;
        expenses.draw();
        entradas.draw();
        bills.draw();
        drawSummary();
      },
    });
  },
  stop() { scope.clear(); clearTimeout(verificarTimer); },
  expenses,
  entradas,
  bills,
};
