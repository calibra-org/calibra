import { type PdfDocument, PdfRenderError, type PdfRenderer } from "#services/pdf/gotenberg_client";

/** Stands in for the PDF service: records what it was asked to print and how many files it joined. */
export class FakeRenderer implements PdfRenderer {
    readonly documents: PdfDocument[] = [];
    readonly merges: number[] = [];
    up = true;
    failure: PdfRenderError | null = null;

    available() {
        return this.up;
    }

    async render(document: PdfDocument) {
        this.documents.push(document);
        if (this.failure) throw this.failure;
        return Buffer.from("%PDF-1.7 fake");
    }

    async merge(files: readonly Buffer[]) {
        this.merges.push(files.length);
        return Buffer.from("%PDF-1.7 merged");
    }

    get html() {
        return this.documents.at(-1)!.index;
    }

    get files() {
        return this.documents.at(-1)!.files.map((file) => file.name);
    }
}
