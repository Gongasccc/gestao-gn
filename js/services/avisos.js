// Avisos com antecedência criados pela própria app ao abrir (documentos da casa, calendário e
// validades da despensa). O envio automático cria os mesmos avisos com a app fechada; o id é igual,
// por isso cada aviso aparece uma só vez.
import { alertaPara } from '../core/alertas.js';
import { avisarUmaVez } from './notifications.js';
import { session } from '../core/state.js';

const vistos = new Set();

export function verificarAvisos(colecao, itens) {
  if (!session.uid) return;
  setTimeout(() => {
    for (const item of itens || []) {
      const a = alertaPara(colecao, item.id, item);
      if (!a || vistos.has(a.id)) continue;
      vistos.add(a.id);
      avisarUmaVez(a.id, a.texto, { page: a.page });
    }
  }, 1500);
}

export const limparAvisosVistos = () => vistos.clear();
