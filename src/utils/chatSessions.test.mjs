import assert from 'node:assert/strict';
import { pickInitialSessionId, pickSessionsForLocalCache, lastChatSessionKey } from './chatSessions.js';

const mk = (id, updatedAt) => ({ id, updatedAt, messages: [] });
const list = [mk('A', 1), mk('B', 2), mk('C', 3), mk('D', 4)];

assert.equal(pickInitialSessionId(list, 'B'), 'B');
assert.equal(pickInitialSessionId(list, 'zzz'), 'D');
assert.equal(pickInitialSessionId(list, null), 'D');
assert.equal(pickInitialSessionId([], 'B'), null);

const five = [mk('A', 1), mk('B', 2), mk('C', 3), mk('D', 4), mk('E', 5)];
assert.equal(pickSessionsForLocalCache(five, 'A', 3).length, 4);
assert.ok(pickSessionsForLocalCache(five, 'A', 3).some((s) => s.id === 'A'));
assert.equal(pickSessionsForLocalCache(five, 'E', 3).length, 3);
assert.equal(lastChatSessionKey('u1'), 'lyfit_ai_last_session_u1');
assert.equal(lastChatSessionKey(null), 'lyfit_ai_last_session_guest');

console.log('chatSessions OK');
