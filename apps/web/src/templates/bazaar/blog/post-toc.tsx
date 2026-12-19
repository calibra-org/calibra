import { ListTree } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { PostTocEntry } from "#/lib/content/post-body";
import { formatNumber } from "#/lib/format";

import { cn } from "../lib/cn";
import { Collapsible } from "../ui/collapsible";

import { TocSpy } from "./toc-spy";

/** A post shows a table of contents from three headings up (blog spec §4.4). */
export const TOC_MIN_HEADINGS = 3;

/** Past this many entries the side outline lists only the H2s, so it fits one screen beside the text. */
export const TOC_ASIDE_MAX = 9;

/**
 * The side table of contents (from `xl`, in the sticky aside): «فهرست مطالب» over the entries on a
 * hairline, the reader's section marked as they scroll.
 */
export function PostTocAside({ entries }: { entries: PostTocEntry[] }) {
    const t = useTranslations("bazaar.blog");
    return (
        <nav aria-label={t("toc")} className="flex flex-col">
            <p className="mb-3 text-meta font-bold text-foreground">{t("toc")}</p>
            <TocSpy entries={entries} />
        </nav>
    );
}

/**
 * The table of contents below `xl`: one closed disclosure on the muted ground, «فهرست مطالب · ۶
 * بخش», opening to the same entries. The writer's marker block renders it in place; without one the
 * page puts it under the header. `className` carries the caller's breakpoint (`xl:hidden`).
 */
export function PostTocDisclosure({
    entries,
    title,
    className,
}: {
    entries: PostTocEntry[];
    title?: string;
    className?: string;
}) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const label = title ?? t("toc");
    return (
        <nav aria-label={label} className={cn("rounded-card bg-muted px-4", className)}>
            <Collapsible
                icon={<ListTree aria-hidden="true" className="size-4.5 shrink-0 text-accent-ink" />}
                label={
                    <span className="text-[0.9375rem] font-bold">
                        {label}
                        <span className="ms-2 text-meta font-normal text-muted-foreground before:me-2 before:content-['·']">
                            {t("tocSections", { count: formatNumber(entries.length, locale) })}
                        </span>
                    </span>
                }
            >
                <TocSpy entries={entries} />
            </Collapsible>
        </nav>
    );
}
