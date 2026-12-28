// A year picker that changes the page's URL (?season= or ?year=), so a year can be linked to and the
// back button works (step 5b.4).
'use client';

import { usePathname, useRouter } from 'next/navigation';

type Props = { label: string; param: string; years: number[]; value: number; describe?: (year: number) => string | null };

export default function YearSelect({ label, param, years, value, describe }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
      {label}
      <select
        value={value}
        onChange={(e) => router.push(`${pathname}?${param}=${e.target.value}`)}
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
