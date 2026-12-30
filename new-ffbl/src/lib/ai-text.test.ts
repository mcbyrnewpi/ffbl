import { describe, expect, it } from 'vitest';
import { aiMarkdown } from './ai-text';

describe('aiMarkdown', () => {
  it('turns escaped newlines into line breaks', () => {
    expect(aiMarkdown('One.\\nTwo.')).toBe('One.  \nTwo.');
  });

  it('starts a new paragraph before a bold lead-in after a sentence', () => {
    expect(aiMarkdown('A good deal. **Verdict:** win.')).toBe('A good deal.\n\n**Verdict:** win.');
  });

  it('bolds an ALL-CAPS label at the start of a line', () => {
    expect(aiMarkdown('BOTTOM LINE: fair.')).toBe('**BOTTOM LINE:** fair.');
  });

  it('says so when there is nothing to show', () => {
    expect(aiMarkdown(undefined)).toBe('Analysis unavailable.');
    expect(aiMarkdown('')).toBe('Analysis unavailable.');
  });

  it('leaves HTML as text for the renderer to escape', () => {
    expect(aiMarkdown('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });
});
