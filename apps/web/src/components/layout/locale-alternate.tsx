"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

/**
 * Pages whose URL carries a locale-specific slug (product, category) register a locale-neutral
 * path here (`/product/123`), and the language switch navigates there instead of re-using the
 * current slug — which would not exist in the other language. The page then redirects to its own
 * canonical slug.
 */
const AlternateContext = createContext<{ path: string | null; setPath: (path: string | null) => void }>({
    path: null,
    setPath: () => {},
});

export function LocaleAlternateProvider({ children }: { children: ReactNode }) {
    const [path, setPath] = useState<string | null>(null);
    return <AlternateContext.Provider value={{ path, setPath }}>{children}</AlternateContext.Provider>;
}

/** Register the locale-neutral path of the current page for as long as it is mounted. */
export function LocaleAlternate({ path }: { path: string }) {
    const { setPath } = useContext(AlternateContext);
    useEffect(() => {
        setPath(path);
        return () => setPath(null);
    }, [path, setPath]);
    return null;
}

export function useLocaleAlternate(): string | null {
    return useContext(AlternateContext).path;
}
