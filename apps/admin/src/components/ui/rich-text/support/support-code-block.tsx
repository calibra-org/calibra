"use client";

import { CODE_LANGUAGES, codeLanguageName } from "@raayti/composer/post";
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useTranslations } from "next-intl";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { codeLabel } from "#/lib/support/code-label";
import { fenceLang } from "#/lib/support/light-doc";

/** The select's value for "no language". */
const NONE = "plaintext";

/**
 * The support editor's code block, drawn like a code block in the thread (`light-body` styles:
 * hairline frame, tinted surface, monospace, left to right) with a language picker in its header
 * instead of the copy button. The choices are the post editor's languages plus whatever a pasted
 * fence named (`fenceLang`); the language is stored on the fence (```` ```json ````).
 */
export function SupportCodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
    const t = useTranslations("Support.editor");
    const current = fenceLang(typeof node.attrs.language === "string" ? node.attrs.language : null) ?? NONE;
    const options: string[] = (CODE_LANGUAGES as readonly string[]).includes(current)
        ? [...CODE_LANGUAGES]
        : [...CODE_LANGUAGES, current];
    const name = (value: string) => (value === NONE ? t("codePlain") : (codeLanguageName(value) ?? codeLabel(value) ?? value));
    return (
        <NodeViewWrapper className="lb-code" dir="ltr">
            <div contentEditable={false} className="lb-code-head">
                <Select
                    value={current}
                    disabled={!editor.isEditable}
                    onValueChange={(value) => {
                        updateAttributes({ language: value === NONE ? null : value });
                        editor.commands.focus();
                    }}
                >
                    <SelectTrigger
                        aria-label={t("codeLanguage")}
                        className="-ms-2 h-6 w-auto min-w-24 border-transparent bg-transparent px-2 font-mono text-micro text-muted-foreground shadow-none hover:border-transparent hover:bg-accent dark:bg-transparent"
                    >
                        <SelectValue>{(value: string) => name(value)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {options.map((value) => (
                            <SelectItem key={value} value={value} className="font-mono text-meta">
                                {name(value)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <pre>
                <NodeViewContent<"code"> as="code" spellCheck={false} />
            </pre>
        </NodeViewWrapper>
    );
}
