// Alertas do orçamento mensal: avisa quando uma categoria (ou o total do mês) chega a 80% e a 100%.
// Função pura (testada em tests/orcamento.test.mjs).
import { totalsByCategory } from './money.js';

export const NIVEIS_ORCAMENTO = [80, 100];
const eur = (v) => `${(Math.round(v * 100) / 100).toFixed(2).replace('.', ',')} €`;

/**
 * despesas: todas as despesas; limites: { casa: 300, ..., total: 1500 }; ym: '2026-12';
 * avisados: { chave: true } já enviados. nomes: { casa: 'Casa', ... }.
 * Devolve [{ chave, nivel, texto, categoria }] dos avisos novos (só o nível mais alto de cada categoria).
 */
export function avisosOrcamento(despesas, limites, ym, avisados = {}, nomes = {}) {
  const tot = totalsByCategory(despesas, ym);
  const gasto = { ...tot, total: Object.values(tot).reduce((a, b) => a + b, 0) };
  const out = [];
  for (const [cat, lim] of Object.entries(limites || {})) {
    const limite = Number(lim) || 0;
    if (limite <= 0) continue;
    const g = gasto[cat] || 0;
    const pct = (g / limite) * 100;
    const nivel = [...NIVEIS_ORCAMENTO].reverse().find((n) => pct >= n);
    if (!nivel) continue;
    const chave = `${ym}_${cat}_${nivel}`;
    if (avisados[chave]) continue;
    const nome = cat === 'total' ? 'o orçamento do mês' : `o orçamento de ${nomes[cat] || cat}`;
    const texto = nivel >= 100
      ? `Atenção: ${nome} foi ultrapassado (${eur(g)} de ${eur(limite)}).`
      : `Já gastaram ${Math.floor(pct)}% d${nome.slice(0, 1) === 'o' ? '' : 'e '}${nome} (${eur(g)} de ${eur(limite)}).`;
    out.push({ chave, nivel, texto, categoria: cat });
  }
  return out;
}
