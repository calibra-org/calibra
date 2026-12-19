import { ListTree } from "lucide-react";
import { useTranslations } from "next-intl";

import type { PostTocEntry } from "#/lib/content/post-body";

import { Accordion } from "../ui/accordion";

import { TocSpy } from "./toc-spy";

/** A post shows a table of contents from three headings up (blog spec §6.8). */
export const TOC_MIN_HEADINGS = 3;

/** The sticky side table of contents (from `lg`), with scroll-spy. */
export function PostTocAside({ entries }: { entries: PostTocEntry[] }) {
    const t = useTranslations("bazaar.blog");
    return (
        <nav aria-label={t("toc")} className="sticky top-[calc(var(--sticky-top)+1.5rem)] flex flex-col gap-2">
            <p className="flex items-center gap-1.5 text-body-sm font-bold text-foreground">
                <ListTree aria-hidden="true" className="size-4 text-accent-ink" />
                {t("toc")}
            </p>
            <TocSpy entries={entries} />
        </nav>
    );
}

/** The table of contents on phones and tablets: one closed disclosure row above the body. */
export function PostTocDisclosure({ entries }: { entries: PostTocEntry[] }) {
    const t = useTranslations("bazaar.blog");
    return (
        <nav aria-label={t("toc")} className="rounded-card border border-divider bg-surface px-4">
            <Accordion
                headingLevel={2}
                items={[
                    {
                        value: "toc",
                        title: t("toc"),
                        content: (
                            <ol className="flex flex-col gap-0.5 pb-3 text-body">
                                {entries.map((entry) => (
                                    <li key={entry.id} className={entry.level === 3 ? "ps-4" : undefined}>
                                        <a href={`#${entry.id}`} className="block py-1.5 text-foreground hover:text-accent-ink">
                                            {entry.text}
                                        </a>
                                    </li>
                                ))}
                            </ol>
                        ),
                    },
                ]}
            />
        </nav>
    );
}
