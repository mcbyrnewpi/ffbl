// An AI write-up, rendered as markdown. react-markdown never renders raw HTML, so whatever the
// model returns (or a team name it repeats) shows as text, never as markup (PLAN S9).
import ReactMarkdown from 'react-markdown';
import { aiMarkdown } from '@/lib/ai-text';

export default function AiText({ text, className }: { text: string | undefined | null; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown
        components={{
          p: ({ children }) => <p className="mb-4 last:mb-0">{children}</p>,
          strong: ({ children }) => <strong className="font-black text-slate-900">{children}</strong>,
        }}
      >
        {aiMarkdown(text)}
      </ReactMarkdown>
    </div>
  );
}
