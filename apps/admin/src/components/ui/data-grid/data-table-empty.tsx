"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Inbox, SearchX, X } from "#/icons";

import type { FilterChip } from "./empty-filters";

export interface DataTableEmptyProps {
    variant: "empty" | "filtered";
    title: ReactNode;
    description?: ReactNode;
    /** The filters behind a `filtered` result, each removable on its own. */
    filters?: FilterChip[];
    primaryAction?: { label: ReactNode; onClick: () => void };
    secondaryAction?: { label: ReactNode; onClick: () => void };
}

/**
 * Two-variant empty state. `empty` is the first-time-no-data view (illustration + create CTA);
 * `filtered` reads as "no matches for these filters", names each active filter as a removable chip
 * and leads with the clear-filters way out. They are deliberately distinct to avoid the WooCommerce
 * "you have no products" surface that hides under an active filter.
 */
export function DataTableEmpty({ variant, title, description, filters, primaryAction, secondaryAction }: DataTableEmptyProps) {
    const t = useTranslations("DataGrid");
    const Icon = variant === "empty" ? Inbox : SearchX;
    return (
        <div className="flex w-full flex-col items-center gap-3 px-6 py-16 text-center">
            <div className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
                <Icon className="size-5" aria-hidden="true" />
            </div>
            <div className="flex max-w-md flex-col items-center gap-1.5">
                <p className="text-center font-medium text-foreground">{title}</p>
                {description !== undefined && <p className="text-center text-muted-foreground text-sm">{description}</p>}
            </div>
            {filters !== undefined && filters.length > 0 && (
                <ul className="flex max-w-xl flex-wrap justify-center gap-1.5" aria-label={t("activeFilters")}>
                    {filters.map((chip) => (
                        <li key={chip.key}>
                            <Badge variant="secondary" className="gap-1 ps-2 pe-1">
                                <span>{chip.label}</span>
                                <button
                                    type="button"
                                    onClick={chip.onRemove}
                                    className="grid size-4 place-items-center rounded-full outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={t("removeFilter")}
                                >
                                    <X className="size-3" aria-hidden="true" />
                                </button>
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
            {(primaryAction !== undefined || secondaryAction !== undefined) && (
                <div className="mt-1 flex items-center gap-2">
                    {primaryAction !== undefined && <Button onClick={primaryAction.onClick}>{primaryAction.label}</Button>}
                    {secondaryAction !== undefined && (
                        <Button variant="ghost" onClick={secondaryAction.onClick}>
                            {secondaryAction.label}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}
