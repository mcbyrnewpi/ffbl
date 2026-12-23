// Shown once per screen while the league isn't enforcing roster limits (the offseason, say):
// counts still show each limit so managers can plan, but nothing warns (owner, 2026-12-23).
export default function LimitsOffNote({ className = '' }: { className?: string }) {
  return <p className={`text-sm text-slate-600 ${className}`}>Roster limits are off. You&apos;ll need to be within them when the commissioner turns them back on.</p>;
}
