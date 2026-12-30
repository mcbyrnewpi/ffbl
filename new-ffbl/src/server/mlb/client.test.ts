import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchPeople } from './client';

afterEach(() => vi.unstubAllGlobals());

describe('searchPeople', () => {
  it('also searches a name without its periods, since MLB matches them literally', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const name = new URL(url).searchParams.get('names')!;
        asked.push(name);
        return Response.json({ people: name === 'DJ Peters' ? [{ id: 656847, fullName: 'DJ Peters' }] : [{ id: 592637, fullName: 'D.J. Peterson' }] });
      }),
    );
    expect((await searchPeople('D.J. Peters')).map((p) => p.id)).toEqual([592637, 656847]);
    expect(asked).toEqual(['D.J. Peters', 'DJ Peters']);
  });

  it('searches once for a name without periods', async () => {
    const fetch = vi.fn(async () => Response.json({ people: [{ id: 1 }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await searchPeople('Matt Olson')).toEqual([{ id: 1 }]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
