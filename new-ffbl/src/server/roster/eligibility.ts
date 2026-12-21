// Minor-league eligibility, per the league rules recorded in PLAN R1 and R5.
// Pure: callers pass the facts and the date of the transaction.
//
// Grandfathering: eligibility is checked only for the player being moved, at the
// moment of the move (including being traded). A player who ages out while sitting
// at a level stays legal until his next transaction.

import { ageOn, type EligibilityFacts } from './stats';

export type MinorLevel = 'AAA' | 'AA' | 'A';
export type Eligibility = { ok: true } | { ok: false; reason: string };

const OK: Eligibility = { ok: true };
const no = (reason: string): Eligibility => ({ ok: false, reason });

export const MINOR_LEVELS: readonly MinorLevel[] = ['AAA', 'AA', 'A'];
export const isMinorLevel = (level: string | null | undefined): level is MinorLevel =>
  level === 'AAA' || level === 'AA' || level === 'A';

export const LIMITS = {
  A: { maxAge: 22 },
  AA: { maxAge: 24, maxAtBats: 650, maxInnings: 250, maxReliefAppearances: 85 },
  AAA: {
    maxAge: 25,
    maxAtBats: 650,
    maxInnings: 250,
    maxReliefAppearances: 85,
    // The age cap is waived below these career totals.
    ageExceptionAtBats: 130,
    ageExceptionInnings: 50,
  },
} as const;

/**
 * Pitcher experience is checked in phases: too many innings fails outright;
 * otherwise too many relief appearances (games minus starts) fails.
 */
function checkPitching(
  facts: EligibilityFacts,
  limits: { maxInnings: number; maxReliefAppearances: number },
  level: MinorLevel
): Eligibility {
  const { inningsPitched, reliefAppearances } = facts.career;
  if (inningsPitched > limits.maxInnings) {
    return no(`Exceeds the ${level} limit of ${limits.maxInnings} career MLB innings (has ${inningsPitched.toFixed(1)}).`);
  }
  if (reliefAppearances > limits.maxReliefAppearances) {
    return no(`Exceeds the ${level} limit of ${limits.maxReliefAppearances} career MLB relief appearances (has ${reliefAppearances}).`);
  }
  return OK;
}

/** Is this player eligible for `level` on `asOf`? MLB has no eligibility rules. */
export function checkLevelEligibility(facts: EligibilityFacts, level: string, asOf: Date): Eligibility {
  if (!isMinorLevel(level)) return OK;

  // Without MLB data every career stat reads as zero, which would wrongly pass A and AA.
  // The MLB id comes from linking a player, and syncing fills in the data, so the
  // message points at whichever step is missing.
  if (!facts.hasMlbId) {
    return no('Not linked to an MLB profile, so eligibility cannot be checked. Link the player first.');
  }
  if (!facts.hasMlbData) {
    return no('No MLB data on record, so eligibility cannot be checked. Sync the player and try again.');
  }

  // No stashing MLB players who are on a rehab assignment.
  if (facts.onRehabAssignment) {
    return no('Players on an MLB rehab assignment are not eligible for FFBL minor leagues.');
  }

  if (!facts.birthdate) {
    return no('No birthdate on record, so age eligibility cannot be checked. Sync the player and try again.');
  }
  const age = ageOn(facts.birthdate, asOf);
  const { atBats } = facts.career;

  if (level === 'A') {
    if (age > LIMITS.A.maxAge) return no(`Exceeds the Single-A age limit of ${LIMITS.A.maxAge} (age ${age}).`);
    if (facts.career.hasMlbExperience) return no('Has Major League experience, so is not eligible for Single-A.');
    return OK;
  }

  if (level === 'AA') {
    if (age > LIMITS.AA.maxAge) return no(`Exceeds the Double-A age limit of ${LIMITS.AA.maxAge} (age ${age}).`);
    if (atBats > LIMITS.AA.maxAtBats) {
      return no(`Exceeds the Double-A limit of ${LIMITS.AA.maxAtBats} career MLB at-bats (has ${atBats}).`);
    }
    return checkPitching(facts, LIMITS.AA, 'AA');
  }

  // AAA
  const L = LIMITS.AAA;
  const team = facts.currentTeam;
  // Known gap (PLAN R5): any current team passes here, including a foreign-league club.
  if (team === null) {
    return no('Must be affiliated with an MLB organization (foreign and amateur players are not eligible).');
  }

  // A currently-affiliated minor leaguer skips both the age cap and the experience limits.
  if (team.kind === 'AFFILIATE') return OK;

  // Every AAA failure below ends by saying why the exemption didn't apply.
  const failAAA = (reason: string): Eligibility =>
    no(
      team.kind === 'OTHER'
        ? `${reason} ${team.name} isn't an MLB affiliate (likely winter ball), so the minor league exemption doesn't apply.`
        : `${reason} Not on an affiliated minor league team.`
    );

  // Age exception (R1): the rule judges hitters on at-bats and pitchers on innings.
  // Checking "under both" gives the same answer in practice, without having to
  // classify a player as a hitter or a pitcher first.
  const underExperienceThreshold = atBats < L.ageExceptionAtBats && facts.career.inningsPitched < L.ageExceptionInnings;
  if (age > L.maxAge && !underExperienceThreshold) {
    return failAAA(
      `Exceeds the Triple-A age limit of ${L.maxAge} (age ${age}), with too much MLB experience for the exception ` +
        `(${L.ageExceptionAtBats} AB / ${L.ageExceptionInnings} IP).`
    );
  }

  if (atBats > L.maxAtBats) {
    return failAAA(`Exceeds the Triple-A limit of ${L.maxAtBats} career MLB at-bats (has ${atBats}).`);
  }
  const pitching = checkPitching(facts, L, 'AAA');
  return pitching.ok ? OK : failAAA(pitching.reason);
}

export type Level = 'MLB' | MinorLevel;
export type LevelOption = { level: Level; ok: true } | { level: Level; ok: false; reason: string };

export const LEVELS: readonly Level[] = ['MLB', 'AAA', 'AA', 'A'];

/**
 * Every level, highest first, with whether the player may go there on `asOf` and why not.
 * Level menus show the refused ones disabled with the reason, rather than hiding them.
 */
export function levelOptions(facts: EligibilityFacts, asOf: Date): LevelOption[] {
  return LEVELS.map((level) => {
    const result = checkLevelEligibility(facts, level, asOf);
    return result.ok ? { level, ok: true } : { level, ok: false, reason: result.reason };
  });
}
