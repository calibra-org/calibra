"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import { formatDateTime } from "#/lib/format";

export interface ConflictDialogProps {
    open: boolean;
    /** When the server's copy was last written (ISO), shown so the reader knows how stale theirs is. */
    serverUpdatedAt: string | null;
    onReload: () => void;
    onOverwrite: () => void;
    onClose: () => void;
}

/**
 * A save that lost an `If-Match` race (412 / 409, `docs/detail-pages.md` §1.4 (9)): someone else
 * changed the record since it loaded. «بارگذاری نسخهٔ جدید» drops the reader's edits for the server's
 * copy; «بازنویسی» re-sends without `If-Match`. A per-field diff needs the server to echo the previous
 * state, which the 409 body does not carry yet.
 */
export function ConflictDialog({ open, serverUpdatedAt, onReload, onOverwrite, onClose }: ConflictDialogProps) {
    const t = useTranslations("RecordPage.conflict");
    const locale = useLocale() as Locale;
    return (
        <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("message")}</DialogDescription>
                </DialogHeader>
                {serverUpdatedAt !== null && (
                    <p className="text-meta text-muted-foreground">
                        {t("updatedAt", { at: formatDateTime(serverUpdatedAt, locale) })}
                    </p>
                )}
                <DialogFooter className="gap-2">
                    <Button variant="ghost" onClick={onReload}>
                        {t("reload")}
                    </Button>
                    <Button variant="primary" tone="danger" onClick={onOverwrite}>
                        {t("overwrite")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
