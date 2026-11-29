// Achievements: small milestones kept forever (in meta), checked once per second by game.tick.
// Pure: tests read only the state; the earn time is play time, not the wall clock.
import { UNIT_TYPES, BUILDINGS, CHALLENGES, MAX_THAW, MAX_BURROWS, NUBS_PER_BURROW } from '../config.js';
import { totalNubs, usedNubs, getStats } from './stats.js';

const kinship25 = (S) => UNIT_TYPES.some((b) => (BUILDINGS[b].kinship || []).some((m) => m.n >= 25 && S.b[b].count >= m.n));

export const ACHIEVEMENTS = [
  { id: 'first_poke', name: 'First Spark', desc: 'Poke the Ember.', test: (S) => S.stats.pokes >= 1 },
  { id: 'hire10', name: 'Busy Paws', desc: 'Have 10 Nubs at work.', test: (S) => usedNubs(S) >= 10 },
  { id: 'nubs100', name: 'Village', desc: 'House 100 Nubs.', test: (S) => totalNubs(S) >= 100 },
  { id: 'nubs300', name: 'Town', desc: 'Fill the whole hillside with Burrows.', test: (S) => totalNubs(S) >= MAX_BURROWS * NUBS_PER_BURROW },
  { id: 'thaw1', name: 'First Drip', desc: 'Reach Thaw 1.', test: (S) => S.meta.bestThaw >= 1 },
  { id: 'thaw5', name: 'Meltwater', desc: 'Reach Thaw 5.', test: (S) => S.meta.bestThaw >= 5 },
  { id: 'thaw10', name: 'Spring', desc: `Reach Thaw ${MAX_THAW}.`, test: (S) => S.meta.bestThaw >= MAX_THAW },
  { id: 'sunspire', name: 'Sunrise', desc: 'Build the Sunspire.', test: (S) => S.meta.finishedAt > 0 },
  { id: 'swift', name: 'Swift Spring', desc: 'Build the Sunspire within 7 hours of play.', test: (S) => S.meta.finishedAt > 0 && S.meta.finishedAt <= 7 * 3600 },
  { id: 'patient', name: 'Patience', desc: 'Reach Thaw 5 without Rekindling.', test: (S) => S.thaw >= 5 && S.meta.runs === 1 },
  { id: 'rekindle', name: 'Starlit', desc: 'Rekindle for the first time.', test: (S) => S.meta.runs >= 2 },
  { id: 'star500', name: 'Constellation', desc: 'Earn 500 Starlight in total.', test: (S) => S.meta.starlightEarned >= 500 },
  { id: 'sun25', name: 'Sun Catcher', desc: 'Catch 25 Sunmotes.', test: (S) => S.stats.sunmotes >= 25 },
  { id: 'kin25', name: 'Kindred', desc: 'Reach a 25-Nub Kinship bonus.', test: kinship25 },
  { id: 'allnubs', name: 'Full Roster', desc: 'Have every kind of Nub at work at once.', test: (S) => UNIT_TYPES.every((b) => S.b[b].count > 0) },
  { id: 'heat100', name: 'Red Hot', desc: 'Heat the Ember all the way to 100.', test: (S) => S.heat >= 99.5 },
  { id: 'chillmax', name: 'Deep Freeze', desc: 'Chill the Ember as far as it goes.', test: (S, st) => S.b.sling.count > 0 && st.maxChill > 0 && S.chill >= st.maxChill - 0.05 },
  { id: 'cracks100', name: 'Thermal Shock', desc: 'Crack the Ember 100 times.', test: (S) => S.stats.cracks >= 100 },
  { id: 'pokes5k', name: 'Click Storm', desc: 'Poke the Ember 5,000 times.', test: (S) => S.stats.pokes >= 5000 },
  { id: 'hoard1t', name: 'Hoarder', desc: 'Hold 1T cinders at once.', test: (S) => S.cinders >= 1e12 },
  { id: 'stoker', name: 'Stoker', desc: 'Send half of every delivery to the fire.', test: (S) => S.b.haul.up.foreman > 0 && S.stoke >= 0.5 },
  ...CHALLENGES.map((c) => ({
    id: `ch_${c.id}`, name: c.name, desc: `Finish the ${c.name} challenge.`, challenge: true,
    test: (S) => !!S.meta.challenges[c.id],
  })),
];

/** Award every achievement whose test now passes (each pushes an 'achievement' event). */
export function checkAchievements(S) {
  let st = null;
  const got = S.meta.achievements;
  for (const a of ACHIEVEMENTS) {
    if (got[a.id] !== undefined) continue;
    if (a.test(S, st || (st = getStats(S)))) {
      got[a.id] = S.stats.playTime;
      S.events.push({ type: 'achievement', id: a.id });
    }
  }
}

