"use client";

import { useEffect, useState } from "react";

import { useRouter } from "#/lib/i18n/navigation";

/**
 * Re-render the page from the server every `seconds`, up to `times` times (the "confirming your
 * payment" page re-checks the order on its own), while `enabled`. Returns whether it is still checking.
 */
export function useAutoRefresh(seconds: number, times: number, enabled = true): boolean {
    const router = useRouter();
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!enabled || count >= times) return;
        const timer = setTimeout(() => {
            router.refresh();
            setCount((c) => c + 1);
        }, seconds * 1000);
        return () => clearTimeout(timer);
    }, [count, enabled, router, seconds, times]);
    return enabled && count < times;
}
