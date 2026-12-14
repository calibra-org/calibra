"use client";

import { useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import { KbdAlternatives } from "#/components/ui/kbd";

/** The post editor's shortcuts, by section: what the body, the blocks and the screen answer to. */
export const POST_SHORTCUTS = {
    writing: [
        { id: "slash", keys: ["/"] },
        { id: "bold", keys: ["Mod+B"] },
        { id: "italic", keys: ["Mod+I"] },
        { id: "underline", keys: ["Mod+U"] },
        { id: "link", keys: ["Mod+K"] },
        { id: "code", keys: ["Mod+E"] },
        { id: "codeBlock", keys: ["Mod+Alt+C"] },
        { id: "clear", keys: ["Mod+\\"] },
    ],
    blocks: [
        { id: "blockMenu", keys: ["Mod+/"] },
        { id: "moveBlock", keys: ["Alt+Shift+Up", "Alt+Shift+Down"] },
        { id: "focusMode", keys: ["Mod+Shift+F"] },
        { id: "toolbar", keys: ["Alt+F10"] },
    ],
    post: [
        { id: "save", keys: ["Mod+S"] },
        { id: "publish", keys: ["Mod+Enter"] },
        { id: "inspector", keys: ["Mod+Shift+\\"] },
        { id: "help", keys: ["?"] },
    ],
} as const;

/**
 * «میان‌برهای صفحه‌کلید» (blog spec §6.6): the cheat sheet, opened with `?` outside a text field or
 * from the header's overflow menu. Documentation only: the bindings live in the editor and the screen.
 */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (next: boolean) => void }) {
    const t = useTranslations("PostEditor.shortcuts");
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg" data-testid="post-shortcuts">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("subtitle")}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                    {(Object.keys(POST_SHORTCUTS) as (keyof typeof POST_SHORTCUTS)[]).map((section) => (
                        <section key={section} className="flex flex-col gap-2">
                            <h3 className="text-muted-foreground text-meta">{t(`sections.${section}`)}</h3>
                            <dl className="flex flex-col divide-y divide-border-subtle">
                                {POST_SHORTCUTS[section].map((row) => (
                                    <div key={row.id} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-ui">
                                        <dt>{t(`items.${row.id}`)}</dt>
                                        <dd>
                                            <KbdAlternatives options={[...row.keys]} />
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/**
 * True when `?` should open the sheet: not typed into a field, the title or the post body. The
 * Persian layout puts «؟» on the same key, so it counts too.
 */
export function isHelpKey(event: KeyboardEvent): boolean {
    if ((event.key !== "?" && event.key !== "؟") || event.metaKey || event.ctrlKey || event.altKey) return false;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return true;
    if (target.isContentEditable) return false;
    return !target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']");
}
