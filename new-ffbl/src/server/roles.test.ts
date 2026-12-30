import { describe, expect, it } from 'vitest';
import { canSeeManagerEmails, isLeagueMember } from './roles';

describe('isLeagueMember', () => {
  it('is a manager of any team or the commissioner', () => {
    expect(isLeagueMember({ role: 'OWNER', teamId: 't' })).toBe(true);
    expect(isLeagueMember({ role: 'COMMISH', teamId: null })).toBe(true);
    expect(isLeagueMember({ role: 'ADMIN', teamId: null })).toBe(true);
  });

  it('is not a signed-in user without a team, or a visitor', () => {
    expect(isLeagueMember({ role: 'OWNER', teamId: null })).toBe(false);
    expect(isLeagueMember(null)).toBe(false);
  });
});

describe('canSeeManagerEmails', () => {
  it("shows a team's emails to its own managers and the commissioner", () => {
    expect(canSeeManagerEmails({ role: 'OWNER', teamId: 't' }, 't')).toBe(true);
    expect(canSeeManagerEmails({ role: 'COMMISH', teamId: null }, 't')).toBe(true);
  });

  it('hides them from other teams and visitors', () => {
    expect(canSeeManagerEmails({ role: 'OWNER', teamId: 'other' }, 't')).toBe(false);
    expect(canSeeManagerEmails({ role: 'OWNER', teamId: null }, 't')).toBe(false);
    expect(canSeeManagerEmails(null, 't')).toBe(false);
  });
});
