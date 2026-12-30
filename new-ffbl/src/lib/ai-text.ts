// AI write-ups as markdown (PLAN S9). The old views built HTML with regex and inserted it raw,
// and team names in the prompt are editable, so a name could carry a script. Now the text stays
// markdown and react-markdown renders it, which never renders raw HTML. This keeps the old
// look: a paragraph before each bold lead-in, ALL-CAPS labels in bold, and line breaks kept.
// Step 7 (AI foundation) reworks the output itself.

export function aiMarkdown(text: string | undefined | null): string {
  if (!text) return 'Analysis unavailable.';
  return text
    .replace(/\\n/g, '\n')
    .replace(/([.!?])\s+(?=\*\*)/g, '$1\n\n')
    .replace(/^([A-Z][A-Z\s]+):/gm, '**$1:**')
    .replace(/([^\n])\n(?!\n)/g, '$1  \n');
}
