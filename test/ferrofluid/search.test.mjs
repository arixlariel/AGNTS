import test from 'node:test';
import assert from 'node:assert/strict';
import { plain, searchEvents } from '../../front/ferrofluid/core/search.js';

test('matches without case or accents, with every word, and gives the latest match', () => {
  assert.equal(plain('Migración C:\\Src'), 'migracion c:/src');
  const sessions = [{ id: 'a', events: [{ t: 1, text: 'Read schema.sql' }, { t: 2, text: 'Edit schema de Migración' }, { t: 3, text: 'npm test' }] }, { id: 'b' }];
  assert.deepEqual(searchEvents(sessions, 'schema migracion'), { a: { t: 2, text: 'Edit schema de Migración' } });
  assert.deepEqual(searchEvents(sessions, 'schema'), { a: { t: 2, text: 'Edit schema de Migración' } });
  assert.deepEqual(searchEvents(sessions, 'nada'), {});
  assert.deepEqual(searchEvents(sessions, '   '), {});
});
