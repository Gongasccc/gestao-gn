// Calendário partilhado: contas sem DOM nem Firebase (testadas em tests/calendario.test.mjs).
import { proximaOcorrencia, diasAte, isoDe } from '../../core/alertas.js';

export const TIPOS_EVENTO = [
  { value: 'evento', label: 'Evento', icon: 'calendar' },
  { value: 'aniversario', label: 'Aniversário', icon: 'gift' },
  { value: 'consulta', label: 'Consulta', icon: 'pill' },
  { value: 'lembrete', label: 'Lembrete', icon: 'bell' },
];
export const tipoEvento = (v) => TIPOS_EVENTO.find((t) => t.value === v) || TIPOS_EVENTO[0];

const repeteDe = (e) => (e.tipo === 'aniversario' ? 'anual' : e.repete || 'nao');

/** Todas as datas (ISO) em que o evento acontece entre inicio e fim (inclusive). */
export function datasEntre(e, inicio, fim) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e?.data || ''))) return [];
  const rep = repeteDe(e);
  if (rep === 'nao') return e.data >= inicio && e.data <= fim ? [e.data] : [];
  const out = [];
  let d = proximaOcorrencia(e.data, rep, new Date(`${inicio}T12:00:00`));
  let guarda = 0;
  while (d && d <= fim && guarda++ < 400) {
    out.push(d);
    const prox = new Date(`${d}T12:00:00`); prox.setDate(prox.getDate() + 1);
    d = proximaOcorrencia(e.data, rep, prox);
  }
  return out;
}

/** Mapa dia -> eventos desse dia, para a grelha de um intervalo. */
export function porDia(eventos, inicio, fim) {
  const m = new Map();
  for (const e of eventos) {
    for (const d of datasEntre(e, inicio, fim)) {
      if (!m.has(d)) m.set(d, []);
      m.get(d).push({ ...e, dataOc: d });
    }
  }
  for (const arr of m.values()) arr.sort((a, b) => String(a.hora || '').localeCompare(String(b.hora || '')));
  return m;
}

/** Próximos eventos (até `dias` dias), ordenados. */
export function proximos(eventos, dias = 30, hoje = new Date()) {
  const ini = isoDe(hoje);
  const f = new Date(hoje); f.setDate(f.getDate() + dias);
  const lista = [];
  for (const [d, arr] of porDia(eventos, ini, isoDe(f))) arr.forEach((e) => lista.push({ ...e, dataOc: d, dias: diasAte(d, hoje) }));
  return lista.sort((a, b) => a.dataOc.localeCompare(b.dataOc) || String(a.hora || '').localeCompare(String(b.hora || '')));
}

// ---------- .ics ----------
const escIcs = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function dobrar(linha) {
  const partes = [];
  let resto = linha;
  while (resto.length > 60) { partes.push(resto.slice(0, 60)); resto = ` ${resto.slice(60)}`; }
  partes.push(resto);
  return partes.join('\r\n');
}
const semTracos = (iso) => iso.replace(/-/g, '');
const somarDia = (iso) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + 1); return isoDe(d); };

/** Ficheiro .ics com todos os eventos (abre no Calendário do iPhone, Google, Outlook…). */
export function gerarIcs(eventos, agora = new Date()) {
  const stamp = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nos//Calendario//PT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Nós'];
  for (const e of eventos) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.data || ''))) continue;
    linhas.push('BEGIN:VEVENT', `UID:${e.id}@nos-app`, `DTSTAMP:${stamp}`);
    if (e.hora) {
      const fim = e.horaFim || `${String(Math.min(23, Number(e.hora.slice(0, 2)) + 1)).padStart(2, '0')}${e.hora.slice(3, 5)}`;
      linhas.push(`DTSTART;TZID=Europe/Lisbon:${semTracos(e.data)}T${e.hora.replace(':', '')}00`);
      linhas.push(`DTEND;TZID=Europe/Lisbon:${semTracos(e.data)}T${fim.replace(':', '')}00`);
    } else {
      linhas.push(`DTSTART;VALUE=DATE:${semTracos(e.data)}`, `DTEND;VALUE=DATE:${semTracos(somarDia(e.data))}`);
    }
    const rep = repeteDe(e);
    if (rep !== 'nao') linhas.push(`RRULE:FREQ=${{ anual: 'YEARLY', mensal: 'MONTHLY', semanal: 'WEEKLY' }[rep]}`);
    linhas.push(`SUMMARY:${escIcs(e.tipo === 'aniversario' ? `🎂 ${e.titulo}` : e.titulo)}`);
    if (e.local) linhas.push(`LOCATION:${escIcs(e.local)}`);
    if (e.notas) linhas.push(`DESCRIPTION:${escIcs(e.notas)}`);
    if (e.lembrar !== false) linhas.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escIcs(e.titulo)}`, `TRIGGER:${e.hora ? '-PT1H' : '-PT15H'}`, 'END:VALARM');
    linhas.push('END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return `${linhas.map(dobrar).join('\r\n')}\r\n`;
}
