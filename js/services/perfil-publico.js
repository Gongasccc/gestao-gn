// Perfis mais apertados: o perfil completo (grupos, tema, partilhas, preferências) só o próprio lê.
// Os outros só veem o cartão mínimo em public/data/perfis_min/{uid}: nome de utilizador e foto.
// Enquanto alguém ainda não abriu a versão nova (sem cartão), tenta o perfil antigo e, se as
// regras já o bloquearem, mostra só "Utilizador".
import { getDoc, setDoc, getDocs } from './firebase.js';
import { perfilMinDoc, perfisMinCol, profileDoc, snapToList } from './paths.js';
import { session } from '../core/state.js';

const cache = new Map();

export const cartaoDe = (p = {}) => ({
  uid: p.uid,
  username: String(p.username || '').slice(0, 60),
  searchName: String(p.username || '').toLowerCase().slice(0, 60),
  avatarUrl: String(p.avatarUrl || ''),
});

/** Guarda (ou atualiza) o meu cartão público. Só escreve se mudou. */
export async function sincronizarPerfilPublico(extra = {}) {
  if (!session.uid) return;
  const novo = cartaoDe({ ...session.profile, uid: session.uid, username: session.profile?.username || session.name, avatarUrl: session.avatar, ...extra });
  const chave = JSON.stringify(novo);
  if (cache.get(`eu:${session.uid}`) === chave) return;
  try {
    const atual = await getDoc(perfilMinDoc());
    if (atual.exists() && JSON.stringify(cartaoDe(atual.data())) === chave) { cache.set(`eu:${session.uid}`, chave); return; }
    await setDoc(perfilMinDoc(), novo);
    cache.set(`eu:${session.uid}`, chave);
  } catch (err) { console.warn('[perfil] cartão público', err?.code || err?.message); }
}

/** Nome e foto de outra pessoa: { uid, username, avatarUrl } (ou null). */
export async function lerPerfilPublico(uid) {
  if (!uid) return null;
  try {
    const s = await getDoc(perfilMinDoc(uid));
    if (s.exists()) return { uid, ...s.data() };
  } catch { /* tenta o antigo */ }
  try {
    const s = await getDoc(profileDoc(uid));
    if (s.exists()) { const p = s.data(); return { uid, username: p.username || '', avatarUrl: p.avatarUrl || '' }; }
  } catch { /* bloqueado pelas regras novas */ }
  return null;
}

/** Todos os cartões públicos (para a pesquisa de amigos). */
export async function listarPerfisPublicos() {
  return snapToList(await getDocs(perfisMinCol()));
}
