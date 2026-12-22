"use client";

/**
 * The panel's action bar. In `immediate` mode it usually carries just a summary and a Clear; in
 * `manual` mode it is where the staged draft is committed (`Apply`) or thrown away (`Revert`).
 */
import { useTranslations } from "next-intl";
import { type ReactElement, type ReactNode } from "react";

import { Button } from "#/components/ui/button";
import { cn } from "#/lib/utils";

import { useFilters } from "../filters.context";

/** The bar itself. */
export function FiltersFooter({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <div
            data-slot="filters-footer"
            className={cn("flex items-center gap-2 border-border border-t bg-inset px-3 py-2", className)}
        >
            {children}
        </div>
    );
}

/** Pushes everything after it to the end of the bar. */
export function FiltersSpacer(): ReactElement {
    return <span className="ms-auto" />;
}

/** A live count of applied rules — the "why is my list short?" answer, always in view. */
export function FiltersSummary({
    children,
    className,
}: {
    /** Renders the applied-rule count, e.g. `(n) => n === 0 ? "No filters" : \`${n} filters\``. */
    children: (count: number) => ReactNode;
    className?: string;
}): ReactElement {
    const { state } = useFilters();
    return (
        <span data-part="summary" className={cn("text-muted-foreground text-xs", className)}>
            {children(state.applied.length)}
        </span>
    );
}

/** Clears every rule. Disabled when there is nothing to clear, so it never lies about being useful. */
export function FiltersClear({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    const { state, actions } = useFilters();
    const reasons = useTranslations("Common.reasons");
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn("h-7 px-2 text-xs", className)}
            disabledReason={state.applied.length === 0 && state.draft.length === 0 ? reasons("noFilters") : undefined}
            onClick={actions.clear}
        >
            {children}
        </Button>
    );
}

/** Reverts the draft to the applied state. Only meaningful in `manual` mode. */
export function FiltersRevert({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    const { state, actions } = useFilters();
    const reasons = useTranslations("Common.reasons");
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn("h-7 px-2 text-xs", className)}
            disabledReason={state.isDirty ? undefined : reasons("nothingChanged")}
            onClick={actions.reset}
        >
            {children}
        </Button>
    );
}

/** Commits the staged draft. Only meaningful in `manual` mode. */
export function FiltersApply({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    const { state, actions } = useFilters();
    const reasons = useTranslations("Common.reasons");
    return (
        <Button
            variant="primary"
            type="button"
            size="sm"
            className={cn("h-7 px-3 text-xs", className)}
            disabledReason={state.isDirty ? undefined : reasons("nothingChanged")}
            onClick={actions.apply}
        >
            {children}
        </Button>
    );
}
