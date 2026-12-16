// Lista genérica de registos com formulário de criar/editar num modal.
// Usada pelos módulos simples (datas, metas, desejos, casa, contas fixas…) para não repetir código.
import { html, byId, render, emptyState } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerActions } from '../core/events.js';
import { session, emit } from '../core/state.js';
import { modalTemplate, openModal, closeModal, confirmDialog, toast, withLoading } from '../core/ui.js';
import { addDoc, updateDoc, deleteDoc, setDoc, onSnapshot } from '../services/firebase.js';
import { snapToList, storageScope } from '../services/paths.js';
import { uploadDataUrl, removeFile, saveFile } from '../services/storage.js';
import { photoPickerTpl, setPhoto, getPhoto } from './photo-picker.js';
import { registarAtividade } from '../services/atividade.js';

const lists = new Map();

/**
 * Campos: { name, label, type, options, placeholder, required, default, hint }
 * type: text | textarea | number | money | date | time | select | member | members | photo | url | tel | checkbox
 * members: escolher várias pessoas do grupo (devolve uma lista de uids; vazio = todos)
 */
export function createRecordList(cfg) {
  const state = { items: [], editing: null, filter: null };
  const ids = {
    list: `rl-${cfg.key}-list`,
    modal: `rl-${cfg.key}-modal`,
    form: `rl-${cfg.key}-form`,
    del: `rl-${cfg.key}-delete`,
    title: `rl-${cfg.key}-modal-title`, // gerado pelo modalTemplate (`${modal}-title`)
  };
  const fieldId = (name) => `rl-${cfg.key}-f-${name}`;

  function memberOptions(withBoth = true) {
    const opts = session.members.map((m) => ({ value: m.uid, label: m.uid === session.uid ? `${m.name.split(' ')[0]} (eu)` : m.name.split(' ')[0] }));
    return withBoth && session.members.length > 1 ? [{ value: '', label: 'Ambos' }, ...opts] : opts;
  }

  function fieldTpl(f, value) {
    const id = fieldId(f.name);
    const v = value ?? (typeof f.default === 'function' ? f.default() : f.default) ?? '';
    const label = html`<label class="field__label" for="${id}">${f.label}</label>`;
    switch (f.type) {
      case 'textarea':
        return html`<div class="field">${label}<textarea id="${id}" class="input textarea" placeholder="${f.placeholder || ''}">${v}</textarea></div>`;
      case 'select':
      case 'member': {
        const opts = f.type === 'member' ? memberOptions(f.both !== false) : (typeof f.options === 'function' ? f.options() : f.options);
        const opt = (o) => html`<option value="${o.value}" ${String(o.value) === String(v) ? 'selected' : ''}>${o.label}</option>`;
        // Opções agrupadas: [{ group: 'Casa', options: [...] }] (ex.: categoria › subcategoria).
        return html`<div class="field">${label}<select id="${id}" class="input">${opts.map((o) => (o.group ? html`<optgroup label="${o.group}">${o.options.map(opt)}</optgroup>` : opt(o)))}</select>${f.hint ? html`<span class="field__hint">${f.hint}</span>` : ''}</div>`;
      }
      case 'members': {
        if (session.members.length < 2) return '';
        const marcados = Array.isArray(v) && v.length ? v : session.members.map((m) => m.uid);
        return html`<div class="field"><span class="field__label">${f.label}</span>
          <div class="member-chips" id="${id}">${session.members.map((m) => html`
            <label class="member-chip pressable"><input type="checkbox" value="${m.uid}" ${marcados.includes(m.uid) ? 'checked' : ''}>
              <span>${m.uid === session.uid ? `${m.name.split(' ')[0]} (eu)` : m.name.split(' ')[0]}</span></label>`)}
          </div>${f.hint ? html`<span class="field__hint">${f.hint}</span>` : ''}</div>`;
      }
      case 'photo':
        return html`<div class="field">${photoPickerTpl(id, f.label, { maxSize: f.maxSize || 1400 })}</div>`;
      case 'file': {
        const atual = v && typeof v === 'object' ? v : null;
        return html`<div class="field"><span class="field__label">${f.label}</span>
          <label class="btn btn--glass btn--block pressable rl-file">${icon('upload', 16)} <span id="${id}-nome">${atual?.name || 'Escolher ficheiro (PDF ou foto)'}</span>
            <input type="file" id="${id}" accept="${f.accept || 'image/*,application/pdf'}" hidden data-change="rl:file" data-list="${cfg.key}" data-field="${f.name}"></label>
          ${atual?.url ? html`<a class="link small" href="${atual.url}" target="_blank" rel="noopener" download="${atual.name || 'documento'}">${icon('external', 14)} Abrir o atual</a>` : ''}
          ${f.hint ? html`<span class="field__hint">${f.hint}</span>` : ''}</div>`;
      }
      case 'checkbox':
        return html`<div class="setting-row"><span>${f.label}</span><label class="switch"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}><span class="switch__track"></span></label></div>`;
      default: {
        const type = { money: 'number', number: 'number', date: 'date', time: 'time', url: 'url', tel: 'tel' }[f.type] || 'text';
        const extra = f.type === 'money' ? html`step="0.01" inputmode="decimal"` : '';
        return html`<div class="field">${label}<input type="${type}" id="${id}" class="input" value="${v}" placeholder="${f.placeholder || ''}" ${extra}>${f.hint ? html`<span class="field__hint">${f.hint}</span>` : ''}</div>`;
      }
    }
  }

  function readForm() {
    const out = {};
    for (const f of cfg.fields) {
      const el = byId(fieldId(f.name));
      if (f.type === 'photo') out[f.name] = getPhoto(fieldId(f.name));
      else if (f.type === 'file') out[f.name] = state.ficheiros?.[f.name] || state.editing?.[f.name] || null;
      else if (f.type === 'checkbox') out[f.name] = !!el?.checked;
      else if (f.type === 'members') {
        const todos = el ? [...el.querySelectorAll('input')] : [];
        const sel = todos.filter((i) => i.checked).map((i) => i.value);
        // Todos marcados (ou nenhum) = dividir por todos, também por quem entrar depois no grupo.
        out[f.name] = sel.length && sel.length < todos.length ? sel : [];
      }
      else if (f.type === 'number' || f.type === 'money') out[f.name] = el?.value === '' ? null : Number(el.value);
      else out[f.name] = (el?.value ?? '').trim();
    }
    return out;
  }

  function draw() {
    let items = cfg.filter ? state.items.filter((i) => cfg.filter(i, state.filter)) : [...state.items];
    if (cfg.sort) items.sort(cfg.sort);
    const linha = (rec) => html`
      <div class="record glass-soft pressable ${cfg.itemClass ? cfg.itemClass(rec) : ''}" data-action="rl:edit" data-list="${cfg.key}" data-id="${rec.id}">
        ${cfg.item(rec)}
      </div>`;
    // swipe: arrastar para a esquerda mostra "Apagar" (e um arrasto longo apaga logo, com "Desfazer").
    const tpl = (rec) => (cfg.swipe ? html`
      <div class="swipe" data-swipe-list="${cfg.key}" data-id="${rec.id}">
        <button class="swipe__apagar" data-action="rl:swipe-delete" data-list="${cfg.key}" data-id="${rec.id}" tabindex="-1">${icon('trash', 18)}<span>Apagar</span></button>
        ${linha(rec)}
      </div>` : linha(rec));
    let content;
    if (!items.length) content = emptyState(cfg.empty || 'Ainda não há nada aqui.', icon(cfg.emptyIcon || 'plus', 28));
    else if (cfg.group) {
      const groups = new Map();
      items.forEach((i) => { const g = cfg.group(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
      content = [...groups].map(([g, arr]) => html`<h4 class="section-title">${g}</h4>${arr.map(tpl)}`);
    } else content = items.map(tpl);
    render(ids.list, content, { stagger: !state.drawn });
    state.drawn = true;
  }

  function openForm(rec = null, prefill = {}) {
    state.editing = rec;
    state.ficheiros = {};
    byId(ids.title).textContent = rec ? (cfg.editTitle || 'Editar') : (cfg.addTitle || 'Adicionar');
    // f.get(rec): valor de um campo que não é guardado tal e qual (ex.: "categoria/subcategoria").
    render(ids.form, cfg.fields.map((f) => fieldTpl(f, rec ? (f.get ? f.get(rec) : rec[f.name]) : prefill[f.name])));
    cfg.fields.filter((f) => f.type === 'photo').forEach((f) => setPhoto(fieldId(f.name), rec?.[f.name] || ''));
    byId(ids.del).hidden = !rec;
    openModal(ids.modal);
  }

  async function save(btn) {
    const data = readForm();
    const antes = state.editing;
    let guardado = null;
    const missing = cfg.fields.find((f) => f.required && (data[f.name] === '' || data[f.name] == null));
    if (missing) return toast(`Preenche "${missing.label}".`, 'error');
    // validate(data): devolve uma mensagem de erro, ou nada se estiver tudo bem.
    const invalido = cfg.validate?.(data, state.editing);
    if (invalido) return toast(invalido, 'error');
    let falhou = false;
    await withLoading(btn, async () => {
      for (const f of cfg.fields.filter((x) => x.type === 'photo')) {
        if (data[f.name]?.startsWith('data:')) {
          const up = await uploadDataUrl(storageScope(), cfg.key, data[f.name]);
          data[f.name] = up.url;
          data[`${f.name}Path`] = up.path;
        }
      }
      for (const f of cfg.fields.filter((x) => x.type === 'file')) {
        const file = state.ficheiros?.[f.name];
        if (file instanceof File) {
          let up;
          try { up = await saveFile(storageScope(), cfg.key, file); } catch (err) {
            toast(err?.code === 'too-big' ? err.message : 'Não foi possível guardar o ficheiro.', 'error', 5000);
            falhou = true;
            return;
          }
          data[f.name] = { url: up.url, path: up.path || '', name: up.name, type: up.type || '', size: up.size || 0 };
        }
      }
      const payload = cfg.beforeSave ? cfg.beforeSave(data, state.editing) : data;
      if (state.editing) await updateDoc(cfg.docRef(state.editing.id), payload);
      else await addDoc(cfg.col(), { ...payload, createdBy: session.uid, timestamp: Date.now() });
      guardado = payload;
    });
    if (falhou) return;
    // Atividade recente do grupo (ex.: "registou a despesa Jantar · 24,00 €").
    if (!state.editing && cfg.atividade) {
      const a = cfg.atividade(data);
      if (a) registarAtividade(a.texto ?? a, typeof a === 'object' ? a : {});
    }
    closeModal(ids.modal);
    if (!guardado) return;
    // afterSave pode mostrar a sua própria mensagem (ex.: "também mudei 4 despesas da mesma loja").
    const msg = cfg.afterSave ? await Promise.resolve().then(() => cfg.afterSave(guardado, antes)).catch((e) => { console.warn('[record-list] afterSave', e); return null; }) : null;
    toast(msg || (antes ? 'Alterações guardadas' : (cfg.addedToast || 'Adicionado')));
  }

  /** Apaga sem perguntar, mas com "Desfazer" no aviso (usado pelo arrastar para a esquerda). */
  async function removeComDesfazer(id) {
    const rec = state.items.find((i) => i.id === id);
    if (!rec) return;
    const { id: _id, ...dados } = rec;
    await deleteDoc(cfg.docRef(id));
    toast(`${cfg.deletedToast || 'Apagado'}${rec.descricao || rec.nome ? `: ${rec.descricao || rec.nome}` : ''}`, 'info', 5000, {
      label: 'Desfazer',
      fn: () => setDoc(cfg.docRef(id), dados).catch(() => toast('Não foi possível desfazer.', 'error')),
    });
  }

  async function remove() {
    const rec = state.editing;
    if (!rec) return;
    const ok = await confirmDialog('Esta ação não pode ser desfeita.', { title: 'Apagar?', confirmLabel: 'Apagar', danger: true });
    if (!ok) return;
    await deleteDoc(cfg.docRef(rec.id));
    try { cfg.onDelete?.(rec); } catch { /* nada */ }
    cfg.fields.filter((f) => f.type === 'photo').forEach((f) => rec[`${f.name}Path`] && removeFile(rec[`${f.name}Path`]).catch(() => {}));
    closeModal(ids.modal);
  }

  const list = {
    cfg,
    state,
    draw,
    openForm,
    save,
    remove,
    removeComDesfazer,
    items: () => state.items,
    setFilter(v) { state.filter = v; draw(); },
    template: () => html`<div class="list" id="${ids.list}"></div>`,
    addButton: (label = cfg.addLabel || 'Adicionar') => html`
      <button class="btn btn--primary btn--block pressable" data-action="rl:new" data-list="${cfg.key}">${icon('plus', 18)} ${label}</button>`,
    modals: () => html`
      ${modalTemplate(ids.modal, cfg.addTitle || 'Adicionar', html`
        <div id="${ids.form}"></div>
        <div class="btn-row">
          <button class="btn btn--danger-soft" id="${ids.del}" data-action="rl:delete" data-list="${cfg.key}" hidden>${icon('trash', 16)}</button>
          <button class="btn" data-action="modal:close" data-modal="${ids.modal}">Cancelar</button>
          <button class="btn btn--primary" data-action="rl:save" data-list="${cfg.key}">Guardar</button>
        </div>`)}`,
    subscribe(scope) {
      state.items = [];
      state.drawn = false;
      scope.add(onSnapshot(cfg.col(), (s) => {
        state.items = snapToList(s);
        draw();
        cfg.onChange?.(state.items);
        emit('records:update', cfg.key);
      }));
    },
  };
  lists.set(cfg.key, list);
  return list;
}

registerActions({
  'rl:new': ({ data }) => lists.get(data.list)?.openForm(null, data.prefill ? JSON.parse(data.prefill) : {}),
  'rl:edit': ({ data, ev }) => {
    if (ev.target.closest('[data-action]:not([data-action="rl:edit"])')) return;
    const l = lists.get(data.list);
    const rec = l?.state.items.find((i) => i.id === data.id);
    // onOpen(rec): tocar no cartão abre outra coisa (ex.: uma página de detalhe) em vez do formulário.
    if (rec) (l.cfg.onOpen ? l.cfg.onOpen(rec) : l.openForm(rec));
  },
  'rl:save': ({ data, el }) => lists.get(data.list)?.save(el),
  'rl:delete': ({ data }) => lists.get(data.list)?.remove(),
  'rl:file': ({ data, el }) => {
    const l = lists.get(data.list);
    const file = el.files?.[0];
    if (!l || !file) return;
    l.state.ficheiros = { ...(l.state.ficheiros || {}), [data.field]: file };
    const nome = byId(`${el.id}-nome`);
    if (nome) nome.textContent = file.name;
  },
  'rl:swipe-delete': ({ data }) => lists.get(data.list)?.removeComDesfazer(data.id),
});

// ---------------------------------------------------------------------------------------------
// Arrastar para a esquerda (listas com swipe: true)
const ABERTO = 92; // largura do botão Apagar
let arrasto = null;
let ignorarClique = 0;

function fecharAbertos(excepto) {
  document.querySelectorAll('.swipe.is-aberto').forEach((s) => {
    if (s === excepto) return;
    s.classList.remove('is-aberto');
    const r = s.querySelector('.record');
    if (r) r.style.transform = '';
  });
}

document.addEventListener('pointerdown', (ev) => {
  const rec = ev.target.closest?.('.swipe > .record');
  if (!rec || ev.button > 0) { if (!ev.target.closest?.('.swipe__apagar')) fecharAbertos(); return; }
  const sw = rec.parentElement;
  fecharAbertos(sw);
  arrasto = { sw, rec, x0: ev.clientX, y0: ev.clientY, base: sw.classList.contains('is-aberto') ? -ABERTO : 0, dx: 0, eixo: null };
}, { passive: true });

document.addEventListener('pointermove', (ev) => {
  if (!arrasto) return;
  const dx = ev.clientX - arrasto.x0;
  const dy = ev.clientY - arrasto.y0;
  if (!arrasto.eixo) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    arrasto.eixo = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (arrasto.eixo === 'x') arrasto.sw.classList.add('is-a-arrastar');
  }
  if (arrasto.eixo !== 'x') return;
  arrasto.dx = dx;
  const x = Math.min(0, Math.max(arrasto.base + dx, -arrasto.sw.offsetWidth * 0.8));
  arrasto.rec.style.transform = `translateX(${x}px)`;
  arrasto.sw.classList.toggle('is-longo', x < -arrasto.sw.offsetWidth * 0.55);
});

function largar() {
  if (!arrasto) return;
  const { sw, rec, base, dx, eixo } = arrasto;
  arrasto = null;
  sw.classList.remove('is-a-arrastar', 'is-longo');
  if (eixo !== 'x') return;
  ignorarClique = Date.now();
  const x = base + dx;
  if (x < -sw.offsetWidth * 0.55) {
    // Arrasto longo: apaga logo.
    rec.style.transform = `translateX(-${sw.offsetWidth}px)`;
    sw.classList.add('is-a-sair');
    lists.get(sw.dataset.swipeList)?.removeComDesfazer(sw.dataset.id);
    return;
  }
  const abrir = x < -ABERTO / 2;
  sw.classList.toggle('is-aberto', abrir);
  rec.style.transform = abrir ? `translateX(-${ABERTO}px)` : '';
}
document.addEventListener('pointerup', largar);
document.addEventListener('pointercancel', largar);

// Depois de arrastar, o "click" que o browser envia não deve abrir a despesa.
document.addEventListener('click', (ev) => {
  if (Date.now() - ignorarClique < 350 && ev.target.closest?.('.swipe > .record')) { ev.stopPropagation(); ev.preventDefault(); }
}, true);
