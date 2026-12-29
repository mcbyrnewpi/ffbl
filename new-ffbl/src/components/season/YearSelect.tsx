// A year picker that changes the page's URL (?season= or ?year=), so a year can be linked to and the
// back button works (step 5b.4).
'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

type Props = { label: string; param: string; years: number[]; value: number; describe?: (year: number) => string | null };

export default function YearSelect({ label, param, years, value, describe }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Keep the page's other choices (such as the standings view) when the year changes.
  const go = (year: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(param, year);
    router.push(`${pathname}?${params}`);
  };
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
      {label}
      <select
        value={value}
        onChange={(e) => go(e.target.value)}
        className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-bold text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {years.map((year) => {
          const note = describe?.(year);
          return (
            <option key={year} value={year}>
              {note ? `${year} (${note})` : year}
            </option>
          );
        })}
      </select>
    </label>
  );
}
