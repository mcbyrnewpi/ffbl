import { describe, expect, it } from 'vitest';
import { canSeeTradeNote, NoteSchema } from './note';

const trade = { initiatingTeamId: 'a', assets: [{ fromTeamId: 'a', toTeamId: 'b' }] };
const viewer = (teamId: string | null, isCommish = false) => ({ teamId, isCommish });

describe('canSeeTradeNote', () => {
  it('shows the note to the teams in the trade and the commissioner, and to nobody else, even once processed', () => {
    expect(canSeeTradeNote(viewer('a'), trade)).toBe(true);
    expect(canSeeTradeNote(viewer('b'), trade)).toBe(true);
    expect(canSeeTradeNote(viewer(null, true), trade)).toBe(true);
    expect(canSeeTradeNote(viewer('c'), trade)).toBe(false);
    expect(canSeeTradeNote(viewer(null), trade)).toBe(false);
    expect(canSeeTradeNote(null, trade)).toBe(false);
  });
});

describe('NoteSchema', () => {
  it('trims a note, and turns an empty one into no note', () => {
    expect(NoteSchema.parse('  Let us talk.  ')).toBe('Let us talk.');
    expect(NoteSchema.parse('   ')).toBeNull();
    expect(NoteSchema.parse(undefined)).toBeNull();
  });

  it('refuses a note over 1,000 characters', () => {
    expect(NoteSchema.safeParse('x'.repeat(1000)).success).toBe(true);
    expect(NoteSchema.safeParse('x'.repeat(1001)).success).toBe(false);
  });
});
