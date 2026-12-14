/**
 * Pure helper guards for achievement unlock & popup suppression.
 */

/**
 * Count only user-created/custom programs (exclude built-in default template IDs).
 * @param {Array<{ id?: string | number }>} programs
 * @param {Array<string | number>} defaultProgramIds
 * @returns {number}
 */
export function countCustomPrograms(programs = [], defaultProgramIds = []) {
  if (!Array.isArray(programs) || programs.length === 0) return 0;
  const defaultSet = new Set((defaultProgramIds || []).map((id) => String(id)));
  return programs.filter((p) => p && !defaultSet.has(String(p.id))).length;
}

/**
 * Determine whether newly unlocked achievement popups should be suppressed
 * (e.g. initial login hydration, server/archive sync, or retroactive bulk history).
 * @param {{ isInitialHydration?: boolean, isServerSync?: boolean, existingCount?: number, historyDayCount?: number }} [params]
 * @returns {boolean}
 */
export function shouldSuppressAchievementPopup({
  isInitialHydration = false,
  isServerSync = false,
  existingCount = 0,
  historyDayCount = 0,
} = {}) {
  if (isInitialHydration || isServerSync) return true;
  if (existingCount === 0 && historyDayCount > 1) return true;
  return false;
}
