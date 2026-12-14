import { type ReactNode, useId } from "react";

import { cn } from "#/lib/utils";

/**
 * The post editor's sidebar frame: one `bg-card` panel with a hairline edge, no shadow. Its
 * sections ({@link InspectorSection}) stack inside it, divided by hairlines, so the sidebar reads as
 * the editor's own panel rather than a pile of cards.
 */
export const INSPECTOR_PANEL = "rounded-lg border border-border bg-card text-card-foreground";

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
