"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { toast } from "#/components/ui/toast";
import { runWithToast } from "#/lib/mutation-toast";
import { type Samples, useAddSamples } from "#/lib/queries/samples";
import type { ShopKind } from "#/lib/shops/new-shop";

import { KindTiles } from "./kind-tiles";

interface AddSamplesDialogProps {
    /** What the shop said it sells, chosen already. */
    initial: Samples["kind"];
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Which kind of samples, and what comes with them. Stays open until they are in the shop. */
export default function AddSamplesDialog({ initial, open, onOpenChange }: AddSamplesDialogProps) {
    const t = useTranslations("Samples.add");
    const add = useAddSamples();
    const [kind, setKind] = useState<ShopKind | null>(initial);

    const submit = async () => {
        if (kind === null) return;
        const state = await runWithToast(() => add.mutateAsync(kind), { error: t("failed") });
        if (state === undefined) return;
        if (state === "ready") toast.add({ title: t("done"), timeout: 3000, data: { tone: "success" } });
        else
            toast.add({
                title: state === "failed" ? t("failed") : t("later"),
                timeout: 5000,
                data: { tone: state === "failed" ? "error" : "info" },
            });
        onOpenChange(false);
    };

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("title")}
            description={t("body")}
            footer={
                <>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        isLoading={add.isPending}
                        disabledReason={kind === null ? t("kindReason") : undefined}
                        onClick={submit}
                        data-testid="add-samples-confirm"
                    >
                        {t("confirm")}
                    </Button>
                </>
            }
        >
            <KindTiles value={kind} onChange={setKind} />
        </Dialog>
    );
}
