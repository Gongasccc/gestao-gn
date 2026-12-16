// Calendário partilhado do grupo: eventos, aniversários, consultas e lembretes.
// Dados em sharedCol('agenda') (não usar 'eventos': é o nome do antigo Calendário e a limpeza apaga-o).
// Exporta .ics e sincroniza com o Google Calendar de cada pessoa (services/google-calendar.js).
import { html, byId, render, emptyState, setText } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { createScope, session, memberName, on } from '../../core/state.js';
import { toast, withLoading } from '../../core/ui.js';
import { pad2 } from '../../core/format.js';
import { monthGrid, countdownLabel } from '../../core/dates.js';
import { isoDe } from '../../core/alertas.js';
import { createRecordList } from '../../components/record-list.js';
import { addDoc, updateDoc } from '../../services/firebase.js';
import { sharedCol, sharedDoc } from '../../services/paths.js';
import { verificarAvisos } from '../../services/avisos.js';
import { TIPOS_EVENTO, tipoEvento, porDia, proximos, gerarIcs } from './logica.js';

export const PAG_CALENDARIO = 'menu-calendario';
const COL = 'agenda';
const scope = createScope();

let mes = isoDe(new Date()).slice(0, 7);
let diaSel = isoDe(new Date());

const eventos = createRecordList({
  key: COL,
  col: () => sharedCol(COL),
  docRef: (id) => sharedDoc(COL, id),
  addTitle: 'Novo evento',
  editTitle: 'Editar evento',
  addedToast: 'Evento guardado',
  atividade: (d) => ({ texto: `marcou ${d.titulo} no calendário`, icon: 'calendar', page: PAG_CALENDARIO }),
  fields: [
    { name: 'titulo', label: 'O quê', placeholder: 'ex: Jantar com os avós, Dentista, Aniversário da Ana', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', options: TIPOS_EVENTO },
    { name: 'data', label: 'Dia', type: 'date', default: () => diaSel, required: true },
    { name: 'hora', label: 'Hora (vazio = dia inteiro)', type: 'time' },
    { name: 'horaFim', label: 'Até às', type: 'time' },
    { name: 'local', label: 'Onde', placeholder: 'opcional' },
    {
      name: 'repete', label: 'Repetir', type: 'select',
      options: [{ value: 'nao', label: 'Não repete' }, { value: 'semanal', label: 'Todas as semanas' }, { value: 'mensal', label: 'Todos os meses' }, { value: 'anual', label: 'Todos os anos' }],
      hint: 'Os aniversários repetem-se todos os anos sozinhos.',
    },
    { name: 'quem', label: 'De quem é', type: 'member' },
    { name: 'lembrar', label: 'Avisar na véspera e no próprio dia', type: 'checkbox', default: true },
    { name: 'notas', label: 'Notas', type: 'textarea' },
  ],
  beforeSave: (d) => ({ ...d, atualizadoEm: Date.now() }),
  // Apagado no Nós: apaga também do meu Google Calendar, se a ligação estiver ativa agora.
  onDelete: (rec) => { const id = rec.google?.[session.uid]?.id; if (id && google?.temAcesso()) google.apagarEvento(id); },
  item: () => '',
  onChange: (itens) => { desenhar(); verificarAvisos(COL, itens); },
});

const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const nomeMes = (ym) => capital(new Date(`${ym}-01T12:00`).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }));
const diaLongo = (iso) => capital(new Date(`${iso}T12:00`).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }));

function linhaEvento(e, { mostrarDia = false } = {}) {
  const t = tipoEvento(e.tipo);
  const quando = [mostrarDia ? countdownLabel(e.dias) : '', e.hora ? `${e.hora}${e.horaFim ? `–${e.horaFim}` : ''}` : 'Dia inteiro'].filter(Boolean).join(' · ');
  return html`
    <div class="record glass-soft pressable agenda-ev agenda-ev--${t.value}" data-action="rl:edit" data-list="${COL}" data-id="${e.id}">
      <span class="record__icon">${icon(t.icon, 18)}</span>
      <span class="record__main">
        <span class="record__title">${e.titulo}</span>
        <span class="record__meta">${quando}${e.local ? ` · ${e.local}` : ''}${e.quem ? ` · ${memberName(e.quem)}` : ''}${e.origem === 'google' ? ' · Google' : ''}</span>
      </span>
    </div>`;
}

