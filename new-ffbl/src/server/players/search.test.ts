import { describe, expect, it } from 'vitest';
import { nameWhere } from './search';

describe('nameWhere', () => {
  it('needs every word to match a first or last name, so full names find the player', () => {
    expect(nameWhere('Gilberto  Jimenez ')).toEqual({
      AND: [
        { OR: [{ firstName: { contains: 'Gilberto', mode: 'insensitive' } }, { lastName: { contains: 'Gilberto', mode: 'insensitive' } }] },
        { OR: [{ firstName: { contains: 'Jimenez', mode: 'insensitive' } }, { lastName: { contains: 'Jimenez', mode: 'insensitive' } }] },
      ],
    });
  });

  it('matches anything for an empty query', () => {
    expect(nameWhere('   ')).toEqual({});
    expect(nameWhere(null)).toEqual({});
  });
});
