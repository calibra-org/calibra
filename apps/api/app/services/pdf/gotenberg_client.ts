import { recordPdfRender } from "#services/metrics/domain_metrics";

/**
 * The PDF service client (`docs/invoices.md` §8): one self-contained HTML document and its files go
 * to Gotenberg (headless Chromium) as multipart, a PDF comes back.
 *
 * A caller usually holds a tenant transaction, and with it a pooled database connection, for as long
 * as it waits here. So the load is bounded three ways: at most {@link MAX_CONCURRENT_RENDERS} renders
 * at once per process, at most {@link MAX_WAITING_RENDERS} callers waiting for a slot (the next one is
 * refused at once), and one deadline over the wait and the render together. Consecutive failures open
 * a breaker, so a dead service costs the shops nothing while it is down.
 */

export const MAX_CONCURRENT_RENDERS = 2;
export const MAX_WAITING_RENDERS = 6;
export const PDF_BREAKER_THRESHOLD = 3;
export const PDF_BREAKER_OPEN_MS = 60_000;
export const PDF_DEFAULT_TIMEOUT_MS = 40_000;

/** A file the HTML refers to by its bare name (`<img src="qr.svg">`). */
export interface PdfFile {
    name: string;
    content: Uint8Array | string;
    mime: string;
}

export interface PdfDocument {
    /** The page. Refers to {@link PdfDocument.files} only: Chromium in the service has no network. */
    index: string;
    files: readonly PdfFile[];
}

export interface PdfRenderOptions {
    /** Sent as `Gotenberg-Trace`, so the service's log lines carry the request's id. */
    traceId: string;
}

export interface PdfRenderer {
    /** Whether a render may be tried now: the service is configured and the breaker is closed. */
    available(): boolean;
    /** The PDF bytes. Throws {@link PdfRenderError}. */
    render(document: PdfDocument, options: PdfRenderOptions): Promise<Buffer>;
    /** Several PDFs as one, in order; each keeps its own page numbers. Throws {@link PdfRenderError}. */
    merge(files: readonly Buffer[], options: PdfRenderOptions): Promise<Buffer>;
}

/**
 * How a render ended (the `result` label of `raayti_pdf_render_total`). `rejected` is a document the
 * service refused (a missing file, bad HTML): our bug, so it never opens the breaker.
 */
export type PdfRenderResult = "ok" | "unconfigured" | "breaker_open" | "busy" | "timeout" | "error" | "rejected";

export class PdfRenderError extends Error {
    constructor(
        readonly result: Exclude<PdfRenderResult, "ok">,
        detail: string,
        options?: ErrorOptions,
    ) {
        super(`PDF render failed (${result}): ${detail}`, options);
        this.name = "PdfRenderError";
    }
}

export interface GotenbergClientOptions {
    /** `GOTENBERG_URL`; `undefined` leaves the client unavailable. */
    url: string | undefined;
    timeoutMs?: number;
    fetch?: typeof fetch;
    now?: () => number;
}

/** The page's own `@page` rule sets the paper, the margins and the page numbers. */
const PAGE_FIELDS: Readonly<Record<string, string>> = {
    printBackground: "true",
    preferCssPageSize: "true",
    emulatedMediaType: "print",
    failOnResourceLoadingFailed: "true",
};

/** The multipart body of one render. */
function formData(document: PdfDocument): FormData {
    const form = new FormData();
    for (const [name, value] of Object.entries(PAGE_FIELDS)) form.append(name, value);
    const files: PdfFile[] = [{ name: "index.html", content: document.index, mime: "text/html" }, ...document.files];
    for (const file of files) {
        const content = typeof file.content === "string" ? file.content : new Uint8Array(file.content);
        form.append("files", new Blob([content], { type: file.mime }), file.name);
    }
    return form;
}

/** The service merges files in the order of their names. */
function mergeData(files: readonly Buffer[]): FormData {
    const form = new FormData();
    files.forEach((file, index) => {
        const name = `${String(index + 1).padStart(4, "0")}.pdf`;
        form.append("files", new Blob([new Uint8Array(file)], { type: "application/pdf" }), name);
    });
    return form;
}

export class GotenbergClient implements PdfRenderer {
    readonly #url: string | undefined;
    readonly #timeoutMs: number;
    readonly #fetch: typeof fetch;
    readonly #now: () => number;
    #running = 0;
    readonly #waiting: Array<() => void> = [];
    #failures = 0;
    #openUntil = 0;

