import assert from 'node:assert/strict';
import test from 'node:test';
import { plist, systemdUnit } from '../../tools/service.mjs';

const env = { PATH: '/usr/bin', AGENT_CANVAS_DATA: '/data/a & "b" %h', OPENAI_API_KEY: 'sk-not-to-be-written' };

test('launchd restarts the server and keeps keys out of the plist', () => {
  const out = plist({ node: '/usr/bin/node', args: ['canvas'], env, log: '/data/service.log' });
  assert.match(out, /<key>KeepAlive<\/key><true\/>/);
  assert.match(out, /<key>RunAtLoad<\/key><true\/>/);
  assert.ok(out.includes('a &amp; "b" %h'));
  assert.ok(!out.includes('sk-not-to-be-written'));
});

test('systemd restarts the server, quoting values and keeping keys out', () => {
  const out = systemdUnit({ node: '/usr/bin/node', args: [], env });
  assert.match(out, /Restart=always/);
  assert.ok(out.includes('Environment="AGENT_CANVAS_DATA=/data/a & \\"b\\" %%h"'));
  assert.ok(!out.includes('sk-not-to-be-written'));
});
