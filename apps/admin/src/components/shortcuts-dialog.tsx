"use client";

import type { ReactNode } from "react";

import { DialogContent, DialogHeader, DialogRoot, DialogTitle } from "#/components/ui/dialog";
import { KbdAlternatives } from "#/components/ui/kbd";

export interface Shortcut {
    /** Display label e.g. "Move to trash". */
    label: string;
    /**
     * Ways to trigger it, each in the `Kbd` grammar (`"Mod+S"`, `"Shift+A"`, `"G D"`); several entries
     * are alternatives (`["J", "Down"]`). `Mod` resolves to ⌘ or Ctrl for the viewer's platform.
     */
    keys: string[];
}

export interface ShortcutsGroup {
    title: string;
    items: Shortcut[];
}

export interface ShortcutsDialogProps {
    open: boolean;
    onOpenChange: (next: boolean) => void;
    title: string;
    groups: ShortcutsGroup[];
    /** Optional footer slot (e.g. a "view all docs →" link). */
    footer?: ReactNode;
}

/**
 * App-wide keyboard shortcut cheatsheet — invoked from any page via `?`. Renders groups of
 * shortcut rows with platform-aware key caps (`Kbd`). Keep the cheatsheet self-documenting: every shortcut
 * the page wires in the keydown handler should appear here.
 */
export function ShortcutsDialog({ open, onOpenChange, title, groups, footer }: ShortcutsDialogProps) {
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="lg">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                </DialogHeader>
                <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                    {groups.map((group) => (
                        <div key={group.title} className="flex flex-col gap-2">
                            <h3 className="text-meta text-muted-foreground">{group.title}</h3>
                            <ul className="flex flex-col">
                                {group.items.map((shortcut) => (
                                    <li
                                        key={shortcut.label}
                                        className="flex min-h-10 items-center justify-between gap-3 border-border-subtle border-b py-1.5 last:border-b-0"
                                    >
                                        <span className="text-ui">{shortcut.label}</span>
                                        <KbdAlternatives options={shortcut.keys} />
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
                {footer !== undefined && <div className="border-border-subtle border-t pt-3 text-xs">{footer}</div>}
            </DialogContent>
        </DialogRoot>
    );
}
