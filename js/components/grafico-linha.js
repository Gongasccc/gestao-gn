// Gráfico de linha simples (SVG) com área, uma linha de referência tracejada opcional e
// cursor + caixa com os valores ao passar o dedo/rato. Sem bibliotecas.
import { html, raw } from '../core/dom.js';
import { money } from '../core/format.js';

const W = 600;
const H = 180;
const graficos = new Map();

const dataCurta = (d) => new Date(`${d}T12:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: '2-digit' });

/**
 * pontos: [{ d: 'YYYY-MM-DD', v: number, ref?: number }]
 * opcoes: { id, nome: 'Valor', nomeRef: 'Investido' }
 */
export function graficoLinhaTpl(pontos, { id, nome = 'Valor', nomeRef = '' } = {}) {
  if (pontos.length < 2) {
    return html`<p class="muted small gl-vazio">O gráfico aparece a partir do segundo dia com valores. Volta amanhã ou atualiza os valores.</p>`;
  }
  const vals = pontos.flatMap((p) => [p.v, ...(Number.isFinite(p.ref) ? [p.ref] : [])]);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const folga = (max - min) * 0.12 || max * 0.05 || 1;
  min = Math.max(0, min - folga);
  max += folga;
  const x = (i) => (i / (pontos.length - 1)) * W;
  const y = (v) => H - ((v - min) / (max - min)) * H;
  const linha = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${linha} L${W},${H} L0,${H} Z`;
  const temRef = pontos.some((p) => Number.isFinite(p.ref));
  const ref = temRef ? pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.ref ?? p.v).toFixed(1)}`).join(' ') : '';
  graficos.set(id, { pontos, nome, nomeRef });
  return html`
    <div class="gl" data-grafico="${id}">
      <div class="gl-eixo"><span>${money(max)}</span><span>${money(min)}</span></div>
      <div class="gl-area">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${nome}: de ${money(pontos[0].v)} a ${money(pontos[pontos.length - 1].v)}">
          <path class="gl-fill" d="${area}"></path>
          ${temRef ? raw(`<path class="gl-ref" d="${ref}" vector-effect="non-scaling-stroke"></path>`) : ''}
          <path class="gl-linha" d="${linha}" vector-effect="non-scaling-stroke"></path>
        </svg>
        <span class="gl-cursor" hidden></span>
        <span class="gl-ponto" hidden></span>
        <span class="gl-tip" hidden></span>
      </div>
      <div class="gl-datas"><span>${dataCurta(pontos[0].d)}</span><span>${dataCurta(pontos[pontos.length - 1].d)}</span></div>
      ${temRef ? html`<div class="gl-legenda"><span><i class="gl-legenda__linha"></i>${nome}</span><span><i class="gl-legenda__ref"></i>${nomeRef}</span></div>` : ''}
    </div>`;
}

function mover(el, ev) {
  const g = graficos.get(el.dataset.grafico);
  const area = el.querySelector('.gl-area');
  if (!g || !area) return;
  const r = area.getBoundingClientRect();
  const fx = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
  const i = Math.round(fx * (g.pontos.length - 1));
  const p = g.pontos[i];
  const vals = g.pontos.flatMap((q) => [q.v, ...(Number.isFinite(q.ref) ? [q.ref] : [])]);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const folga = (max - min) * 0.12 || max * 0.05 || 1;
  min = Math.max(0, min - folga);
  max += folga;
  const px = (i / (g.pontos.length - 1)) * r.width;
  const py = r.height - ((p.v - min) / (max - min)) * r.height;
  const [cursor, ponto, tip] = ['.gl-cursor', '.gl-ponto', '.gl-tip'].map((s) => el.querySelector(s));
  cursor.hidden = false;
  ponto.hidden = false;
  tip.hidden = false;
  cursor.style.left = `${px}px`;
  ponto.style.left = `${px}px`;
  ponto.style.top = `${py}px`;
  const dif = Number.isFinite(p.ref) ? p.v - p.ref : null;
  tip.innerHTML = `<strong>${dataCurta(p.d)}</strong><span>${g.nome}: ${money(p.v)}</span>${Number.isFinite(p.ref) ? `<span>${g.nomeRef}: ${money(p.ref)}</span><span class="${dif >= 0 ? 'is-pos' : 'is-neg'}">${dif >= 0 ? '▲ +' : '▼ '}${money(dif)}</span>` : ''}`;
  tip.style.left = `${Math.min(Math.max(px, 70), r.width - 70)}px`;
}

function esconder(el) {
  el.querySelectorAll('.gl-cursor, .gl-ponto, .gl-tip').forEach((n) => { n.hidden = true; });
}

document.addEventListener('pointermove', (ev) => {
  const el = ev.target.closest?.('[data-grafico]');
  if (el) mover(el, ev);
});
document.addEventListener('pointerdown', (ev) => {
  const el = ev.target.closest?.('[data-grafico]');
  if (el) mover(el, ev);
});
document.addEventListener('pointerout', (ev) => {
  const el = ev.target.closest?.('[data-grafico]');
  if (el && !el.contains(ev.relatedTarget)) esconder(el);
});
