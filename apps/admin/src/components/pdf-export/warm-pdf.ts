import { preloadPdfViewer } from "#/components/pdf-viewer";

import { fetchPdf } from "./fetch-pdf";

/** A file made ahead that nobody opened is let go after this long. */
const UNCLAIMED_MS = 60_000;

interface Warm {
    file: Promise<string>;
    timer: number;
}

const warm = new Map<string, Warm>();

/** One version of one document: an edited record is a new file. */
export function pdfKey(url: string, revision: string): string {
    return `${revision}:${url}`;
}

/**
 * Starts making a PDF before its sheet opens (the pointer reached the menu row that opens it), so part
 * of the wait is over by the click. The sheet takes the same file over; nothing is made twice.
 */
export function warmPdf(url: string, revision: string): void {
    preloadPdfViewer();
    const key = pdfKey(url, revision);
    if (warm.has(key)) return;
    const file = fetchPdf(url);
    const drop = () => {
        if (warm.get(key)?.file !== file) return;
        warm.delete(key);
        file.then(URL.revokeObjectURL, () => undefined);
    };
    warm.set(key, { file, timer: window.setTimeout(drop, UNCLAIMED_MS) });
    /** A failure is not kept: opening the sheet asks again and shows the reason. */
    file.catch(drop);
}

/** The file made ahead, now the caller's to revoke, or a fresh one. */
export function takePdf(url: string, revision: string): Promise<string> {
    const key = pdfKey(url, revision);
    const known = warm.get(key);
    if (known === undefined) return fetchPdf(url);
    window.clearTimeout(known.timer);
    warm.delete(key);
    return known.file;
}
