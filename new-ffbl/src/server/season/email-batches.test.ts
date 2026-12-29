import { describe, expect, it, vi } from 'vitest';
import { sendInBatches } from './email-batches';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));

describe('sendInBatches', () => {
  it('sends up to 100 per request, so a league-wide send is one request', async () => {
    const send = vi.fn<(batch: unknown[]) => Promise<{ error: null }>>(async () => ({ error: null }));
    expect(await sendInBatches(items(16), send)).toEqual({ sent: 16, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    await sendInBatches(items(250), send);
    expect(send.mock.calls.slice(1).map(([batch]) => batch.length)).toEqual([100, 100, 50]);
  });

  it('counts a refused or failed batch as failed, and still tries the rest', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = vi
      .fn()
      .mockResolvedValueOnce({ error: { name: 'rate_limit_exceeded', message: 'Too many requests' } })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ error: null });
    expect(await sendInBatches(items(250), send)).toEqual({ sent: 50, failed: 200 });
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('sends nothing when there is nothing to send', async () => {
    const send = vi.fn();
    expect(await sendInBatches([], send)).toEqual({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});
