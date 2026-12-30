import { describe, expect, it } from 'vitest';
import { nameWhere } from './search';

const either = (w: string) => [{ firstName: { contains: w, mode: 'insensitive' } }, { lastName: { contains: w, mode: 'insensitive' } }];

describe('nameWhere', () => {
  it('needs every word to match a first or last name, so full names find the player', () => {
    expect(nameWhere('Gilberto  Jimenez ')).toEqual({
      AND: [
        { OR: [...either('Gilberto'), { searchName: { contains: 'gilberto' } }] },
        { OR: [...either('Jimenez'), { searchName: { contains: 'jimenez' } }] },
      ],
    });
  });

  it('ignores accents both ways: "garcia" finds García, "García" finds a plain Garcia', () => {
    expect(nameWhere('García')).toEqual({ AND: [{ OR: [...either('García'), ...either('garcia'), { searchName: { contains: 'garcia' } }] }] });
  });

  it('ignores punctuation in the search key: "A.J." and "AJ" both match', () => {
    expect(nameWhere('A.J.')).toEqual({ AND: [{ OR: [...either('A.J.'), ...either('aj'), { searchName: { contains: 'aj' } }] }] });
  });

  it('matches anything for an empty query', () => {
    expect(nameWhere('   ')).toEqual({});
    expect(nameWhere(null)).toEqual({});
  });
});
