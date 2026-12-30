import { describe, expect, it } from 'vitest';
import { linkMismatch } from './link-check';

const ffbl = (firstName: string, lastName: string, birthdate: Date | null = null) => ({ firstName, lastName, birthdate });
const mlb = (firstName: string, lastName: string, more: Record<string, string> = {}) => ({ id: 1, firstName, lastName, useName: firstName, useLastName: lastName, ...more });

describe('linkMismatch', () => {
  it.each([
    ['accents', ffbl('Avisail', 'Garcia'), mlb('Avisaíl', 'García')],
    ['case and punctuation', ffbl('Cj', 'Abrams'), mlb('C.J.', 'Abrams')],
    ['a suffix on either side', ffbl('Rafael', 'Flores Jr.'), mlb('Rafael', 'Flores', { useLastName: 'Flores Jr.' })],
    ['a hyphenated surname', ffbl('Canaan', 'Smith'), mlb('Canaan', 'Smith-Njigba')],
    ['a compound surname', ffbl('Elly', 'Cruz'), mlb('Elly', 'De La Cruz')],
    ['the name he goes by', ffbl('Javier', 'Baez'), mlb('Ednel', 'Báez', { useName: 'Javier' })],
    ['a nickname with the same initial', ffbl('Mike', 'Trout'), mlb('Michael', 'Trout', { useName: 'Mike' })],
    ['a middle name he goes by', ffbl('Frank', 'Lopez'), mlb('Aliangel', 'Lopez', { middleName: 'Frank' })],
    ['a second given name', ffbl('Jackson (Clint)', 'Frazier'), mlb('Clint', 'Frazier')],
    ['a surname written as one word', ffbl('Daniel', 'Poncedeleon'), mlb('Daniel', 'Ponce de Leon')],
    ['"Jr" as a first name', ffbl('Jr', 'Ritchie'), mlb('JR', 'Ritchie')],
  ])('accepts %s', (_, player, profile) => {
    expect(linkMismatch(player, profile)).toBeNull();
  });

  it('refuses a different last name, naming both players', () => {
    expect(linkMismatch(ffbl('Nelson', 'Cruz'), mlb('Jackson', 'Holliday'))).toMatch(/Jackson Holliday.*not Nelson Cruz/);
  });

  it('refuses a similar but different surname', () => {
    expect(linkMismatch(ffbl('D.J.', 'Peters'), mlb('D.J.', 'Peterson'))).toMatch(/D.J. Peterson, not D.J. Peters/);
  });

  it('refuses a different first initial with the same last name', () => {
    expect(linkMismatch(ffbl('Luis', 'Garcia'), mlb('Adolis', 'García', { useName: 'Adolis' }))).toMatch(/Adolis García/);
  });

  it('refuses a different birthdate when the player has one', () => {
    const born = new Date('1990-05-01T00:00:00Z');
    expect(linkMismatch(ffbl('Luis', 'Garcia', born), mlb('Luis', 'García', { birthDate: '2000-05-01' }))).toMatch(/born 2000-05-01.*1990-05-01/);
    expect(linkMismatch(ffbl('Luis', 'Garcia', born), mlb('Luis', 'García', { birthDate: '1990-05-01' }))).toBeNull();
    expect(linkMismatch(ffbl('Luis', 'Garcia', null), mlb('Luis', 'García', { birthDate: '2000-05-01' }))).toBeNull();
  });
});
