import type { ReactNode } from "react";

/** Any Arabic-script letter (Persian included). */
const ARABIC_SCRIPT = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

/**
 * Free text an operator typed (an invoice line, a note), isolated so its direction follows its own
 * content. Persian text is tagged `lang="fa"`, which switches it to the Vazirmatn-first stack even
 * inside the English console — under the Inter-first stack, the browser's metric fallback face (a
 * local Arial) can claim the Persian glyphs first and draw them unjoined.
 */
export function UserText({ children, className }: { children: string | null | undefined; className?: string }): ReactNode {
    if (!children) return null;
    return (
        <bdi dir="auto" lang={ARABIC_SCRIPT.test(children) ? "fa" : undefined} className={className}>
            {children}
        </bdi>
    );
}
