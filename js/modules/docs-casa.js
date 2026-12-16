// Documentos da casa: seguros, IMI, inspeções, garantias e contratos, com a data em que vencem.
// Avisa 30, 7 e 1 dia antes (notificação + Lembretes rápidos no Início). Dados em sharedCol('docs_casa')
// (não usar 'documentos' nem 'garantias': são nomes antigos que services/limpeza.js apaga).
import { html } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { createScope, on } from '../core/state.js';
import { money } from '../core/format.js';
import { countdownLabel } from '../core/dates.js';
import { diasAte } from '../core/alertas.js';
import { createRecordList } from '../components/record-list.js';
import { sharedCol, sharedDoc } from '../services/paths.js';
import { verificarAvisos } from '../services/avisos.js';

export const PAG_DOCS = 'menu-docs-casa';
const COL = 'docs_casa';
const scope = createScope();

export const TIPOS_DOC = [
  { value: 'seguro', label: 'Seguro', icon: 'shield' },
  { value: 'imi', label: 'IMI', icon: 'home' },
  { value: 'inspecao', label: 'Inspeção', icon: 'car' },
  { value: 'garantia', label: 'Garantia', icon: 'tool' },
  { value: 'contrato', label: 'Contrato', icon: 'file' },
  { value: 'outro', label: 'Outro', icon: 'folder' },
];
const tipo = (v) => TIPOS_DOC.find((t) => t.value === v) || TIPOS_DOC[TIPOS_DOC.length - 1];

function estado(d) {
  if (!d.vence) return { cls: 'muted', txt: 'Sem data' };
  const dias = diasAte(d.vence);
  if (dias < 0) return { cls: 'over', txt: `Venceu há ${-dias} dia${dias === -1 ? '' : 's'}` };
  if (dias <= 7) return { cls: 'warn', txt: countdownLabel(dias) };
  if (dias <= 30) return { cls: 'soon', txt: countdownLabel(dias) };
  return { cls: 'ok', txt: new Date(`${d.vence}T12:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' }) };
}

const docs = createRecordList({
  key: COL,
  col: () => sharedCol(COL),
  docRef: (id) => sharedDoc(COL, id),
  addTitle: 'Novo documento',
  editTitle: 'Editar documento',
  addedToast: 'Documento guardado',
  empty: 'Junta o seguro da casa, o IMI, a inspeção do carro, as garantias… e avisamos antes de vencerem.',
  emptyIcon: 'file',
  atividade: (d) => ({ texto: `guardou o documento ${d.nome}`, icon: 'file', page: PAG_DOCS }),
  fields: [
    { name: 'nome', label: 'Nome', placeholder: 'ex: Seguro multirriscos, IMI 2026, Garantia da máquina', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', options: TIPOS_DOC },
    { name: 'vence', label: 'Vence / renova em', type: 'date', hint: 'Avisamos 30, 7 e 1 dia antes.' },
    { name: 'valor', label: 'Valor (€)', type: 'money' },
    { name: 'entidade', label: 'Entidade', placeholder: 'ex: Fidelidade, Finanças, loja' },
    { name: 'referencia', label: 'N.º da apólice / referência', placeholder: 'opcional' },
    { name: 'ficheiro', label: 'Ficheiro', type: 'file', hint: 'Até ~900 KB enquanto o Firebase Storage não estiver ativo.' },
    { name: 'notas', label: 'Notas', type: 'textarea' },
  ],
  sort: (a, b) => String(a.vence || '9999').localeCompare(String(b.vence || '9999')),
  group: (d) => {
    if (!d.vence) return 'Sem data';
    const dias = diasAte(d.vence);
    if (dias < 0) return 'Vencidos';
    if (dias <= 30) return 'A vencer nos próximos 30 dias';
    return 'Em dia';
  },
  item: (d) => {
    const e = estado(d);
    const t = tipo(d.tipo);
    return html`
      <span class="record__icon">${icon(t.icon, 18)}</span>
      <span class="record__main">
        <span class="record__title">${d.nome}</span>
        <span class="record__meta">${t.label}${d.entidade ? ` · ${d.entidade}` : ''}${d.valor ? ` · ${money(d.valor)}` : ''}${d.ficheiro?.url ? ' · 📎' : ''}</span>
      </span>
      <span class="chip doc-estado doc-estado--${e.cls}">${e.txt}</span>`;
  },
  onChange: (itens) => verificarAvisos(COL, itens),
});

/** Para os Lembretes rápidos do Início: o que vence nos próximos 30 dias (ou já venceu). */
export function docsAlertas() {
  return docs.items().filter((d) => d.vence && diasAte(d.vence) <= 30 && diasAte(d.vence) >= -30).map((d) => {
    const dias = diasAte(d.vence);
    return {
      fonte: 'Documentos', icon: tipo(d.tipo).icon, tom: dias <= 7 ? 'amber' : 'sky',
      titulo: `${tipo(d.tipo).label}: ${d.nome}`, quando: dias < 0 ? 'Vencido' : countdownLabel(dias), peso: dias, page: PAG_DOCS,
    };
  });
}

export default {
  id: 'docs-casa',
  pages: [{
    id: PAG_DOCS,
    title: 'Documentos da casa',
    root: true,
    width: 'medium',
    template: () => html`${docs.addButton('Adicionar documento')}<div style="height:12px"></div>${docs.template()}`,
    onEnter: () => docs.draw(),
  }],
  modals: () => docs.modals(),
  start() {
    docs.subscribe(scope);
    scope.add(on('household:update', () => docs.draw()));
  },
  stop() { scope.clear(); },
};

