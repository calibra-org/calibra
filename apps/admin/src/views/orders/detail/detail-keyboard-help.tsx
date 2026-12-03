"use client";

import { useTranslations } from "next-intl";

import { DialogBody, DialogContent, DialogHeader, DialogRoot, DialogTitle } from "#/components/ui/dialog";
import { KbdAlternatives } from "#/components/ui/kbd";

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
        { keys: ["Mod+P"], label: t("printInvoice") },
        { keys: ["Mod+Shift+P"], label: t("printPacking") },
        { keys: ["Mod+S"], label: t("saveItems") },
        { keys: ["Mod+Enter"], label: t("submitNote") },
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
                            <div key={row.label} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-ui">
                                <dt>{row.label}</dt>
                                <dd>
                                    <KbdAlternatives options={row.keys} />
                                </dd>
                            </div>
                        ))}
                    </dl>
                </DialogBody>
            </DialogContent>
        </DialogRoot>
    );
}
