/** Skeleton bar widths for the placeholder's rows, so the cards read as content, not stripes. */
const ROWS = ["w-3/4", "w-1/2", "w-2/3", "w-2/5", "w-3/5"] as const;

/**
 * A neutral stand-in for a chapter's product shot until its admin mock lands (PLAN §4 P4.5, chunk
 * P4b: Composer, orders, shipping, map). It is shaped like the admin (sidebar, top bar, three cards)
 * in skeleton greys so the shell's stage, masks, lit corner and the single-card restyle under 768 can
 * be reviewed in place; it carries no claim. Each chapter replaces it with its real shot.
 */
export function ShotPlaceholder() {
    return (
        <div data-admin-mock="" className="flex h-full w-[1344px] max-md:w-full">
            <div className="flex w-60 shrink-0 flex-col gap-3 border-border-subtle border-e bg-sidebar p-5 max-md:hidden">
                <span className="mb-3 h-6 w-28 rounded-md bg-muted" />
                {ROWS.map((width) => (
                    <span key={width} className={`h-3 rounded-full bg-muted ${width}`} />
                ))}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-13 shrink-0 items-center gap-3 border-border-subtle border-b px-6">
                    <span className="h-8 w-64 rounded-md bg-field max-md:w-40" />
                    <span className="ms-auto size-8 rounded-full bg-muted" />
                </div>
                <div className="grid grid-cols-3 gap-4 p-6 max-md:grid-cols-1 max-md:p-4">
                    {["a", "b", "c"].map((card) => (
                        <div
                            key={card}
                            className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5 max-md:[&:not(:first-child)]:hidden"
                        >
                            <span className="h-4 w-1/3 rounded-full bg-muted" />
                            {ROWS.map((width) => (
                                <span key={width} className={`h-3 rounded-full bg-inset ${width}`} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

/** A neutral stand-in for a floating card (the refund dialog, the slot card) until P4b. */
export function FloatPlaceholder() {
    return (
        <div data-admin-mock="" className="flex w-[340px] flex-col gap-4 p-5">
            <span className="h-4 w-1/2 rounded-full bg-muted" />
            {ROWS.slice(0, 3).map((width) => (
                <span key={width} className={`h-3 rounded-full bg-inset ${width}`} />
            ))}
            <span className="mt-2 h-9 w-28 self-end rounded-md bg-muted" />
        </div>
    );
}
