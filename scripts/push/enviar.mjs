// Envio automático das notificações push do Nós (GitHub Actions, de 10 em 10 minutos).
//  1. Avisos com antecedência: documentos da casa (30/7/1 dias), calendário (véspera e próprio dia)
//     e validades da despensa. Cria a notificação na caixa de cada pessoa do espaço, com o mesmo id
//     que a app usa (js/core/alertas.js), por isso nunca aparece repetida.
//  2. Push: para cada pessoa com aparelhos registados (users/{uid}/push), envia as notificações
//     novas e por ler desde o último envio. Tokens que já não existem são apagados.
// Usa o Firebase Admin SDK com a conta de serviço do segredo FIREBASE_SERVICE_ACCOUNT.
import admin from 'firebase-admin';
import { alertaPara, REGRAS_ALERTA } from '../../js/core/alertas.js';

const APP = 'artifacts/gestao-gn-app';
const pad = (n) => String(n).padStart(2, '0');

const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!sa) {
  console.log('Sem FIREBASE_SERVICE_ACCOUNT: nada a fazer.');
  process.exit(0);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(sa)) });
const db = admin.firestore();
const messaging = admin.messaging();

// Hora de Portugal (o runner está em UTC): as datas "hoje/amanhã" contam em Lisboa.
function agoraLisboa() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { data: new Date(Number(p.year), Number(p.month) - 1, Number(p.day)), hora: Number(p.hour) % 24 };
}

const cacheMembros = new Map();
/** Quem pertence ao espaço de um documento: households/{hid}, partilhas/{sid} ou users/{uid}. */
async function membrosDe(ref) {
  const partes = ref.path.split('/');
  if (partes[0] !== 'artifacts' || partes[1] !== 'gestao-gn-app') return [];
  const [tipo, id] = [partes[2], partes[3]];
  const chave = `${tipo}/${id}`;
  if (cacheMembros.has(chave)) return cacheMembros.get(chave);
  let uids = [];
  if (tipo === 'users') uids = [id];
  else if (tipo === 'households' || tipo === 'partilhas') {
    const s = await db.doc(`${APP}/${tipo}/${id}`).get();
    uids = (tipo === 'households' ? s.get('members') : s.get('membros_uids')) || [];
  }
  cacheMembros.set(chave, uids);
  return uids;
}

function notificacao(texto, page) {
  const d = new Date();
  return {
    texto, page, lida: false, timestamp: Date.now(),
    dataStr: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`,
    horaStr: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

async function criarAvisos() {
  const { data: hoje, hora } = agoraLisboa();
  // Não acorda ninguém: os avisos do dia só são criados a partir das 8h (hora de Lisboa).
  if (hora < 8) return 0;
  let criados = 0;
  for (const col of Object.keys(REGRAS_ALERTA)) {
    const snap = await db.collectionGroup(col).get();
    for (const doc of snap.docs) {
      const a = alertaPara(col, doc.id, doc.data(), hoje);
      if (!a) continue;
      for (const uid of await membrosDe(doc.ref)) {
        try {
          // A marca garante que o aviso só se dá uma vez, mesmo que a notificação seja apagada.
          await db.doc(`${APP}/users/${uid}/avisos_enviados/${a.id}`).create({ em: Date.now() });
          await db.doc(`${APP}/users/${uid}/notifications/${a.id}`).set(notificacao(a.texto, a.page));
          criados += 1;
        } catch (e) {
          if (e.code !== 6) console.warn('aviso', col, e.message); // 6 = já existe
        }
      }
    }
  }
  return criados;
}

const INVALIDOS = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

async function enviarPush() {
  const tokens = await db.collectionGroup('push').get();
  const porPessoa = new Map();
  for (const t of tokens.docs) {
    const p = t.ref.path.split('/');
    if (p[2] !== 'users' || !t.get('token')) continue;
    const uid = p[3];
    if (!porPessoa.has(uid)) porPessoa.set(uid, []);
    porPessoa.get(uid).push(t);
  }
  let enviados = 0;
  for (const [uid, lista] of porPessoa) {
    const marca = db.doc(`${APP}/users/${uid}/config/push_envio`);
    const ultimo = (await marca.get()).get('ultimo') || Date.now() - 60 * 60 * 1000;
    const novas = await db.collection(`${APP}/users/${uid}/notifications`)
      .where('timestamp', '>', ultimo).orderBy('timestamp').limit(20).get();
    if (novas.empty) continue;
    let maior = ultimo;
    for (const n of novas.docs) {
      maior = Math.max(maior, n.get('timestamp') || 0);
      if (n.get('lida')) continue;
      for (const t of lista) {
        try {
          await messaging.send({
            token: t.get('token'),
            data: { titulo: 'Nós', texto: String(n.get('texto') || ''), page: String(n.get('page') || 'menu-notificacoes'), tag: `notif-${n.id}` },
            webpush: { headers: { Urgency: 'high', TTL: '86400' } },
            apns: { headers: { 'apns-priority': '10' } },
          });
          enviados += 1;
        } catch (e) {
          if (INVALIDOS.has(e.code)) { await t.ref.delete().catch(() => {}); console.log('token antigo apagado'); }
          else console.warn('push', e.code || e.message);
        }
      }
    }
    await marca.set({ ultimo: maior }, { merge: true });
  }
  return enviados;
}

const avisos = await criarAvisos();
const push = await enviarPush();
console.log(`Avisos criados: ${avisos} · push enviados: ${push}`);
