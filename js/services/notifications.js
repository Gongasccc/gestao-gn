import { addDoc, setDoc, getDoc } from './firebase.js';
import { otherUserCol, otherUserDoc } from './paths.js';
import { pad2 } from '../core/format.js';
import { session } from '../core/state.js';

function dadosNotificacao(texto, page) {
  const now = new Date();
  return {
    texto,
    dataStr: `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`,
    horaStr: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    lida: false,
    timestamp: Date.now(),
    ...(page ? { page } : {}),
  };
}

/** Cria uma notificação na caixa de outro utilizador (ou na minha). */
export async function notifyUser(targetUid, texto, { page = '' } = {}) {
  if (!targetUid) return;
  await addDoc(otherUserCol(targetUid, 'notifications'), dadosNotificacao(texto, page));
}

/**
 * Aviso que só se dá uma vez (mesmo que seja apagado depois): marca em users/{uid}/avisos_enviados/{id}
 * e cria a notificação com o mesmo id. O envio automático (scripts/push/enviar.mjs) usa a mesma marca.
 * Só para a minha caixa. Devolve true se o criou agora.
 */
export async function avisarUmaVez(id, texto, { page = '' } = {}) {
  if (!session.uid || !id) return false;
  try {
    const marca = otherUserDoc(session.uid, 'avisos_enviados', id);
    if ((await getDoc(marca)).exists()) return false;
    setDoc(marca, { em: Date.now() }).catch(() => {});
    setDoc(otherUserDoc(session.uid, 'notifications', id), dadosNotificacao(texto, page)).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
