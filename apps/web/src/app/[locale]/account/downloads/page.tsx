import { FileDown } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { DownloadButton } from "#/components/account/download-button";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getDownloads } from "#/lib/data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("downloads"), robots: { index: false } };
}

/**
 * Download grants from digital purchases, with remaining downloads and expiry. The API's grant row
 * carries ids only (no product name / file name yet — see the API gaps in AGENTS.md), so rows are
 * labelled by order.
 */
async function DownloadsPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, to, activeLocale, downloads] = await Promise.all([
        getTranslations("account"),
        getTranslations("order"),
        getLocale(),
        getDownloads(),
    ]);
    return (
        <div>
            <PageHeader title={t("downloads")} />
            {downloads.length === 0 ? (
                <EmptyState icon={<FileDown aria-hidden="true" className="size-8" />} title={t("noDownloads")} />
            ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                    {downloads.map((grant) => {
                        const left =
                            grant.download_limit === null || grant.download_limit === undefined
                                ? null
                                : Math.max(0, grant.download_limit - grant.downloads_used);
                        return (
                            <li key={grant.id} className="flex items-center gap-4 p-4 sm:p-5">
                                <span className="grid size-11 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                                    <FileDown aria-hidden="true" className="size-5" />
                                </span>
                                <div className="flex-1 space-y-0.5 text-sm">
                                    <p className="font-semibold text-foreground">
                                        {grant.order_id
                                            ? to("number", { number: localDigits(grant.order_id, activeLocale) })
                                            : `#${grant.id}`}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {left === null ? t("unlimited") : t("downloadsLeft", { count: left })}
                                        {grant.expires_at
                                            ? ` · ${t("expires", { date: formatDate(grant.expires_at, activeLocale) })}`
                                            : ""}
                                    </p>
                                </div>
                                {left === 0 ? null : <DownloadButton id={grant.id} />}
                                <span className="sr-only">{formatNumber(grant.downloads_used, activeLocale)}</span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function DownloadsPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.downloads.generate()} fallback={<AccountSkeleton />}>
            {() => <DownloadsPageContent {...props} />}
        </ShopperHole>
    );
}
