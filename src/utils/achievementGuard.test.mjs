import assert from 'node:assert/strict';
import test from 'node:test';
import { countCustomPrograms, shouldSuppressAchievementPopup } from './achievementGuard.js';

test('countCustomPrograms excludes built-in defaultPrograms', () => {
  const defaultIds = ['prog-1', 'prog-2', 'prog-3', 'prog-4'];
  const builtInOnly = [
    { id: 'prog-1', name: 'Push' },
    { id: 'prog-2', name: 'Pull' },
    { id: 'prog-3', name: 'Legs' },
    { id: 'prog-4', name: 'Core' },
  ];
  assert.equal(countCustomPrograms(builtInOnly, defaultIds), 0);

  const withCustom = [
    ...builtInOnly,
    { id: 'custom-ppl-1', name: 'My Custom' },
    { id: 999, name: 'AI Plan' },
  ];
  assert.equal(countCustomPrograms(withCustom, defaultIds), 2);
  assert.equal(countCustomPrograms([], defaultIds), 0);
});

test('shouldSuppressAchievementPopup suppresses initial login and server sync popups', () => {
  assert.equal(
    shouldSuppressAchievementPopup({ isInitialHydration: true, isServerSync: false, existingCount: 3, historyDayCount: 10 }),
    true
  );
  assert.equal(
    shouldSuppressAchievementPopup({ isInitialHydration: false, isServerSync: true, existingCount: 3, historyDayCount: 10 }),
    true
  );
  assert.equal(
    shouldSuppressAchievementPopup({ isInitialHydration: false, isServerSync: false, existingCount: 0, historyDayCount: 5 }),
    true
  );
  assert.equal(
    shouldSuppressAchievementPopup({ isInitialHydration: false, isServerSync: false, existingCount: 3, historyDayCount: 10 }),
    false
  );
});
