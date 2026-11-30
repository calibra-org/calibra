"use client";

import type { LinkKind, LinkTarget, LinkValue } from "@calibra/links";
import { useTranslations } from "next-intl";
import { createElement } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { EyeOff, TriangleAlert } from "#/icons";
import { cn } from "#/lib/utils";

import { kindIcon } from "./describe";
import { readablePath } from "./href";

/**
 * The square in front of a target: its thumbnail when it has one (products, brands, categories,
 * collections), the kind's icon otherwise. Decorative: the name always sits beside it.
 */
export function TargetThumb({ kind, thumbnail, className }: { kind: LinkKind; thumbnail?: string | null; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-muted-foreground",
                className,
            )}
        >
            {thumbnail ? (
                // oxlint-disable-next-line nextjs/no-img-element -- lazy-loaded thumbnail of an arbitrary media URL; next/image's optimizer is overkill for a 32px chip
                <img src={thumbnail} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            ) : (
                createElement(kindIcon(kind), { className: "size-4" })
            )}
        </span>
    );
}

/** A locale-less shop path, always laid out left to right (it is a URL, even inside Persian text). */
export function PathPreview({ path, className }: { path: string | null | undefined; className?: string }) {
    const readable = readablePath(path);
    if (!readable) return null;
    return (
        <bdi dir="ltr" className={cn("block truncate text-xs text-muted-foreground", className)} title={readable}>
            {readable}
        </bdi>
    );
}

export interface LinkChipProps {
    link: LinkValue;
    /** The resolved / described target; `"missing"` when the API found nothing; `null` while it loads. */
    target: LinkTarget | "missing" | null;
    className?: string;
}

/**
 * The chosen link as one rich line: thumbnail or kind icon, the target's name with its kind, the
 * path it opens, and a muted note when shoppers cannot see it or it no longer exists. Pure display;
 * the field around it owns the actions.
 */
export function LinkChip({ link, target, className }: LinkChipProps) {
    const t = useTranslations("LinkPicker");
    if (target === null) {
        return (
            <span className={cn("flex min-w-0 items-center gap-2.5", className)} aria-busy="true">
                <TargetThumb kind={link.kind} />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-3 w-24" />
                </span>
                <span className="sr-only">{t("loadingChip")}</span>
            </span>
        );
    }
    if (target === "missing") {
        return (
            <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
                <TargetThumb kind={link.kind} className="text-danger" />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-sm">{t(`kinds.${link.kind}`)}</span>
                    <span className="flex items-center gap-1 text-danger text-xs">
                        <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                        {t("missing")}
                    </span>
                </span>
            </span>
        );
    }
    return (
        <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
            <TargetThumb kind={target.kind} thumbnail={target.thumbnail} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-medium text-sm" title={target.label}>
                        {target.label}
                    </span>
                    <span className="shrink-0 text-muted-foreground text-xs">{t(`kinds.${target.kind}`)}</span>
                </span>
                {target.published ? (
                    <PathPreview path={target.path ?? target.secondary} />
                ) : (
                    <span className="flex items-center gap-1 text-muted-foreground text-xs">
                        <EyeOff className="size-3 shrink-0" aria-hidden="true" />
                        {t("hidden")}
                    </span>
                )}
            </span>
        </span>
    );
}
