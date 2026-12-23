"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Button, type ButtonProps } from "#/components/ui/button";
import { useSamples } from "#/lib/queries/samples";

const AddSamplesDialog = dynamic(() => import("./add-samples-dialog"), { ssr: false });

/**
 * «افزودن نمونه‌ها» and its dialog: a shop that has no samples picks what it sells and gets that pack.
 * Off, with the reason, once the shop has orders of its own.
 */
export function AddSamplesButton({ variant = "outline" }: { variant?: ButtonProps["variant"] }) {
    const t = useTranslations("Samples.add");
    const { data } = useSamples();
    const [open, setOpen] = useState(false);
    const [opened, setOpened] = useState(false);
    if (data === undefined) return null;
    const arriving = data.state === "pending";
    return (
        <>
            <Button
                type="button"
                variant={variant}
                size="sm"
                className={variant === "link" ? "px-0" : undefined}
                isLoading={arriving}
                disabledReason={data.can_add || arriving ? undefined : t("ordersReason")}
                onClick={() => {
                    setOpened(true);
                    setOpen(true);
                }}
                data-testid="add-samples"
            >
                {t("trigger")}
            </Button>
            {opened && <AddSamplesDialog initial={data.kind} open={open} onOpenChange={setOpen} />}
        </>
    );
}
