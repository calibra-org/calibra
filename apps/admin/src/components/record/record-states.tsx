"use client";

import { useTabTitle } from "@raayti/panel-kit/tab";
import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { AlertTriangle, SearchX } from "#/icons";
import { Link } from "#/lib/i18n/navigation";

export { RecordBanner } from "./next-step";

export interface RecordNotFoundProps {
    /** The record's noun («کد تخفیف», «سفارش»), used in «این کد تخفیف پیدا نشد». */
    resource: string;
    /** The list the record belongs to (locale-free path). */
    backHref: string;
    /** «بازگشت به کدهای تخفیف». */
    backLabel: string;
}

/**
 * A record URL whose record cannot be shown: a malformed id, a 404 (deleted, never existed, another
 * shop). Never fall through to an empty form: Save would write blank data over the id.
 */
export function RecordNotFound({ resource, backHref, backLabel }: RecordNotFoundProps) {
    const t = useTranslations("RecordPage.notFound");
    useTabTitle(t("tab", { resource }));
    return (
        <EmptyState
            icon={SearchX}
            title={t("title", { resource })}
            description={t("description")}
            action={
                <Button size="sm" render={<Link href={backHref as never} />}>
                    {backLabel}
                </Button>
            }
        />
    );
}

/** The record's first load failed (a proxy 5xx, a dropped connection), with a retry. */
export function RecordLoadError({ onRetry, isRetrying = false }: { onRetry: () => void; isRetrying?: boolean }) {
    const t = useTranslations("RecordPage.loadError");
    return (
        <EmptyState
            icon={AlertTriangle}
            title={t("title")}
            description={t("description")}
            action={
                <Button type="button" size="sm" onClick={onRetry} isLoading={isRetrying}>
                    {t("retry")}
                </Button>
            }
        />
    );
}
