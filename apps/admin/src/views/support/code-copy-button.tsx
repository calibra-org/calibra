"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { copyText } from "#/components/ui/data-grid/cells/copy-button";
import { Check, Copy } from "#/icons";

/**
 * The copy button of a code block in a support message (`light-body` styles): shown while the
 * block is hovered or holds focus (always on touch), it turns into a check for two seconds once the
 * code is on the clipboard and says so to screen readers.
 */
export function CodeCopyButton({ text }: { text: string }) {
    const t = useTranslations("Support.code");
    const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
    useEffect(() => {
        if (state === "idle") return;
        const timer = window.setTimeout(() => setState("idle"), 2000);
        return () => window.clearTimeout(timer);
    }, [state]);
    const label = state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("copy");
    return (
        <button
            type="button"
            className="lb-code-copy inline-flex h-6 items-center gap-1 rounded-sm px-1.5 font-sans text-micro text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            data-copied={state === "idle" ? undefined : ""}
            aria-label={label}
            title={label}
            onClick={() => void copyText(text).then((ok) => setState(ok ? "copied" : "failed"))}
        >
            {state === "copied" ? (
                <Check className="size-3.5" aria-hidden="true" />
            ) : (
                <Copy className="size-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">{state === "idle" ? null : label}</span>
        </button>
    );
}
