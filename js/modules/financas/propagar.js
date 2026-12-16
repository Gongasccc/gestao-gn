// Quando mudas a categoria (ou o nome) de uma despesa, a mesma mudança vale para todas as despesas
// da mesma loja e fica aprendida para os próximos extratos. Puro (testado em tests/financas-propagar.test.mjs).
import { chaveComerciante } from '../extrato/ler.js';
import { juntar } from './categorias.js';

/** Chave da loja de uma despesa: a do extrato, ou calculada a partir da descrição. */
export function chaveDaDespesa(e) {
  if (e?.chave) return e.chave;
  return chaveComerciante(e?.descricaoBanco || e?.descricao || '');
}

/**
 * antes: a despesa como estava; depois: os campos guardados (descricao, categoria, subcategoria…).
 * Devolve { chave, atualizacoes: [{ id, campos }], regra, nome } — regra/nome a aprender (ou null).
 */
export function propagarAlteracao(despesas, antes, depois) {
  const chave = chaveDaDespesa(antes);
  const vazio = { chave, atualizacoes: [], regra: null, nome: null };
  if (!antes || !chave || chave.replace(/\s/g, '').length < 3 || antes.tipo === 'acerto') return vazio;
  const catAntes = juntar(antes.categoria || 'outros', antes.subcategoria || '');
  const catDepois = juntar(depois.categoria || antes.categoria || 'outros', depois.subcategoria ?? antes.subcategoria ?? '');
  const mudouCat = catAntes !== catDepois;
  const nomeNovo = String(depois.descricao ?? antes.descricao ?? '').trim();
  const mudouNome = !!nomeNovo && nomeNovo !== antes.descricao;
  if (!mudouCat && !mudouNome) return vazio;

  const atualizacoes = [];
  for (const e of despesas) {
    if (e.id === antes.id || e.tipo === 'acerto' || chaveDaDespesa(e) !== chave) continue;
    const campos = {};
    if (mudouCat && juntar(e.categoria || 'outros', e.subcategoria || '') !== catDepois) {
      campos.categoria = depois.categoria;
      campos.subcategoria = depois.subcategoria || '';
    }
    // Só renomeia as que tinham o mesmo nome antigo (não estraga nomes que puseste de propósito).
    if (mudouNome && e.descricao === antes.descricao) campos.descricao = nomeNovo;
    if (Object.keys(campos).length) {
      if (!e.chave) campos.chave = chave; // fica ligada à loja mesmo depois de mudar o nome
      atualizacoes.push({ id: e.id, campos });
    }
  }
  return { chave, atualizacoes, regra: mudouCat ? catDepois : null, nome: mudouNome ? nomeNovo : null };
}
