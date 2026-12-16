// Investimentos: a carteira toda num só sítio (ETF, ações, cripto, PPR, certificados, depósitos…),
// com o valor atual, quanto ganhaste ou perdeste e a evolução ao longo do tempo.
// É pessoal (users/{uid}/investimentos): os outros membros do grupo não veem.
import { html, render, byId } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { createScope } from '../../core/state.js';
import { toast, withLoading, modalTemplate, openModal, closeModal, confirmDialog } from '../../core/ui.js';
import { money, todayISO, relativeTime } from '../../core/format.js';
import { updateDoc } from '../../services/firebase.js';
import { userCol, userDoc } from '../../services/paths.js';
import { currentPage, navigate, back, refreshHeader } from '../../core/router.js';
import { createRecordList } from '../../components/record-list.js';
import { graficoLinhaTpl } from '../../components/grafico-linha.js';
import {
  TIPOS, tipoDe, ganho, valorAtual, resumoCarteira, comPonto, evolucaoCarteira, variacaoPeriodo,
  totais, temPreco, aportesEmFalta, aplicacoes, evolucaoInvestimento, proximaDoPlano, pareceIsin,
} from './calculos.js';
import { atualizarCotacoes, precosNosDias, serieDesde, FONTE_V } from './precos.js';

const scope = createScope();
const PERIODOS = [{ id: 30, label: '1M' }, { id: 182, label: '6M' }, { id: 365, label: '1A' }, { id: 0, label: 'Tudo' }];
const VALIDADE_PRECO = 15 * 60 * 1000;
let periodo = 0;
let aAtualizar = false;
let ultimaTentativa = 0;
let primeiraCarga = false;
let abertoId = null; // investimento aberto na página de detalhe
let periodoDet = 0;
const series = new Map(); // id -> { chave, serie, aCarregar, erro }
const PAG_DET = 'page-investimento';

const pctTxt = (p) => `${p >= 0 ? '+' : '−'}${Math.abs(p * 100).toLocaleString('pt-PT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
const moneySinal = (v) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v))}`;
/** Ganho/perda: seta + sinal + cor (nunca só cor). */
const varTpl = (v, p, extra = '') => html`<span class="inv-var ${v >= 0 ? 'is-pos' : 'is-neg'}">${icon(v >= 0 ? 'trendUp' : 'trendDown', 13)} ${moneySinal(v)}${p != null ? ` (${pctTxt(p)})` : ''}${extra}</span>`;