    constructor(options: GotenbergClientOptions) {
        this.#url = options.url?.replace(/\/+$/, "") || undefined;
        this.#timeoutMs = options.timeoutMs ?? PDF_DEFAULT_TIMEOUT_MS;
        this.#fetch = options.fetch ?? ((...args) => fetch(...args));
        this.#now = options.now ?? Date.now;
    }

    available(): boolean {
        return this.#url !== undefined && this.#now() >= this.#openUntil;
    }

    render(document: PdfDocument, options: PdfRenderOptions): Promise<Buffer> {
        return this.#recorded("/forms/chromium/convert/html", () => formData(document), options);
    }

    merge(files: readonly Buffer[], options: PdfRenderOptions): Promise<Buffer> {
        return this.#recorded("/forms/pdfengines/merge", () => mergeData(files), options);
    }

    async #recorded(path: string, body: () => FormData, options: PdfRenderOptions): Promise<Buffer> {
        const startedAt = performance.now();
        try {
            const pdf = await this.#guarded(path, body, options);
            recordPdfRender("ok", (performance.now() - startedAt) / 1000);
            return pdf;
        } catch (error) {
            const failure =
                error instanceof PdfRenderError ? error : new PdfRenderError("error", String(error), { cause: error });
            recordPdfRender(failure.result, (performance.now() - startedAt) / 1000);
            throw failure;
        }
    }

    async #guarded(path: string, body: () => FormData, options: PdfRenderOptions): Promise<Buffer> {
        this.#assertAvailable();
        const signal = AbortSignal.timeout(this.#timeoutMs);
        await this.#acquire(signal);
        try {
            /** The renders ahead of this one may have opened the breaker meanwhile. */
            this.#assertAvailable();
            if (signal.aborted) throw new PdfRenderError("busy", "no render slot came free in time");
            const pdf = await this.#convert(path, body(), options, signal);
            this.#failures = 0;
            return pdf;
        } catch (error) {
            if (error instanceof PdfRenderError && (error.result === "timeout" || error.result === "error"))
                this.#recordFailure();
            throw error;
        } finally {
            this.#release();
        }
    }

    #assertAvailable(): void {
        if (this.#url === undefined) throw new PdfRenderError("unconfigured", "GOTENBERG_URL is not set");
        if (!this.available()) throw new PdfRenderError("breaker_open", "the service failed repeatedly");
    }

    #recordFailure(): void {
        this.#failures += 1;
        if (this.#failures >= PDF_BREAKER_THRESHOLD) this.#openUntil = this.#now() + PDF_BREAKER_OPEN_MS;
    }

    /** Takes a render slot, waiting in line for one until `signal` fires. */
    async #acquire(signal: AbortSignal): Promise<void> {
        if (this.#running < MAX_CONCURRENT_RENDERS) {
            this.#running += 1;
            return;
        }
        if (this.#waiting.length >= MAX_WAITING_RENDERS) throw new PdfRenderError("busy", "too many renders are waiting");
        await new Promise<void>((resolve, reject) => {
            const granted = () => {
                signal.removeEventListener("abort", expired);
                resolve();
            };
            const expired = () => {
                this.#waiting.splice(this.#waiting.indexOf(granted), 1);
                reject(new PdfRenderError("busy", "no render slot came free in time"));
            };
            signal.addEventListener("abort", expired, { once: true });
            this.#waiting.push(granted);
        });
    }

    /** Hands the slot to the next in line (the count stays), or frees it. */
    #release(): void {
        const next = this.#waiting.shift();
        if (next) next();
        else this.#running -= 1;
    }

    async #convert(path: string, form: FormData, options: PdfRenderOptions, signal: AbortSignal): Promise<Buffer> {
        let response: Response;
        let body: Buffer;
        try {
            response = await this.#fetch(`${this.#url}${path}`, {
                method: "POST",
                headers: { "Gotenberg-Trace": options.traceId },
                body: form,
                signal,
            });
            body = Buffer.from(await response.arrayBuffer());
        } catch (error) {
            if (signal.aborted) throw new PdfRenderError("timeout", `no answer in ${this.#timeoutMs} ms`, { cause: error });
            throw new PdfRenderError("error", error instanceof Error ? error.message : String(error), { cause: error });
        }
        if (response.status === 429) throw new PdfRenderError("busy", "the service's queue is full");
        if (!response.ok) {
            const detail = `HTTP ${response.status} ${body.toString("utf8", 0, 300)}`;
            throw new PdfRenderError(response.status >= 500 ? "error" : "rejected", detail);
        }
        if (body.toString("latin1", 0, 5) !== "%PDF-") throw new PdfRenderError("error", "the answer is not a PDF");
        return body;
    }
}
