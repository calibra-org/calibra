"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { FileText, Palette } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { groupReferences, pageTitle, type ReferenceGroup } from "#/lib/pages/page-helpers";
import type { PageReference } from "#/lib/queries/pages";
import { cn } from "#/lib/utils";

/** The name of the place a link lives in: the footer, a fixed design page, or another page's title. */
function useGroupName(): (group: ReferenceGroup) => string {
    const t = useTranslations("Pages.references");
    const locale = useLocale() as Locale;
    return (group) => {
        if (group.pageId !== null) return pageTitle(group.label, locale);
        if (group.scope === "footer") return t("footer");
        if (group.scope === "home" || group.scope === "product" || group.scope === "listing") return t(`design.${group.scope}`);
        return t("design.other");
    };
}

/**
 * "Linked from": every place that links to the page, one row per place (the shop footer, a design
 * page, another content page), each marked live, draft, or both. Other pages open their settings.
 */
export function PageReferenceList({
    references,
    className,
    compact = false,
}: {
    references: readonly PageReference[];
    className?: string;
    /** Inside a confirm dialog: no links out of the dialog, tighter rows. */
    compact?: boolean;
}) {
    const t = useTranslations("Pages.references");
    const nameOf = useGroupName();
    const groups = groupReferences(references);
    return (
        <ul className={cn("flex flex-col divide-y divide-border rounded-md border border-border", className)}>
            {groups.map((group) => {
                const Icon = group.pageId !== null ? FileText : Palette;
                const name = nameOf(group);
                return (
                    <li key={group.key} className={cn("flex items-center gap-3 px-3", compact ? "py-2" : "py-2.5")}>
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-sm" title={name}>
                            {group.pageId !== null && !compact ? (
                                <Link href={`/pages/${group.pageId}` as never} className="hover:underline">
                                    {name}
                                </Link>
                            ) : (
                                name
                            )}
                        </span>
                        <span className="shrink-0 text-muted-foreground text-xs">
                            {group.live && group.draft ? t("liveAndDraft") : group.live ? t("live") : t("draftOnly")}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
