import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMISH_MODE_COOKIE, commishModeCookie } from '@/lib/commish-mode';
import { actsAsCommish, commishModeOn } from './commish-mode';

const jar = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => (name === 'ffbl-commish-mode' && jar.value !== undefined ? { value: jar.value } : undefined) }) }));

beforeEach(() => {
  jar.value = undefined;
});

describe('commissioner mode', () => {
  it('is off unless this browser turned it on', async () => {
    expect(await commishModeOn()).toBe(false);
    jar.value = 'off';
    expect(await commishModeOn()).toBe(false);
    jar.value = 'on';
    expect(await commishModeOn()).toBe(true);
  });

  it('lets only a commissioner act as one, and only with the mode on', async () => {
    jar.value = 'on';
    expect(await actsAsCommish({ role: 'COMMISH' })).toBe(true);
    expect(await actsAsCommish({ role: 'ADMIN' })).toBe(true);
    expect(await actsAsCommish({ role: 'OWNER' })).toBe(false);
    expect(await actsAsCommish(null)).toBe(false);
    jar.value = 'off';
    expect(await actsAsCommish({ role: 'COMMISH' })).toBe(false);
  });

  it('remembers the choice for a year, site-wide', () => {
    expect(COMMISH_MODE_COOKIE).toBe('ffbl-commish-mode');
    expect(commishModeCookie(true)).toBe('ffbl-commish-mode=on; path=/; max-age=31536000; samesite=lax');
    expect(commishModeCookie(false)).toMatch(/^ffbl-commish-mode=off;/);
  });
});
