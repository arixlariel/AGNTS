#!/usr/bin/env node
// Agent Canvas CLI: zero-dependency agent-facing office queries and ephemeral claims.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fmtTok } from '../shared/format.js';
import { createConfig } from './lib/config.mjs';
import { createOffice } from './lib/office.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import { dataDir } from './lib/storage.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const HELP = `Usage: agent-canvas <command> [options]

Commands:
  status                         Office overview (harnesses, projects, alerts, claims)
  brief [project]                Project details (sessions, git, files, alerts, claims)
  handoff [id]                   Session handoff packet (context, git, hierarchy, timeline)
  claim --agent <id> [options]   Reserve a file, folder, or module (ephemeral TTL)
  release [id] [options]         Release an active claim by id or filter
  claims                         List active claims
  unnamed                        Conversations still titled with a raw prompt, and what was asked in them
  name <id> "<text>"             Give one a one-line name (kept in ~/.agents/names.json, shared by every Agent app)
  help                           Show this help

Options:
  --tool <name>                  Filter by harness (claude|codex|antigravity|local)
  --project <name>               Project name
  --cwd <path>                   Project absolute path
  --active                       Only working or alerted sessions (status)
  --id <id>                      Session id (handoff) or claim id (release)
  --limit <n>                    Max timeline events for handoff (1..100, default 25)
  --agent <id>                   Agent identifier (claim/release)
  --scope <path>                 File/folder/module scope (default: *)
  --note <text>                  Short description for the claim
  --ttl <min>                    Claim TTL in minutes (1..240, default 30)
  --demo                         Use demo data
  --json                         Print raw JSON output
  -h, --help                     Show this help
`;

function fmtGit(g) {
  if (!g) return '';
  const parts = [];
  if (g.branch) parts.push(g.branch);
  if (g.dirty) parts.push(`*${g.dirty}`);
  if (g.ahead) parts.push(`+${g.ahead}`);
  if (g.behind) parts.push(`-${g.behind}`);
  return parts.length ? `[${parts.join(' ')}]` : '';
}

const claimLine = (c, where = c.scope) => `  ${c.id} ${c.agent} -> ${where} (${c.expiresInMin}m)${c.note ? ` ${c.note}` : ''}`;
const claimLines = (list, where) => (list.length ? ['Claims:', ...list.map((c) => claimLine(c, where?.(c)))] : []);
const inProject = (c) => `${c.project}:${c.scope}`;

function printStatus(st) {
  const t = st.totals;
  const lines = [`Office${st.demo ? ' (demo)' : ''}: ${t.sessions} sessions, ${t.working} working, ${t.alerts} alerts, ${t.projects} projects, ${t.claims} claims`];
  if (st.harnesses.length) {
    lines.push('Harnesses:');
    for (const h of st.harnesses) {
      const extra = [];
      if (h.quota5h?.pct != null) extra.push(`5h:${h.quota5h.pct}%`);
      if (h.quotaWeek?.pct != null) extra.push(`wk:${h.quotaWeek.pct}%`);
      if (h.tokens5h != null) extra.push(`tok5h:${fmtTok(h.tokens5h)}`);
      if (h.cacheHitPct != null) extra.push(`cache:${h.cacheHitPct}%`);
      lines.push(`  ${h.id}: ${h.sessions} (${h.working}w/${h.alerts}a)${extra.length ? ' ' + extra.join(' ') : ''}`);
    }
  }
  if (st.projects.length) {
    lines.push('Projects:');
    for (const p of st.projects) {
      const parts = [p.project];
      const git = fmtGit(p.git);
      if (git) parts.push(git);
      parts.push(`[${p.tools.join(',')}]`, `${p.sessions}s`);
      if (p.working) parts.push(`${p.working}w`);
      if (p.alerts) parts.push(`${p.alerts}a`);
      if (p.claims) parts.push(`${p.claims}c`);
      lines.push(`  ${parts.join(' ')}`);
    }
  }
  if (st.alerts.length) {
    lines.push('Alerts:');
    for (const a of st.alerts) lines.push(`  [${a.status}] ${a.tool}/${a.project}: ${a.title} (${a.id})`);
  }
  lines.push(...claimLines(st.claims, inProject));
  console.log(lines.join('\n'));
}

function printBrief(b) {
  const git = fmtGit(b.git);
  const lines = [`Project: ${b.project}${git ? ' ' + git : ''}${b.cwd ? ` (${b.cwd})` : ''}`];
  lines.push(`Sessions: ${b.counts.total} total, ${b.counts.working} working, ${b.counts.alerts} alerts, ${b.counts.claims} claims`);
  for (const s of b.sessions) {
    lines.push(`  ${s.state}${s.status ? `/${s.status}` : ''} ${s.tool} ${s.id} - ${s.title}${s.ctx ? ` ctx:${s.ctx.pct}%` : ''}`);
  }
  if (b.recentFiles.length) lines.push(`Recent files: ${b.recentFiles.slice(0, 12).join(', ')}`);
  lines.push(...claimLines(b.claims));
  console.log(lines.join('\n'));
}

