// Avisos com antecedência (documentos da casa, calendário, validades da despensa).
// Funções puras, sem browser nem Firebase: usadas pela app e pelo envio automático de push
// (scripts/push/enviar.mjs), para os dois criarem exatamente a mesma notificação (mesmo id = sem repetidos).

const DIA = 86400000;
const pad = (n) => String(n).padStart(2, '0');
export const isoDe = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dataDe = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); };
const inicioDia = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const diasAte = (iso, hoje = new Date()) => Math.round((dataDe(iso) - inicioDia(hoje)) / DIA);

/** Próxima data de um evento que se repete ('nao' | 'semanal' | 'mensal' | 'anual') a partir de hoje. */
export function proximaOcorrencia(iso, repete = 'nao', hoje = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const base = dataDe(iso);
  const h = inicioDia(hoje);
  if (!repete || repete === 'nao' || base >= h) return iso;
  if (repete === 'semanal') {
    const n = Math.ceil((h - base) / (7 * DIA));
    const d = new Date(base); d.setDate(base.getDate() + n * 7);
    return isoDe(d);
  }
  const passo = repete === 'anual' ? 12 : 1;
  for (let k = passo; k < 2400; k += passo) {
    const d = new Date(base.getFullYear(), base.getMonth() + k, 1);
    d.setDate(Math.min(base.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    if (d >= h) return isoDe(d);
  }
  return null;
}

/**
 * Nível de aviso: o menor dos `niveis` que já foi atingido (ex.: [30, 7, 1] e faltam 5 dias -> 7).
 * null se ainda falta mais do que o maior nível, ou se a data já passou há mais de um dia.
 */
export function nivelAviso(dias, niveis) {
  if (dias == null || dias < 0) return null;
  const ord = [...niveis].sort((a, b) => a - b);
  return ord.find((n) => dias <= n) ?? null;
}

const TIPOS_DOC = { seguro: 'Seguro', imi: 'IMI', inspecao: 'Inspeção', garantia: 'Garantia', contrato: 'Contrato', outro: 'Documento' };

/**
 * Regras de cada coleção: que data usar, quando avisar e o texto.
 * Devolvem null se não há nada a avisar hoje.
 */
export const REGRAS_ALERTA = {
  docs_casa: {
    niveis: [30, 7, 1],
    data: (d) => d.vence || null,
    texto: (d, dias) => `${TIPOS_DOC[d.tipo] || 'Documento'} «${d.nome || 'sem nome'}» ${dias === 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : `vence daqui a ${dias} dias`}.`,
    page: 'menu-docs-casa',
  },
  agenda: {
    niveis: [1, 0],
    data: (e) => (e.lembrar === false ? null : proximaOcorrencia(e.data, e.tipo === 'aniversario' ? 'anual' : e.repete)),
    texto: (e, dias) => {
      const quando = dias === 0 ? 'Hoje' : 'Amanhã';
      if (e.tipo === 'aniversario') return `${quando} é o aniversário de ${e.titulo}. 🎂`;
      return `${quando}${e.hora ? ` às ${e.hora}` : ''}: ${e.titulo}${e.local ? ` (${e.local})` : ''}.`;
    },
    page: 'menu-calendario',
  },
  despensa: {
    niveis: [3, 0],
    data: (p) => ((Number(p.quantidade) || 0) > 0 && p.validade ? p.validade : null),
    texto: (p, dias) => `${p.nome} ${dias === 0 ? 'acaba a validade hoje' : `acaba a validade daqui a ${dias} dia${dias === 1 ? '' : 's'}`}.`,
    page: 'menu-despensa',
  },
};

/**
 * Aviso a enviar hoje para um registo, ou null. O id é sempre o mesmo para o mesmo registo,
 * data e nível, por isso criar a notificação duas vezes (app + envio automático) não a repete.
 */
export function alertaPara(colecao, id, dados, hoje = new Date()) {
  const r = REGRAS_ALERTA[colecao];
  if (!r || !dados) return null;
  const iso = r.data(dados);
  if (!iso) return null;
  const dias = diasAte(iso, hoje);
  const nivel = nivelAviso(dias, r.niveis);
  if (nivel == null) return null;
  return {
    id: `alerta_${colecao}_${id}_${iso}_${nivel}`.replace(/[^\w-]/g, '_').slice(0, 140),
    texto: r.texto(dados, dias),
    page: r.page,
    dias,
    data: iso,
  };
}
