// Notificaciones de escritorio nativas para macOS, Linux y Windows, sin dependencias.
// El texto viaja como argumento o variable de entorno, nunca dentro de un comando con shell.
import { execFile } from 'node:child_process';
import { statusPhrase, ctxRatio } from '../public/status.js';

const TOOL = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', local: 'IA local' };
const WIN_PS = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$n = $x.GetElementsByTagName('text')
$n.Item(0).AppendChild($x.CreateTextNode($env:AC_TITLE)) | Out-Null
$n.Item(1).AppendChild($x.CreateTextNode($env:AC_BODY)) | Out-Null
$t = [Windows.UI.Notifications.ToastNotification]::new($x)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($t)`;

/** Devuelve { cmd, args, env } para la plataforma indicada (se puede probar sin ejecutar nada). */
export function buildCommand(platform, title, body) {
  if (platform === 'darwin') return { cmd: 'osascript', args: ['-e', 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run', title, body] };
  if (platform === 'win32') return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_PS], env: { AC_TITLE: title, AC_BODY: body } };
  return { cmd: 'notify-send', args: ['--app-name=Agent Canvas', '--', title, body] };
}

export function send(title, body, platform = process.platform) {
  const { cmd, args, env } = buildCommand(platform, String(title).slice(0, 120), String(body).slice(0, 400));
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: 15000, windowsHide: true, env: env ? { ...process.env, ...env } : process.env }, (err) => {
        if (!err) return resolve({ ok: true });
        resolve({ ok: false, error: err.code === 'ENOENT' ? (platform === 'linux' || platform === 'freebsd' ? 'Falta notify-send (paquete libnotify-bin)' : `No se encuentra ${cmd}`) : String(err.message || err).slice(0, 200) });
      });
    } catch (e) { resolve({ ok: false, error: String(e.message || e) }); }
  });
}

/** Detecta transiciones y notifica solo las nuevas (la primera pasada solo toma la referencia). */
export function createNotifier(config, sendFn = send) {
  let active = null;
  return function check(snap) {
    const cfg = config.get(), n = cfg.notify, now = Date.now();
    const cur = new Map();
    if (!snap.demo) for (const s of snap.sessions) {
      const ph = statusPhrase(s, cfg, now), ev = s.events || [];
      let key = null, group = null;
      if (ph.kind === 'waiting') { key = `${s.id}|waiting`; group = 'waiting'; }
      else if (ph.kind === 'quota') { const q = [...ev].reverse().find((e) => e.kind === 'quota'); key = `${s.id}|quota|${q ? q.t : 0}`; group = 'quota'; }
      else if (ph.kind === 'error') { const e = [...ev].reverse().find((x) => x.kind === 'err'); key = `${s.id}|error|${e ? e.t : 0}`; group = 'error'; }
      if (s.ctx && s.ctx.max && ctxRatio(s) >= cfg.notifyContext) { cur.set(`${s.id}|context`, { s, text: ctxRatio(s) >= 0.95 ? 'Necesita compactación' : `Contexto al ${Math.round(ctxRatio(s) * 100)}% de la compactación`, group: 'context' }); }
      if (key) cur.set(key, { s, text: ph.text, group });
    }
    const first = active === null, prev = active || new Set();
    active = new Set(cur.keys());
    if (first || !n.on) return [];
    const fresh = [...cur].filter(([k, v]) => !prev.has(k) && n[v.group]).map(([, v]) => v);
    if (!fresh.length) return [];
    if (fresh.length > 3) { sendFn('Agent Canvas', `${fresh.length} sesiones necesitan atención`); return fresh; }
    for (const { s, text } of fresh) sendFn(`${TOOL[s.tool] || s.tool}, ${s.project || s.title}`, text);
    return fresh;
  };
}
