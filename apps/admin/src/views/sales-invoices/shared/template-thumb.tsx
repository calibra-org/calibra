import type { SalesInvoicePdfTemplate } from "#/lib/queries/sales-invoices";

/** A miniature of each layout, drawn from tokens: a portrait page with colour, or the landscape ruled form. */
export function TemplateThumb({ template }: { template: SalesInvoicePdfTemplate }) {
    if (template === "official") {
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
