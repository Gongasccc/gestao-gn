// Ligação ao Google Calendar (Google Identity Services, sem servidor): cada pessoa autoriza a sua
// conta Google; a app envia os eventos do Calendário do Nós para o calendário principal dela e pode
// importar os próximos eventos de lá. O acesso dura ~1 hora e volta a ser pedido quando for preciso.
// Sem googleClientId em js/config.js diz "não configurado".
import { CONFIG } from '../config.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
let token = null;
let expira = 0;
let gisPronto = null;

export const googleConfigurado = () => !!CONFIG.googleClientId;
export const temAcesso = () => !!token && Date.now() < expira - 60000;

function carregarGis() {
  if (gisPronto) return gisPronto;
  gisPronto = new Promise((ok, falha) => {
    if (window.google?.accounts?.oauth2) return ok();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => { gisPronto = null; falha(new Error('Não foi possível carregar o Google.')); };
    document.head.appendChild(s);
  });
  return gisPronto;
}

/** Carrega o script do Google antes do toque, para a janela de autorização não ser bloqueada. */
export const prepararGis = () => carregarGis().catch(() => {});

/** Pede (ou reaproveita) o acesso ao Google Calendar. Tem de ser chamado a partir de um toque. */
export async function autorizar() {
  if (!googleConfigurado()) throw new Error('A ligação ao Google Calendar ainda não está configurada.');
  if (token && Date.now() < expira - 60000) return token;
  await carregarGis();
  return new Promise((ok, falha) => {
    const cliente = window.google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.googleClientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) return falha(new Error(r.error_description || 'Autorização recusada.'));
        token = r.access_token;
        expira = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        return ok(token);
      },
      error_callback: (e) => falha(new Error(e?.type === 'popup_closed' ? 'Janela do Google fechada.' : 'Não foi possível ligar ao Google.')),
    });
    cliente.requestAccessToken({ prompt: token ? '' : 'consent' });
  });
}

async function pedir(url, opcoes = {}) {
  const r = await fetch(url, { ...opcoes, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opcoes.headers || {}) } });
  if (r.status === 401) { token = null; throw new Error('O acesso ao Google expirou. Tenta outra vez.'); }
  if (r.status === 404 || r.status === 410) return { naoExiste: true };
  if (!r.ok) throw new Error(`Google Calendar respondeu ${r.status}.`);
  return r.status === 204 ? {} : r.json();
}

/** Converte um evento do Nós no formato do Google (dia inteiro ou com hora, em Lisboa). */
export function paraGoogle(e) {
  const tz = 'Europe/Lisbon';
  const base = {
    summary: e.tipo === 'aniversario' ? `🎂 ${e.titulo}` : e.titulo,
    location: e.local || undefined,
    description: [e.notas, 'Criado no Nós'].filter(Boolean).join('\n\n'),
    extendedProperties: { private: { nosId: e.id } },
  };
  const rec = e.tipo === 'aniversario' || e.repete === 'anual' ? 'YEARLY' : e.repete === 'mensal' ? 'MONTHLY' : e.repete === 'semanal' ? 'WEEKLY' : '';
  if (rec) base.recurrence = [`RRULE:FREQ=${rec}`];
  if (e.hora) {
    const fim = e.horaFim || `${String(Math.min(23, Number(e.hora.slice(0, 2)) + 1)).padStart(2, '0')}:${e.hora.slice(3, 5)}`;
    return { ...base, start: { dateTime: `${e.data}T${e.hora}:00`, timeZone: tz }, end: { dateTime: `${e.data}T${fim}:00`, timeZone: tz } };
  }
  const d = new Date(`${e.data}T12:00:00`); d.setDate(d.getDate() + 1);
  const amanha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { ...base, start: { date: e.data }, end: { date: amanha } };
}

/** Cria ou atualiza no Google. Devolve o id do evento no Google. */
export async function enviarEvento(e, googleId) {
  const corpo = JSON.stringify(paraGoogle(e));
  if (googleId) {
    const r = await pedir(`${API}/${encodeURIComponent(googleId)}`, { method: 'PATCH', body: corpo });
    if (!r.naoExiste) return r.id || googleId;
  }
  const r = await pedir(API, { method: 'POST', body: corpo });
  return r.id;
}

export async function apagarEvento(googleId) {
  if (!googleId) return;
  await pedir(`${API}/${encodeURIComponent(googleId)}`, { method: 'DELETE' }).catch(() => {});
}

/** Próximos eventos do Google (que não vieram do Nós), para importar. */
export async function proximosDoGoogle(dias = 90) {
  const agora = new Date();
  const ate = new Date(); ate.setDate(ate.getDate() + dias);
  const p = new URLSearchParams({ timeMin: agora.toISOString(), timeMax: ate.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
  const r = await pedir(`${API}?${p}`);
  return (r.items || [])
    .filter((g) => g.status !== 'cancelled' && !g.extendedProperties?.private?.nosId)
    .map((g) => ({
      googleId: g.id,
      titulo: g.summary || '(sem título)',
      data: (g.start?.date || g.start?.dateTime || '').slice(0, 10),
      hora: g.start?.dateTime ? new Date(g.start.dateTime).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' }) : '',
      local: g.location || '',
      notas: (g.description || '').slice(0, 1000),
    }))
    .filter((g) => g.data);
}
