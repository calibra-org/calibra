"use client";

import { useEffect, useState } from "react";

import { useRouter } from "#/lib/i18n/navigation";

/**
 * Re-render the page from the server every `seconds`, up to `times` times (the "confirming your
 * payment" page re-checks the order on its own). Returns whether it is still checking.
 */
export function useAutoRefresh(seconds: number, times: number): boolean {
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
    return count < times;
}
