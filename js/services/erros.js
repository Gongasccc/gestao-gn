// Registo de erros, só neste aparelho e sem dados pessoais: guarda o tipo de erro, a mensagem
// "limpa" (sem emails, ids, números, links com parâmetros nem texto entre aspas), o ficheiro e a
// página onde aconteceu. Pode desligar-se nas Definições, onde se vê a lista, copia e apaga.
const CHAVE = 'nos:erros';
const CHAVE_ATIVO = 'nos:erros:ativo';
const MAX = 80;
let paginaAtual = '';

export const registoAtivo = () => { try { return localStorage.getItem(CHAVE_ATIVO) !== '0'; } catch { return false; } };
export function definirRegisto(ativo) {
  try { localStorage.setItem(CHAVE_ATIVO, ativo ? '1' : '0'); } catch { /* sem armazenamento */ }
}

/** Tira tudo o que possa identificar alguém ou conter dados. Exportada para os testes. */
export function limparTexto(t) {
  return String(t ?? '')
    .replace(/https?:\/\/[^\s"')]+/g, (u) => u.split(/[?#]/)[0].replace(/\/[^/]*@[^/]*/g, '/…'))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/data:[^\s"')]+/g, '[dados]')
    .replace(/(["'«“])(?:(?!\1).){1,200}\1/g, '"…"')
    .replace(/\b[A-Za-z0-9_-]{20,}\b/g, '[id]')
    .replace(/\d{4,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

const ficheiro = (f) => String(f || '').split(/[?#]/)[0].split('/').slice(-2).join('/');

export function lerErros() {
  try { return JSON.parse(localStorage.getItem(CHAVE) || '[]'); } catch { return []; }
}

export function apagarErros() {
  try { localStorage.removeItem(CHAVE); } catch { /* nada */ }
}

export function registarErro(tipo, err, extra = {}) {
  if (!registoAtivo()) return;
  try {
    const msg = limparTexto(err?.code ? `${err.code}: ${err.message || ''}` : (err?.message || err));
    if (!msg) return;
    const lista = lerErros();
    const ultimo = lista[0];
    // O mesmo erro repetido seguido só aumenta o contador.
    if (ultimo && ultimo.mensagem === msg && ultimo.pagina === paginaAtual) {
      ultimo.vezes = (ultimo.vezes || 1) + 1;
      ultimo.quando = Date.now();
    } else {
      lista.unshift({
        quando: Date.now(),
        tipo,
        mensagem: msg,
        onde: ficheiro(extra.ficheiro || (err?.stack || '').match(/\/js\/[^\s):]+(?::\d+)?/)?.[0] || ''),
        pagina: paginaAtual,
        versao: document.querySelector('meta[name="app-version"]')?.content || '',
        vezes: 1,
      });
    }
    localStorage.setItem(CHAVE, JSON.stringify(lista.slice(0, MAX)));
  } catch { /* nunca falha por causa do registo */ }
}

/** Texto para copiar e enviar a quem está a corrigir a app. */
export function textoErros() {
  return lerErros().map((e) => `${new Date(e.quando).toLocaleString('pt-PT')} · ${e.tipo}${e.vezes > 1 ? ` ×${e.vezes}` : ''} · ${e.pagina || '-'} · ${e.onde || '-'}\n  ${e.mensagem}`).join('\n');
}

export function initErros({ aoMudarPagina } = {}) {
  window.addEventListener('error', (ev) => {
    if (ev.target && ev.target !== window && (ev.target.src || ev.target.href)) return; // imagem/recurso que não carregou
    registarErro('erro', ev.error || ev.message, { ficheiro: ev.filename ? `${ev.filename}:${ev.lineno}` : '' });
  });
  window.addEventListener('unhandledrejection', (ev) => registarErro('promessa', ev.reason));
  const original = console.error.bind(console);
  console.error = (...args) => {
    original(...args);
    const err = args.find((a) => a instanceof Error) || args.map((a) => (typeof a === 'string' ? a : a?.message || '')).join(' ');
    registarErro('consola', err);
  };
  aoMudarPagina?.((id) => { paginaAtual = id; });
}
