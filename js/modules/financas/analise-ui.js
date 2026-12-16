// Separador "Análise" das Finanças: para onde vai o dinheiro, em gráficos simples.
// Os cálculos estão em analise.js (puro e testado); aqui só se desenha.
import { html, render, byId } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { session } from '../../core/state.js';
import { money } from '../../core/format.js';
import { analisar, tetoBonito } from './analise.js';
import { categoriaDe, subDe, categoriaEntradaDe } from './categorias.js';

let ctx = { despesas: () => [], entradas: () => [], verEntradas: () => {}, mes: () => '', irParaMes: () => {}, filtrar: () => {}, orcamento: () => ({}) };
const CHAVE_MODO = 'gn.financas.vista';
let modo = (() => { try { return localStorage.getItem(CHAVE_MODO) || 'grupo'; } catch { return 'grupo'; } })();

export function configurarAnalise(opcoes) { ctx = { ...ctx, ...opcoes }; }

const nomeMes = (ym, formato = 'short') => new Date(`${ym}-01T12:00`).toLocaleDateString('pt-PT', { month: formato }).replace('.', '');
const euros = (v) => `${Math.round(v).toLocaleString('pt-PT')} €`;
const pct = (v) => `${Math.round(Math.abs(v) * 100)}%`;

export const analiseTpl = () => html`<div id="fin-analise" class="fin-analise"></div>`;

/** Seta + percentagem. Nos gastos, subir é mau: fica a laranja; descer fica a verde. Nunca só cor. */
function variacaoTpl(v, texto) {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 0.005) return html`<span class="fa-var">${texto ? `= ${texto}` : ''}</span>`;
  const sobe = v > 0;
  return html`<span class="fa-var ${sobe ? 'fa-var--sobe' : 'fa-var--desce'}">${icon(sobe ? 'trendUp' : 'trendDown', 13)} ${pct(v)} ${texto}</span>`;
}

function kpis(a, mes) {
  const anterior = nomeMes(shift(mes, -1), 'long');
  return html`
    <div class="fa-kpis">
      <div class="fa-kpi fa-kpi--principal">
        <span class="eyebrow">Gasto em ${nomeMes(mes, 'long')}</span>
        <strong class="fa-kpi__valor">${money(a.total)}</strong>
        ${a.variacao != null ? variacaoTpl(a.variacao, `vs ${anterior}`) : html`<span class="muted small">${a.n} despesa(s)</span>`}
      </div>
      <div class="fa-kpi"><span class="eyebrow">Por dia</span><strong>${money(a.mediaDiaria)}</strong><span class="muted small">média</span></div>
      ${a.previsao != null ? html`<div class="fa-kpi"><span class="eyebrow">Previsão</span><strong>${euros(a.previsao)}</strong><span class="muted small">até ao fim do mês</span></div>` : ''}
      ${a.mediaMeses != null ? html`<div class="fa-kpi"><span class="eyebrow">Média 3 meses</span><strong>${euros(a.mediaMeses)}</strong><span class="muted small">antes deste</span></div>` : ''}
    </div>`;
}

/** Entrou / saiu / sobrou no mês (o que interessa para saber se se está a poupar). */
function balancoTpl(a) {
  if (!a.entrou) {
    return html`<div class="card glass fa-balanco fa-balanco--vazio"><span class="muted small">${icon('trendUp', 14)} Sem entradas registadas neste mês. Importa o extrato (o salário e as transferências recebidas entram sozinhos) ou regista-as em Movimentos › Entradas.</span></div>`;
  }
  const max = Math.max(a.entrou, a.total) || 1;
  const sobra = a.sobrou >= 0;
  return html`
    <div class="card glass fa-balanco">
      <div class="section-head"><h3 class="card__title">${icon('piggy', 18)} Entrou e saiu</h3>
        <button class="btn btn--small btn--glass pressable" data-action="fin:an-entradas">Ver entradas</button></div>
      <div class="fa-balanco__linha"><span>Entrou</span><span class="fa-barra fa-barra--entrou"><i style="width:${((a.entrou / max) * 100).toFixed(1)}%"></i></span><strong>${money(a.entrou)}</strong></div>
      <div class="fa-balanco__linha"><span>Gastou</span><span class="fa-barra fa-barra--saiu"><i style="width:${((a.total / max) * 100).toFixed(1)}%"></i></span><strong>${money(a.total)}</strong></div>
      <p class="fa-balanco__res ${sobra ? 'is-pos' : 'is-neg'}">${icon(sobra ? 'trendUp' : 'trendDown', 15)}
        ${sobra ? `Sobraram ${money(a.sobrou)}` : `Gastaste mais ${money(-a.sobrou)} do que entrou`}${a.taxaPoupanca != null && sobra ? ` · poupaste ${Math.round(a.taxaPoupanca * 100)}% do que entrou` : ''}</p>
      ${a.entradasPorTipo.length > 1 ? html`<p class="muted small">${a.entradasPorTipo.map((e) => `${categoriaEntradaDe(e.categoria).label}: ${money(e.total)}`).join(' · ')}</p>` : ''}
    </div>`;
}

