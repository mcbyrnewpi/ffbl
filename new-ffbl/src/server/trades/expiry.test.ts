import { describe, expect, it } from 'vitest';
import { displayStatus, etMoment, expiryText, timeLeft } from './expiry';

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

// NOW is 7:00 AM ET on Sunday, Jan 10.
describe('etMoment', () => {
  it('gives the league time, then the day', () => {
    expect(etMoment(new Date('2027-01-13T14:14:00Z'))).toBe('9:14 AM ET on Wed, Jan 13');
    expect(etMoment(new Date('2027-07-04T01:30:00Z'))).toBe('9:30 PM ET on Sat, Jul 3'); // daylight time
  });
});

describe('expiryText', () => {
  it('names the moment an offer expires, not a rounded countdown', () => {
    // Sent with "in 3 days" a few seconds ago: no "2 days".
    expect(expiryText(inMs(3 * DAY - 5_000), NOW)).toBe('Expires at 6:59 AM ET on Wed, Jan 13');
    expect(expiryText(inMs(DAY), NOW)).toBe('Expires at 7:00 AM ET on Mon, Jan 11');
  });

  it('adds a countdown in the last 24 hours', () => {
    expect(expiryText(inMs(5 * HOUR), NOW)).toBe('Expires at 12:00 PM ET on Sun, Jan 10 (in 5 hours)');
    expect(expiryText(inMs(DAY - MIN), NOW)).toBe('Expires at 6:59 AM ET on Mon, Jan 11 (in 23 hours)');
    expect(expiryText(inMs(20 * MIN), NOW)).toBe('Expires at 7:20 AM ET on Sun, Jan 10 (in 20 minutes)');
  });
});
