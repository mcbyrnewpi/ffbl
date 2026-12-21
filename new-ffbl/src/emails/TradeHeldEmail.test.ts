import { describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import { heldTradeNotice } from '@/server/trades/held-notice';
import { TradeHeldEmail } from './TradeHeldEmail';

describe('TradeHeldEmail', () => {
  it('renders the problem, the cutoff and a link to the trade', async () => {
    const notice = heldTradeNotice({ partnerNames: ['Bullet Club'], problem: 'MLB is over its limit (4/3).', expiresAt: new Date('2027-01-11T21:30:00Z'), deadline: null });
    const html = await render(TradeHeldEmail({ ...notice, tradeId: 't1', appUrl: 'https://ffbl.example' }));
    expect(html).toContain('MLB is over its limit (4/3).');
    expect(html).toContain('Jan 11, 4:30 PM ET');
    expect(html).toContain('https://ffbl.example/trades/t1');
  });
});
