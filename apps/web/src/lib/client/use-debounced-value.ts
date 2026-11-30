"use client";

import { useEffect, useState } from "react";

/** `value`, but only after it has stopped changing for `delayMs` (search-as-you-type, filter probes). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const id = setTimeout(() => setSettled(value), delayMs);
        return () => clearTimeout(id);
    }, [value, delayMs]);
    return settled;
}
