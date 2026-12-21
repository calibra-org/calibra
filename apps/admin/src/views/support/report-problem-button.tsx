"use client";

import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { LifeBuoy } from "#/icons";
import type { SupportEntry } from "#/lib/support/entry";

import { useReportProblem } from "./report-problem";
import type { ReportSubject } from "./report-problem";

/**
 * A quiet «گزارش مشکل» for a server-rendered page header that has no overflow menu (the
 * subscription page, topic billing). Ghost, so the page's one primary stays the only filled button.
 */
export function ReportProblemButton({ subject, entry }: { subject: ReportSubject; entry: SupportEntry }) {
    const t = useTranslations("Support.shell.report");
    const report = useReportProblem();
    return (
        <Button variant="ghost" size="sm" onClick={() => report(entry)}>
            <LifeBuoy className="size-4" aria-hidden="true" />
            {t(subject)}
        </Button>
    );
}
