import { useTranslations } from "next-intl";

import type { StorefrontPost } from "#/lib/data";
import { routes } from "#/lib/routes";

import { cn } from "../lib/cn";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { ShopLink } from "../ui/link";
import { FOCUS_RING, PRESSABLE } from "../ui/styles";

/**
 * The posts published just before and just after this one. `next` (newer) sits at the start, like a
 * book read forward in the page's direction; each side names its post.
 */
export function PostNav({ prev, next }: { prev: StorefrontPost["prev"]; next: StorefrontPost["next"] }) {
    const t = useTranslations("bazaar.blog");
    if (!prev && !next) return null;
    const item = (post: NonNullable<StorefrontPost["prev"]>, label: string, side: "start" | "end") => (
        <ShopLink
            href={routes.post.generate({ id: post.slug })}
            rel={side === "start" ? "prev" : "next"}
            className={cn(
                "flex min-w-0 flex-1 flex-col gap-1 rounded-card border border-divider bg-surface p-4 hover:border-border-strong",
                side === "end" && "items-end text-end",
                PRESSABLE.card,
                FOCUS_RING,
            )}
        >
            <span className="flex items-center gap-1 text-body-sm text-muted-foreground">
                {side === "start" ? <ChevronBack className="size-3.5" /> : null}
                {label}
                {side === "end" ? <ChevronForward className="size-3.5" /> : null}
            </span>
            <span className="line-clamp-2 text-body font-bold text-foreground">{post.title}</span>
        </ShopLink>
    );
    return (
        <nav aria-label={t("postNav")} className="flex flex-col gap-3 sm:flex-row">
            {prev ? item(prev, t("prev"), "start") : <span className="hidden flex-1 sm:block" />}
            {next ? item(next, t("next"), "end") : <span className="hidden flex-1 sm:block" />}
        </nav>
    );
}
