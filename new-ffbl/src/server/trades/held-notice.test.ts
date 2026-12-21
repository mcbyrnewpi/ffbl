import { describe, expect, it } from 'vitest';
import { heldTradeNotice } from './held-notice';

const EXPIRES = new Date('2027-01-11T21:30:00Z'); // 4:30 PM Eastern
const base = { partnerNames: ['Bullet Club'], problem: 'AAA is over its limit (3/2).', expiresAt: EXPIRES, deadline: null };

describe('heldTradeNotice', () => {
  it('says what is wrong and gives the 24-hour cutoff in Eastern time', () => {
    const n = heldTradeNotice(base);
    expect(n.subject).toBe('FFBL trade on hold: your roster needs a change');
    expect(n.intro).toBe('Every team has approved your trade with Bullet Club, but it can\'t go through yet.');
    expect(n.problem).toBe('AAA is over its limit (3/2).');
    expect(n.cutoff).toBe('Update your moves by Jan 11, 4:30 PM ET, or the trade expires.');
  });

  it('names the trade deadline instead when it comes first', () => {
    const n = heldTradeNotice({ ...base, deadline: new Date('2027-01-11T17:00:00Z') });
    expect(n.cutoff).toBe('Update your moves before the trade deadline, Jan 11, 12:00 PM ET, or the trade won\'t happen.');
  });

  it('keeps the 24-hour cutoff when the deadline is later', () => {
    expect(heldTradeNotice({ ...base, deadline: new Date('2027-02-01T00:00:00Z') }).cutoff).toMatch(/by Jan 11, 4:30 PM ET/);
  });

  it('lists every other team in a 3-team trade', () => {
    expect(heldTradeNotice({ ...base, partnerNames: ['Bullet Club', 'Chinballs'] }).intro).toMatch(/with Bullet Club and Chinballs,/);
  });
});
