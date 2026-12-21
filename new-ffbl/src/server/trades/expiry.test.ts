import { describe, expect, it } from 'vitest';
import { displayStatus, timeLeft } from './expiry';

const NOW = new Date('2027-01-10T12:00:00Z');
const inMs = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

describe('displayStatus', () => {
  it('shows a pending trade as expired once its time has passed, whatever the row says', () => {
    expect(displayStatus({ status: 'PENDING', expiresAt: inMs(-1) }, NOW)).toBe('EXPIRED');
    expect(displayStatus({ status: 'PENDING', expiresAt: NOW }, NOW)).toBe('EXPIRED');
    expect(displayStatus({ status: 'PENDING', expiresAt: inMs(1) }, NOW)).toBe('PENDING');
    expect(displayStatus({ status: 'PENDING', expiresAt: null }, NOW)).toBe('PENDING');
  });

  it('leaves closed trades alone', () => {
    expect(displayStatus({ status: 'PROCESSED', expiresAt: inMs(-DAY) }, NOW)).toBe('PROCESSED');
  });
});

describe('timeLeft', () => {
  it.each([
    [3 * DAY + 5 * HOUR, '3 days'],
    [DAY, '1 day'],
    [DAY - MIN, '23 hours'],
    [HOUR, '1 hour'],
    [HOUR - 1, '59 minutes'],
    [30_000, 'under a minute'],
  ])('%i ms is %s', (ms, text) => {
    expect(timeLeft(inMs(ms), NOW)).toBe(text);
  });
});
