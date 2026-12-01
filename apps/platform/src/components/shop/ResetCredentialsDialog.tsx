"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { OwnerHandoffCard } from "#/components/OwnerHandoffCard";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Label } from "#/components/ui/label";
import { Textarea } from "#/components/ui/textarea";
import { useResetOwnerCredentials } from "#/lib/queries";
import type { OwnerCredentials, TenantDetail } from "#/lib/types";

/**
 * "Reset owner credentials…": asks for an audited reason, rotates the owner password (revoking their
 * sessions), then swaps to the same one-time hand-off card provisioning shows. The parent re-keys
 * it per opening, so every open starts blank and a revealed secret never survives a close.
 */
export function ResetCredentialsDialog({
    shop,
    open,
    onOpenChange,
}: {
    shop: TenantDetail;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("ResetCredentials");
    const tc = useTranslations("Common");
    const reset = useResetOwnerCredentials(shop.id);
    const [reason, setReason] = useState("");
    const [credentials, setCredentials] = useState<OwnerCredentials | null>(null);

    const valid = reason.trim().length >= 3;

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={credentials ? t("doneTitle") : t("title")}
            description={credentials ? undefined : t("body")}
            footer={
                credentials ? (
                    <Button variant="primary" onClick={() => onOpenChange(false)}>
                        {t("done")}
                    </Button>
                ) : (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            tone="danger"
                            disabled={!valid}
                            isLoading={reset.isPending}
                            onClick={() => reset.mutate(reason.trim(), { onSuccess: setCredentials })}
                        >
                            {t("confirm")}
                        </Button>
                    </div>
                )
            }
        >
            {credentials ? (
                <OwnerHandoffCard tenantId={shop.id} shopName={shop.name} credentials={credentials} />
            ) : (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reset-reason">{t("reason")}</Label>
                    <Textarea id="reset-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
                </div>
            )}
        </Dialog>
    );
}
