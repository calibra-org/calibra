"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Spinner } from "#/components/ui/button";
import { useRouter } from "#/lib/i18n/navigation";

/**
 * Re-renders the page from the server every `seconds`, up to `times` times — the "confirming your
 * payment" page checks the order's status on its own, so the shopper doesn't have to keep pressing
 * "check again" while the bank settles.
 */
export function AutoRefresh({ seconds, times }: { seconds: number; times: number }) {
    const t = useTranslations("result");
    const router = useRouter();
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (count >= times) return;
        const timer = setTimeout(() => {
            router.refresh();
            setCount((c) => c + 1);
        }, seconds * 1000);
        return () => clearTimeout(timer);
    }, [count, router, seconds, times]);
    if (count >= times) return null;
    return (
        <output className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            {t("autoChecking")}
        </output>
    );
}
