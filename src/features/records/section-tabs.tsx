"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { RECORDS_VIEWS, type RecordsView } from "./types";

const RANGES = ["7d", "30d", "90d", "180d", "1y"] as const;

export function RecordsViewTabs({ view }: { view: RecordsView }) {
  const params = useSearchParams();
  const range = params.get("range") ?? "30d";

  return (
    <nav className="flex gap-0.5 overflow-x-auto overscroll-x-contain border-b border-line pb-px" aria-label="Records views">
      {RECORDS_VIEWS.map((tab) => {
        const href = `/records?view=${tab.id}&range=${range}`;
        const active = view === tab.id;
        return (
          <Link
            key={tab.id}
            href={href}
            scroll={false}
            className={cn(
              "shrink-0 border-b-2 px-3 py-2 text-sm font-semibold transition-colors",
              active
                ? "border-maroon text-ink"
                : "border-transparent text-muted hover:text-ink",
            )}
            aria-current={active ? "page" : undefined}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function RecordsRangeTabs({ view, range }: { view: RecordsView; range: string }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Time range">
      {RANGES.map((item) => (
        <Link
          key={item}
          href={`/records?view=${view}&range=${item}`}
          scroll={false}
          className={cn(
            "rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-semibold transition-colors",
            range === item ? "bg-maroon text-white" : "text-muted hover:bg-elevated hover:text-ink",
          )}
          aria-pressed={range === item}
        >
          {item}
        </Link>
      ))}
    </div>
  );
}
