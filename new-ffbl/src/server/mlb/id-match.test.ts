import { describe, expect, it } from 'vitest';
import { auditLinks, indexPeople, matchPlayer, nearBirthdate, planMatches, type ListPerson, type OurPlayer } from './id-match';

const person = (id: number, first: string, last: string, birthDate: string | undefined, pos = 'P', extra: Partial<ListPerson> = {}): ListPerson => ({
  id,
  fullName: `${first} ${last}`,
  firstName: first,
  useName: first,
  lastName: last,
  useLastName: last,
  birthDate,
  primaryPosition: { abbreviation: pos },
  ...extra,
});
const ours = (firstName: string, lastName: string, birthdate: string | null, positions: string[] = ['SP'], id = `${firstName}-${lastName}`): OurPlayer => ({
  id,
  firstName,
  lastName,
  birthdate,
  positions,
});

const index = indexPeople(
  [
    person(621566, 'Matt', 'Olson', '1994-03-29', '1B'),
    person(681857, 'Reese', 'Olson', '1999-07-31'),
    person(643511, 'Tyler', 'Rogers', '1990-12-17'),
    person(573124, 'Taylor', 'Rogers', '1990-12-17'),
    person(696519, 'Samy', 'Natera', '1999-11-05', 'P', { fullName: 'Samy Natera Jr.' }),
    person(801139, 'Payton', 'Tolle', '2002-11-01'),
    person(677551, 'Wander', 'Franco', '2001-03-01', 'SS'),
    person(514888, 'Jose', 'Altuve', '1990-05-06', '2B'),
    person(660271, 'Shohei', 'Ohtani', '1994-07-05', 'TWP'),
    person(669257, 'Will', 'Smith', '1995-03-28', 'C'),
    person(519293, 'Will', 'Smith', '1989-07-10', 'P'),
    person(502110, 'Chris', 'Young', '1979-05-25', 'P'),
    person(455976, 'Chris', 'Young', '1983-09-05', 'CF'),
    person(455977, 'Chris', 'Young', '1983-09-05', 'CF', { fullName: 'Chris Young (dup)' }),
    person(663630, 'A.J.', 'Puk', '1995-04-25', 'P', { useName: 'A.J.' }),
    person(673548, 'Seung Hwan', 'Oh', '1982-07-15', 'P', { useName: 'Seung Hwan' }),
    person(400085, 'Norichika', 'Aoki', '1982-01-05', 'RF'),
    person(592637, 'D.J.', 'Peterson', '1991-12-31', '1B'),
    person(656847, 'DJ', 'Peters', '1995-12-12', 'P'),
    person(606140, 'Aliangel', 'Lopez', '1994-02-18', 'P', { middleName: 'Frank' }),
    person(805000, 'Cam', 'Schlittler', '2001-02-05'),
    person(805001, 'Luis', 'Acosta', '2001-02-05'),
    person(805002, 'Andruw', 'Monasterio', '1997-05-30', 'SS'),
    person(605439, 'Michael', 'Reed', '1995-04-27', 'CF'),
    person(605440, 'Jose Rafael', 'De Paula', '1991-03-24', 'P', { useName: 'Jose Rafael' }),
  ],
  2015,
);

describe('nearBirthdate', () => {
  it('a day apart, one digit off in month or day, or day and month swapped', () => {
    expect(nearBirthdate('1999-11-06', '1999-11-05')).toBe('a day apart');
    expect(nearBirthdate('1999-12-31', '2000-01-01')).toBe('a day apart');
    expect(nearBirthdate('2002-10-01', '2002-11-01')).toBe('one digit off');
    expect(nearBirthdate('2001-01-03', '2001-03-01')).toBe('day and month swapped');
  });
  it('anything else is a different birthdate', () => {
    expect(nearBirthdate('2002-10-01', '2003-10-01')).toBeNull();
    expect(nearBirthdate('1994-10-10', '1994-10-04')).toBeNull();
    expect(nearBirthdate('1994-10-10', '1994-10-10')).toBeNull();
  });
});

