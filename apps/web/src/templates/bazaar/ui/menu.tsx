"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import type { ReactElement, ReactNode } from "react";

import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

/** One row of a {@link Menu}: a link (`href`) or an action (`onSelect`). */
export type MenuEntry =
    | { kind?: "item"; label: ReactNode; icon?: ReactNode; href: string; tone?: "default" | "danger" }
    | { kind?: "item"; label: ReactNode; icon?: ReactNode; onSelect: () => void; tone?: "default" | "danger" }
    | { kind: "separator" };

const ITEM =
    "flex h-11 w-full cursor-default items-center gap-3 rounded-control px-3 text-body text-foreground outline-none select-none data-highlighted:bg-muted";

/**
 * A dropdown menu on Base UI Menu (roving focus, typeahead, Esc). Entries are links (client-side
 * navigation through the locale-aware `Link`) or actions. Used by the header account menu and
 * overflow (⋮) buttons.
 */
export function Menu({
    trigger,
    entries,
    header,
    align = "end",
    openOnHover = false,
    className,
}: {
    trigger: ReactElement;
    entries: MenuEntry[];
    /** Content above the items (e.g. the shopper's name); the menu draws a straight divider under it. */
    header?: ReactNode;
    align?: "start" | "center" | "end";
    openOnHover?: boolean;
    className?: string;
}) {
    return (
        <BaseMenu.Root>
            <BaseMenu.Trigger render={trigger} openOnHover={openOnHover} delay={120} />
            <BaseMenu.Portal>
                <BaseMenu.Positioner side="bottom" align={align} sideOffset={8} className="z-overlay">
                    <BaseMenu.Popup
                        className={cn(
                            "min-w-56 origin-(--transform-origin) rounded-tile border border-divider bg-surface p-1.5 text-foreground shadow-popover outline-none",
                            "transition-[opacity,scale] duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
                            className,
                        )}
                    >
                        {header ? (
                            <>
                                {header}
                                <BaseMenu.Separator className="my-1 h-px bg-divider" />
                            </>
                        ) : null}
                        {entries.map((entry, index) => {
                            if (entry.kind === "separator")
                                return <BaseMenu.Separator key={index} className="my-1 h-px bg-divider" />;
                            const tone = entry.tone === "danger" ? "text-danger-ink" : undefined;
                            if ("href" in entry) {
                                return (
                                    <BaseMenu.Item key={index} className={cn(ITEM, tone)} render={<Link href={entry.href} />}>
                                        {entry.icon}
                                        {entry.label}
                                    </BaseMenu.Item>
                                );
                            }
                            return (
                                <BaseMenu.Item key={index} className={cn(ITEM, tone)} onClick={entry.onSelect}>
                                    {entry.icon}
                                    {entry.label}
                                </BaseMenu.Item>
                            );
                        })}
                    </BaseMenu.Popup>
                </BaseMenu.Positioner>
            </BaseMenu.Portal>
        </BaseMenu.Root>
    );
}
