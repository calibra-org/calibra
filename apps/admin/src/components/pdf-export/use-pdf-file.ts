"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { PdfFileError } from "./fetch-pdf";
import { pdfKey, takePdf } from "./warm-pdf";

export type PdfPreview =
    | { state: "loading" }
    | { state: "ready"; url: string }
    | { state: "failed"; message: string; retry: () => void };

type Entry = { state: "loading" } | { state: "ready"; url: string } | { state: "failed"; message: string };

/**
 * The PDF at `url` as an object URL, made once per `url` and `revision` of its record: switching back to a
 * layout already seen (or still being made) never renders it again. Every one is revoked when the sheet closes.
 */
export function usePdfFile(url: string, revision: string): { preview: PdfPreview; prepare: (url: string) => void } {
    const [entries, setEntries] = useState<Record<string, Entry>>({});
    const started = useRef(new Set<string>());
    const urls = useRef(new Set<string>());
    const mounted = useRef(true);
    const key = pdfKey(url, revision);

    const load = useCallback(
        (wanted: string) => {
            const name = pdfKey(wanted, revision);
            started.current.add(name);
            setEntries((all) => ({ ...all, [name]: { state: "loading" } }));
            takePdf(wanted, revision).then(
                (file) => {
                    if (!mounted.current) return URL.revokeObjectURL(file);
                    urls.current.add(file);
                    setEntries((all) => ({ ...all, [name]: { state: "ready", url: file } }));
                },
                (error: unknown) => {
                    if (!mounted.current) return;
                    const message = error instanceof PdfFileError ? error.message : "";
                    setEntries((all) => ({ ...all, [name]: { state: "failed", message } }));
                },
            );
        },
        [revision],
    );
    /** Makes a file the person is about to choose; one already made or being made is left alone. */
    const prepare = useCallback(
        (wanted: string) => {
            if (!started.current.has(pdfKey(wanted, revision))) load(wanted);
        },
        [revision, load],
    );

    useEffect(() => prepare(url), [url, prepare]);

    useEffect(() => {
        mounted.current = true;
        const held = urls.current;
        return () => {
            mounted.current = false;
            for (const file of held) URL.revokeObjectURL(file);
            held.clear();
        };
    }, []);

    return { preview: previewOf(entries[key], () => load(url)), prepare };
}

function previewOf(entry: Entry | undefined, retry: () => void): PdfPreview {
    if (entry === undefined || entry.state === "loading") return { state: "loading" };
    return entry.state === "ready" ? entry : { ...entry, retry };
}
