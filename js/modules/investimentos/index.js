// Investimentos: a carteira toda num só sítio (ETF, ações, cripto, PPR, certificados, depósitos…),
// com o valor atual, quanto ganhaste ou perdeste e a evolução ao longo do tempo.
// É pessoal (users/{uid}/investimentos): os outros membros do grupo não veem.
import { html, render, byId } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { createScope } from '../../core/state.js';
import { toast, withLoading } from '../../core/ui.js';
import { money, todayISO, relativeTime } from '../../core/format.js';
import { updateDoc } from '../../services/firebase.js';
import { userCol, userDoc } from '../../services/paths.js';
import { currentPage } from '../../core/router.js';
import { createRecordList } from '../../components/record-list.js';
import { graficoLinhaTpl } from '../../components/grafico-linha.js';
import { TIPOS, tipoDe, ganho, valorAtual, resumoCarteira, comPonto, evolucaoCarteira, variacaoPeriodo } from './calculos.js';
import { atualizarCotacoes } from './precos.js';

const scope = createScope();
const PERIODOS = [{ id: 30, label: '1M' }, { id: 182, label: '6M' }, { id: 365, label: '1A' }, { id: 0, label: 'Tudo' }];
const VALIDADE_PRECO = 15 * 60 * 1000;
let periodo = 0;
let aAtualizar = false;
let ultimaTentativa = 0;
let primeiraCarga = false;

const pctTxt = (p) => `${p >= 0 ? '+' : '−'}${Math.abs(p * 100).toLocaleString('pt-PT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
const moneySinal = (v) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v))}`;
/** Ganho/perda: seta + sinal + cor (nunca só cor). */
const varTpl = (v, p, extra = '') => html`<span class="inv-var ${v >= 0 ? 'is-pos' : 'is-neg'}">${icon(v >= 0 ? 'trendUp' : 'trendDown', 13)} ${moneySinal(v)}${p != null ? ` (${pctTxt(p)})` : ''}${extra}</span>`;

