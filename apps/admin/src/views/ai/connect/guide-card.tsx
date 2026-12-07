"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { type ReactNode, useState } from "react";

import { ProviderLogo } from "#/components/ui/provider-logo";
import { ChevronDown, Info, KeyRound } from "#/icons";
import { cn } from "#/lib/utils";

/** The apps whose marks head the connect guide: the ones most members reach for first. */
const HEAD_LOGOS = ["claude", "chatgpt", "cursor", "vscode"] as const;

/**
 * The AI page's empty state: a card that teaches instead of shrugging. Its head names what to do
 * (with the apps' marks, or a key for tokens), its body is the server-rendered guide.
 */
export function GuideCard({
    kind,
    title,
    description,
    note,
    children,
}: {
    kind: "apps" | "tokens";
    title: string;
    description: string;
    /** A muted line above the guide (e.g. "no member has connected an app yet" in everyone's view). */
    note?: string;
    children: ReactNode;
}) {
    return (
        <section className="overflow-hidden rounded-lg border border-border bg-card" data-testid={`ai-guide-${kind}`}>
            <header className="flex flex-col-reverse items-start gap-5 px-6 pt-6 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex max-w-2xl flex-col gap-2">
                    <h2 className="font-semibold text-foreground-heading text-page">{title}</h2>
                    <p className="text-muted-foreground text-ui leading-7">{description}</p>
                </div>
                {kind === "apps" ? (
                    <div className="flex shrink-0 items-center" aria-hidden="true">
                        {HEAD_LOGOS.map((code, index) => (
                            <ProviderLogo
                                key={code}
                                code={code}
                                size="xl"
                                className={cn("shadow-xs ring-2 ring-card", index > 0 && "-ms-2.5")}
                            />
                        ))}
                    </div>
                ) : (
                    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <KeyRound className="size-5" aria-hidden="true" />
                    </span>
                )}
            </header>
            {note !== undefined && (
                <p className="mx-6 mb-5 flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-meta text-muted-foreground">
                    <Info className="size-3.5 shrink-0" aria-hidden="true" />
                    {note}
                </p>
            )}
            <div className="border-border border-t px-6 py-6">{children}</div>
        </section>
    );
}

/** The same guide, folded under a list that already has rows. */
export function GuideDisclosure({ label, children }: { label: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <Collapsible.Root open={open} onOpenChange={setOpen} className="overflow-hidden rounded-lg border border-border bg-card">
            <Collapsible.Trigger
                className={cn(
                    "flex min-h-12 w-full items-center justify-between gap-3 px-4 text-start font-medium text-foreground text-ui outline-none",
                    "transition-colors duration-150 hover:bg-accent hover:duration-0 motion-reduce:transition-none",
                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:-outline-offset-2",
                )}
            >
                <span className="flex items-center gap-3">
                    <span className="flex items-center" aria-hidden="true">
                        {HEAD_LOGOS.slice(0, 3).map((code, index) => (
                            <ProviderLogo
                                key={code}
                                code={code}
                                size="md"
                                className={cn("ring-2 ring-card", index > 0 && "-ms-1.5")}
                            />
                        ))}
                    </span>
                    {label}
                </span>
                <ChevronDown
                    className={cn("size-4 text-muted-foreground transition-transform duration-200", open && "rotate-180")}
                    aria-hidden="true"
                />
            </Collapsible.Trigger>
            <Collapsible.Panel className="border-border border-t px-6 py-6">{children}</Collapsible.Panel>
        </Collapsible.Root>
    );
}
