"use client";

import { useTranslations } from "next-intl";

import type { RecordMenuItem } from "#/components/record/record-header";
import { LifeBuoy } from "#/icons";
import type { SupportEntry } from "#/lib/support/entry";
import { supportReporter } from "#/lib/support/report";

/**
 * «گزارش مشکل با این …» (`docs/support.md` §2 "Contextual links"): a record header's overflow row,
 * or a failure's link, that opens the global new-ticket sheet with the record linked and the topic
 * preselected. `kind` picks the label («گزارش مشکل با این سفارش»).
 */
export type ReportSubject = "order" | "product" | "customer" | "return" | "page" | "payment" | "billing" | "import";

/** Opens the new-ticket sheet through the opener the shop shell registered (`#/lib/support/report`). */
export function useReportProblem() {
    return (entry: SupportEntry) => supportReporter()?.openEntry(entry);
}

/** The overflow row a record page appends (separated from its own actions). */
export function useReportMenuItem(subject: ReportSubject, entry: SupportEntry): RecordMenuItem {
    const t = useTranslations("Support.shell.report");
    const report = useReportProblem();
    return {
        id: "support-report",
        label: t(subject),
        icon: <LifeBuoy className="size-4 text-muted-foreground" aria-hidden="true" />,
        onSelect: () => report(entry),
        separatorBefore: true,
    };
}
