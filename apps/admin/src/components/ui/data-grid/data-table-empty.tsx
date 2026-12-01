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
 * Two-variant empty state (spec §6.6). `empty` is the first-time-no-data view (icon + a quiet create);
 * `filtered` reads as "no matches for these filters", names each active filter as a removable chip
 * and leads with the clear-filters way out. They are deliberately distinct to avoid the WooCommerce
 * "you have no products" surface that hides under an active filter.
 */
export function DataTableEmpty({ variant, title, description, filters, primaryAction, secondaryAction }: DataTableEmptyProps) {
    const t = useTranslations("DataGrid");
    const Icon = variant === "empty" ? Inbox : SearchX;
    return (
        <div className="flex w-full flex-col items-center gap-2 px-6 py-10 text-center">
            <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
            <div className="flex max-w-80 flex-col items-center gap-0.5">
                <p className="text-center font-medium text-body text-foreground">{title}</p>
                {description !== undefined && <p className="text-center text-muted-foreground text-ui">{description}</p>}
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
                    {/** Never primary (spec §5.1 (3), §6.6): a quiet `secondary` create, a `ghost` "Clear filters". */}
                    {primaryAction !== undefined && (
                        <Button
                            variant={variant === "filtered" ? "ghost" : "secondary"}
                            size="sm"
                            onClick={primaryAction.onClick}
                        >
                            {primaryAction.label}
                        </Button>
                    )}
                    {secondaryAction !== undefined && (
                        <Button variant="ghost" size="sm" onClick={secondaryAction.onClick}>
                            {secondaryAction.label}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}
