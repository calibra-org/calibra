import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

import type { Size } from "../media-viewer/zoom-model";

/**
 * pdf.js and its worker. Only `pdf-pages.tsx` imports this, and that module loads on demand, so neither
 * file reaches the browser before a PDF is shown. The legacy build runs on browsers a few years old.
 */

let worker: Worker | null = null;

/** One worker for the tab. A worker that failed to start is dropped, so the next document tries again. */
function sharedWorker(): Worker {
    if (worker === null) {
        worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
        GlobalWorkerOptions.workerPort = worker;
    }
    return worker;
}

export interface OpenedPdf {
    document: PDFDocumentProxy;
    /** Each page's size in CSS px at scale 1. */
    pages: Size[];
}

/** PDF points (72 to the inch) to CSS px (96 to the inch). */
export const PDF_UNITS = 96 / 72;

/** Opens the file behind `url`. Rejects when it cannot be read or the worker cannot start. */
export function openPdf(url: string): { opened: Promise<OpenedPdf>; close: () => void } {
    let close: () => void = () => undefined;
    let closed = false;
    const opened = (async () => {
        const data = await (await fetch(url)).arrayBuffer();
        if (closed) throw new Error("closed");
        const port = sharedWorker();
        const task = getDocument({ data });
        close = () => void task.destroy();
        const broken = new Promise<never>((_, reject) => {
            port.addEventListener(
                "error",
                () => {
                    if (worker === port) {
                        worker = null;
                        GlobalWorkerOptions.workerPort = null;
                    }
                    reject(new Error("the PDF worker did not start"));
                },
                { once: true },
            );
        });
        const document = await Promise.race([task.promise, broken]);
        const pages = await Promise.all(
            Array.from({ length: document.numPages }, async (_, index) => {
                const { width, height } = (await document.getPage(index + 1)).getViewport({ scale: PDF_UNITS });
                return { width, height };
            }),
        );
        return { document, pages };
    })();
    return {
        opened,
        close: () => {
            closed = true;
            close();
        },
    };
}
