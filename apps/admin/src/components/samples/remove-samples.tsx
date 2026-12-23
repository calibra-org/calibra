"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { toast } from "#/components/ui/toast";
import { formatNumber } from "#/lib/format";
import { runWithToast } from "#/lib/mutation-toast";
import { type Samples, useRemoveSamples, useSamples } from "#/lib/queries/samples";

import { hasSamples, joinParts, keptCount, sampleParts } from "./samples-model";

interface RemoveSamplesProps {
    /** The control that opens the dialog; it is rendered only while there is something to remove. */
    children: (open: () => void) => ReactNode;
    /** After the samples are gone, before the dialog closes (a sample order's page leaves). */
    onRemoved?: () => void;
}

/**
 * «حذف نمونه‌ها» and its confirmation, for every place that offers it (the lists, a sample order, the setup
 * guide). Renders nothing for a member who may not remove them.
 */
export function RemoveSamples({ children, onRemoved }: RemoveSamplesProps) {
    const samples = useSamples();
    const [open, setOpen] = useState(false);
    if (samples.data === undefined || (!hasSamples(samples.data) && !open)) return null;
    return (
        <>
            {children(() => {
                setOpen(true);
                void samples.refetch();
            })}
            <RemoveSamplesDialog samples={samples.data} open={open} onOpenChange={setOpen} onRemoved={onRemoved} />
        </>
    );
}

interface RemoveSamplesDialogProps {
    samples: Samples;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onRemoved?: () => void;
}

/** Says exactly what goes and what stays, then removes. The counts are asked again as it opens. */
function RemoveSamplesDialog({ samples, open, onOpenChange, onRemoved }: RemoveSamplesDialogProps) {
    const t = useTranslations("Samples.remove");
    const locale = useLocale() as Locale;
    const remove = useRemoveSamples();
    /** Frozen while open, so the sentence does not count down to nothing as the dialog closes. */
    const [frozen, setFrozen] = useState(samples);
    if (hasSamples(samples) && frozen !== samples) setFrozen(samples);

    const list = joinParts(
        sampleParts(frozen).map(({ part, count }) => t(`parts.${part}`, { count, label: formatNumber(count, locale) })),
        locale,
    );

    const confirm = async () => {
        const result = await runWithToast(() => remove.mutateAsync(), { error: t("failed") }, { rethrow: true });
        if (result === undefined) return;
        const kept = keptCount(result.data);
        toast.add({
            title: t("done"),
            description: kept > 0 ? t("kept", { count: kept, label: formatNumber(kept, locale) }) : undefined,
            timeout: kept > 0 ? 6000 : 3000,
            data: { tone: "success" },
        });
        onRemoved?.();
    };

    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("title")}
            description={
                <span className="flex flex-col gap-2">
                    <span>{t("goes", { list })}</span>
                    <span>{t("stays")}</span>
                </span>
            }
            confirmLabel={t("confirm")}
            cancelLabel={t("cancel")}
            tone="danger"
            onConfirm={confirm}
        />
    );
}
