// Atualiza os investimentos de toda a gente com a app fechada (GitHub Actions, de 10 em 10 minutos):
// preços (sem precisar de proxies, porque aqui não há a limitação do browser), aplicações do plano
// automático e unidades. Usa exatamente a mesma lógica da app (js/modules/investimentos/atualizar.js).
import admin from 'firebase-admin';
import { atualizarInvestimentos } from '../../js/modules/investimentos/atualizar.js';

const APP = 'artifacts/gestao-gn-app';
const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!sa) {
  console.log('Sem FIREBASE_SERVICE_ACCOUNT: nada a fazer.');
  process.exit(0);
}
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(sa)) });
const db = admin.firestore();

const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const snap = await db.collectionGroup('investimentos').get();
const porPessoa = new Map();
for (const d of snap.docs) {
  const partes = d.ref.path.split('/');
  // artifacts/gestao-gn-app/users/{uid}/investimentos/{id}
  if (`${partes[0]}/${partes[1]}` !== APP || partes[2] !== 'users') continue;
  const uid = partes[3];
  if (!porPessoa.has(uid)) porPessoa.set(uid, []);
  porPessoa.get(uid).push({ id: d.id, ref: d.ref, ...d.data() });
}

let escritas = 0;
let falhas = 0;
for (const [, items] of porPessoa) {
  const dados = items.map(({ ref, ...resto }) => resto);
  const { atualizacoes, erros } = await atualizarInvestimentos(dados, { hoje, validade: 8 * 60 * 1000, origem: 'servidor', log: (m) => console.log(m) });
  falhas += erros.length;
  for (const u of atualizacoes) {
    const ref = items.find((i) => i.id === u.id)?.ref;
    if (!ref) continue;
    await ref.update(u.campos);
    escritas += 1;
  }
}
console.log(`Investimentos: ${snap.size} lidos, ${escritas} atualizados, ${falhas} sem preço.`);
