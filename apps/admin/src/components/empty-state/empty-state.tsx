"use client";

import { useTranslations } from "next-intl";
import { type ComponentType, isValidElement, type ReactNode, type SVGProps } from "react";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Check, Search, X } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { EmptyIllustration, type EmptyIllustrationName } from "./illustrations";
import type { EmptyFilterChip, EmptyIntent, EmptyStateAction } from "./intent";

/**
 * - `page` — a list page or a card that fills its frame: the 160px drawing, a heading, one line,
 *   actions. Bounded (`min-h-80`) and optically centred, never a 650px void.
 * - `card` — a section inside a card (no notes yet, no payments): a 112px drawing, compact copy.
 * - `inline` — pickers, menus, popovers: one line with an optional 20px icon, no drawing.
 */
export type EmptyStateSize = "page" | "card" | "inline";

export interface EmptyStateProps {
    intent?: EmptyIntent;
    size?: EmptyStateSize;
    /** The domain drawing. With `no-results` / `all-clear` it stays neutral and gets a badge. */
    illustration?: EmptyIllustrationName;
    /** A small glyph instead of a drawing (inline states, error states). */
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    title?: ReactNode;
    description?: ReactNode;
    /**
     * The way forward: the create action (first use) or "Clear filters" (no results). Rendered
     * `secondary` — never primary, the page header owns the one primary. A node is rendered as is.
     */
    action?: EmptyStateAction | ReactNode;
    /** A quieter second action (import, a docs link, "Show all"), rendered `ghost`. */
    secondaryAction?: EmptyStateAction | ReactNode;
    /** The filters behind a no-results state, each removable on its own. */
    filters?: readonly EmptyFilterChip[];
    /** A drop zone (media, import): a dashed `border-input` frame at most 160px tall. */
    dropZone?: boolean;
    className?: string;
}

/**
 * The admin's one empty state (design-system §6.6): pick an intent, a size and a domain drawing.
 * `pickEmptyIntent` chooses the intent for a list; both `DataTable`s already call it.
 */
export function EmptyState({
    intent = "first-use",
    size = "card",
    illustration,
    icon: Icon,
    title,
    description,
    action,
    secondaryAction,
    filters,
    dropZone = false,
    className,
}: EmptyStateProps) {
    const t = useTranslations("EmptyState");
    const showArt = illustration !== undefined && size !== "inline";
    return (
        <div
            data-slot="empty-state"
            data-intent={intent}
            data-size={size}
            className={cn(
                "flex w-full flex-col items-center justify-center text-center",
                size === "page" && "min-h-80 px-6 pt-10 pb-14",
                size === "card" && "px-4 py-8",
                size === "inline" && "gap-1 px-4 py-6",
                dropZone && "min-h-40 rounded-lg border border-input border-dashed bg-inset py-6",
                className,
            )}
        >
            {showArt ? (
                <div className={cn("relative", size === "page" ? "mb-4 w-40" : "mb-3 w-28")}>
                    <EmptyIllustration name={illustration} accent={intent === "first-use"} className="h-auto w-full" />
                    <IntentBadge intent={intent} size={size} />
                </div>
            ) : Icon !== undefined ? (
                <Icon className="mb-1 size-5 text-muted-foreground" aria-hidden="true" />
            ) : null}
            {title !== undefined && (
                <p
                    className={cn(
                        "text-balance text-foreground-heading",
                        size === "page" ? "font-semibold text-heading" : "font-medium text-body",
                    )}
                >
                    {title}
                </p>
            )}
            {description !== undefined && (
                <p
                    className={cn(
                        "text-pretty text-muted-foreground",
                        size === "page" ? "mt-1 max-w-sm text-body" : "mt-0.5 max-w-xs text-ui",
                    )}
                >
                    {description}
                </p>
            )}
            {filters !== undefined && filters.length > 0 && (
                <ul className="mt-3 flex max-w-xl flex-wrap justify-center gap-1.5" aria-label={t("activeFilters")}>
                    {filters.map((chip) => (
                        <li key={chip.key}>
                            <Badge variant="secondary" className="gap-1 ps-2 pe-1">
                                <span>{chip.label}</span>
                                <button
                                    type="button"
                                    onClick={chip.onRemove}
                                    className="grid size-4 place-items-center rounded-full outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={t("removeFilter")}
                                >
                                    <X className="size-3" aria-hidden="true" />
                                </button>
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
            {(action !== undefined || secondaryAction !== undefined) && (
                <div className={cn("flex flex-wrap items-center justify-center gap-2", size === "page" ? "mt-5" : "mt-3")}>
                    {renderAction(action, "secondary")}
                    {renderAction(secondaryAction, "ghost")}
                </div>
            )}
        </div>
    );
}
EmptyState.displayName = "EmptyState";

function isActionObject(value: unknown): value is EmptyStateAction {
    return typeof value === "object" && value !== null && !isValidElement(value) && "label" in value;
}

function renderAction(action: EmptyStateAction | ReactNode, variant: "secondary" | "ghost"): ReactNode {
    if (action === undefined || action === null) return null;
    if (!isActionObject(action)) return action;
    if (action.href !== undefined) {
        return (
            <Button variant={variant} size="sm" asChild>
                <Link href={action.href as never}>{action.label}</Link>
            </Button>
        );
    }
    return (
        <Button variant={variant} size="sm" onClick={action.onClick}>
            {action.label}
        </Button>
    );
}

/** A small round badge on the drawing's inline-end foot: a magnifier for no results, a check for all clear. */
function IntentBadge({ intent, size }: { intent: EmptyIntent; size: EmptyStateSize }) {
    if (intent === "first-use") return null;
    const Glyph = intent === "all-clear" ? Check : Search;
    return (
        <span
            className={cn(
                "absolute end-3 bottom-1 grid place-items-center rounded-full ring-4 ring-card",
                size === "page" ? "size-9" : "size-7",
                intent === "all-clear" ? "bg-success-subtle text-success" : "bg-muted text-muted-foreground",
            )}
        >
            <Glyph className={size === "page" ? "size-4.5" : "size-3.5"} strokeWidth={2.25} aria-hidden="true" />
        </span>
    );
}
