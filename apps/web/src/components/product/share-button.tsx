"use client";

import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { useToast } from "#/components/ui/toast";

/** Share the product: the system share sheet where there is one, otherwise copy the link. */
export function ShareButton({ name }: { name: string }) {
    const t = useTranslations("wishlist");
    const toast = useToast();
    const share = async () => {
        const url = window.location.href;
        try {
            if (typeof navigator.share === "function") {
                await navigator.share({ title: name, url });
                return;
            }
            await navigator.clipboard.writeText(url);
            toast({ tone: "success", title: t("linkCopied") });
        } catch {
            /** The shopper closed the share sheet, or the clipboard is blocked — nothing to report. */
        }
    };
    return (
        <button
            type="button"
            onClick={() => void share()}
            aria-label={t("share")}
            title={t("share")}
            className="grid size-10 place-items-center rounded-full border border-border bg-surface text-muted-foreground transition hover:bg-muted focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none"
        >
            <Share2 aria-hidden="true" className="size-4.5" />
        </button>
    );
}
