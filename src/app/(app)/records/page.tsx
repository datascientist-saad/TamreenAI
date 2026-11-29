import { PageFrame } from "@/components/page";
import { RecordsBoard } from "@/features/records/board";
import { loadRecordsBoard } from "@/features/records/load";
import { requireUser } from "@/server/guard";

export default async function RecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; range?: string }>;
}) {
  const query = await searchParams;
  const { supabase, user } = await requireUser();
  const data = await loadRecordsBoard(supabase, user.id, {
    view: query.view,
    range: query.range,
  });

  const titles: Record<string, { title: string; lede: string }> = {
    overview: {
      title: "Performance board",
      lede: "PRs, baselines, Garmin, and Strava in one analytical board — charts first.",
    },
    marks: {
      title: "Personal marks",
      lede: "Compare PRs, baselines, and Garmin-derived bests with relative scales.",
    },
    garmin: {
      title: "Garmin analytics",
      lede: "Activities, steps, sleep, HRV, body battery, and training stress pulled from Garmin.",
    },
    trends: {
      title: "Trends",
      lede: "Time-series across volume, recovery signals, and personal records.",
    },
    sports: {
      title: "By sport",
      lede: "Sport-by-sport marks and session history from Tamreen, Garmin, and Strava.",
    },
  };
  const copy = titles[data.view] ?? titles.overview;

  return (
    <PageFrame eyebrow="Records" title={copy.title} lede={copy.lede}>
      <RecordsBoard data={data} />
    </PageFrame>
  );
}
