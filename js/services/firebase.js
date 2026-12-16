// Inicialização única do Firebase. Todos os módulos importam daqui.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  verifyBeforeUpdateEmail,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

import {
  setDoc as _setDoc, updateDoc as _updateDoc, deleteDoc as _deleteDoc, addDoc as _addDoc,
  writeBatch as _writeBatch, waitForPendingWrites,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

export {
  doc,
  getDoc,
  getDocFromCache,
  onSnapshot,
  collection,
  getDocs,
  query,
  where,
  arrayUnion,
  arrayRemove,
  orderBy,
  limit,
  serverTimestamp,
  deleteField,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

// A configuração web do Firebase é pública por natureza; a segurança vem das regras do Firestore.
const firebaseConfig = {
  apiKey: 'AIzaSyA0eKe5JypkhtfrssIie0BA5g_2QMzr5d0',
  authDomain: 'gestao-gn.firebaseapp.com',
  projectId: 'gestao-gn',
  storageBucket: 'gestao-gn.firebasestorage.app',
  // Necessário para o push (Firebase Cloud Messaging).
  messagingSenderId: '443510448711',
  appId: '1:443510448711:web:a615ebd9cf2ec549e60762',
};

export const app = initializeApp(firebaseConfig);
// Cache local persistente: a app abre e mostra os dados mesmo sem rede, e sincroniza depois.
// No iPhone a base de dados local (IndexedDB) pode ficar bloqueada e não responder; se não responder
// depressa, esta abertura usa só memória. Nada é apagado: as alterações guardadas no telemóvel
// continuam lá e são enviadas numa próxima abertura em que a base de dados responda.
const NOME_CACHE = `firestore/[DEFAULT]/${firebaseConfig.projectId}/main`;

function abreA(nome, ms) {
  return new Promise((ok) => {
    let fim = false;
    const acabar = (v) => { if (!fim) { fim = true; ok(v); } };
    setTimeout(() => acabar(false), ms);
    try {
      const r = indexedDB.open(nome); // sem versão: nunca altera a base de dados
      r.onsuccess = () => { try { r.result.close(); } catch { /* nada */ } acabar(true); };
      r.onerror = () => acabar(false);
      r.onblocked = () => acabar(false);
    } catch { acabar(false); }
  });
}

async function cacheLocalResponde() {
  if (typeof indexedDB === 'undefined') return false;
  try {
    // Só abre a base do Firestore se já existir (abrir uma que não existe criava-a vazia e estragava-a).
    const existe = indexedDB.databases
      ? (await Promise.race([indexedDB.databases(), new Promise((ok) => setTimeout(() => ok(null), 2500))]))
      : [];
    if (existe === null) return false;
    const nome = existe.some((d) => d.name === NOME_CACHE) ? NOME_CACHE : 'ninho-sonda';
    return await abreA(nome, 2500);
  } catch {
    return false;
  }
}

export const cacheLocalAtiva = await cacheLocalResponde();
if (!cacheLocalAtiva) console.warn('[firebase] base de dados local não respondeu: esta abertura usa só memória');

export const db = initializeFirestore(app, {
  localCache: cacheLocalAtiva
    ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    : memoryLocalCache(),
});
export const auth = getAuth(app);
export const APP_ID = 'gestao-gn-app';

// ---------- Estado da sincronização ----------
// Todas as escritas passam por aqui: enquanto houver alterações por chegar à nuvem o estado é
// 'a-sincronizar'; quando o servidor confirma todas, passa a 'sincronizado' (ver js/core/offline.js).
const ouvintesSync = new Set();
let escritasPorConfirmar = 0;
export const estadoSync = { estado: 'sincronizado', ultimo: Date.now() };
export function aoMudarSync(fn) { ouvintesSync.add(fn); return () => ouvintesSync.delete(fn); }
function avisarSync(estado) {
  estadoSync.estado = estado;
  if (estado === 'sincronizado') estadoSync.ultimo = Date.now();
  ouvintesSync.forEach((fn) => { try { fn(estadoSync); } catch { /* nada */ } });
}
function marcarEscrita(promessa) {
  escritasPorConfirmar += 1;
  if (escritasPorConfirmar === 1) avisarSync('a-sincronizar');
  waitForPendingWrites(db)
    .catch(() => {})
    .then(() => {
      escritasPorConfirmar = Math.max(0, escritasPorConfirmar - 1);
      if (!escritasPorConfirmar) avisarSync('sincronizado');
    });
  return promessa;
}

export const setDoc = (...a) => marcarEscrita(_setDoc(...a));
export const updateDoc = (...a) => marcarEscrita(_updateDoc(...a));
export const deleteDoc = (...a) => marcarEscrita(_deleteDoc(...a));
export const addDoc = (...a) => marcarEscrita(_addDoc(...a));
export function writeBatch(...a) {
  const b = _writeBatch(...a);
  const commit = b.commit.bind(b);
  b.commit = () => marcarEscrita(commit());
  return b;
}
