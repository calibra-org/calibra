import { type ReactNode, useId } from "react";

import { cn } from "#/lib/utils";

export interface RecordCardProps {
    /** A noun («قیمت و موجودی», «اقلام», «مشتری»). Leave it out only for a card that is all summary. */
    title?: ReactNode;
    /** One muted line under the title. */
    description?: ReactNode;
    /** A ghost or link `sm` action at the inline end of the header («ویرایش», «همه»). Never primary. */
    action?: ReactNode;
    /** A `border-t` strip under the body: a «مشاهدهٔ همه» link, or an item-edit commit. */
    footer?: ReactNode;
    /** Anchor id (a stats link or the shortcuts dialog can scroll to it). */
    id?: string;
    className?: string;
    bodyClassName?: string;
    children?: ReactNode;
}

/**
 * The record page card (`docs/detail-pages.md` §1.5): `rounded-lg border bg-card`, no shadow, no
 * drag grip, no collapse chevron. The header (`px-4 pt-3.5`) lines its title up with the body's 16px
 * inset; the body (`p-4`) stacks its children 16px apart. Never put a card inside a card: group rows
 * with `divide-y divide-border-subtle` or a `rounded-md bg-inset p-3` well, and hide rare fields in a
 * `Disclosure`.
 */
export function RecordCard({ title, description, action, footer, id, className, bodyClassName, children }: RecordCardProps) {
    const titleId = useId();
    const hasHeader = title !== undefined || action !== undefined;
    return (
        <section
            id={id}
            data-slot="record-card"
            aria-labelledby={title === undefined ? undefined : titleId}
            className={cn("rounded-lg border border-border bg-card text-card-foreground", className)}
        >
            {hasHeader && (
                <header className="flex items-start justify-between gap-3 px-4 pt-3.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        {title !== undefined && (
                            <h2 id={titleId} className="font-semibold text-body text-foreground">
                                {title}
                            </h2>
                        )}
                        {description !== undefined && <p className="text-meta text-muted-foreground">{description}</p>}
                    </div>
                    {action !== undefined && <div className="-my-0.5 flex shrink-0 items-center gap-1">{action}</div>}
                </header>
            )}
            {children !== undefined && children !== null && children !== false && (
                <div className={cn("flex flex-col gap-4 p-4", bodyClassName)}>{children}</div>
            )}
            {footer !== undefined && <div className="border-border-subtle border-t px-4 py-2.5">{footer}</div>}
        </section>
    );
}
