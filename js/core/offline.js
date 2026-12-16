// Estado da ligação e da sincronização, sempre visível quando interessa:
//   sem rede          -> "Sem rede · o que fizeres fica guardado" (fica até a rede voltar)
//   a gravar na nuvem -> "A sincronizar…" (só se demorar mais de meio segundo, para não piscar)
//   tudo confirmado   -> "Tudo sincronizado ✓" durante 2 s (depois de ter mostrado "A sincronizar…")
// As alterações ficam sempre guardadas no telemóvel (cache do Firestore) e sobem sozinhas.
import { html } from './dom.js';
import { aoMudarSync, estadoSync } from '../services/firebase.js';

let pill = null;
let timer = null;
let atraso = null;
let mostrouSync = false;

function garantirPill() {
  if (pill) return pill;
  pill = document.createElement('div');
  pill.className = 'offline-pill';
  pill.setAttribute('role', 'status');
  pill.setAttribute('aria-live', 'polite');
  document.body.appendChild(pill);
  return pill;
}

function mostrar(estado) {
  const p = garantirPill();
  clearTimeout(timer);
  p.classList.remove('is-back', 'is-sync');
  if (estado === 'offline') {
    p.innerHTML = String(html`<i></i>Sem rede · o que fizeres fica guardado`);
    p.classList.add('is-on');
  } else if (estado === 'a-sincronizar') {
    p.innerHTML = String(html`<i></i>A sincronizar…`);
    p.classList.add('is-on', 'is-sync');
    mostrouSync = true;
  } else if (estado === 'sincronizado') {
    p.innerHTML = String(html`<i></i>Tudo sincronizado ✓`);
    p.classList.add('is-on', 'is-back');
    timer = setTimeout(() => p.classList.remove('is-on'), 2000);
  } else {
    p.innerHTML = String(html`<i></i>De volta online · a sincronizar`);
    p.classList.add('is-on', 'is-back');
    timer = setTimeout(() => p.classList.remove('is-on'), 2500);
  }
}

/** Texto do estado atual (usado nas Definições). */
export function textoSync() {
  if (!navigator.onLine) return 'Sem rede: as alterações ficam no telemóvel e sobem quando a ligação voltar.';
  if (estadoSync.estado === 'a-sincronizar') return 'A sincronizar…';
  const min = Math.round((Date.now() - estadoSync.ultimo) / 60000);
  return `Tudo sincronizado ✓${min >= 1 ? ` (última gravação há ${min} min)` : ''}`;
}

export function initOffline() {
  window.addEventListener('offline', () => mostrar('offline'));
  window.addEventListener('online', () => {
    if (estadoSync.estado === 'a-sincronizar') mostrar('a-sincronizar');
    else if (pill?.classList.contains('is-on')) mostrar('online');
  });
  if (!navigator.onLine) mostrar('offline');

  aoMudarSync(({ estado }) => {
    clearTimeout(atraso);
    if (estado === 'a-sincronizar') {
      // Sem rede o aviso "Sem rede" já diz que fica guardado; o "A sincronizar…" aparece quando a rede voltar.
      if (!navigator.onLine) return;
      atraso = setTimeout(() => mostrar('a-sincronizar'), 600);
    } else if (mostrouSync) {
      mostrouSync = false;
      mostrar('sincronizado');
    }
    const el = document.getElementById('sync-estado');
    if (el) el.textContent = textoSync();
  });
}
