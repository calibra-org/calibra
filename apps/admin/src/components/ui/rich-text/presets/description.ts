import type { AnyExtension, Editor } from "@tiptap/react";

import { buildCoreExtensions, type CoreExtensionsOptions } from "../core/extensions";
import { HEADING_LEVELS } from "../core/model";
import { sanitizeRichText } from "../core/sanitize";

export type DescriptionExtensionsOptions = Omit<CoreExtensionsOptions, "headings">;

/**
 * The product description's schema: the shared core with H2–H4 and nothing else, so everything it
 * can produce is in the sanitizer's allowlist (`core/sanitize.ts`) and the stored-HTML contract
 * (`core/model.ts`).
 */
export function buildDescriptionExtensions(options: DescriptionExtensionsOptions): AnyExtension[] {
    return buildCoreExtensions({ ...options, headings: HEADING_LEVELS });
}

/** What the description stores: sanitized HTML, or `""` for an empty editor. */
export function descriptionHtml(editor: Pick<Editor, "isEmpty" | "getHTML">): string {
    return editor.isEmpty ? "" : sanitizeRichText(editor.getHTML());
}
