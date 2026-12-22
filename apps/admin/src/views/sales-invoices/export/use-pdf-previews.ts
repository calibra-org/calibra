"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { SalesInvoicePdfTemplate } from "#/lib/queries/sales-invoices";

import { fetchInvoicePdf, InvoicePdfError } from "../shared/fetch-pdf";

export type PdfPreview =
    | { state: "loading" }
    | { state: "ready"; url: string }
    | { state: "failed"; message: string; retry: () => void };

type Entry = { state: "loading" } | { state: "ready"; url: string } | { state: "failed"; message: string };

/**
 * The real PDF of each layout as an object URL, made once per layout and document revision: switching back
 * to a layout already seen (or still being made) never renders it again. Every URL is revoked when the sheet closes.
 */
export function usePdfPreviews(id: number, shop: string, template: SalesInvoicePdfTemplate, revision: string): PdfPreview {
    const [entries, setEntries] = useState<Record<string, Entry>>({});
    const started = useRef(new Set<string>());
    const urls = useRef(new Set<string>());
    const mounted = useRef(true);
    const key = `${revision}:${template}`;

    const load = useCallback(() => {
        started.current.add(key);
        setEntries((all) => ({ ...all, [key]: { state: "loading" } }));
        fetchInvoicePdf(id, shop, template).then(
            (url) => {
                if (!mounted.current) return URL.revokeObjectURL(url);
                urls.current.add(url);
                setEntries((all) => ({ ...all, [key]: { state: "ready", url } }));
            },
            (error: unknown) => {
                if (!mounted.current) return;
                const message = error instanceof InvoicePdfError ? error.message : "";
                setEntries((all) => ({ ...all, [key]: { state: "failed", message } }));
            },
        );
    }, [id, shop, template, key]);

    useEffect(() => {
        if (!started.current.has(key)) load();
    }, [key, load]);

    useEffect(() => {
        mounted.current = true;
        const held = urls.current;
        return () => {
            mounted.current = false;
            for (const url of held) URL.revokeObjectURL(url);
            held.clear();
        };
    }, []);

    const entry = entries[key];
    if (entry === undefined || entry.state === "loading") return { state: "loading" };
    if (entry.state === "ready") return entry;
    return { ...entry, retry: load };
}
