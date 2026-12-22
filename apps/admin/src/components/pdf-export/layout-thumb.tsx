/** What a printed page looks like: the two invoice layouts, or the packing slip. */
export type PdfLayout = "modern" | "official" | "packing_slip";

/** A miniature of each layout, drawn from tokens: a portrait page with colour, the landscape ruled form, the picking list. */
export function LayoutThumb({ layout }: { layout: PdfLayout }) {
    if (layout === "packing_slip") return <PackingSlipThumb />;
    if (layout === "official") {
        return (
            <span aria-hidden="true" className="flex h-20 items-center justify-center rounded-md bg-inset">
                <span className="flex h-14 w-20 flex-col gap-0.5 border border-border-strong bg-card p-1">
                    <span className="mx-auto h-1 w-8 bg-muted-foreground" />
                    <span className="grid h-2.5 grid-cols-4 border border-border">
                        <span className="border-border border-e" />
                        <span className="border-border border-e" />
                        <span className="border-border border-e" />
                    </span>
                    <span className="grid flex-1 grid-cols-6 border border-border">
                        {[0, 1, 2, 3, 4].map((cell) => (
                            <span key={cell} className="border-border border-e" />
                        ))}
                    </span>
                </span>
            </span>
        );
    }
    return (
        <span aria-hidden="true" className="flex h-20 items-center justify-center rounded-md bg-inset">
            <span className="flex h-16 w-12 flex-col gap-1 overflow-hidden rounded-xs bg-card shadow-xs ring-1 ring-border">
                <span className="h-1 bg-primary" />
                <span className="mx-1 flex justify-between">
                    <span className="h-1 w-4 rounded-full bg-muted-foreground" />
                    <span className="h-1.5 w-3 rounded-full bg-primary" />
                </span>
                <span className="mx-1 grid grid-cols-2 gap-0.5">
                    <span className="h-2.5 rounded-xs bg-accent-subtle" />
                    <span className="h-2.5 rounded-xs bg-accent-subtle" />
                </span>
                <span className="mx-1 flex flex-col gap-0.5">
                    <span className="h-0.5 bg-accent-subtle" />
                    <span className="h-0.5 bg-border" />
                    <span className="h-0.5 bg-border" />
                </span>
                <span className="ms-auto me-1 h-1.5 w-5 rounded-xs bg-primary" />
            </span>
        </span>
    );
}

function PackingSlipThumb() {
    return (
        <span aria-hidden="true" className="flex h-20 items-center justify-center rounded-md bg-inset">
            <span className="flex h-16 w-12 flex-col gap-1 rounded-xs bg-card p-1 shadow-xs ring-1 ring-border">
                <span className="flex items-center justify-between">
                    <span className="h-1 w-3.5 rounded-full bg-muted-foreground" />
                    <span className="flex h-2 gap-px">
                        {["w-px", "w-0.5", "w-px", "w-px", "w-0.5", "w-px"].map((width, bar) => (
                            <span key={bar} className={`${width} bg-muted-foreground`} />
                        ))}
                    </span>
                </span>
                <span className="h-3 border border-border-strong" />
                {[0, 1, 2].map((row) => (
                    <span key={row} className="flex items-center gap-1">
                        <span className="size-1.5 border border-border-strong" />
                        <span className="h-0.5 flex-1 bg-border-strong" />
                        <span className="size-1 bg-muted-foreground" />
                    </span>
                ))}
            </span>
        </span>
    );
}