function printHandoff(h) {
  const s = h.session;
  const git = fmtGit(h.git);
  const lines = [`Handoff: ${s.id} (${s.tool}, ${s.state}${s.status ? '/' + s.status : ''})`];
  lines.push(`Title: ${s.title}`);
  lines.push(`Project: ${s.project}${git ? ' ' + git : ''}${s.cwd ? ` (${s.cwd})` : ''}`);
  if (s.ctx) lines.push(`Context: ${fmtTok(s.ctx.used)}/${fmtTok(s.ctx.max)}${s.ctx.pct != null ? ` (${s.ctx.pct}%)` : ''}${s.cacheHitPct != null ? ` cache:${s.cacheHitPct}%` : ''}`);
  if (h.hierarchy.parent) lines.push(`Parent: ${h.hierarchy.parent.id} (${h.hierarchy.parent.title})`);
  if (h.hierarchy.children.length) lines.push(`Children: ${h.hierarchy.children.map((c) => `${c.id}:${c.state}`).join(', ')}`);
  if (h.claims.length) lines.push(`Claims: ${h.claims.map((c) => `${c.agent}:${c.scope}(${c.expiresInMin}m)`).join(', ')}`);
  if (h.files.length) lines.push(`Files: ${h.files.slice(0, 15).join(', ')}`);
  if (h.timeline.length) {
    lines.push('Timeline:');
    for (const e of h.timeline) lines.push(`  [${e.kind}] ${e.text}`);
  }
  console.log(lines.join('\n'));
}

function printClaim({ claim: c, conflicts }) {
  console.log(`Claimed ${c.id}: ${c.agent} -> ${inProject(c)} (${c.expiresInMin}m)`);
  if (conflicts.length) console.log([`Conflicts (${conflicts.length}):`, ...conflicts.map((x) => claimLine(x))].join('\n'));
}
const printClaims = ({ claims }) => console.log(claims.length ? claims.map((c) => claimLine(c, inProject(c)).trim()).join('\n') : 'No active claims.');

const stop = (message) => { console.error(message); process.exit(1); };
const argv = process.argv.slice(2), cmd = !argv[0] || argv[0].startsWith('-') ? 'status' : argv.shift();
const string = { type: 'string' }, flag = { type: 'boolean' };
let args;
try {
  args = parseArgs({ args: argv, allowPositionals: true, options: { tool: string, project: string, cwd: string, active: flag, id: string, limit: string, agent: string, scope: string, note: string, ttl: string, demo: flag, json: flag, help: { ...flag, short: 'h' } } });
} catch (e) { stop(e.message); }

const { values: v, positionals: [first, second] } = args, dir = dataDir(path.join(ROOT, 'data'));
const office = createOffice({ dir, snapshot: createSnapshot({ dir, config: createConfig(dir), forceDemo: v.demo }) });
const project = v.project || first;
const COMMANDS = {
  status: () => [office.status({ tool: v.tool, project, onlyActive: v.active }), printStatus],
  brief: () => (project || v.cwd ? [office.brief({ project, cwd: v.cwd }), printBrief, 'Project not found'] : stop('Missing project name or --cwd')),
  handoff: () => (v.id || first || v.project || v.cwd ? [office.handoff({ id: v.id || first, project: v.project, cwd: v.cwd, limit: v.limit }), printHandoff] : stop('Missing session id, --project, or --cwd')),
  claim: () => [office.claim({ agent: v.agent, project, cwd: v.cwd, scope: v.scope, note: v.note, ttlMin: v.ttl }), printClaim],
  release: () => [office.release({ id: v.id || first, agent: v.agent, project: v.project, cwd: v.cwd, scope: v.scope }), (r) => console.log(`Released ${r.released} claim(s). Remaining: ${r.remaining}`)],
  claims: () => [office.claims(), printClaims],
  unnamed: () => [office.unnamed(), ({ sessions }) => console.log(sessions.map((s) => [`${s.id} [${s.project}] ${s.title}`, ...s.asked.map((t) => `  > ${t}`)].join('\n')).join('\n') || 'Every conversation has a name.')],
  name: () => (first && second ? [office.rename({ id: first, name: second }), (r) => console.log(`Named ${r.id}: ${r.name}`)] : stop('Usage: agent-canvas name <id> "<text>"')),
};
if (cmd === 'help' || v.help) { console.log(HELP.trimEnd()); process.exit(0); }
if (!Object.hasOwn(COMMANDS, cmd)) stop(`Unknown command: ${cmd}\nRun "agent-canvas help" for usage.`);
const [data, print, missing] = COMMANDS[cmd](), failed = data.ok === false || data.found === false;
if (v.json) console.log(JSON.stringify(data, null, 2)); else if (failed) console.error(data.error || missing); else print(data);
process.exitCode = failed ? 1 : 0;