const unidadesTxt = (q) => `${Number(q).toLocaleString('pt-PT', { maximumFractionDigits: 6 })} un.`;
const dataTxt = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const arred6 = (n) => Math.round(n * 1e6) / 1e6;
/** "Estugarda às 21:58" (ou "… a 15 dez., 21:58" se não for de hoje). */
function fonteTxt(inv) {
  if (!inv.precoHora && !inv.precoEm) return '';
  const t = new Date(inv.precoHora || inv.precoEm);
  const hora = t.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const hoje = t.toDateString() === new Date().toDateString();
  return `${inv.bolsa ? `${inv.bolsa} ` : ''}${hoje ? `às ${hora}` : `a ${t.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' })}, ${hora}`}`;
}
const planoTxt = (p) => (p?.ativo && Number(p.valor) > 0 ? `${money(p.valor)}/mês, dia ${p.dia}` : '');
const planoDoForm = (data, antes) => {
  const valor = Number(data.planoValor) || 0;
  if (valor > 0) {
    const desde = data.planoDesde || antes?.plano?.desde || todayISO();
    const dia = Math.min(28, Math.max(1, Number(data.planoDia) || Number(desde.slice(8, 10)) || 1));
    return { ativo: true, valor, dia, desde };
  }
  return antes?.plano ? { ...antes.plano, ativo: false } : null;
};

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
    { name: 'nome', label: 'Nome', placeholder: 'ex: S&P 500, Vanguard FTSE All-World, Bitcoin, PPR', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', options: TIPOS, default: 'etf' },
    { name: 'simbolo', label: 'ISIN, ticker ou símbolo (para o preço automático)', placeholder: 'ex: IE00B5BMR087, VWCE.DE, AAPL, BTC',
      hint: 'ETF/ações: o ISIN é o melhor (está na app da corretora) — a app procura o preço mais recente nas bolsas até às 22h. Cripto: BTC, ETH… Vazio = valor à mão.' },
    { name: 'investido', label: 'Quanto puseste no início (€)', type: 'money', hint: 'Com comissões. Os reforços e o plano mensal juntam-se à parte. Se só tens o plano, deixa vazio.' },
    { name: 'desde', label: 'Data dessa compra', type: 'date', default: todayISO },
    { name: 'quantidade', label: 'Unidades compradas no início (opcional)', type: 'number', placeholder: 'calculado sozinho',
      hint: 'Deixa vazio: a app calcula com o preço desse dia (dinheiro ÷ preço).' },
    { name: 'planoValor', label: 'Plano automático: € por mês (opcional)', type: 'money', get: (r) => (r.plano?.ativo ? r.plano.valor : ''),
      hint: 'Ex.: 80 € todos os meses. A app junta cada mês sozinha e calcula as unidades.' },
    { name: 'planoDia', label: 'Dia do mês do plano', type: 'number', placeholder: 'ex: 2', get: (r) => r.plano?.dia ?? '' },
    { name: 'planoDesde', label: 'Plano começou em', type: 'date', get: (r) => r.plano?.desde ?? '' },
    { name: 'valorManual', label: 'Valor atual (€), se não houver preço automático', type: 'money', hint: 'Para PPR, fundos sem cotação, imobiliário… Atualiza quando vires o valor na app do banco.' },
    { name: 'taxa', label: 'Taxa de juro anual bruta (%) — só depósitos e certificados', type: 'number', hint: 'A app calcula o valor com juros compostos. Nos ETF não é preciso (a comissão já está no preço).' },
    { name: 'plataforma', label: 'Onde está', placeholder: 'ex: Trade Republic, XTB, Degiro, Binance, CGD' },
    { name: 'notas', label: 'Notas', type: 'textarea' },
  ],
  validate: (data, antes) => {
    if (!(Number(data.investido) > 0) && !(Number(data.planoValor) > 0) && !(antes?.aportes || []).some((a) => Number(a?.valor) > 0)) {
      return 'Escreve quanto puseste no início ou o valor do plano mensal.';
    }
    return '';
  },
  beforeSave: (data, antes) => {
    const { planoValor, planoDia, planoDesde, ...resto } = data;
    const out = { ...resto, simbolo: String(data.simbolo || '').trim(), investido: Number(data.investido) || 0 };
    out.plano = planoDoForm(data, antes);
    let aportes = Array.isArray(antes?.aportes) ? antes.aportes.map((a) => ({ ...a })) : [];
    if (out.valorManual !== (antes?.valorManual ?? null)) out.valorManualEm = todayISO();
    // Mudou o símbolo ou o tipo: o preço e as unidades calculadas já não valem.
    if (antes && (out.simbolo !== (antes.simbolo || '') || out.tipo !== antes.tipo)) {
      Object.assign(out, { preco: null, simboloYahoo: null, simbolosYahoo: null, fonteV: null, precoEm: null, precoHora: null, bolsa: null, variacaoDia: null, unidadesBase: null });
      aportes = aportes.map((a) => ({ ...a, unidades: a.origem === 'manual' && a.unidadesEscritas ? a.unidades : null }));
    }
    if (!antes || out.investido !== (Number(antes.investido) || 0) || out.desde !== antes.desde || Number(out.quantidade || 0) !== Number(antes.quantidade || 0)) out.unidadesBase = null;
    // O plano passou a começar mais tarde: as aplicações automáticas antes disso saem.
    if (out.plano?.desde) aportes = aportes.filter((a) => a.origem !== 'plano' || a.d >= out.plano.desde);
    out.aportes = aportes;
    const junto = { ...(antes || {}), ...out };
    out.historico = comPonto(antes?.historico, todayISO(), valorAtual(junto), totais(junto).investido);
    return out;
  },
  afterSave: () => { ultimaTentativa = 0; setTimeout(() => atualizar({ silencioso: true }), 300); return null; },
  onOpen: (inv) => abrir(inv.id),
  sort: (a, b) => valorAtual(b) - valorAtual(a),
  item: (inv) => {
    const t = tipoDe(inv.tipo);
    const g = ganho(inv);
    const { quantidade } = totais(inv);
    const meta = [t.curto || t.label, quantidade ? unidadesTxt(quantidade) : '', inv.plataforma].filter(Boolean).join(' · ');
    const linha2 = [Number.isFinite(inv.variacaoDia) && inv.variacaoDia !== null ? `Hoje ${pctTxt(inv.variacaoDia / 100)}` : '', planoTxt(inv.plano) ? `Plano ${planoTxt(inv.plano)}` : ''].filter(Boolean).join(' · ');
    return html`
      <span class="record__icon">${icon(t.icon, 18)}</span>
      <span class="record__main">
        <span class="record__title">${inv.nome}</span>
        <span class="record__meta">${meta}</span>
        ${linha2 ? html`<span class="record__meta">${linha2}</span>` : ''}
      </span>
      <span class="record__side inv-item__lado">
        <span class="record__value">${money(g.valor)}</span>
        ${g.investido ? varTpl(g.ganho, g.pct) : ''}
      </span>`;
  },
  onChange: () => {
    desenhar();
    if (currentPage() === PAG_DET) desenharDetalhe();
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

/** Calcula as unidades que faltam (dinheiro ÷ preço do dia da compra). Devolve os campos a mudar. */
async function calcularUnidades(inv) {
  if (!temPreco(inv) || !totais(inv).porCalcular) return {};
  const aportes = (inv.aportes || []).map((a) => ({ ...a }));
  const precisaBase = Number(inv.investido) > 0 && !(Number(inv.quantidade) > 0) && !(Number(inv.unidadesBase) > 0);
  const dias = [...(precisaBase ? [inv.desde || todayISO()] : []), ...aportes.filter((a) => Number(a.valor) > 0 && !(Number(a.unidades) > 0)).map((a) => a.d)];
  const precos = await precosNosDias(inv, dias);
  const campos = {};
  if (precisaBase && precos[inv.desde || todayISO()] > 0) campos.unidadesBase = arred6(Number(inv.investido) / precos[inv.desde || todayISO()]);
  let mudou = false;
  for (const a of aportes) {
    if (Number(a.valor) > 0 && !(Number(a.unidades) > 0) && precos[a.d] > 0) {
      a.unidades = arred6(Number(a.valor) / precos[a.d]);
      a.preco = Math.round(precos[a.d] * 10000) / 10000;
      mudou = true;
    }
  }
  if (mudou) campos.aportes = aportes;
  return campos;
}

/**
 * Vai buscar as cotações (ETF, ações, cripto), junta as aplicações do plano automático que já
 * aconteceram, calcula as unidades que faltam e regista o valor de hoje de cada investimento
 * (também dos que têm juros ou valor manual), para o gráfico da evolução.
 */
async function atualizar({ silencioso = false, forcar = false } = {}) {
  if (aAtualizar) return;
  const items = lista.items();
  if (!items.length) return;
  const velhos = items.filter((i) => temPreco(i) && (forcar || Date.now() - (i.precoEm || 0) > VALIDADE_PRECO
    || (pareceIsin(String(i.simbolo).trim().toUpperCase()) && i.fonteV !== FONTE_V)));
  const pendentes = items.some((i) => totais(i).porCalcular || aportesEmFalta(i, todayISO()).length);
  if (!forcar && Date.now() - ultimaTentativa < 60000 && (velhos.length || pendentes)) return;
  ultimaTentativa = Date.now();
  aAtualizar = true;
  desenhar();
  let erros = [];
  try {
    const { atualizacoes, erros: e } = velhos.length ? await atualizarCotacoes(velhos) : { atualizacoes: [], erros: [] };
    erros = e;
    const porId = new Map(atualizacoes.map((u) => [u.id, u.campos]));
    const hoje = todayISO();
    await Promise.all(items.map(async (inv) => {
      const campos = { ...(porId.get(inv.id) || {}) };
      let junto = { ...inv, ...campos };
      const novos = aportesEmFalta(junto, hoje);
      if (novos.length) {
        campos.aportes = [...(junto.aportes || []), ...novos].sort((x, y) => x.d.localeCompare(y.d));
        junto = { ...junto, aportes: campos.aportes };
      }
      try {
        const u = await calcularUnidades(junto);
        Object.assign(campos, u);
        junto = { ...junto, ...u };
      } catch (err) {
        console.warn('[investimentos] unidades', inv.nome, err);
      }
      const valor = valorAtual(junto);
      const ultimo = (inv.historico || []).at(-1);
      if (ultimo?.d === hoje && Math.abs(ultimo.v - valor) < 0.005 && !Object.keys(campos).length) return null;
      return updateDoc(userDoc('investimentos', inv.id), { ...campos, historico: comPonto(inv.historico, hoje, valor, totais(junto).investido) });
    }));
  } catch (e) {
    console.warn('[investimentos] atualizar', e);
  } finally {
    aAtualizar = false;
    desenhar();
  }
  if (erros.length && !silencioso) toast(`Não consegui o preço de: ${erros.join(', ')}. Confirma o ISIN/ticker ou põe o valor à mão.`, 'error');
  else if (!silencioso) toast('Preços atualizados');
}

// ---------------------------------------------------------------------------------------------
// Página de detalhe: o gráfico só deste investimento, os números todos e as aplicações.

const aberto = () => lista.items().find((i) => i.id === abertoId) || null;

function abrir(id) {
  abertoId = id;
  periodoDet = 0;
  navigate(PAG_DET);
}

/** Série de preços para o gráfico (pedida uma vez por sessão e por investimento). */
function carregarSerie(inv) {
  const apps = aplicacoes(inv);
  if (!temPreco(inv) || !apps.length || !apps.some((a) => a.unidades)) return null;
  const desde = apps[0].d || inv.desde;
  const chave = `${inv.simbolo}|${desde}`;
  const atual = series.get(inv.id);
  if (atual?.chave === chave) return atual;
  const reg = { chave, serie: [], aCarregar: true };
  series.set(inv.id, reg);
  serieDesde(inv, desde).then((serie) => { reg.serie = serie; }).catch(() => { reg.erro = true; }).finally(() => {
    reg.aCarregar = false;
    if (currentPage() === PAG_DET && abertoId === inv.id) desenharDetalhe();
  });
  return reg;
}

function desenharDetalhe() {
  if (!byId('inv-det')) return;
  const inv = aberto();
  if (!inv) { if (currentPage() === PAG_DET) back(); return; }
  refreshHeader();
  const t = tipoDe(inv.tipo);
  const g = ganho(inv);
  const tot = totais(inv);
  const hoje = todayISO();
  const reg = carregarSerie(inv);
  let serie = reg?.serie || [];
  // O último ponto é o preço de agora (o fecho de hoje ainda não existe).
  if (serie.length && Number(inv.preco) > 0) serie = [...serie.filter((p) => p.d < hoje), { d: hoje, p: Number(inv.preco) }];
  const evol = evolucaoInvestimento(inv, serie);
  const limite = periodoDet ? new Date(Date.now() - periodoDet * 86400000).toISOString().slice(0, 10) : '';
  const pontos = evol.filter((p) => !limite || p.d >= limite).map((p) => ({ d: p.d, v: p.valor, ref: p.investido }));
  const vp = periodoDet ? variacaoPeriodo(evol, periodoDet) : null;
  const apps = aplicacoes(inv);
  const proxima = proximaDoPlano(inv.plano, hoje);
  const precoMedio = tot.quantidade > 0 ? tot.investido / tot.quantidade : 0;
  const linhas = [
    temPreco(inv) && inv.preco ? ['Preço agora', `${money(inv.preco)}${fonteTxt(inv) ? ` · ${fonteTxt(inv)}` : ''}`] : null,
    tot.quantidade ? ['Unidades', unidadesTxt(tot.quantidade)] : null,
    precoMedio ? ['Preço médio de compra', money(precoMedio)] : null,
    ['Investido', money(tot.investido)],
    ['Valor atual', money(g.valor)],
    Number(inv.taxa) > 0 && t.auto === 'taxa' ? ['Taxa anual bruta', `${String(inv.taxa).replace('.', ',')}%`] : null,
    inv.simbolo ? ['ISIN / ticker', inv.simbolo] : null,
    inv.simboloYahoo && inv.simboloYahoo !== inv.simbolo ? ['Cotação usada', inv.simboloYahoo] : null,
    inv.plataforma ? ['Onde está', inv.plataforma] : null,
    apps[0]?.d ? ['Desde', dataTxt(apps[0].d)] : null,
  ].filter(Boolean);

  render('inv-det', html`
    <div class="card glass inv-hero">
      <span class="eyebrow">${icon(t.icon, 13)} ${t.curto || t.label}</span>
      <strong class="inv-hero__valor">${money(g.valor)}</strong>
      <div class="inv-hero__linhas">
        <span>${g.investido ? varTpl(g.ganho, g.pct, ' desde o início') : ''}</span>
        ${Number.isFinite(inv.variacaoDia) && inv.variacaoDia !== null ? html`<span class="inv-var ${inv.variacaoDia >= 0 ? 'is-pos' : 'is-neg'}">${icon(inv.variacaoDia >= 0 ? 'trendUp' : 'trendDown', 13)} ${pctTxt(inv.variacaoDia / 100)} hoje</span>` : ''}
      </div>
      ${inv.erroPreco && temPreco(inv) ? html`<span class="muted small inv-erro">${icon('alert', 13)} Último preço que não consegui ${inv.erroPrecoEm ? relativeTime(inv.erroPrecoEm) : ''}: ${inv.erroPreco}</span>` : ''}
      ${tot.porCalcular ? html`<span class="muted small">A calcular as unidades com o preço de cada dia…</span>` : ''}
    </div>

    <div class="card glass">
      <div class="section-head">
        <h3 class="card__title">${icon('chart', 18)} Evolução</h3>
        <div class="inv-periodos">${PERIODOS.map((p) => html`<button class="chip pressable ${p.id === periodoDet ? 'chip--accent' : 'chip--muted'}" data-action="inv:periodo-det" data-p="${p.id}">${p.label}</button>`)}</div>
      </div>
      ${vp ? html`<p class="small">Neste período: ${varTpl(vp.valor, vp.pct)} <span class="muted">(sem contar dinheiro novo)</span></p>` : ''}
      ${reg?.aCarregar && !serie.length ? html`<p class="muted small gl-vazio">A carregar o histórico de preços…</p>` : graficoLinhaTpl(pontos, { id: `inv-det-${inv.id}`, nome: 'Valor', nomeRef: 'Investido' })}
    </div>

    <div class="card glass">
      <h3 class="card__title">${icon('clipboard', 18)} Detalhes</h3>
      <dl class="inv-det__lista">${linhas.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    </div>

    ${inv.plano?.ativo ? html`
      <div class="card glass inv-plano">
        <h3 class="card__title">${icon('repeat', 18)} Plano automático</h3>
        <p><strong>${money(inv.plano.valor)}</strong> todos os meses, ao dia ${inv.plano.dia}${proxima ? html` · <span class="muted">próximo a ${dataTxt(proxima)}</span>` : ''}</p>
        <p class="muted small">Desde ${dataTxt(inv.plano.desde)}. Para mudar ou parar, toca no lápis.</p>
      </div>` : ''}

    <div class="card glass">
      <div class="section-head">
        <h3 class="card__title">${icon('coin', 18)} Aplicações</h3>
        <button class="btn btn--small btn--primary pressable" data-action="inv:reforcar">${icon('plus', 14)} Reforçar</button>
      </div>
      ${apps.length ? html`<div class="inv-apps">${[...apps].reverse().map((a) => html`
        <div class="inv-app">
          <span class="inv-app__main">
            <span>${dataTxt(a.d)}</span>
            <span class="muted small">${{ inicial: 'Compra inicial', plano: 'Plano automático', manual: 'Reforço' }[a.origem]}${a.unidades ? ` · ${unidadesTxt(a.unidades)} a ${money(a.valor / a.unidades)}` : temPreco(inv) ? ' · unidades por calcular' : ''}</span>
          </span>
          <strong class="inv-app__valor">${money(a.valor)}</strong>
          ${a.idx >= 0 ? html`<button class="icon-btn pressable" data-action="inv:apagar-aporte" data-idx="${a.idx}" aria-label="Apagar esta aplicação">${icon('trash', 15)}</button>` : html`<span class="inv-app__vazio"></span>`}
        </div>`)}</div>` : html`<p class="muted small">Ainda não há aplicações.</p>`}
    </div>

    ${inv.notas ? html`<div class="card glass"><h3 class="card__title">${icon('file', 18)} Notas</h3><p class="inv-notas">${inv.notas}</p></div>` : ''}`);
}

async function guardarReforco(btn) {
  const inv = aberto();
  const valor = Number(byId('inv-ref-valor').value);
  const d = byId('inv-ref-data').value || todayISO();
  const un = Number(byId('inv-ref-unidades').value);
  if (!inv) return;
  if (!(valor > 0)) { toast('Escreve quanto puseste.', 'error'); return; }
  if (d > todayISO()) { toast('A data não pode ser no futuro.', 'error'); return; }
  const aporte = { d, valor, origem: 'manual', unidades: un > 0 ? un : null, ...(un > 0 ? { unidadesEscritas: true } : {}) };
  const aportes = [...(inv.aportes || []), aporte].sort((x, y) => x.d.localeCompare(y.d));
  await withLoading(btn, async () => {
    const junto = { ...inv, aportes };
    await updateDoc(userDoc('investimentos', inv.id), { aportes, historico: comPonto(inv.historico, todayISO(), valorAtual(junto), totais(junto).investido) });
  });
  closeModal('inv-reforco-modal');
  toast(`Reforço de ${money(valor)} guardado`);
  ultimaTentativa = 0;
  setTimeout(() => atualizar({ silencioso: true }), 300);
}

async function apagarAporte(idx) {
  const inv = aberto();
  const a = inv?.aportes?.[idx];
  if (!a) return;
  const plano = a.origem === 'plano';
  const ok = await confirmDialog(plano ? 'Esta aplicação do plano não volta a ser acrescentada.' : 'O reforço deixa de contar.', { title: `Apagar ${money(a.valor)} de ${dataTxt(a.d)}?`, confirmLabel: 'Apagar', danger: true });
  if (!ok) return;
  // As do plano ficam marcadas (valor 0) para o plano não as voltar a criar.
  const aportes = (inv.aportes || []).map((x, k) => (k === idx ? (plano ? { ...x, valor: 0, unidades: null, cancelado: true } : null) : x)).filter(Boolean);
  const junto = { ...inv, aportes };
  await updateDoc(userDoc('investimentos', inv.id), { aportes, historico: comPonto(inv.historico, todayISO(), valorAtual(junto), totais(junto).investido) });
  toast('Aplicação apagada');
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
  }, {
    id: PAG_DET,
    width: 'medium',
    title: () => aberto()?.nome || 'Investimento',
    headerAction: () => html`<button class="icon-btn glass-chip pressable" data-action="inv:editar" aria-label="Editar investimento">${icon('edit', 20)}</button>`,
    template: () => html`<div id="inv-det" class="inv-det"></div>`,
    onEnter: desenharDetalhe,
  }],
  modals: () => html`
    ${lista.modals()}
    ${modalTemplate('inv-reforco-modal', 'Reforçar investimento', html`
      <div class="field">
        <label class="field__label" for="inv-ref-valor">Quanto puseste (€)</label>
        <input class="input" id="inv-ref-valor" type="number" step="0.01" inputmode="decimal" placeholder="ex: 50">
      </div>
      <div class="field">
        <label class="field__label" for="inv-ref-data">Data</label>
        <input class="input" id="inv-ref-data" type="date">
      </div>
      <div class="field">
        <label class="field__label" for="inv-ref-unidades">Unidades compradas (opcional)</label>
        <input class="input" id="inv-ref-unidades" type="number" step="any" inputmode="decimal" placeholder="calculado sozinho">
        <span class="field__hint">Deixa vazio: a app calcula com o preço desse dia.</span>
      </div>
      <div class="btn-row">
        <button class="btn" data-action="modal:close" data-modal="inv-reforco-modal">Cancelar</button>
        <button class="btn btn--primary" data-action="inv:reforco-guardar">Guardar</button>
      </div>`)}`,
  actions: {
    'inv:atualizar': ({ el }) => withLoading(el, () => atualizar({ forcar: true })),
    'inv:periodo': ({ data }) => { periodo = Number(data.p) || 0; desenhar(); },
    'inv:periodo-det': ({ data }) => { periodoDet = Number(data.p) || 0; desenharDetalhe(); },
    'inv:editar': () => { const inv = aberto(); if (inv) lista.openForm(inv); },
    'inv:reforcar': () => {
      byId('inv-ref-valor').value = aberto()?.plano?.valor || '';
      byId('inv-ref-data').value = todayISO();
      byId('inv-ref-unidades').value = '';
      openModal('inv-reforco-modal');
    },
    'inv:reforco-guardar': ({ el }) => guardarReforco(el),
    'inv:apagar-aporte': ({ data }) => apagarAporte(Number(data.idx)),
  },
  start() {
    primeiraCarga = false;
    lista.subscribe(scope);
  },
  stop() { scope.clear(); },
  lista,
};
