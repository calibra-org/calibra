import { type ReactNode, useId } from "react";

import { cn } from "#/lib/utils";

/**
 * The post editor's sidebar frame: no box of its own (no border, no rounding, no card fill) — the
 * sidebar sits on the page beside the document, parted from it by one hairline the editor screen
 * draws, and its sections ({@link InspectorSection}) are divided by hairlines.
 */
export const INSPECTOR_PANEL = "text-foreground";

/**
 * One section of the post editor's sidebar: a quiet 13px title, an optional muted line, and its
 * fields 16px apart. Sections sit in an {@link INSPECTOR_PANEL} and part with a hairline; the last
 * one has none.
 */
export function InspectorSection({
    title,
    description,
    className,
    children,
}: {
    title?: ReactNode;
    description?: ReactNode;
    className?: string;
    children?: ReactNode;
}) {
    const titleId = useId();
    return (
        <section
            data-slot="inspector-section"
            aria-labelledby={title === undefined ? undefined : titleId}
            className={cn("flex flex-col gap-3 border-border-subtle border-b px-4 py-4 last:border-b-0", className)}
        >
            {title !== undefined && (
                <header className="flex flex-col gap-0.5">
                    <h2 id={titleId} className="font-medium text-foreground text-ui">
                        {title}
                    </h2>
                    {description !== undefined && <p className="text-meta text-muted-foreground">{description}</p>}
                </header>
            )}
            <div className="flex flex-col gap-4">{children}</div>
        </section>
    );
}
