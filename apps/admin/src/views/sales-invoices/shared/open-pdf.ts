"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { toast } from "#/components/ui/toast";
import { useShopSlug } from "#/lib/shop/shop-context";

import { fetchInvoicePdf, InvoicePdfError } from "./fetch-pdf";

export interface InvoicePdfActions {
    busy: boolean;
    /** Opens the PDF in a new tab. `prepare` runs first (a save); `null` from it stops quietly. */
    preview: (prepare: () => Promise<number | null>) => Promise<void>;
    download: (id: number, filename: string) => Promise<void>;
}

/** «پیش‌نمایش PDF» and «دانلود PDF», with the reason in a toast when the printer is unavailable. */
export function useInvoicePdf(): InvoicePdfActions {
    const t = useTranslations("SalesInvoices.pdf");
    const shop = useShopSlug();
    const [busy, setBusy] = useState(false);

    const run = useCallback(
        async (work: () => Promise<void>) => {
            setBusy(true);
            try {
                await work();
            } catch (error) {
                toast.add({
                    title: t("failed"),
                    description: error instanceof InvoicePdfError && error.message !== "" ? error.message : t("failedHint"),
                    timeout: 6000,
                    data: { tone: "error" },
                });
            } finally {
                setBusy(false);
            }
        },
        [t],
    );

    const preview = useCallback(
        async (prepare: () => Promise<number | null>) => {
            /** Opened on the click itself; a tab opened after the request would be a blocked popup. */
            const tab = window.open("", "_blank");
            await run(async () => {
                try {
                    const id = await prepare();
                    if (id === null) {
                        tab?.close();
                        return;
                    }
                    const url = await fetchInvoicePdf(id, shop);
                    if (tab === null) window.location.assign(url);
                    else tab.location.replace(url);
                } catch (error) {
                    tab?.close();
                    throw error;
                }
            });
        },
        [run, shop],
    );

    const download = useCallback(
        (id: number, filename: string) =>
            run(async () => {
                const url = await fetchInvoicePdf(id, shop);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = filename;
                anchor.click();
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
            }),
        [run, shop],
    );
    return { busy, preview, download };
}
