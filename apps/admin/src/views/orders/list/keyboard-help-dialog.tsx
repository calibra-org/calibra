"use client";

import { useTranslations } from "next-intl";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import { KbdAlternatives } from "#/components/ui/kbd";

interface KeyboardHelpDialogProps {
    open: boolean;
    onOpenChange: (next: boolean) => void;
}

/**
 * Cheat-sheet of the keyboard shortcuts the orders workbench surfaces. Opened via the `?` shortcut
 * or the header button. Intentionally a static table — the bindings are baked into DataTable +
 * orders-list.tsx, so this is documentation, not configuration.
 */
export function KeyboardHelpDialog({ open, onOpenChange }: KeyboardHelpDialogProps) {
    const t = useTranslations("Orders.list.keyboard");

    const sections: { title: string; rows: { keys: string[]; label: string }[] }[] = [
        {
            title: t("section.rows"),
            rows: [
                { keys: ["J", "Down"], label: t("nextRow") },
                { keys: ["K", "Up"], label: t("prevRow") },
                { keys: ["X"], label: t("toggleSelect") },
                { keys: ["E"], label: t("openPreview") },
                { keys: ["Enter"], label: t("openDetail") },
            ],
        },
        {
            title: t("section.page"),
            rows: [
                { keys: ["/"], label: t("focusSearch") },
                { keys: ["N"], label: t("newOrder") },
                { keys: ["?"], label: t("openHelp") },
            ],
        },
        {
            title: t("section.preview"),
            rows: [
                { keys: ["Left", "Right"], label: t("navigatePreview") },
                { keys: ["Esc"], label: t("closePreview") },
            ],
        },
    ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("subtitle")}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                    {sections.map((section) => (
                        <section key={section.title} className="flex flex-col gap-2">
                            <h3 className="text-muted-foreground text-meta">{section.title}</h3>
                            <dl className="flex flex-col divide-y divide-border-subtle">
                                {section.rows.map((row) => (
                                    <div
                                        key={row.label}
                                        className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-ui"
                                    >
                                        <dt>{row.label}</dt>
                                        <dd>
                                            <KbdAlternatives options={row.keys} />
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
