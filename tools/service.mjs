#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SERVER = path.join(ROOT, 'backend', 'server.mjs'), SELF = fileURLToPath(import.meta.url);
const NAME = 'agnts', LABEL = 'com.agnts.server', RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const PASSED = ['PATH', 'PORT', 'AGENT_CANVAS_DATA', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GEMINI_HOME', 'XDG_CONFIG_HOME', 'OLLAMA_HOST', 'LM_STUDIO_URL'];

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unit = (s) => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;
const passed = (env) => PASSED.filter((k) => env[k]).map((k) => [k, env[k]]);

export function plist({ node, args, env, log }) {
  const strings = [node, SERVER, ...args].map((a) => `    <string>${xml(a)}</string>`).join('\n');
  const vars = passed(env).map(([k, v]) => `    <key>${k}</key><string>${xml(v)}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>
${strings}
  </array>
  <key>EnvironmentVariables</key><dict>
${vars}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}

export function systemdUnit({ node, args, env }) {
  return `[Unit]
Description=AGNTS local server
StartLimitIntervalSec=0

[Service]
ExecStart=${[node, SERVER, ...args].map(unit).join(' ')}
${passed(env).map(([k, v]) => `Environment=${unit(`${k}=${v}`)}`).join('\n')}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
`;
}

function run(cmd, args, quiet) {
  const out = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true });
  if (out.status !== 0 && !quiet) throw new Error(`${cmd} ${args.join(' ')}\n${(out.stderr || out.stdout || out.error?.message || '').trim()}`);
  return out.status === 0;
}
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const dataDir = (env) => path.resolve(env.AGENT_CANVAS_DATA || path.join(ROOT, 'data'));

const SERVICES = {
  darwin: {
    file: () => path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`),
    on(o) {
      this.off();
      write(this.file(), plist(o));
      run('launchctl', ['bootstrap', `gui/${process.getuid()}`, this.file()]);
    },
    off() {
      run('launchctl', ['bootout', `gui/${process.getuid()}/${LABEL}`], true);
      for (let i = 0; i < 50 && run('launchctl', ['print', `gui/${process.getuid()}/${LABEL}`], true); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      fs.rmSync(this.file(), { force: true });
    },
  },
  linux: {
    file: () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd', 'user', `${NAME}.service`),
    on(o) {
      write(this.file(), systemdUnit(o));
      run('systemctl', ['--user', 'daemon-reload']);
      run('systemctl', ['--user', 'enable', NAME]);
      run('systemctl', ['--user', 'restart', NAME]);
    },
    off() {
      run('systemctl', ['--user', 'disable', '--now', NAME], true);
      fs.rmSync(this.file(), { force: true });
      run('systemctl', ['--user', 'daemon-reload'], true);
    },
  },
  win32: {
    pidFile: () => path.join(dataDir(process.env), 'service.pid'),
    on({ node, args }) {
      this.off();
      const command = [node, SELF, 'supervise', ...args];
      run('reg', ['add', RUN_KEY, '/v', NAME, '/t', 'REG_SZ', '/d', `conhost.exe --headless ${command.map((a) => `"${a}"`).join(' ')}`, '/f']);
      spawn('conhost.exe', ['--headless', ...command], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    },
    off() {
      run('reg', ['delete', RUN_KEY, '/v', NAME, '/f'], true);
      let pid = 0;
      try { pid = Number(fs.readFileSync(this.pidFile(), 'utf8')); } catch { return; }
      if (pid > 0) run('taskkill', ['/PID', String(pid), '/T', '/F'], true);
      fs.rmSync(this.pidFile(), { force: true });
    },
  },
};

function supervise(args) {
  write(SERVICES.win32.pidFile(), String(process.pid));
  let wait = 1000;
  const start = () => {
    const since = Date.now();
    spawn(process.execPath, [SERVER, ...args], { stdio: 'ignore', windowsHide: true }).on('exit', () => {
      wait = Date.now() - since > 60_000 ? 1000 : Math.min(wait * 2, 30_000);
      setTimeout(start, wait);
    });
  };
  start();
}

function main([command, ...args]) {
  if (command === 'supervise') return supervise(args);
  const service = SERVICES[process.platform];
  if (!service || !['on', 'off'].includes(command)) throw new Error('Usage: node tools/service.mjs on|off [canvas|origami]');
  if (command === 'off') {
    service.off();
    return console.log('AGNTS autostart is off and its server is stopped.');
  }
  if (args.some((a) => !['canvas', 'origami', '--demo'].includes(a))) throw new Error('Usage: node tools/service.mjs on [canvas|origami] [--demo]');
  const log = path.join(dataDir(process.env), 'service.log');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, '');
  service.on({ node: process.execPath, args, env: process.env, log });
  console.log('AGNTS now starts at login and restarts if it stops. Turn it off with: npm run off');
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
