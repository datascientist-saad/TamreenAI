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
      title: "Records",
      lede: "PRs, volume, and connected-app signals in one place.",
    },
    marks: {
      title: "Personal marks",
      lede: "PRs, baselines, and Garmin bests side by side.",
    },
    garmin: {
      title: "Garmin",
      lede: "Steps, sleep, HRV, body battery, and activities from your watch.",
    },
    trends: {
      title: "Trends",
      lede: "Volume and recovery over the selected range.",
    },
    sports: {
      title: "By sport",
      lede: "Marks and sessions from Tamreen, Garmin, and Strava.",
    },
  };
  const copy = titles[data.view] ?? titles.overview;

  return (
    <PageFrame eyebrow="Records" title={copy.title} lede={copy.lede} width="wide">
      <RecordsBoard data={data} />
    </PageFrame>
  );
}
