"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchPdf, PdfFileError } from "./fetch-pdf";

export type PdfPreview =
    | { state: "loading" }
    | { state: "ready"; url: string }
    | { state: "failed"; message: string; retry: () => void };

type Entry = { state: "loading" } | { state: "ready"; url: string } | { state: "failed"; message: string };

/**
 * The PDF at `url` as an object URL, made once per `url` and `revision` of its record: switching back to a
 * layout already seen (or still being made) never renders it again. Every one is revoked when the sheet closes.
 */
export function usePdfFile(url: string, revision: string): PdfPreview {
    const [entries, setEntries] = useState<Record<string, Entry>>({});
    const started = useRef(new Set<string>());
    const urls = useRef(new Set<string>());
    const mounted = useRef(true);
    const key = `${revision}:${url}`;

    const load = useCallback(() => {
        started.current.add(key);
        setEntries((all) => ({ ...all, [key]: { state: "loading" } }));
        fetchPdf(url).then(
            (file) => {
                if (!mounted.current) return URL.revokeObjectURL(file);
                urls.current.add(file);
                setEntries((all) => ({ ...all, [key]: { state: "ready", url: file } }));
            },
            (error: unknown) => {
                if (!mounted.current) return;
                const message = error instanceof PdfFileError ? error.message : "";
                setEntries((all) => ({ ...all, [key]: { state: "failed", message } }));
            },
        );
    }, [url, key]);

    useEffect(() => {
        if (!started.current.has(key)) load();
    }, [key, load]);

    useEffect(() => {
        mounted.current = true;
        const held = urls.current;
        return () => {
            mounted.current = false;
            for (const file of held) URL.revokeObjectURL(file);
            held.clear();
        };
    }, []);

    const entry = entries[key];
    if (entry === undefined || entry.state === "loading") return { state: "loading" };
    if (entry.state === "ready") return entry;
    return { ...entry, retry: load };
}
