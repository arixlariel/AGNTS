#!/usr/bin/env node
// Agent Canvas CLI: zero-dependency agent-facing office queries and ephemeral claims.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createConfig } from './lib/config.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import {
  buildOfficeStatus,
  buildProjectBrief,
  buildSessionHandoff,
  readClaims,
  formatClaimPublic,
  upsertClaim,
  releaseClaim,
} from './lib/office.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const HELP = `Usage: agent-canvas <command> [options]

Commands:
  status                         Office overview (harnesses, projects, alerts, claims)
  brief [project]                Project details (sessions, git, files, alerts, claims)
  handoff [id]                   Session handoff packet (context, git, hierarchy, timeline)
  claim --agent <id> [options]   Reserve a file, folder, or module (ephemeral TTL)
  release [id] [options]         Release an active claim by id or filter
  claims                         List active claims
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

function fmtTokens(n) {
  if (!Number.isFinite(n)) return '-';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function fmtGit(g) {
  if (!g) return '';
  const parts = [];
  if (g.branch) parts.push(g.branch);
  if (g.dirty) parts.push(`*${g.dirty}`);
  if (g.ahead) parts.push(`+${g.ahead}`);
  if (g.behind) parts.push(`-${g.behind}`);
  return parts.length ? `[${parts.join(' ')}]` : '';
}

function fmtAlert(s) {
  const tags = [];
  if (s.hitlPending) tags.push(`hitl:${s.hitlPending.toolName}`);
  if (s.loop) tags.push('loop');
  if (s.collision) tags.push('collision');
  if (s.status && !tags.length) tags.push(s.status);
  return tags.join(',');
}

function printStatus(st) {
  const t = st.totals;
  const lines = [`Office${st.demo ? ' (demo)' : ''}: ${t.sessions} sessions, ${t.working} working, ${t.alerts} alerts, ${t.projects} projects, ${t.claims} claims`];
  if (st.harnesses.length) {
    lines.push('Harnesses:');
    for (const h of st.harnesses) {
      const extra = [];
      if (h.quota5h?.pct != null) extra.push(`5h:${h.quota5h.pct}%`);
      if (h.quotaWeek?.pct != null) extra.push(`wk:${h.quotaWeek.pct}%`);
      if (h.tokens5h != null) extra.push(`tok5h:${fmtTokens(h.tokens5h)}`);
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
    for (const a of st.alerts) lines.push(`  [${fmtAlert(a)}] ${a.tool}/${a.project}: ${a.title} (${a.id})`);
  }
  if (st.claims.length) {
    lines.push('Claims:');
    for (const c of st.claims) lines.push(`  ${c.id} ${c.agent} -> ${c.project}:${c.scope} (${c.expiresInMin}m)${c.note ? ' ' + c.note : ''}`);
  }
  console.log(lines.join('\n'));
}

function printBrief(b) {
  if (!b.found) {
    console.log(`Project not found: ${b.project || b.cwd || '(empty)'}`);
    return;
  }
  const git = fmtGit(b.git);
  const lines = [`Project: ${b.project}${git ? ' ' + git : ''}${b.cwd ? ` (${b.cwd})` : ''}`];
  lines.push(`Sessions: ${b.counts.total} total, ${b.counts.working} working, ${b.counts.alerts} alerts, ${b.counts.claims} claims`);
  for (const s of b.sessions) {
    const al = fmtAlert(s);
    const ctx = s.ctx?.pct != null ? ` ctx:${s.ctx.pct}%` : '';
    lines.push(`  ${s.state}${al ? '/' + al : ''} ${s.tool} ${s.id} - ${s.title}${ctx}`);
  }
  if (b.recentFiles.length) lines.push(`Recent files: ${b.recentFiles.slice(0, 12).join(', ')}`);
  if (b.claims.length) {
    lines.push('Claims:');
    for (const c of b.claims) lines.push(`  ${c.id} ${c.agent} -> ${c.scope} (${c.expiresInMin}m)${c.note ? ' ' + c.note : ''}`);
  }
  console.log(lines.join('\n'));
}

function printHandoff(h) {
  if (!h.found) {
    console.log(h.error || 'Session not found');
    return;
  }
  const s = h.session;
  const git = fmtGit(h.git);
  const lines = [`Handoff: ${s.id} (${s.tool}, ${s.state}${s.status ? '/' + s.status : ''})`];
  lines.push(`Title: ${s.title}`);
  lines.push(`Project: ${s.project}${git ? ' ' + git : ''}${s.cwd ? ` (${s.cwd})` : ''}`);
  if (s.ctx) lines.push(`Context: ${fmtTokens(s.ctx.used)}/${fmtTokens(s.ctx.max)}${s.ctx.pct != null ? ` (${s.ctx.pct}%)` : ''}${s.cacheHitPct != null ? ` cache:${s.cacheHitPct}%` : ''}`);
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

function printClaims(list) {
  if (!list.length) { console.log('No active claims.'); return; }
  for (const c of list) console.log(`${c.id} ${c.agent} -> ${c.project}:${c.scope} (${c.expiresInMin}m)${c.note ? ' ' + c.note : ''}`);
}

const rawArgs = process.argv.slice(2);
const firstIsFlag = !rawArgs[0] || rawArgs[0].startsWith('-');
const cmd = firstIsFlag ? 'status' : rawArgs[0];
const flagArgs = firstIsFlag ? rawArgs : rawArgs.slice(1);
if (cmd === 'help' || rawArgs.includes('--help') || rawArgs.includes('-h')) {
  console.log(HELP.trimEnd());
  process.exit(0);
}

let parsed;
try {
  parsed = parseArgs({
    args: flagArgs,
    allowPositionals: true,
    options: {
      tool: { type: 'string' },
      project: { type: 'string' },
      cwd: { type: 'string' },
      active: { type: 'boolean', default: false },
      id: { type: 'string' },
      limit: { type: 'string' },
      agent: { type: 'string' },
      scope: { type: 'string' },
      note: { type: 'string' },
      ttl: { type: 'string' },
      demo: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const { values: v, positionals } = parsed;
if (v.help) {
  console.log(HELP.trimEnd());
  process.exit(0);
}

const config = createConfig(ROOT);
const getSnap = () => createSnapshot({ root: ROOT, config, forceDemo: v.demo })();
const out = (data, printer) => {
  if (v.json) console.log(JSON.stringify(data, null, 2));
  else printer(data);
};

switch (cmd) {
  case 'status': {
    const data = buildOfficeStatus(getSnap(), {
      tool: v.tool,
      project: v.project || positionals[0],
      onlyActive: v.active,
    });
    out(data, printStatus);
    break;
  }
  case 'brief': {
    const project = v.project || positionals[0];
    if (!project && !v.cwd) {
      console.error('Missing project name or --cwd');
      process.exit(1);
    }
    const data = buildProjectBrief(getSnap(), { project, cwd: v.cwd });
    out(data, printBrief);
    if (!data.found) process.exit(1);
    break;
  }
  case 'handoff': {
    const id = v.id || positionals[0];
    if (!id && !v.project && !v.cwd) {
      console.error('Missing session id, --project, or --cwd');
      process.exit(1);
    }
    const limit = v.limit ? Number(v.limit) : 25;
    const data = buildSessionHandoff(getSnap(), { id, project: v.project, cwd: v.cwd, limit });
    out(data, printHandoff);
    if (!data.found) process.exit(1);
    break;
  }
  case 'claim': {
    const res = upsertClaim(ROOT, {
      agent: v.agent,
      project: v.project || positionals[0],
      cwd: v.cwd,
      scope: v.scope,
      note: v.note,
      ttlMin: v.ttl ? Number(v.ttl) : undefined,
    });
    out(res, (r) => {
      if (!r.ok) { console.error(r.error); return; }
      const c = r.claim;
      console.log(`Claimed ${c.id}: ${c.agent} -> ${c.project}:${c.scope} (${c.expiresInMin}m)`);
      if (r.conflicts?.length) {
        console.log(`Conflicts (${r.conflicts.length}):`);
        for (const x of r.conflicts) console.log(`  ${x.id} ${x.agent} -> ${x.scope} (${x.expiresInMin}m)`);
      }
    });
    if (!res.ok) process.exit(1);
    break;
  }
  case 'release': {
    const res = releaseClaim(ROOT, {
      id: v.id || positionals[0],
      agent: v.agent,
      project: v.project,
      cwd: v.cwd,
      scope: v.scope,
    });
    out(res, (r) => {
      if (!r.ok) { console.error(r.error); return; }
      console.log(`Released ${r.released} claim(s). Remaining: ${r.remaining}`);
    });
    if (!res.ok) process.exit(1);
    break;
  }
  case 'claims': {
    const now = Date.now();
    const list = readClaims(ROOT, now).map((c) => formatClaimPublic(c, now));
    out({ ok: true, claims: list }, (r) => printClaims(r.claims));
    break;
  }
  default:
    console.error(`Unknown command: ${cmd}\nRun "agent-canvas help" for usage.`);
    process.exit(1);
}
