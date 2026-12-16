// Perfil do utilizador e Definições (tema, cor, permissões, sessão).
import { html, byId, render } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { session, emit } from '../core/state.js';
import { toast, confirmDialog, promptDialog, alertDialog } from '../core/ui.js';
import { compressImage, takeFile } from '../core/images.js';
import { applyTheme, currentTheme } from '../core/theme.js';
import { setDoc } from '../services/firebase.js';
import { profileDoc } from '../services/paths.js';
import { hasPhoto } from '../components/avatar.js';
import { logout, hasRecoveryEmail, setRecoveryEmail } from '../app/auth.js';
import { auth } from '../services/firebase.js';
import { setText } from '../core/dom.js';
import { withProgress } from '../core/ui.js';
import { textoSync } from '../core/offline.js';
import {
  estadoNotificacoes, MENSAGENS_NOTIF, pushConfigurado, pushAtivoAqui, ativarPush, desativarPush, testarNotificacao,
} from '../services/push.js';
import { registoAtivo, definirRegisto, lerErros, apagarErros, textoErros } from '../services/erros.js';
import { sincronizarPerfilPublico } from '../services/perfil-publico.js';

const saveProfile = async (data) => {
  await setDoc(profileDoc(), data, { merge: true });
  Object.assign(session.profile, data);
  if ('avatarUrl' in data || 'username' in data) sincronizarPerfilPublico().catch(() => {});
};

function drawProfile() {
  const btn = byId('profile-remove-photo');
  if (btn) btn.hidden = !hasPhoto(session.avatar);
}

function drawSettings() {
  const theme = currentTheme();
  render('theme-toggle-label', html`${icon(theme === 'light' ? 'moon' : 'sun', 18)} ${theme === 'light' ? 'Mudar para modo escuro' : 'Mudar para modo claro'}`);
  render('recovery-email-label', hasRecoveryEmail()
    ? html`${icon('check', 18)} Email de recuperação: ${auth.currentUser.email}`
    : html`${icon('shield', 18)} Adicionar email de recuperação`);
  const p = session.profile || {};
  const notif = byId('switch-notifications');
  // Só aparece ligado quando o telemóvel já deu autorização (senão o toque seguinte desligava em vez de pedir).
  const permissao = 'Notification' in window ? Notification.permission : 'sem-suporte';
  if (notif) notif.checked = !!p.allowNotifications && estadoNotificacoes() === 'ok' && permissao === 'granted';
  const PERM = { granted: 'autorizadas', denied: 'bloqueadas no telemóvel', default: 'ainda não pedidas', 'sem-suporte': 'sem suporte neste browser' };
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  setText('notif-estado', `Estado: ${PERM[permissao] || permissao} · ${standalone ? 'app do ecrã principal' : 'browser'} · push ${pushAtivoAqui() ? 'ativo neste aparelho' : 'não ativo neste aparelho'}`);
  const hint = byId('notif-hint');
  if (hint) {
    const msg = MENSAGENS_NOTIF[estadoNotificacoes()]
      || (!pushConfigurado() ? 'Push com a app fechada: não configurado (falta a chave VAPID em js/config.js). Os avisos aparecem com a app aberta.' : '')
      || (p.allowNotifications && pushAtivoAqui() ? 'Push ativo neste aparelho: recebes avisos mesmo com a app fechada (podem demorar até ~10 min).' : '');
    hint.hidden = !msg;
    hint.textContent = msg || '';
  }
  setText('sync-estado', textoSync());
  desenharErros();
}

function desenharErros() {
  const sw = byId('switch-erros');
  if (sw) sw.checked = registoAtivo();
  const lista = lerErros();
  setText('erros-contagem', lista.length ? `${lista.length} registado${lista.length === 1 ? '' : 's'}` : 'Nenhum erro registado');
  render('erros-lista', lista.slice(0, 20).map((e) => html`
    <li><small>${new Date(e.quando).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${e.pagina || '-'}${e.vezes > 1 ? ` · ×${e.vezes}` : ''}</small>${e.mensagem}</li>`));
  const acoes = byId('erros-acoes');
  if (acoes) acoes.hidden = !lista.length;
}

let backupLido = null;

