import { type ReactNode, useId } from "react";

import { cn } from "#/lib/utils";

/**
 * The post editor's sidebar frame: no box of its own (no border, no rounding, no card fill) — the
 * sidebar is the editor frame's inspector pane, parted from the document by the frame's one
 * vertical hairline, and its sections ({@link InspectorSection}) span it edge to edge, divided by
 * hairlines, every one on the same 20px inset.
 */
export const INSPECTOR_PANEL = "text-foreground";

/**
 * One section of the post editor's sidebar: a quiet 13px title (left out when the section's one
 * field already carries a label), an optional muted line, and its fields 16px apart, 20px in from
 * every edge. Sections sit in an {@link INSPECTOR_PANEL} and part with a hairline; the last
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
            className={cn("flex flex-col gap-3 border-sidebar-border border-b p-5 last:border-b-0", className)}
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
