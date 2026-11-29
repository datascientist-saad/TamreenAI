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
    <nav className="flex gap-1 overflow-x-auto overscroll-x-contain pb-0.5" aria-label="Records views">
      {RECORDS_VIEWS.map((tab) => {
        const href = `/records?view=${tab.id}&range=${range}`;
        const active = view === tab.id;
        return (
          <Link
            key={tab.id}
            href={href}
            scroll={false}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors",
              active ? "bg-maroon text-white" : "bg-card text-muted ring-1 ring-line hover:text-ink",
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
    <div className="flex flex-wrap gap-2" role="group" aria-label="Time range">
      {RANGES.map((item) => (
        <Link
          key={item}
          href={`/records?view=${view}&range=${item}`}
          scroll={false}
          className={cn("btn btn-sm", range === item ? "btn-primary" : "btn-ghost")}
          aria-pressed={range === item}
        >
          {item}
        </Link>
      ))}
    </div>
  );
}
