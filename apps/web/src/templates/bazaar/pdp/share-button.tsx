"use client";

import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "#/templates/bazaar/lib/cn";

import { iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

/** Share the product: the system share sheet where there is one, otherwise copy the link. */
export function ShareButton({ name, size = "md", className }: { name: string; size?: "md" | "lg"; className?: string }) {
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
            className={cn(iconButtonClasses({ size }), className)}
        >
            <Share2 aria-hidden="true" className={size === "lg" ? "size-6" : "size-5"} />
        </button>
    );
}
