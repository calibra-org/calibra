"use client";

import { POST_TEXT_CAPS } from "@raayti/composer/post";
import {
    type AnyExtension,
    NodeViewContent,
    NodeViewWrapper,
    type ReactNodeViewProps,
    ReactNodeViewRenderer,
} from "@tiptap/react";
import { useTranslations } from "next-intl";

/** A quote's source as stored: trimmed text, `null` when empty (the composer drops an empty `cite`). */
export function quoteCite(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed.slice(0, POST_TEXT_CAPS.cite);
}

/**
 * The post's quote: StarterKit's blockquote as a top-level block of paragraphs, with an optional
 * source (`cite`, at most `POST_TEXT_CAPS.cite` characters) typed on a line under the quote. The
 * source rides the HTML form as `data-cite`, so it survives copy and paste inside the editor.
 */
export function postBlockquote(extension: AnyExtension): AnyExtension {
    return extension.extend({
        group: "topBlock",
        content: "paragraph+",

        addAttributes() {
            return {
                cite: {
                    default: null,
                    parseHTML: (element: HTMLElement) => quoteCite(element.getAttribute("data-cite")),
                    renderHTML: (attributes: Record<string, unknown>) =>
                        typeof attributes.cite === "string" ? { "data-cite": attributes.cite } : {},
                },
            };
        },

        addNodeView() {
            return ReactNodeViewRenderer(QuoteView);
        },
    });
}

function QuoteView({ node, updateAttributes, editor }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.quote");
    const cite = typeof node.attrs.cite === "string" ? node.attrs.cite : "";
    return (
        <NodeViewWrapper as="blockquote">
            <NodeViewContent className="[&>:first-child]:mt-0 [&>:last-child]:mb-0" />
            <div contentEditable={false} className="mt-1 flex items-center gap-1 text-meta">
                <span aria-hidden="true">—</span>
                <input
                    type="text"
                    value={cite}
                    readOnly={!editor.isEditable}
                    maxLength={POST_TEXT_CAPS.cite}
                    placeholder={t("citePlaceholder")}
                    aria-label={t("cite")}
                    onChange={(event) => updateAttributes({ cite: event.target.value === "" ? null : event.target.value })}
                    onBlur={(event) => updateAttributes({ cite: quoteCite(event.target.value) })}
                    className="h-6 min-w-0 flex-1 rounded-sm bg-transparent px-1 outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="post-quote-cite"
                />
            </div>
        </NodeViewWrapper>
    );
}