function desenhar() {
  if (!byId('agenda-grelha')) return;
  setText('agenda-mes', nomeMes(mes));
  const [y, m] = mes.split('-').map(Number);
  const grelha = monthGrid(y, m - 1);
  const mapa = porDia(eventos.items(), grelha[0].iso, grelha[grelha.length - 1].iso);
  const hoje = isoDe(new Date());
  render('agenda-grelha', html`
    ${['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d) => html`<span class="agenda-sem">${d}</span>`)}
    ${grelha.map((c) => {
      const evs = mapa.get(c.iso) || [];
      return html`<button class="agenda-dia ${c.inMonth ? '' : 'is-fora'} ${c.iso === hoje ? 'is-hoje' : ''} ${c.iso === diaSel ? 'is-sel' : ''}" data-action="agenda:dia" data-dia="${c.iso}">
        <span>${c.date.getDate()}</span>
        <i class="agenda-pontos">${evs.slice(0, 3).map((e) => html`<b class="agenda-ponto agenda-ponto--${e.tipo || 'evento'}"></b>`)}</i>
      </button>`;
    })}`);
  const doDia = mapa.get(diaSel) || porDia(eventos.items(), diaSel, diaSel).get(diaSel) || [];
  setText('agenda-dia-titulo', diaLongo(diaSel));
  render('agenda-dia', doDia.length ? doDia.map((e) => linhaEvento(e))
    : html`<p class="muted small">Nada marcado. <button class="link" data-action="rl:new" data-list="${COL}" data-prefill='${JSON.stringify({ data: diaSel })}'>Marcar algo</button></p>`);
  const prox = proximos(eventos.items(), 30);
  render('agenda-proximos', prox.length ? prox.slice(0, 15).map((e) => linhaEvento(e, { mostrarDia: true }))
    : emptyState('Sem nada nos próximos 30 dias.', icon('calendar', 28)));
}

/** Para os Lembretes rápidos do Início: o que há nos próximos 7 dias. */
export function agendaAlertas() {
  return proximos(eventos.items(), 7).slice(0, 4).map((e) => ({
    fonte: 'Calendário', icon: tipoEvento(e.tipo).icon, tom: e.tipo === 'aniversario' ? 'amber' : 'sky',
    titulo: e.tipo === 'aniversario' ? `Aniversário: ${e.titulo}` : `${e.titulo}${e.hora ? ` · ${e.hora}` : ''}`,
    quando: countdownLabel(e.dias), peso: e.dias, page: PAG_CALENDARIO,
  }));
}

