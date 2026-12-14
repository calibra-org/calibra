"use client";

import { useLocale, useTranslations } from "next-intl";

import type { ComposerTarget } from "#/components/composer/customize-shop";
import { launchComposer } from "#/components/composer/launch-composer";
import { useEditingLocale } from "#/components/localized";
import { FileText, Newspaper, Palette } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { groupReferences, pageTitle, referenceComposerTarget, type ReferenceGroup } from "#/lib/pages/page-helpers";
import type { PageReference } from "#/lib/queries/pages";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

/** A post, another page, or the shop design. */
function iconOf(group: ReferenceGroup) {
    if (group.postId !== null) return Newspaper;
    return group.pageId !== null ? FileText : Palette;
}

/** The name of the place a link lives in: the footer, a fixed design page, or another page's title. */
export function useGroupName(): (group: ReferenceGroup) => string {
    const t = useTranslations("Pages.references");
    const { mainLocale } = useEditingLocale();
    return (group) => {
        if (group.pageId !== null || group.postId !== null) return pageTitle(group.label, mainLocale);
        if (group.scope === "footer") return t("footer");
        if (group.scope === "home" || group.scope === "product" || group.scope === "listing") return t(`design.${group.scope}`);
        return t("design.other");
    };
}

/**
 * "Linked from": every place that links to the page, one row per place (the shop footer, a design
 * page, another content page, a blog post), each marked live, draft, or both. Other pages open their
 * settings, posts open in the post editor; the footer and the design pages open in the Composer.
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
    const locale = useLocale();
    const nameOf = useGroupName();
    const groups = groupReferences(references);
    /** Other pages open their settings; a design place (the footer) opens in the Composer. */
    const linkOf = (group: ReferenceGroup, name: string) => {
        if (compact) return name;
        if (group.postId !== null) {
            return (
                <Link href={routes.posts.detail.generate({ id: group.postId }) as never} className="hover:underline">
                    {name}
                </Link>
            );
        }
        if (group.pageId !== null) {
            return (
                <Link href={routes.pages.detail.generate({ id: group.pageId }) as never} className="hover:underline">
                    {name}
                </Link>
            );
        }
        const target = referenceComposerTarget(group);
        if (target === null) return name;
        return (
            <button
                type="button"
                className="text-start hover:underline"
                title={t("openInComposer")}
                onClick={() => launchComposer(target as ComposerTarget, locale)}
            >
                {name}
            </button>
        );
    };
    return (
        <ul className={cn("flex flex-col divide-y divide-border rounded-md border border-border", className)}>
            {groups.map((group) => {
                const Icon = iconOf(group);
                const name = nameOf(group);
                return (
                    <li key={group.key} className={cn("flex items-center gap-3 px-3", compact ? "py-2" : "py-2.5")}>
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-ui" title={name}>
                            {linkOf(group, name)}
                        </span>
                        <span className="shrink-0 text-muted-foreground text-meta">
                            {group.live && group.draft ? t("liveAndDraft") : group.live ? t("live") : t("draftOnly")}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
