"use client";

import {
    type AnyExtension,
    NodeViewContent,
    NodeViewWrapper,
    type ReactNodeViewProps,
    ReactNodeViewRenderer,
} from "@tiptap/react";
import { useTranslations } from "next-intl";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";

import { CODE_LANGUAGES, type CodeLanguage } from "./post-model";

/** The class prefix StarterKit's code block reads the language from (`<code class="language-css">`). */
const LANGUAGE_CLASS_PREFIX = "language-";

/** A language the post stores, or `null` (no language: plain text). */
export function codeLanguage(value: unknown): CodeLanguage | null {
    return typeof value === "string" && (CODE_LANGUAGES as readonly string[]).includes(value) ? (value as CodeLanguage) : null;
}

/** Names of the languages as programmers write them (technical terms stay English in Persian copy). */
const LANGUAGE_NAMES: Record<Exclude<CodeLanguage, "plaintext">, string> = {
    bash: "Bash",
    css: "CSS",
    html: "HTML",
    javascript: "JavaScript",
    json: "JSON",
    markdown: "Markdown",
    php: "PHP",
    python: "Python",
    sql: "SQL",
    typescript: "TypeScript",
    yaml: "YAML",
};

/** The select's value for "no language". */
const NONE = "plaintext";

/**
 * The post's code block: StarterKit's own (turned on through the core's `parts.codeBlock`), as a
 * top-level block whose `language` is one of {@link CODE_LANGUAGES} (anything else, pasted or typed,
 * reads as none), with a node view that picks the language. The text is always left to right.
 */
export function postCodeBlock(extension: AnyExtension): AnyExtension {
    return extension.extend({
        group: "topBlock",

        addAttributes() {
            return {
                language: {
                    default: null,
                    rendered: false,
                    parseHTML: (element: HTMLElement) => {
                        const classes = [...(element.firstElementChild?.classList ?? []), ...element.classList];
                        const found = classes.find((name) => name.startsWith(LANGUAGE_CLASS_PREFIX));
                        return codeLanguage(found?.slice(LANGUAGE_CLASS_PREFIX.length));
                    },
                },
            };
        },

        addNodeView() {
            return ReactNodeViewRenderer(CodeBlockView);
        },
    });
}

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.codeBlock");
    const language = codeLanguage(node.attrs.language) ?? NONE;
    const name = (value: CodeLanguage) => (value === NONE ? t("plain") : LANGUAGE_NAMES[value]);
    return (
        <NodeViewWrapper className="my-3 overflow-hidden rounded-md border border-border bg-inset">
            <div contentEditable={false} className="flex items-center justify-end border-border-subtle border-b px-1 py-0.5">
                <Select
                    value={language}
                    disabled={!editor.isEditable}
                    onValueChange={(value) => {
                        const next = codeLanguage(value);
                        updateAttributes({ language: next === NONE ? null : next });
                    }}
                >
                    <SelectTrigger
                        aria-label={t("language")}
                        className="h-7 w-auto min-w-28 border-transparent bg-transparent px-2 text-meta hover:border-transparent hover:bg-accent dark:bg-transparent"
                    >
                        <SelectValue>{(value: CodeLanguage) => name(value)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {CODE_LANGUAGES.map((value) => (
                            <SelectItem key={value} value={value}>
                                {name(value)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <pre dir="ltr" className="m-0 overflow-x-auto bg-transparent p-3 text-start font-mono text-meta leading-relaxed">
                <NodeViewContent<"code"> as="code" spellCheck={false} />
            </pre>
        </NodeViewWrapper>
    );
}
