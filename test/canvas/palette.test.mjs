import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../../shared/palette.js';
import { FLOWER_POOL } from '../../front/canvas/flora.js';
import { agoText, capital, fmtReset, fmtTok, esc, lasting, untilText } from '../../shared/format.js';

const NAMES = ['indigo', 'vermilion', 'sienna', 'sage', 'ochre', 'violet', 'madder', 'lead'];

test('palettes: the four styles define the same eight colors', () => {
  for (const k of ['COLORS', 'REEF_COLOR', 'GARDEN_COLOR', 'SOLAR_COLOR']) {
    assert.deepEqual(Object.keys(P[k]).sort(), [...NAMES].sort(), k);
    for (const v of Object.values(P[k])) assert.match(v, /^#[\da-f]{6}$/i);
  }
  assert.deepEqual(Object.keys(P.INK_STYLE).sort(), [...NAMES].sort());
  for (const k of ['indigo', 'vermilion', 'sienna', 'ochre', 'violet', 'madder']) assert.equal(P.SOLAR_COLOR[k], P.GARDEN_COLOR[k], k);
  assert.equal(P.SOLAR_COLOR.sage, '#63ab72');
  assert.equal(P.SOLAR_COLOR.lead, '#e6ecf3');
});

test('priority: covers every color and only red, pink and grey alert', () => {
  assert.deepEqual([...P.COLOR_PRIORITY].sort(), [...NAMES].sort());
  assert.deepEqual(P.ALERT_COLORS, ['vermilion', 'madder', 'sienna']);
  assert.ok(!P.isAlertStatus('context') && !P.isAlertStatus(undefined) && P.isAlertStatus('waiting'), 'neither context nor working alerts');
  for (const c of [...Object.values(P.STATUS_COLOR), ...P.PULSE]) assert.ok(NAMES.includes(c), c);
});

test('context bar marks look like no status color', () => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), far = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  const states = [P.COLORS, P.REEF_COLOR, P.GARDEN_COLOR, P.SOLAR_COLOR].flatMap(Object.values);
  for (const m of Object.values(P.MARKS)) for (const c of states) assert.ok(far(m, c) > 75, `${m} looks like ${c}`);
  assert.ok(far(P.MARKS.warn, P.MARKS.compact) > 100);
});

test('no style paints by harness', () => {
  for (const f of ['canvas', 'reef', 'garden', 'solar', 'flora']) {
    const lines = fs.readFileSync(new URL(`../../front/canvas/${f}.js`, import.meta.url), 'utf8').split('\n');
    assert.deepEqual(lines.flatMap((l, i) => (/\be(\.s)?\.tool\b/.test(l) ? [`${f}.js:${i + 1}`] : [])), []);
  }
});

test('flowers: the order of species is stable', () => {
  assert.deepEqual(FLOWER_POOL.slice(0, 9), ['cosmos', 'sunburst', 'iris', 'anemone', 'dahlia', 'hibiscus', 'daffodil', 'clematis', 'orchid']);
});

test('format: times, figures and escaping at the edges', () => {
  const now = 1_800_000_000_000, MIN = 60_000;
  assert.deepEqual([-5e3, 0, 59_999, MIN, 59 * MIN, 60 * MIN, 1439 * MIN, 1440 * MIN].map((d) => agoText(now - d, now)), ['now', 'now', 'now', '1 minute ago', '59 minutes ago', '1 hour ago', '23 hours ago', '1 day ago']);
  assert.deepEqual([null, undefined, NaN, 0, 999, 1000, 125_000, 1_250_000, 34_000_000].map(fmtTok), ['—', '—', '—', '0', '999', '1k', '125k', '1.3M', '34M']);
  assert.deepEqual([null, 0, now, now - 1, 'x', now + 45 * MIN, now + 200 * MIN, now + 96 * 60 * MIN].map((t) => fmtReset(t, now)), ['', '', '', '', '', '45m', '3h 20m', '4d']);
  assert.equal(esc(`<b a="1" c='2'>&</b>`), '&lt;b a=&quot;1&quot; c=&#39;2&#39;&gt;&amp;&lt;/b&gt;');
  assert.deepEqual([0, 14 * MIN, 60 * MIN, 1440 * MIN, 54 * 60 * MIN].map(lasting), ['0m', '14m', '1h', '24h', '2d']);
  assert.equal(esc(null), '');
  assert.equal(capital('yesterday noon'), 'Yesterday noon');
  const at = (...a) => new Date(2026, 11, ...a).getTime(), from = at(23, 22, 30);
  assert.deepEqual([at(23, 23, 5), at(24, 1, 0), at(24, 9, 0), at(27, 9, 0), at(31, 9, 0)].map((t) => untilText(t, from)), ['23:05', 'tomorrow at 1:00', 'tomorrow at 9:00', 'Sunday', '31 December']);
});
