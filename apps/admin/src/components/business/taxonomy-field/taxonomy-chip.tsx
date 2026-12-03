"use client";

import type { KeyboardEvent, MouseEvent } from "react";

import { X } from "#/icons";
import { cn } from "#/lib/utils";

import { PATH_SEPARATOR } from "./taxonomy-model";

export interface TaxonomyChipProps {
    /** The term's own name (the leaf, emphasised). */
    name: string;
    /** Its parents, root first; shown muted before the leaf and truncated first. */
    ancestors?: readonly string[];
    imageUrl?: string | null;
    /** A deleted or unknown term: muted, still removable. */
    unknown?: boolean;
    /** The detail sheet's URL (`?sheets=taxonomy.detail~category:12`); the chip is a link when set. */
    href?: string;
    /** Opens the sheet in place (a plain click); modified clicks keep the browser's new-tab behaviour. */
    onOpen?: () => void;
    /** «مودم، باز کردن جزئیات». */
    openLabel?: string;
    onRemove?: () => void;
    /** «حذف مودم». */
    removeLabel: string;
    /** Arrow / Home / End / Backspace / Delete on the chip's focus target (the row's keyboard). */
    onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * One chosen term: a `bg-muted` tag (design-system §6.7) with its path («کامپیوتر › شبکه ›» muted,
 * «مودم» in the foreground), an optional 16px logo, a link to the term's detail sheet and a × that
 * appears on hover or focus (always on touch). The × always holds its 20px slot, so revealing it
 * never moves the row.
 */
export function TaxonomyChip({
    name,
    ancestors = [],
    imageUrl,
    unknown = false,
    href,
    onOpen,
    openLabel,
    onRemove,
    removeLabel,
    onKeyDown,
}: TaxonomyChipProps) {
    const path = [...ancestors, name].join(PATH_SEPARATOR);
    const body = (
        <>
            {imageUrl ? (
                // oxlint-disable-next-line nextjs/no-img-element -- a media thumbnail from the shop's own storage, 16px
                <img src={imageUrl} alt="" loading="lazy" className="size-4 shrink-0 rounded-[3px] bg-card object-contain" />
            ) : null}
            {ancestors.length > 0 ? (
                <>
                    <span className="min-w-0 truncate text-muted-foreground">{ancestors.join(PATH_SEPARATOR)}</span>
                    <span aria-hidden="true" className="shrink-0 text-faint">
                        ›
                    </span>
                </>
            ) : null}
            <span
                className={cn(
                    "truncate",
                    unknown ? "text-muted-foreground" : "font-medium text-foreground",
                    ancestors.length > 0 ? "max-w-[12rem] shrink-0" : "min-w-0",
                )}
            >
                {name}
            </span>
        </>
    );
    const mainClass = cn(
        "flex h-full min-w-0 items-center gap-1.5 rounded-md ps-2 outline-none",
        onRemove === undefined ? "pe-2" : "pe-1",
        "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
    );
    const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
        if (onOpen === undefined || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
            return;
        event.preventDefault();
        onOpen();
    };

    return (
        <li
            data-slot="taxonomy-chip"
            className={cn(
                "group/chip inline-flex h-6 min-w-0 max-w-full items-center rounded-md bg-muted text-meta transition-colors",
                href !== undefined && "hover:bg-accent",
            )}
            title={path}
        >
            {href !== undefined ? (
                <a
                    href={href}
                    data-sheet-link=""
                    data-chip-focus=""
                    aria-label={openLabel}
                    onClick={onClick}
                    onKeyDown={onKeyDown}
                    className={cn(mainClass, "cursor-pointer")}
                >
                    {body}
                </a>
            ) : (
                <span className={mainClass}>{body}</span>
            )}
            {onRemove !== undefined ? (
                <button
                    type="button"
                    aria-label={removeLabel}
                    onClick={onRemove}
                    onKeyDown={href === undefined ? onKeyDown : undefined}
                    data-chip-focus={href === undefined ? "" : undefined}
                    className={cn(
                        "me-0.5 grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground outline-none transition-opacity",
                        "hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                        "opacity-0 focus-visible:opacity-100 group-focus-within/chip:opacity-100 group-hover/chip:opacity-100 pointer-coarse:opacity-100",
                    )}
                >
                    <X className="size-3" aria-hidden="true" />
                </button>
            ) : null}
        </li>
    );
}
