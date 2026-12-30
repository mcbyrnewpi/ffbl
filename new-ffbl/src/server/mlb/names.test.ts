import { describe, expect, it } from 'vitest';
import { mlbName, searchKey } from './names';

describe('mlbName', () => {
  it('takes the name MLB shows: the use names, suffix included', () => {
    expect(mlbName({ firstName: 'Matthew', useName: 'Matt', lastName: 'Olson', useLastName: 'Olson' })).toEqual({ firstName: 'Matt', lastName: 'Olson', searchName: 'matt olson' });
    expect(mlbName({ firstName: 'Jasrado', useName: 'Jazz', lastName: 'Chisholm', useLastName: 'Chisholm Jr.' })).toEqual({
      firstName: 'Jazz',
      lastName: 'Chisholm Jr.',
      searchName: 'jazz chisholm jr',
    });
  });

  it('falls back to the legal names, and gives nothing without both', () => {
    expect(mlbName({ firstName: 'Avisaíl', lastName: 'García' })).toEqual({ firstName: 'Avisaíl', lastName: 'García', searchName: 'avisail garcia' });
    expect(mlbName({ firstName: 'Shohei' })).toBeNull();
  });
});

describe('searchKey', () => {
  it('drops accents and punctuation, and splits hyphens', () => {
    expect(searchKey('A.J.', 'Smith-Njigba')).toBe('aj smith njigba');
    expect(searchKey('José', null)).toBe('jose');
  });
});