describe('matchPlayer', () => {
  it('links by birthdate and surname, which tells same-name players apart', () => {
    expect(matchPlayer(ours('Matt', 'Olson', '1994-03-29', ['1B']), index)).toEqual({ kind: 'link', mlbId: 621566, by: 'birthdate' });
  });

  it('links by birthdate even when the first name is written differently', () => {
    expect(matchPlayer(ours('AJ', 'Puk', '1995-04-25'), index)).toEqual({ kind: 'link', mlbId: 663630, by: 'birthdate' });
    expect(matchPlayer(ours('Matthew', 'Olson', '1994-03-29', ['1B']), index)).toMatchObject({ kind: 'link', mlbId: 621566 });
  });

  it('links a player who goes by a middle or second name', () => {
    expect(matchPlayer(ours('Frank', 'Lopez', '1994-02-18'), index)).toEqual({ kind: 'link', mlbId: 606140, by: 'birthdate' });
    expect(matchPlayer(ours('Rafael', 'De Paula', '1991-03-24'), index)).toEqual({ kind: 'link', mlbId: 605440, by: 'birthdate' });
  });

  it('suggests, never links, a surname and birthdate match under another first name', () => {
    expect(matchPlayer(ours('Buddy', 'Reed', '1995-04-27', ['OF']), index)).toMatchObject({
      kind: 'review',
      note: 'Same surname and birthdate, different first name.',
      suggestions: [{ mlbId: 605439, why: 'different first name' }],
    });
  });

  it('uses the first name to split twins born the same day', () => {
    expect(matchPlayer(ours('Taylor', 'Rogers', '1990-12-17'), index)).toEqual({ kind: 'link', mlbId: 573124, by: 'birthdate' });
  });

  it('suggests a near birthdate with the same surname and initial, never links it', () => {
    const natera = matchPlayer(ours('Sammy', 'Natera', '1999-11-06'), index);
    expect(natera).toMatchObject({ kind: 'review', suggestions: [{ mlbId: 696519, fullName: 'Samy Natera Jr.', birthDate: '1999-11-05', why: 'a day apart' }] });
    expect(matchPlayer(ours('Peyton', 'Tolle', '2002-10-01'), index)).toMatchObject({ kind: 'review', suggestions: [{ mlbId: 801139, why: 'one digit off' }] });
    expect(matchPlayer(ours('Wander', 'Franco', '2001-01-03', ['SS']), index)).toMatchObject({ kind: 'review', suggestions: [{ mlbId: 677551, why: 'day and month swapped' }] });
  });

  it('offers same-name players with another birthdate as a last resort', () => {
    const m = matchPlayer(ours('Reese', 'Olson', '1999-01-15'), index);
    expect(m).toMatchObject({ kind: 'review', suggestions: [{ mlbId: 681857, birthDate: '1999-07-31', why: 'other birthdate' }] });
  });

  it('without a birthdate, links a unique name', () => {
    expect(matchPlayer(ours('Jose', 'Altuve', null, ['2B']), index)).toEqual({ kind: 'link', mlbId: 514888, by: 'name' });
    expect(matchPlayer(ours('Seung-Hwan', 'Oh', null), index)).toEqual({ kind: 'link', mlbId: 673548, by: 'name' });
  });

  it('without a birthdate, uses pitcher or hitter to split a shared name', () => {
    expect(matchPlayer(ours('Will', 'Smith', null, ['C']), index)).toEqual({ kind: 'link', mlbId: 669257, by: 'name' });
    expect(matchPlayer(ours('Will', 'Smith', null, ['RP']), index)).toEqual({ kind: 'link', mlbId: 519293, by: 'name' });
  });

  it('without a birthdate, still ambiguous after position: suggests them all', () => {
    const m = matchPlayer(ours('Chris', 'Young', null, ['OF']), index);
    expect(m).toMatchObject({ kind: 'review', note: '2 MLB players share this name.' });
    expect(m.kind === 'review' && m.suggestions.map((s) => s.mlbId).sort()).toEqual([455976, 455977]);
  });

  it('without a birthdate, suggests a matching initial when no full name matches', () => {
    expect(matchPlayer(ours('Nori', 'Aoki', null, ['OF']), index)).toMatchObject({ kind: 'review', suggestions: [{ mlbId: 400085 }] });
  });

  it('suggests a surname a letter or two off when the birthdate and first initial match', () => {
    expect(matchPlayer(ours('Cam', 'Schlitter', '2001-02-05'), index)).toEqual({
      kind: 'review',
      note: 'No MLB player with this name and birthdate. Close match:',
      suggestions: [expect.objectContaining({ mlbId: 805000, why: 'surname spelled Schlittler' })],
    });
    expect(matchPlayer(ours('Andruw', 'Monasterios', '1997-05-30', ['3B']), index)).toMatchObject({ suggestions: [{ mlbId: 805002, why: 'surname spelled Monasterio' }] });
    // Same birthdate, but neither the initial nor the surname is close.
    expect(matchPlayer(ours('Cam', 'Acostanova', '2001-02-05'), index)).toMatchObject({ suggestions: [] });
    // Short surnames get less room: Acoste is one letter off Acosta, Acx three.
    expect(matchPlayer(ours('Luis', 'Acoste', '2001-02-05'), index)).toMatchObject({ suggestions: [{ mlbId: 805001 }] });
    expect(matchPlayer(ours('Luis', 'Acx', '2001-02-05'), index)).toMatchObject({ suggestions: [] });
  });

  it('says when MLB has nobody by that name', () => {
    expect(matchPlayer(ours('Cam', 'Schlotterbeck', '2001-02-05'), index)).toEqual({ kind: 'review', note: "Not in MLB's player lists since 2015.", suggestions: [] });
  });
});

