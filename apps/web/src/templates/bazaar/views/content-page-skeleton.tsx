import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { CrumbsSkeleton, Loading } from "../blog/skeletons";
import {
    CONTACT_CARD,
    CONTACT_LIST,
    CONTACT_NOTE,
    CONTACT_ROW,
    CONTENT_CRUMBS,
    CONTENT_PAGE_GRID,
    FAQ_BOX,
    FAQ_TITLE,
    PAGE_HEAD,
    PAGE_HEAD_INTRO,
    PAGE_HEAD_TITLE,
    PAGE_HEAD_UPDATED,
    TEXT_BODY,
    TEXT_COLUMN,
    TEXT_H2,
    TOC_BOX,
    TOC_COLUMNS,
    TOC_ENTRY,
    TOC_LABEL,
    TOC_LIST,
} from "../composer/content/frame";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { Breadcrumbs } from "../ui/layout";

/** The legal pages every shop starts with, and how many headings their table of contents lists. */
const LEGAL_PAGES: Readonly<Record<string, number>> = { terms: 12, privacy: 5, returns: 6 };

function TextSkeleton({ parts }: { parts: readonly number[] }) {
    return (
        <div>
            {parts.map((lines, index) => (
                <div key={index}>
                    <SkeletonText className={cn("mb-3", TEXT_H2, index > 0 && "mt-9")} widths={["w-1/3"]} />
                    <SkeletonText className={TEXT_BODY} lines={lines} />
                </div>
            ))}
        </div>
    );
}

function LegalSkeleton({ headings }: { headings: number }) {
    const t = useTranslations("bazaar.pages");
    return (
        <div aria-hidden="true" className={cn("w-full max-w-[64rem]", TOC_COLUMNS)}>
            <div className={cn("mb-6 lg:mb-0", TOC_BOX)}>
                <p className={TOC_LABEL}>{t("toc")}</p>
                <div className={TOC_LIST}>
                    {Array.from({ length: headings }, (_, index) => (
                        <div key={index} className={TOC_ENTRY}>
                            <SkeletonText widths={[index % 2 === 0 ? "w-1/2" : "w-2/3"]} />
                        </div>
                    ))}
                </div>
            </div>
            <TextSkeleton parts={Array.from({ length: headings }, () => 1)} />
        </div>
    );
}

function ContactCardSkeleton({ note = false }: { note?: boolean }) {
    return (
        <div aria-hidden="true" className={cn("w-full", TEXT_COLUMN, CONTACT_CARD)}>
            <SkeletonText className={TEXT_H2} widths={["w-40"]} />
            <div className={CONTACT_LIST}>
                {[0, 1, 2].map((row) => (
                    <div key={row} className={CONTACT_ROW}>
                        <Skeleton shape="circle" className="size-10 shrink-0" />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <SkeletonText className="text-body-sm" widths={["w-12"]} />
                            <SkeletonText className="text-body" widths={["w-32"]} />
                        </div>
                    </div>
                ))}
            </div>
            {note ? (
                <SkeletonText
                    className={CONTACT_NOTE}
                    lines={3}
                    widths={["w-full", "w-full lg:w-1/3", "w-2/5 lg:hidden"]}
                    barClassName="bg-border"
                />
            ) : null}
        </div>
    );
}

function AboutSkeleton() {
    return (
        <>
            <div aria-hidden="true" className="flex flex-col gap-3 rounded-banner bg-muted p-5 lg:p-10">
                <SkeletonText className="text-title lg:text-display" widths={["w-40"]} barClassName="bg-border" />
                <SkeletonText
                    className="text-body leading-7 lg:text-title-sm lg:leading-8"
                    lines={2}
                    widths={["w-4/5", "w-2/5 lg:hidden"]}
                    barClassName="bg-border"
                />
            </div>
            <div aria-hidden="true" className={cn("w-full", TEXT_COLUMN)}>
                <SkeletonText className={cn("mb-3", TEXT_H2)} widths={["w-1/2"]} />
                <SkeletonText className={TEXT_BODY} lines={2} widths={["w-full", "w-2/3 lg:hidden"]} />
            </div>
            <Skeleton className="h-34 w-full lg:h-22" />
            <ContactCardSkeleton />
            <Skeleton className="h-24.5 w-full lg:h-27.25" />
        </>
    );
}

function ContactSkeleton() {
    return (
        <>
            <ContactCardSkeleton note />
            <div aria-hidden="true" className={cn("w-full", TEXT_COLUMN)}>
                <SkeletonText className={FAQ_TITLE} widths={["w-32"]} />
                <div className={cn("divide-y divide-divider", FAQ_BOX)}>
                    {["w-2/5", "w-1/3", "w-2/5"].map((width, index) => (
                        <div key={index}>
                            <div className="flex min-h-13 items-center">
                                <SkeletonText className="w-full text-body" widths={[width]} />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </>
    );
}

/** The line under the title: a legal page says when it was updated, most others open with a sentence. */
function headLine(slug: string | undefined): ReactNode {
    if (slug !== undefined && slug in LEGAL_PAGES) return <SkeletonText className={PAGE_HEAD_UPDATED} widths={["w-36"]} />;
    if (slug === "shipping") return null;
    return <SkeletonText className={PAGE_HEAD_INTRO} widths={["w-1/2"]} />;
}

function body(slug: string | undefined): ReactNode {
    if (slug !== undefined && slug in LEGAL_PAGES) return <LegalSkeleton headings={LEGAL_PAGES[slug]!} />;
    if (slug === "contact") return <ContactSkeleton />;
    if (slug === "about") return <AboutSkeleton />;
    return (
        <div aria-hidden="true" className={cn("w-full", TEXT_COLUMN)}>
            <TextSkeleton parts={[3, 4, 3, 4]} />
        </div>
    );
}

/**
 * A content page while it is read for the first time. The shop's design links to its pages (every
 * footer does), so the real title is on screen at once. The sections are the merchant's own: the
 * pages every shop starts with (the Composer's page presets) keep their outline, known by the slug
 * the shop kept, and any other page is quiet lines in the reading column.
 */
export function ContentPageSkeleton({ page }: { page: { label: string; slug: string } | null }) {
    return (
        <div className={CONTENT_PAGE_GRID}>
            {page ? (
                <Breadcrumbs items={[{ label: page.label }]} className={CONTENT_CRUMBS} />
            ) : (
                <CrumbsSkeleton trail={[]} className={CONTENT_CRUMBS} />
            )}
            <div className={PAGE_HEAD}>
                {page ? (
                    <h1 className={PAGE_HEAD_TITLE}>{page.label}</h1>
                ) : (
                    <SkeletonText className={PAGE_HEAD_TITLE} widths={["w-44"]} />
                )}
                {headLine(page?.slug)}
                <Loading />
            </div>
            {body(page?.slug)}
        </div>
    );
}
