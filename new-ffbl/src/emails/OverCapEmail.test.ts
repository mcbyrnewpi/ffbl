import { describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import { overCapNotice } from '@/server/season/compliance';
import { OverCapEmail } from './OverCapEmail';

describe('OverCapEmail', () => {
  it('renders the problem, what to do and a link to the roster', async () => {
    const notice = overCapNotice({ teamName: 'Bridge Four', count: 43, cap: 40, afterCompliance: false });
    const html = await render(OverCapEmail({ ...notice, teamId: 't1', appUrl: 'https://ffbl.example' }));
    expect(html).toContain('Bridge Four has 43 players, 3 over the offseason cap of 40.');
    expect(html).toContain('Drop or trade 3 players');
    expect(html).toContain('https://ffbl.example/teams/t1');
  });
});
