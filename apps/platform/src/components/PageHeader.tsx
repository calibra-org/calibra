import type { ReactNode } from "react";

/**
 * Standard view header: title (+ inline status pills) and a one-line description on the start,
 * actions on the end. Spacing below comes from the surrounding `Page` stack, never from the header
 * itself, so every page sits on the same rhythm.
 */
export function PageHeader({
    title,
    badges,
    description,
    actions,
}: {
    title: ReactNode;
    /** Pills that belong to the title (status, health, maintenance). */
    badges?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-semibold text-xl leading-tight">{title}</h1>
                    {badges}
                </div>
                {description ? <div className="text-muted-foreground text-sm">{description}</div> : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
    );
}