export default {
  id: 'profile',
  pages: [
    {
      id: 'menu-perfil',
      width: 'medium',
      title: 'Perfil',
      template: () => html`
        <div class="profile-hero">
          <label class="profile-hero__avatar pressable" title="Alterar foto">
            <span class="avatar avatar--xl avatar--ring" data-avatar="me"></span>
            <span class="profile-hero__cam">${icon('camera', 14)}</span>
            <input type="file" accept="image/*" hidden data-change="profile:photo">
          </label>
          <h2 class="profile-hero__name" data-username="me"></h2>
          <span class="muted">Conta pessoal</span>
          <button class="btn btn--small btn--danger-soft" id="profile-remove-photo" data-action="profile:remove-photo" hidden>${icon('trash', 14)} Remover foto</button>
        </div>
        <button class="row-link glass pressable" data-action="nav:go" data-page="menu-familia">
          <span>${icon('users', 18)} Amigos</span>
          <span class="stat-num" id="profile-friends-count">0</span>
        </button>`,
      onEnter: drawProfile,
    },
    {
      id: 'menu-definicoes',
      width: 'medium',
      title: 'Definições',
      root: true,
      template: () => html`
        <button class="row-link glass pressable" data-action="nav:go" data-page="menu-casal">
          <span>${icon('users', 18)} Grupos e partilhas</span>${icon('chevronRight', 18)}
        </button>
        <div class="card glass">
          <div class="setting-row">
            <span>${icon('bell', 18)} Notificações push</span>
            <label class="switch"><input type="checkbox" id="switch-notifications" data-change="settings:notifications"><span class="switch__track"></span></label>
          </div>
          <p class="muted setting-hint" id="notif-hint" hidden></p>
          <p class="muted small setting-hint" id="notif-estado"></p>
          <button class="btn btn--small btn--glass pressable" data-action="settings:test-push">${icon('bell', 14)} Enviar notificação de teste</button>
        </div>
        <div class="card glass">
          <div class="setting-row"><span>${icon('cloud', 18)} Sincronização</span></div>
          <p class="muted setting-hint" id="sync-estado"></p>
        </div>
        <div class="card glass">
          <div class="setting-row"><span>${icon('download', 18)} Cópia de segurança</span></div>
          <p class="muted setting-hint">Exporta tudo o que tens neste espaço (grupo ativo ou pessoal), os amigos e as viagens. Repor nunca apaga nada.</p>
          <div class="desp-acoes">
            <button class="btn btn--glass pressable" data-action="settings:backup" data-formato="json">${icon('download', 16)} JSON</button>
            <button class="btn btn--glass pressable" data-action="settings:backup" data-formato="csv">${icon('download', 16)} CSV (.zip)</button>
            <label class="btn btn--glass pressable">${icon('upload', 16)} Repor
              <input type="file" accept="application/json,.json" hidden data-change="settings:restore"></label>
          </div>
        </div>
        <div class="card glass">
          <div class="setting-row"><span>${icon('shield', 18)} Privacidade do perfil</span></div>
          <p class="muted setting-hint">O teu perfil completo só tu vês. Na pesquisa e nos grupos os outros veem apenas o teu nome de utilizador e a foto.</p>
        </div>
        <div class="card glass">
          <div class="setting-row">
            <span>${icon('alert', 18)} Registo de erros</span>
            <label class="switch"><input type="checkbox" id="switch-erros" data-change="settings:erros"><span class="switch__track"></span></label>
          </div>
          <p class="muted setting-hint">Guarda neste aparelho os erros da app, sem dados pessoais, para ajudar a corrigi-los. <span id="erros-contagem"></span></p>
          <ul class="erros-lista" id="erros-lista"></ul>
          <div class="btn-row btn-row--compact" id="erros-acoes" hidden>
            <button class="btn btn--small" data-action="settings:erros-limpar">${icon('trash', 14)} Limpar</button>
            <button class="btn btn--small btn--glass" data-action="settings:erros-copiar">${icon('copy', 14)} Copiar</button>
          </div>
        </div>
        <button class="row-link glass pressable" data-action="settings:theme"><span id="theme-toggle-label"></span></button>
        <button class="row-link glass pressable" data-action="settings:recovery"><span id="recovery-email-label"></span>${icon('chevronRight', 18)}</button>
        <button class="btn btn--danger btn--block pressable" data-action="settings:logout">${icon('logout', 18)} Terminar sessão</button>`,
      onEnter: drawSettings,
    },
  ],
  actions: {
    'profile:photo': async ({ ev }) => {
      const file = takeFile(ev);
      if (!file) return;
      session.avatar = await compressImage(file, { maxSize: 400, quality: 0.8 });
      emit('avatar:refresh');
      drawProfile();
      await saveProfile({ avatarUrl: session.avatar });
      toast('Foto de perfil atualizada');
    },
    'profile:remove-photo': async () => {
      if (!(await confirmDialog('A tua foto de perfil será removida.', { title: 'Remover foto?', confirmLabel: 'Remover', danger: true }))) return;
      session.avatar = '';
      emit('avatar:refresh');
      drawProfile();
      await saveProfile({ avatarUrl: '' });
    },
    'settings:theme': async () => {
      const theme = applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
      drawSettings();
      await saveProfile({ theme });
    },
    'settings:notifications': async ({ el }) => {
      const estado = estadoNotificacoes();
      if (el.checked && estado !== 'ok') {
        el.checked = false;
        drawSettings();
        toast(MENSAGENS_NOTIF[estado], 'info', 6000);
        return;
      }
      if (el.checked) {
        el.disabled = true;
        const r = await ativarPush().finally(() => { el.disabled = false; });
        if (!r.ok) { el.checked = false; toast(r.motivo || 'Não foi possível ativar', 'error', 5000); }
        else toast(r.push ? 'Notificações push ativadas neste aparelho' : `Notificações ativadas. ${r.motivo || ''}`, 'success', 4500);
      } else {
        await desativarPush();
      }
      await saveProfile({ allowNotifications: el.checked });
      drawSettings();
    },
    'settings:recovery': async () => {
      const email = await promptDialog('Vais receber um link para confirmar. Depois disso continuas a entrar com o teu utilizador (ou com o email) e, se te esqueceres da password, recebes aqui o link para a mudar.', {
        title: 'Email de recuperação', type: 'email', placeholder: 'nome@exemplo.com', confirmLabel: 'Enviar confirmação',
      });
      if (!email) return;
      try {
        await setRecoveryEmail(email);
        alertDialog(`Enviámos um link para ${email}. Abre-o para concluir; depois disso a app pede-te para voltares a entrar.`, 'Confirma o teu email');
      } catch (err) {
        toast(err.code === 'auth/requires-recent-login' ? 'Termina sessão e volta a entrar antes de mudar o email.' : (err.message || 'Não foi possível.'), 'error', 4000);
      }
    },
    'settings:test-push': async ({ el }) => {
      el.disabled = true;
      try {
        const r = await testarNotificacao();
        toast(r.texto, r.ok ? 'success' : 'error', 6000);
      } catch (err) {
        toast('Não foi possível mostrar a notificação de teste.', 'error');
        console.warn('[push] teste', err?.message || err);
      } finally { el.disabled = false; }
    },
    'settings:backup': async ({ el, data }) => {
      const b = await import('../services/backup.js');
      const copia = await withProgress(el, (prog) => {
        prog.fase(100, 20000, 'A ler…');
        return b.gerarBackup((pct) => prog.definir(pct / 100));
      }, 'A ler…');
      const n = Object.values(copia.colecoes).reduce((s, d) => s + Object.keys(d).length, 0);
      if (data.formato === 'csv') b.descarregarCsv(copia); else b.descarregarJson(copia);
      toast(`Cópia feita: ${n} registos`);
    },
    'settings:restore': async ({ ev }) => {
      const file = ev.target.files?.[0];
      ev.target.value = '';
      if (!file) return;
      const b = await import('../services/backup.js');
      const r = await b.lerFicheiroBackup(file);
      if (!r.ok) return alertDialog(r.erro, 'Não é possível repor');
      backupLido = r.backup;
      const linhas = r.resumo.map((x) => `• ${x.caminho.replace(/^espaco\//, '').replace(/^pessoal\//, '')}: ${x.n}`).slice(0, 14).join('\n');
      const ok = await confirmDialog(
        `Cópia de ${new Date(r.backup.criadoEm).toLocaleString('pt-PT')} com ${r.total} registos:\n${linhas}${r.resumo.length > 14 ? '\n…' : ''}\n\nVai para ${session.householdId ? `o grupo "${session.household?.name || 'ativo'}"` : 'o teu espaço pessoal'}. Só são criados os registos que faltam; nada é apagado nem alterado.`,
        { title: 'Repor cópia?', confirmLabel: 'Repor' },
      );
      if (!ok) return;
      const res = await b.reporBackup(backupLido, { sobrescrever: false });
      backupLido = null;
      alertDialog(`${res.criados} registos repostos, ${res.iguais} já existiam (ficaram como estavam)${res.ignorados ? `, ${res.ignorados} ignorados` : ''}${res.erros ? `, ${res.erros} com erro` : ''}.`, 'Cópia reposta');
    },
    'settings:erros': ({ el }) => { definirRegisto(el.checked); desenharErros(); },
    'settings:erros-limpar': () => { apagarErros(); desenharErros(); },
    'settings:erros-copiar': async () => {
      try { await navigator.clipboard.writeText(textoErros()); toast('Registo copiado'); } catch { toast('Não foi possível copiar', 'error'); }
    },
    'settings:logout': async () => {
      if (await confirmDialog('Vais precisar de entrar outra vez.', { title: 'Terminar sessão?', confirmLabel: 'Sair', danger: true })) logout();
    },
  },
};
