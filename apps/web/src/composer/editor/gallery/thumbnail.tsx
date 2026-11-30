import type { SectionGroup } from "@calibra/composer";

import { cn } from "../ui";

import { SectionIcon } from "./section-icon";

/**
 * A gallery card's picture: a tiny wireframe of what the section looks like (a wide banner, a rail
 * of product cards, a row of round shortcuts, …) drawn from tokens, with the section's own icon on
 * top. No image assets to keep in sync with the template, and it follows the shop's accent.
 */
function Wireframe({ group }: { group: SectionGroup }) {
    const block = "rounded-[3px] bg-foreground/10";
    switch (group) {
        case "banners":
            return (
                <div className="flex h-full flex-col gap-1">
                    <div className="flex-1 rounded-[4px] bg-accent/25" />
                    <div className="mx-auto flex gap-1">
                        <span className="size-1 rounded-full bg-accent/60" />
                        <span className="size-1 rounded-full bg-foreground/20" />
                        <span className="size-1 rounded-full bg-foreground/20" />
                    </div>
                </div>
            );
        case "products":
            return (
                <div className="flex h-full flex-col gap-1">
                    <div className={cn(block, "h-1.5 w-1/3")} />
                    <div className="grid flex-1 grid-cols-4 gap-1">
                        {[0, 1, 2, 3].map((n) => (
                            <div
                                key={n}
                                className="flex flex-col gap-0.5 rounded-[3px] bg-surface p-0.5 ring-1 ring-foreground/10"
                            >
                                <div className="flex-1 rounded-[2px] bg-accent/20" />
                                <div className={cn(block, "h-1")} />
                            </div>
                        ))}
                    </div>
                </div>
            );
        case "navigation":
            return (
                <div className="grid h-full grid-cols-5 place-items-center gap-1">
                    {[0, 1, 2, 3, 4].map((n) => (
                        <div key={n} className="flex flex-col items-center gap-0.5">
                            <span className="size-4 rounded-full bg-accent/25" />
                            <span className={cn(block, "h-1 w-4")} />
                        </div>
                    ))}
                </div>
            );
        case "trust":
            return (
                <div className="grid h-full grid-cols-3 place-items-center gap-1 rounded-[4px] bg-foreground/5">
                    {[0, 1, 2].map((n) => (
                        <div key={n} className="flex items-center gap-1">
                            <span className="size-3 rounded-[3px] bg-accent/35" />
                            <span className={cn(block, "h-1 w-5")} />
                        </div>
                    ))}
                </div>
            );
        case "content":
            return (
                <div className="flex h-full flex-col justify-center gap-1">
                    <div className={cn(block, "h-1.5 w-1/2")} />
                    <div className={cn(block, "h-1 w-full")} />
                    <div className={cn(block, "h-1 w-11/12")} />
                    <div className={cn(block, "h-1 w-3/4")} />
                </div>
            );
    }
}

export function SectionThumbnail({ group, icon, className }: { group: SectionGroup; icon: string; className?: string }) {
    return (
        <div aria-hidden="true" className={cn("relative h-16 overflow-hidden rounded-control bg-muted p-2", className)}>
            <Wireframe group={group} />
            <span className="absolute end-1.5 bottom-1.5 grid size-6 place-items-center rounded-full bg-surface text-accent-ink shadow-xs">
                <SectionIcon name={icon} className="size-3.5" />
            </span>
        </div>
    );
}
