import { describe, expect, it } from 'vitest';
import { formatBirthdate } from './birthdate';

describe('formatBirthdate', () => {
  // A birthday is a calendar date. Read through the browser's clock it was a day early in the US,
  // because midnight UTC is still the previous evening there.
  it('shows the calendar date as stored, whatever the time zone', () => {
    expect(formatBirthdate('2001-06-21')).toBe('6/21/2001');
    expect(formatBirthdate('2002-09-21T00:00:00.000Z')).toBe('9/21/2002');
    expect(formatBirthdate(new Date('2002-09-21T00:00:00Z'))).toBe('9/21/2002');
  });

  it('gives null for a missing or unreadable date', () => {
    expect(formatBirthdate(null)).toBeNull();
    expect(formatBirthdate(undefined)).toBeNull();
    expect(formatBirthdate('')).toBeNull();
    expect(formatBirthdate('not a date')).toBeNull();
  });
});
