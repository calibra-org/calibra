import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cn } from "../lib/cn";
import { ChevronForward } from "../ui/layout";
import { ShopLink } from "../ui/link";
import { FOCUS_RING } from "../ui/styles";

/**
 * The magazine's section rule: a 2px ink line across the column with the section title under it in
 * the heading face, and an optional «همه» link at the end. Every index section, shelf and the
 * «تازه‌ها» column opens with it.
 */
export function BlogSectionHeader({
    title,
    href,
    linkLabel,
    id,
    as: Heading = "h2",
    className,
}: {
    title: ReactNode;
    href?: string;
    linkLabel?: string;
    /** The heading's id, for a section's `aria-labelledby`. */
    id?: string;
    as?: "h2" | "h3";
    className?: string;
}) {
    const t = useTranslations("bazaar.blog");
    return (
        <div className={cn("flex items-baseline justify-between gap-4 border-t-2 border-foreground pt-4", className)}>
            <Heading
                id={id}
                className="font-heading text-article-h2 font-black text-balance text-foreground lg:text-article-h2-lg"
            >
                {title}
            </Heading>
            {href ? (
                <ShopLink
                    href={href}
                    className={cn(
                        "-me-1 inline-flex shrink-0 items-center gap-1 rounded-control px-1 py-0.5 text-meta font-bold text-accent-ink hover:underline hover:underline-offset-[0.4em]",
                        FOCUS_RING,
                    )}
                >
                    {linkLabel ?? t("all")}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
            ) : null}
        </div>
    );
}
