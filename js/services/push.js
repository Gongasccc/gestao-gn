// Notificações push (Firebase Cloud Messaging) para chegarem com a app fechada.
// A app regista o "endereço" deste telemóvel (token) em users/{uid}/push/{id}; o envio é feito de
// 10 em 10 minutos pelo GitHub Actions (scripts/push/enviar.mjs), que lê as notificações novas.
// Sem chave VAPID em js/config.js, tudo diz "não configurado" em vez de falhar.
import { CONFIG } from '../config.js';
import { app, setDoc, deleteDoc, getDocs } from './firebase.js';
import { userCol, userDoc } from './paths.js';
import { session } from '../core/state.js';

const MSG = 'https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js';
const CHAVE_LOCAL = 'nos:push:token';

export const pushConfigurado = () => !!CONFIG.vapidKey;

const eIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const eAppInstalada = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** ok | ios-safari | sem-suporte | bloqueadas */
export function estadoNotificacoes() {
  if (eIOS() && !eAppInstalada()) return 'ios-safari';
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'sem-suporte';
  if (Notification.permission === 'denied') return 'bloqueadas';
  return 'ok';
}

export const MENSAGENS_NOTIF = {
  'ios-safari': 'No iPhone, as notificações só funcionam com a app no ecrã principal: no Safari toca em Partilhar e depois em "Adicionar ao ecrã principal". Abre a app a partir desse ícone e ativa aqui.',
  'sem-suporte': 'Este browser não suporta notificações.',
  bloqueadas: 'As notificações estão bloqueadas. Ativa-as nas definições do telemóvel (iPhone: Definições > Notificações > Nós).',
};

async function idDoToken(token) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

const tokenLocal = () => { try { return localStorage.getItem(CHAVE_LOCAL) || ''; } catch { return ''; } };

/** Tipo de aparelho, sem nada que identifique a pessoa (para se ver a lista nas Definições). */
function aparelho() {
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/mac/i.test(ua)) return 'Mac';
  if (/win/i.test(ua)) return 'Windows';
  return 'Outro';
}

/**
 * Pede autorização e regista este aparelho para receber push.
 * Devolve { ok, push, motivo }: push=false quando só há notificações locais (sem configuração).
 */
export async function ativarPush() {
  const estado = estadoNotificacoes();
  if (estado !== 'ok') return { ok: false, motivo: MENSAGENS_NOTIF[estado] };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, motivo: 'Permissão de notificações recusada.' };
  if (!pushConfigurado()) return { ok: true, push: false, motivo: 'Push não configurado: só recebes avisos com a app aberta.' };
  try {
    const { getMessaging, getToken, isSupported } = await import(MSG);
    if (!(await isSupported())) return { ok: true, push: false, motivo: 'Este browser não suporta push com a app fechada.' };
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), { vapidKey: CONFIG.vapidKey, serviceWorkerRegistration: reg });
    if (!token) return { ok: true, push: false, motivo: 'Não foi possível obter o endereço de push.' };
    const id = await idDoToken(token);
    await setDoc(userDoc('push', id), { token, aparelho: aparelho(), atualizadoEm: Date.now() }, { merge: true });
    try { localStorage.setItem(CHAVE_LOCAL, id); } catch { /* sem armazenamento */ }
    return { ok: true, push: true };
  } catch (err) {
    const codigo = String(err?.code || err?.name || 'erro').replace(/^messaging\//, '');
    console.error('[push] ativar', err?.code || '', err?.message || err);
    return { ok: true, push: false, motivo: `O push não ficou ativo neste aparelho (só avisos com a app aberta). Código: ${codigo}` };
  }
}

/** Deixa de receber push neste aparelho. */
export async function desativarPush() {
  const id = tokenLocal();
  if (!id) return;
  try {
    if (pushConfigurado()) {
      const { getMessaging, deleteToken } = await import(MSG);
      await deleteToken(getMessaging(app)).catch(() => {});
    }
    await deleteDoc(userDoc('push', id));
  } catch (err) { console.warn('[push] desativar', err?.message || err); }
  try { localStorage.removeItem(CHAVE_LOCAL); } catch { /* nada */ }
}

/** Renova o token em silêncio ao abrir a app (os tokens mudam de vez em quando). */
export async function renovarPush() {
  if (!pushConfigurado() || !session.profile?.allowNotifications) return;
  if (estadoNotificacoes() !== 'ok' || Notification.permission !== 'granted') return;
  await ativarPush().catch(() => {});
}

export const pushAtivoAqui = () => !!tokenLocal();

/** Aparelhos com push ativo nesta conta. */
export async function aparelhosPush() {
  try {
    const s = await getDocs(userCol('push'));
    return s.docs.map((d) => ({ id: d.id, ...d.data(), token: undefined }));
  } catch { return []; }
}

/**
 * Botão de teste: mostra já uma notificação local e, com push configurado, cria uma notificação
 * na caixa que o envio automático manda para todos os aparelhos (chega em até ~10-15 min).
 */
export async function testarNotificacao() {
  const estado = estadoNotificacoes();
  if (estado !== 'ok') return { ok: false, texto: MENSAGENS_NOTIF[estado] };
  if (Notification.permission !== 'granted') {
    const p = await Notification.requestPermission();
    if (p !== 'granted') return { ok: false, texto: 'Permissão de notificações recusada.' };
  }
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('Nós · teste', {
    body: 'As notificações estão a funcionar neste aparelho ✓', icon: 'assets/brand/nos-192.png', badge: 'assets/brand/nos-192.png', tag: 'teste',
    data: { page: 'menu-definicoes' },
  });
  if (!pushConfigurado()) return { ok: true, texto: 'Notificação local enviada. O push com a app fechada não está configurado.' };
  if (!pushAtivoAqui()) return { ok: true, texto: 'Notificação local enviada. Liga "Notificações push" para receberes também com a app fechada.' };
  const { notifyUser } = await import('./notifications.js');
  await notifyUser(session.uid, 'Teste de notificação push: se vires isto com a app fechada, está tudo a funcionar ✓');
  return { ok: true, texto: 'Notificação local enviada agora. O teste por push chega em até 10-15 minutos, mesmo com a app fechada.' };
}
