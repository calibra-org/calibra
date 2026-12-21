/**
 * The attachment rules the composer checks before uploading (`docs/support.md` §2 step 7): up to
 * five files of 20 MB, images, PDF and text-like files (txt / log / csv / json / HAR), never SVG.
 * The API sniffs the bytes again and has the last word; this only spares a doomed upload. Pure.
 */

export interface AttachmentLimits {
    maxFiles: number;
    maxBytes: number;
    /** MIME types the API accepts (`meta.limits.attachment_types`). */
    types: readonly string[];
}

export const DEFAULT_ATTACHMENT_LIMITS: AttachmentLimits = {
    maxFiles: 5,
    maxBytes: 20 * 1024 * 1024,
    types: [
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
        "application/pdf",
        "text/plain",
        "text/csv",
        "application/json",
        "application/har+json",
    ],
};

/** Extensions a browser often sends without a MIME type, mapped to what the API will sniff. */
const EXTENSION_TYPES: Record<string, string> = {
    har: "application/har+json",
    log: "text/plain",
    txt: "text/plain",
    csv: "text/csv",
    json: "application/json",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    pdf: "application/pdf",
};

export type AttachmentProblem = "type" | "size" | "count";

function extensionOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** The type the file will most likely be stored as, from its MIME type or its extension. */
export function effectiveType(file: { name: string; type: string }): string {
    if (file.type && file.type !== "application/octet-stream") return file.type;
    return EXTENSION_TYPES[extensionOf(file.name)] ?? "";
}

/** Why a file cannot be attached, or `null` when it can. `count` is how many are already queued. */
export function attachmentProblem(
    file: { name: string; type: string; size: number },
    count: number,
    limits: AttachmentLimits,
): AttachmentProblem | null {
    if (count >= limits.maxFiles) return "count";
    const type = effectiveType(file);
    if (type === "image/svg+xml" || !limits.types.includes(type)) return "type";
    if (file.size > limits.maxBytes) return "size";
    return null;
}

/** HAR files and logs can hold cookies, tokens and customer data: the composer says so. */
export function needsPrivacyNote(file: { name: string; type: string }): boolean {
    const ext = extensionOf(file.name);
    return ext === "har" || ext === "log" || effectiveType(file) === "application/har+json";
}

export function isImageType(type: string): boolean {
    return type.startsWith("image/");
}
