// A stand-in for the AI SDK's generateText in DB tests that run the whole trade analysis: a grounded
// verdict for whichever teams the prompt lists, and a fixed text for every take. Use it from vi.mock:
//   vi.mock('ai', async (orig) => ({ ...(await orig()), generateText: (await import('@/server/test/fake-ai')).fakeGenerateText }));
export const fakeCalls: { output?: unknown; prompt: string }[] = [];

export async function fakeGenerateText(call: { output?: unknown; prompt: string }) {
  fakeCalls.push(call);
  const meta = { finishReason: 'stop', usage: { inputTokens: 1, outputTokens: 1 }, providerMetadata: { gateway: { cost: '0.001' } } };
  if (!call.output) return { text: 'A take.', ...meta };
  const teams = [...call.prompt.matchAll(/^\[(T\d+)\] (.+?): receives/gm)].map((m) => ({ key: m[1], name: m[2] }));
  // Cite the first fact the prompt lists, so the verdict passes the grounding check.
  const fact = /^ {2}([A-Z]\d+\.\w+): /m.exec(call.prompt)?.[1];
  const reason = { text: 'The rosters change.', facts: fact ? [fact] : [] };
  return {
    output: {
      teams: teams.map((t) => ({ team: t.name, thisSeason: 'B', longTerm: 'B', overall: 'B', summary: 'Fair.' })),
      thisSeasonWinner: 'Even',
      longTermWinner: 'Even',
      reasons: [reason, reason, reason],
      confidence: 'low',
      confidenceNote: 'A test.',
    },
    ...meta,
  };
}
