// Atualização dos investimentos, igual na app e no servidor (GitHub Actions, de 10 em 10 minutos):
// preços, aplicações do plano automático que já aconteceram, unidades que faltam e o ponto de hoje
// no histórico. Não escreve nada: devolve os campos a guardar em cada investimento.
import { temPreco, totais, aportesEmFalta, valorAtual, comPonto, pareceIsin } from './calculos.js';
import { atualizarCotacoes, precosNosDias, FONTE_V } from './precos.js';

const arred6 = (n) => Math.round(n * 1e6) / 1e6;

/** Precisa de preço novo? (mais velho do que `validade`, ou ISIN ainda com a escolha de bolsas antiga). */
export const precisaPreco = (i, validade, agora = Date.now()) => temPreco(i)
  && (agora - (i.precoEm || 0) > validade || (pareceIsin(String(i.simbolo).trim().toUpperCase()) && i.fonteV !== FONTE_V));

/** Calcula as unidades que faltam (dinheiro ÷ preço do dia da compra). Devolve os campos a mudar. */
export async function calcularUnidades(inv, hoje) {
  if (!temPreco(inv) || !totais(inv).porCalcular) return {};
  const aportes = (inv.aportes || []).map((a) => ({ ...a }));
  const precisaBase = Number(inv.investido) > 0 && !(Number(inv.quantidade) > 0) && !(Number(inv.unidadesBase) > 0);
  const diaBase = inv.desde || hoje;
  const dias = [...(precisaBase ? [diaBase] : []), ...aportes.filter((a) => Number(a.valor) > 0 && !(Number(a.unidades) > 0)).map((a) => a.d)];
  const precos = await precosNosDias(inv, dias);
  const campos = {};
  if (precisaBase && precos[diaBase] > 0) campos.unidadesBase = arred6(Number(inv.investido) / precos[diaBase]);
  let mudou = false;
  for (const a of aportes) {
    if (Number(a.valor) > 0 && !(Number(a.unidades) > 0) && precos[a.d] > 0) {
      a.unidades = arred6(Number(a.valor) / precos[a.d]);
      a.preco = Math.round(precos[a.d] * 10000) / 10000;
      mudou = true;
    }
  }
  if (mudou) campos.aportes = aportes;
  return campos;
}

/**
 * items: investimentos de uma pessoa ({ id, ...dados }).
 * Devolve { atualizacoes: [{ id, campos }], erros: [nome] }.
 */
export async function atualizarInvestimentos(items, { hoje, validade = 15 * 60 * 1000, forcar = false, prazo = 0, origem = 'app', log = () => {} } = {}) {
  const velhos = items.filter((i) => temPreco(i) && (forcar || precisaPreco(i, validade)));
  const { atualizacoes, erros } = velhos.length ? await atualizarCotacoes(velhos, { prazo }) : { atualizacoes: [], erros: [] };
  const porId = new Map(atualizacoes.map((u) => [u.id, u.campos]));
  const out = [];
  for (const inv of items) {
    const campos = { ...(porId.get(inv.id) || {}) };
    if (campos.preco) campos.precoPor = origem;
    let junto = { ...inv, ...campos };
    const novos = aportesEmFalta(junto, hoje);
    if (novos.length) {
      campos.aportes = [...(junto.aportes || []), ...novos].sort((x, y) => x.d.localeCompare(y.d));
      junto = { ...junto, aportes: campos.aportes };
    }
    try {
      const u = await calcularUnidades(junto, hoje);
      Object.assign(campos, u);
      junto = { ...junto, ...u };
    } catch (err) {
      log(`unidades ${inv.nome}: ${err?.message || err}`);
    }
    const valor = valorAtual(junto);
    const ultimo = (inv.historico || []).at(-1);
    if (ultimo?.d === hoje && Math.abs(ultimo.v - valor) < 0.005 && !Object.keys(campos).length) continue;
    out.push({ id: inv.id, campos: { ...campos, historico: comPonto(inv.historico, hoje, valor, totais(junto).investido) } });
  }
  return { atualizacoes: out, erros };
}