function shift(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Barras dos últimos 6 meses (uma só cor; o mês escolhido em destaque). Tocar numa barra muda de mês. */
function evolucaoTpl(a, mes) {
  const teto = tetoBonito(Math.max(...a.evolucao.map((p) => p.total)));
  const media = a.evolucao.filter((p) => p.total > 0);
  const mediaV = media.length ? media.reduce((s, p) => s + p.total, 0) / media.length : 0;
  return html`
    <div class="card glass">
      <div class="section-head"><h3 class="card__title">${icon('chart', 18)} Últimos 6 meses</h3><span class="muted small">até ${euros(teto)}</span></div>
      <div class="fa-colunas" role="list">
        ${mediaV ? html`<span class="fa-colunas__media" style="bottom:${((mediaV / teto) * 100).toFixed(1)}%"><span>média ${euros(mediaV)}</span></span>` : ''}
        ${a.evolucao.map((p) => html`
          <button class="fa-coluna ${p.ym === mes ? 'is-atual' : ''}" role="listitem" data-action="fin:an-mes" data-ym="${p.ym}"
            aria-label="${nomeMes(p.ym, 'long')}: ${money(p.total)}" data-tip="${money(p.total)}">
            <span class="fa-coluna__barra"><i style="height:${teto ? ((p.total / teto) * 100).toFixed(1) : 0}%"></i></span>
            <span class="fa-coluna__mes">${nomeMes(p.ym)}</span>
          </button>`)}
      </div>
    </div>`;
}

function categoriasTpl(a) {
  const max = a.porCategoria[0]?.total || 1;
  const orc = ctx.orcamento() || {};
  return html`
    <div class="card glass">
      <div class="section-head"><h3 class="card__title">${icon('wallet', 18)} Para onde foi o dinheiro</h3><span class="muted small">toca para ver detalhes</span></div>
      <div class="fa-cats">
        ${a.porCategoria.map((c) => {
          const cat = categoriaDe(c.categoria);
          const limite = Number(orc[c.categoria]) || 0;
          const varMedia = c.variacao != null && Math.abs(c.variacao) >= 0.15 ? variacaoTpl(c.variacao, c.variacao > 0 ? 'acima da média' : 'abaixo da média') : '';
          return html`
            <details class="fa-cat">
              <summary class="fa-cat__linha">
                <span class="fa-cat__icon">${icon(cat.icon, 16)}</span>
                <span class="fa-cat__main">
                  <span class="fa-cat__topo"><span class="fa-cat__nome">${cat.label}</span><span class="fa-cat__valor">${money(c.total)} <span class="muted">${Math.round(c.pct * 100)}%</span></span></span>
                  <span class="fa-barra"><i style="width:${((c.total / max) * 100).toFixed(1)}%"></i></span>
                  <span class="fa-cat__extra">${c.n} despesa(s)${limite ? ` · orçamento ${money(limite)}` : ''} ${varMedia}</span>
                </span>
              </summary>
              <div class="fa-subs">
                ${c.subs.map((s) => html`
                  <button class="fa-sub pressable" data-action="fin:an-filtrar" data-cat="${c.categoria}" data-sub="${s.sub}">
                    <span class="fa-sub__nome">${s.sub ? subDe(c.categoria, s.sub)?.label || s.sub : 'Sem subcategoria'}</span>
                    <span class="fa-barra fa-barra--fina"><i style="width:${((s.total / c.total) * 100).toFixed(1)}%"></i></span>
                    <span class="fa-sub__valor">${money(s.total)}</span>
                  </button>`)}
                <button class="btn btn--small btn--glass pressable" data-action="fin:an-filtrar" data-cat="${c.categoria}" data-sub="">${icon('queue', 14)} Ver as ${c.n} despesa(s)</button>
              </div>
            </details>`;
        })}
      </div>
    </div>`;
}

function lojasTpl(a) {
  if (!a.topLojas.length) return '';
  const max = a.topLojas[0].total || 1;
  return html`
    <div class="card glass">
      <h3 class="card__title">${icon('bag', 18)} Onde gastas mais</h3>
      <div class="fa-lojas">
        ${a.topLojas.map((l, i) => html`
          <div class="fa-loja">
            <span class="fa-loja__pos">${i + 1}</span>
            <span class="fa-loja__main">
              <span class="fa-cat__topo"><span class="fa-cat__nome">${l.nome}</span><span class="fa-cat__valor">${money(l.total)}</span></span>
              <span class="fa-barra fa-barra--fina"><i style="width:${((l.total / max) * 100).toFixed(1)}%"></i></span>
              <span class="muted small">${categoriaDe(l.categoria).label} · ${l.n} vez(es)</span>
            </span>
          </div>`)}
      </div>
    </div>`;
}

function maioresTpl(a) {
  if (!a.maiores.length) return '';
  return html`
    <div class="card glass">
      <h3 class="card__title">${icon('alert', 18)} Maiores despesas</h3>
      ${a.maiores.map((e) => html`
        <div class="fa-maior">
          <span class="record__icon">${icon(categoriaDe(e.categoria).icon, 16)}</span>
          <span class="record__main"><span class="record__title">${e.descricao}</span><span class="record__meta">${String(e.data || '').split('-').reverse().slice(0, 2).join('/')} · ${categoriaDe(e.categoria).label}</span></span>
          <span class="record__value">${money(e.visto)}</span>
        </div>`)}
    </div>`;
}

export function desenharAnalise() {
  const alvo = byId('fin-analise');
  if (!alvo) return;
  const mes = ctx.mes();
  const grupo = session.members.length > 1;
  const vista = grupo ? modo : 'grupo';
  const a = analisar(ctx.despesas(), mes, {
    modo: vista, uid: session.uid, members: session.members.map((m) => m.uid), hoje: new Date().toISOString().slice(0, 10), entradas: ctx.entradas(),
  });
  render(alvo, html`
    ${grupo ? html`
      <div class="fa-vista" role="group" aria-label="Que valores mostrar">
        <button class="chip pressable ${vista === 'grupo' ? 'chip--accent' : 'chip--muted'}" data-action="fin:an-modo" data-modo="grupo">${icon('users', 13)} Grupo todo</button>
        <button class="chip pressable ${vista === 'eu' ? 'chip--accent' : 'chip--muted'}" data-action="fin:an-modo" data-modo="eu">${icon('user', 13)} Só a minha parte</button>
      </div>` : ''}
    ${a.n || a.evolucao.some((p) => p.total) ? html`
      ${kpis(a, mes)}
      ${balancoTpl(a)}
      ${evolucaoTpl(a, mes)}
      ${a.n ? html`${categoriasTpl(a)}${lojasTpl(a)}${maioresTpl(a)}` : html`<p class="muted small fa-vazio">Sem despesas em ${nomeMes(mes, 'long')}.</p>`}`
    : html`
      <div class="card glass fa-vazio">
        <p><strong>Ainda não há despesas para analisar.</strong></p>
        <p class="muted small">Importa o extrato do banco (PDF) e a app categoriza tudo sozinha.</p>
        <button class="btn btn--primary pressable" data-action="fin:extrato">${icon('file', 16)} Importar extrato</button>
      </div>`}`);
}

export const analiseActions = {
  'fin:an-modo': ({ data }) => {
    modo = data.modo === 'eu' ? 'eu' : 'grupo';
    try { localStorage.setItem(CHAVE_MODO, modo); } catch { /* sem storage */ }
    desenharAnalise();
  },
  'fin:an-mes': ({ data }) => ctx.irParaMes(data.ym),
  'fin:an-entradas': () => ctx.verEntradas(),
  'fin:an-filtrar': ({ data }) => ctx.filtrar({ categoria: data.cat, subcategoria: data.sub || '' }),
};
