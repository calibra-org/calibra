"use client";

import { useTranslations } from "next-intl";

import { DialogBody, DialogContent, DialogHeader, DialogRoot, DialogTitle } from "#/components/ui/dialog";

interface DetailKeyboardHelpProps {
    open: boolean;
    onOpenChange: (next: boolean) => void;
}

/**
 * The order page's shortcuts (`docs/detail-pages.md` §1.11). The bindings live in `OrderRecord` (print,
 * save items, help) and the activity composer («n»); keep this list in step with them. Single keys never
 * fire while typing in a field.
 */
export function DetailKeyboardHelp({ open, onOpenChange }: DetailKeyboardHelpProps) {
    const t = useTranslations("Orders.record.keyboard");
    const rows: { keys: string[]; label: string }[] = [
        { keys: ["N"], label: t("focusNote") },
        { keys: ["⌘P", "Ctrl+P"], label: t("printInvoice") },
        { keys: ["⌘⇧P", "Ctrl+Shift+P"], label: t("printPacking") },
        { keys: ["⌘S", "Ctrl+S"], label: t("saveItems") },
        { keys: ["⌘↵", "Ctrl+Enter"], label: t("submitNote") },
        { keys: ["?"], label: t("openHelp") },
    ];
    return (
        <DialogRoot open={open} onOpenChange={onOpenChange}>
            <DialogContent size="md">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                </DialogHeader>
                <DialogBody>
                    <dl className="flex flex-col divide-y divide-border-subtle">
                        {rows.map((row) => (
                            <div key={row.label} className="flex items-center justify-between gap-3 py-2 text-ui">
                                <dt>{row.label}</dt>
                                <dd className="flex items-center gap-1" dir="ltr">
                                    {row.keys.map((key) => (
                                        <kbd
                                            key={key}
                                            className="rounded border border-border bg-inset px-1.5 py-0.5 font-mono text-micro"
                                        >
                                            {key}
                                        </kbd>
                                    ))}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </DialogBody>
            </DialogContent>
        </DialogRoot>
    );
}
