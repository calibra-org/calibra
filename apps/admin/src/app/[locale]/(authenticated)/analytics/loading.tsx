"use client";

import { usePathname } from "#/lib/i18n/navigation";
import { ReportBodySkeleton } from "#/views/analytics/components/report-body-skeleton";
import { reportIdFor } from "#/views/analytics/components/report-chrome";

/**
 * Shown on a tab click while the report streams in; also the boundary the router prefetches up to.
 * `loading.tsx` wraps this segment's pages (and its child segments) but never its own `layout.tsx`,
 * and the layout holds the analytics chrome — title row, report tabs, toolbar — so only the report
 * body skeletons, in the shape of the report being opened (the pathname has already moved to it).
 */
export default function Loading() {
    return <ReportBodySkeleton reportId={reportIdFor(usePathname())} />;
}