function exportarIcs() {
  const itens = eventos.items();
  if (!itens.length) return toast('Ainda não há eventos para exportar.', 'error');
  const blob = new Blob([gerarIcs(itens)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nos-calendario.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Calendário exportado (.ics)');
}

// Carregado ao abrir a página: a janela do Google tem de abrir logo a seguir ao toque (iPhone).
let google = null;
const prepararGoogle = () => import('../../services/google-calendar.js').then((g) => { google = g; if (g.googleConfigurado()) g.prepararGis?.(); }).catch(() => {});

async function sincronizarGoogle(el, escolha) {
  const g = google || await import('../../services/google-calendar.js');
  if (!g.googleConfigurado()) return toast('A ligação ao Google Calendar ainda não está configurada.', 'info', 4000);
  try {
    await g.autorizar();
  } catch (err) { return toast(err.message, 'error', 4000); }
  await withLoading(el, async () => {
    if (escolha === 'enviar') {
      let n = 0;
      for (const e of eventos.items()) {
        const meu = e.google?.[session.uid];
        if (meu?.id && (meu.em || 0) >= (e.atualizadoEm || e.timestamp || 0)) continue;
        try {
          // eslint-disable-next-line no-await-in-loop
          const id = await g.enviarEvento(e, meu?.id);
          // eslint-disable-next-line no-await-in-loop
          await updateDoc(sharedDoc(COL, e.id), { [`google.${session.uid}`]: { id, em: Date.now() } });
          n += 1;
        } catch (err) { console.warn('[agenda] google', err?.message); }
      }
      toast(n ? `${n} evento(s) enviados para o Google Calendar` : 'O Google Calendar já estava em dia');
    } else {
      const doGoogle = await g.proximosDoGoogle(90);
      const ja = new Set(eventos.items().map((e) => e.googleOrigem).filter(Boolean));
      const novos = doGoogle.filter((x) => !ja.has(x.googleId));
      for (const x of novos) {
        // eslint-disable-next-line no-await-in-loop
        await addDoc(sharedCol(COL), {
          titulo: x.titulo, tipo: 'evento', data: x.data, hora: x.hora, horaFim: '', local: x.local, notas: x.notas, repete: 'nao',
          quem: session.uid, lembrar: true, origem: 'google', googleOrigem: x.googleId,
          google: { [session.uid]: { id: x.googleId, em: Date.now() } }, createdBy: session.uid, timestamp: Date.now(), atualizadoEm: Date.now(),
        });
      }
      toast(novos.length ? `${novos.length} evento(s) importados do Google` : 'Não há eventos novos no Google');
    }
  });
}

export default {
  id: 'calendario',
  pages: [{
    id: PAG_CALENDARIO,
    title: 'Calendário',
    root: true,
    width: 'medium',
    template: () => html`
      <div class="month-switch">
        <button class="icon-btn glass-chip pressable" data-action="agenda:mes" data-step="-1" aria-label="Mês anterior">${icon('chevronLeft', 18)}</button>
        <button class="month-switch__label link" id="agenda-mes" data-action="agenda:hoje"></button>
        <button class="icon-btn glass-chip pressable" data-action="agenda:mes" data-step="1" aria-label="Mês seguinte">${icon('chevronRight', 18)}</button>
      </div>
      <div class="card glass agenda-grelha" id="agenda-grelha"></div>
      <div class="card glass">
        <div class="section-head">
          <h3 class="card__title" id="agenda-dia-titulo"></h3>
          <button class="btn btn--small btn--primary pressable" data-action="agenda:novo">${icon('plus', 14)} Marcar</button>
        </div>
        <div class="list" id="agenda-dia"></div>
      </div>
      <h4 class="section-title">Próximos 30 dias</h4>
      <div class="list" id="agenda-proximos"></div>
      <div class="desp-acoes" style="margin-top:16px">
        <button class="btn btn--glass pressable" data-action="agenda:ics">${icon('download', 16)} Exportar .ics</button>
      </div>
      <div class="card glass agenda-google">
        <h3 class="card__title">${icon('calendar', 18)} Google Calendar</h3>
        <p class="muted small">Cada pessoa liga a sua conta Google. Os eventos do Nós vão para o teu calendário e podes trazer os próximos eventos de lá.</p>
        <div class="desp-acoes">
          <button class="btn btn--glass pressable" data-action="agenda:google" data-modo="enviar">${icon('upload', 16)} Enviar para o Google</button>
          <button class="btn btn--glass pressable" data-action="agenda:google" data-modo="importar">${icon('download', 16)} Trazer do Google</button>
        </div>
      </div>`,
    onEnter: () => { desenhar(); prepararGoogle(); },
  }],
  modals: () => eventos.modals(),
  actions: {
    'agenda:mes': ({ data }) => {
      const d = new Date(`${mes}-01T12:00`); d.setMonth(d.getMonth() + Number(data.step));
      mes = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      desenhar();
    },
    'agenda:hoje': () => { diaSel = isoDe(new Date()); mes = diaSel.slice(0, 7); desenhar(); },
    'agenda:dia': ({ data }) => { diaSel = data.dia; if (diaSel.slice(0, 7) !== mes) mes = diaSel.slice(0, 7); desenhar(); },
    'agenda:novo': () => eventos.openForm(null, { data: diaSel }),
    'agenda:ics': () => exportarIcs(),
    'agenda:google': ({ el, data }) => sincronizarGoogle(el, data.modo),
  },
  start() {
    mes = isoDe(new Date()).slice(0, 7);
    diaSel = isoDe(new Date());
    eventos.subscribe(scope);
    scope.add(on('household:update', desenhar));
  },
  stop() { scope.clear(); },
};