describe('planMatches', () => {
  it('sends a match already linked to another player to review', () => {
    const plan = planMatches([ours('Shohei', 'Ohtani', null, ['SP'], 'ohtani-sp')], index, new Map([[660271, 'Shohei Ohtani']]));
    expect(plan.links).toEqual([]);
    expect(plan.reviews).toEqual([expect.objectContaining({ playerId: 'ohtani-sp', note: 'MLB #660271 (Shohei Ohtani) is already linked to Shohei Ohtani.', suggestions: [] })]);
  });

  it('sends two players matching the same MLB player to review', () => {
    const plan = planMatches([ours('Jose', 'Altuve', null, ['2B'], 'a1'), ours('Jose', 'Altuve', '1990-05-06', ['2B'], 'a2')], index, new Map());
    expect(plan.links).toEqual([]);
    expect(plan.reviews.map((r) => r.playerId)).toEqual(['a1', 'a2']);
    expect(plan.reviews[0].note).toBe('Matches the same MLB player as another unlinked player.');
  });

  it('carries the MLB birthdate for each link', () => {
    const plan = planMatches([ours('Jose', 'Altuve', null, ['2B'], 'a1')], index, new Map());
    expect(plan.links).toEqual([{ playerId: 'a1', mlbId: 514888, by: 'name', birthDate: '1990-05-06' }]);
  });

  it('names the first season in the not-found note', () => {
    const plan = planMatches([ours('Cam', 'Schlitter', null)], indexPeople([], 2012), new Map());
    expect(plan.reviews[0].note).toBe("Not in MLB's player lists since 2012.");
  });
});

describe('auditLinks', () => {
  it('flags a link whose MLB profile has another name or birthdate', () => {
    const flagged = auditLinks(
      [
        { id: 'peters', firstName: 'D.J.', lastName: 'Peters', birthdate: '1991-12-31', mlbId: 592637 },
        { id: 'olson', firstName: 'Matt', lastName: 'Olson', birthdate: '1994-03-29', mlbId: 621566 },
        { id: 'gone', firstName: 'Old', lastName: 'Timer', birthdate: null, mlbId: 111 },
      ],
      index,
    );
    // He's offered the DJ Peters MLB has, even with the wrong profile's birthdate on record.
    expect(flagged).toEqual([
      {
        playerId: 'peters',
        mlbId: 592637,
        note: 'That MLB profile is D.J. Peterson, not D.J. Peters.',
        suggestions: [expect.objectContaining({ mlbId: 656847, fullName: 'DJ Peters', why: 'other birthdate' })],
      },
    ]);
  });
});
