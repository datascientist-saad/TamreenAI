import { notFound } from "next/navigation";
import { HomePreviewClient } from "./preview-client";

/** Dev-only visual preview with mock athlete data — not linked from the product nav. */
export default function HomePreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <HomePreviewClient />;
}