const lista = createRecordList({
  key: 'investimentos',
  col: () => userCol('investimentos'),
  docRef: (id) => userDoc('investimentos', id),
  addTitle: 'Novo investimento',
  editTitle: 'Editar investimento',
  addedToast: 'Investimento adicionado',
  empty: 'Junta aqui os teus ETF, ações, cripto, PPR, certificados de aforro e depósitos.',
  emptyIcon: 'trendUp',
  fields: [
    { name: 'nome', label: 'Nome', placeholder: 'ex: Vanguard FTSE All-World, Bitcoin, PPR Save & Grow', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', options: TIPOS, default: 'etf' },
    { name: 'simbolo', label: 'Ticker, ISIN ou símbolo (para o preço automático)', placeholder: 'ex: VWCE.DE, IE00BK5BQT80, AAPL, BTC',
      hint: 'ETF/ações: ticker da Yahoo Finance ou ISIN. Cripto: BTC, ETH… Deixa vazio para atualizar o valor à mão.' },
    { name: 'quantidade', label: 'Quantidade (unidades, ações ou moedas)', type: 'number', placeholder: 'ex: 12,5' },
    { name: 'investido', label: 'Total investido (€)', type: 'money', required: true, hint: 'Tudo o que já puseste, somando os reforços (com comissões).' },
    { name: 'valorManual', label: 'Valor atual (€), se não houver preço automático', type: 'money', hint: 'Para PPR, fundos sem cotação, imobiliário… Atualiza quando vires o valor na app do banco.' },
    { name: 'taxa', label: 'Taxa de juro anual bruta (%)', type: 'number', hint: 'Depósitos e certificados: a app calcula o valor com juros compostos.' },
    { name: 'desde', label: 'Desde (data da aplicação)', type: 'date', default: todayISO },
    { name: 'plataforma', label: 'Onde está', placeholder: 'ex: Trading 212, XTB, Degiro, Binance, CGD' },
    { name: 'notas', label: 'Notas', type: 'textarea' },
  ],
  beforeSave: (data, antes) => {
    const out = { ...data, simbolo: String(data.simbolo || '').trim() };
    // Mudou o símbolo ou o tipo: o preço antigo já não vale.
    if (antes && (out.simbolo !== (antes.simbolo || '') || out.tipo !== antes.tipo)) Object.assign(out, { preco: null, simboloYahoo: null, precoEm: null, variacaoDia: null });
    const junto = { ...(antes || {}), ...out };
    out.historico = comPonto(antes?.historico, todayISO(), valorAtual(junto), Number(out.investido) || 0);
    return out;
  },
  afterSave: () => { ultimaTentativa = 0; setTimeout(() => atualizar({ silencioso: true }), 300); return null; },
  sort: (a, b) => valorAtual(b) - valorAtual(a),
  item: (inv) => {
    const t = tipoDe(inv.tipo);
    const g = ganho(inv);
    const meta = [t.curto || t.label, inv.quantidade ? `${Number(inv.quantidade).toLocaleString('pt-PT', { maximumFractionDigits: 6 })} un.` : '', inv.simboloYahoo || inv.simbolo, inv.plataforma].filter(Boolean).join(' · ');
    return html`
      <span class="record__icon">${icon(t.icon, 18)}</span>
      <span class="record__main">
        <span class="record__title">${inv.nome}</span>
        <span class="record__meta">${meta}</span>
        ${Number.isFinite(inv.variacaoDia) && inv.variacaoDia !== null ? html`<span class="record__meta">Hoje ${pctTxt(inv.variacaoDia / 100)}</span>` : ''}
      </span>
      <span class="record__side inv-item__lado">
        <span class="record__value">${money(g.valor)}</span>
        ${g.investido ? varTpl(g.ganho, g.pct) : ''}
      </span>`;
  },
  onChange: () => {
    desenhar();
    // Primeira vez que os dados chegam com a página aberta: atualiza os preços.
    if (!primeiraCarga && currentPage() === 'menu-investimentos') { primeiraCarga = true; atualizar({ silencioso: true }); }
  },
});

function desenhar() {
  if (!byId('inv-resumo')) return;
  const items = lista.items();
  const r = resumoCarteira(items);
  const auto = items.filter((i) => ['etf', 'acoes', 'cripto', 'fundo'].includes(i.tipo) && i.simbolo);
  const ultima = Math.max(0, ...auto.map((i) => i.precoEm || 0));
  render('inv-resumo', items.length ? html`
    <span class="eyebrow">Valor da carteira</span>
    <strong class="inv-hero__valor">${money(r.valor)}</strong>
    <div class="inv-hero__linhas">
      <span>${r.investido ? varTpl(r.ganho, r.pct, ' desde o início') : ''}</span>
      ${Math.abs(r.hoje) >= 0.01 ? html`<span>${varTpl(r.hoje, r.hojePct, ' hoje')}</span>` : ''}
    </div>
    <span class="muted small">Investido: ${money(r.investido)}${auto.length ? ` · preços ${aAtualizar ? 'a atualizar…' : ultima ? `atualizados ${relativeTime(ultima)}` : 'por atualizar'}` : ''}</span>
    ${auto.length ? html`<button class="btn btn--small btn--glass pressable" id="inv-atualizar" data-action="inv:atualizar">${icon('repeat', 14)} Atualizar preços</button>` : ''}`
    : html`<span class="eyebrow">Valor da carteira</span><strong class="inv-hero__valor">${money(0)}</strong><span class="muted small">Adiciona o primeiro investimento para começar.</span>`);

  const evol = evolucaoCarteira(items);
  const limite = periodo ? new Date(Date.now() - periodo * 86400000).toISOString().slice(0, 10) : '';
  const pontos = evol.filter((p) => !limite || p.d >= limite).map((p) => ({ d: p.d, v: p.valor, ref: p.investido }));
  const vp = periodo ? variacaoPeriodo(evol, periodo) : null;
  render('inv-evolucao', items.length ? html`
    <div class="section-head">
      <h3 class="card__title">${icon('chart', 18)} Evolução</h3>
      <div class="inv-periodos">${PERIODOS.map((p) => html`<button class="chip pressable ${p.id === periodo ? 'chip--accent' : 'chip--muted'}" data-action="inv:periodo" data-p="${p.id}">${p.label}</button>`)}</div>
    </div>
    ${vp ? html`<p class="small">Neste período: ${varTpl(vp.valor, vp.pct)} <span class="muted">(sem contar dinheiro novo)</span></p>` : ''}
    ${graficoLinhaTpl(pontos, { id: 'inv-carteira', nome: 'Valor', nomeRef: 'Investido' })}` : '');

  render('inv-distribuicao', r.porTipo.length > 1 ? html`
    <h3 class="card__title">${icon('layers', 18)} Distribuição</h3>
    ${r.porTipo.map((p) => html`
      <div class="inv-dist">
        <span class="inv-dist__nome">${icon(tipoDe(p.tipo).icon, 14)} ${tipoDe(p.tipo).curto || tipoDe(p.tipo).label}</span>
        <span class="fa-barra"><i style="width:${(p.pct * 100).toFixed(1)}%"></i></span>
        <span class="inv-dist__valor">${Math.round(p.pct * 100)}% <span class="muted">${money(p.valor)}</span></span>
      </div>`)}` : '');
  byId('inv-distribuicao').hidden = r.porTipo.length <= 1;
  byId('inv-evolucao').hidden = !items.length;
}

/**
 * Vai buscar as cotações (ETF, ações, cripto) e regista o valor de hoje de cada investimento
 * (também dos que têm juros ou valor manual), para o gráfico da evolução.
 */
async function atualizar({ silencioso = false, forcar = false } = {}) {
  if (aAtualizar) return;
  const items = lista.items();
  if (!items.length) return;
  const velhos = items.filter((i) => ['etf', 'acoes', 'cripto', 'fundo'].includes(i.tipo) && i.simbolo && (forcar || Date.now() - (i.precoEm || 0) > VALIDADE_PRECO));
  if (!forcar && Date.now() - ultimaTentativa < 60000 && velhos.length) return;
  ultimaTentativa = Date.now();
  aAtualizar = true;
  desenhar();
  let erros = [];
  try {
    const { atualizacoes, erros: e } = velhos.length ? await atualizarCotacoes(velhos) : { atualizacoes: [], erros: [] };
    erros = e;
    const porId = new Map(atualizacoes.map((u) => [u.id, u.campos]));
    const hoje = todayISO();
    await Promise.all(items.map((inv) => {
      const campos = porId.get(inv.id) || {};
      const junto = { ...inv, ...campos };
      const valor = valorAtual(junto);
      const ultimo = (inv.historico || []).at(-1);
      if (ultimo?.d === hoje && Math.abs(ultimo.v - valor) < 0.005 && !Object.keys(campos).length) return null;
      return updateDoc(userDoc('investimentos', inv.id), { ...campos, historico: comPonto(inv.historico, hoje, valor, Number(inv.investido) || 0) });
    }));
  } catch (e) {
    console.warn('[investimentos] atualizar', e);
  } finally {
    aAtualizar = false;
    desenhar();
  }
  if (erros.length && !silencioso) toast(`Não consegui o preço de: ${erros.join(', ')}. Confirma o ticker/ISIN ou põe o valor à mão.`, 'error');
  else if (!silencioso) toast('Preços atualizados');
}

export default {
  id: 'investimentos',
  pages: [{
    id: 'menu-investimentos',
    width: 'medium',
    title: 'Investimentos',
    root: true,
    template: () => html`
      <div class="card glass inv-hero" id="inv-resumo"></div>
      <div class="card glass" id="inv-evolucao"></div>
      <div class="card glass" id="inv-distribuicao" hidden></div>
      ${lista.addButton('Adicionar investimento')}
      ${lista.template()}
      <p class="muted small inv-nota">${icon('shield', 13)} Só tu vês os teus investimentos. Para os preços automáticos a app envia apenas o ticker (ex.: VWCE.DE), nunca quantidades nem valores. Os valores são indicativos.</p>`,
    onEnter: () => { lista.draw(); desenhar(); if (lista.items().length) { primeiraCarga = true; atualizar({ silencioso: true }); } },
  }],
  modals: () => lista.modals(),
  actions: {
    'inv:atualizar': ({ el }) => withLoading(el, () => atualizar({ forcar: true })),
    'inv:periodo': ({ data }) => { periodo = Number(data.p) || 0; desenhar(); },
  },
  start() {
    primeiraCarga = false;
    lista.subscribe(scope);
  },
  stop() { scope.clear(); },
  lista,
};
