"use client";

import { useState } from "react";

import { Check, Copy } from "#/icons";
import { cn } from "#/lib/utils";

/**
 * Copy-to-clipboard button for `CodeBlock`. Floating (the default) it sits in the top-end corner
 * and appears on hover; `inline` it lives in the block's title bar, always visible, with its label.
 * Flashes the copied state for 1.5s.
 */
export function CodeBlockCopyButton({
    code,
    label = "Copy code",
    copiedLabel = "Copied",
    inline = false,
}: {
    code: string;
    label?: string;
    copiedLabel?: string;
    inline?: boolean;
}) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            /** Clipboard blocked — silent no-op rather than scaring the operator. */
        }
    };
    const icon = copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />;
    if (inline) {
        return (
            <button
                type="button"
                onClick={copy}
                aria-live="polite"
                className={cn(
                    "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 font-sans text-meta text-muted-foreground transition-colors",
                    "hover:bg-accent hover:text-foreground",
                    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                    copied && "text-success hover:text-success",
                )}
            >
                {icon}
                <span>{copied ? copiedLabel : label}</span>
            </button>
        );
    }
    return (
        <button
            type="button"
            aria-label={copied ? copiedLabel : label}
            onClick={copy}
            className={cn(
                "absolute end-2 top-2 z-10 grid size-7 place-items-center rounded-md border border-border bg-card/95 text-muted-foreground opacity-0 backdrop-blur transition-opacity",
                "hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100",
                "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
            )}
        >
            {icon}
        </button>
    );
}
CodeBlockCopyButton.displayName = "CodeBlockCopyButton";
