"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

/** The clipboard's presence never changes while the page is open: nothing to subscribe to. */
const subscribeNothing = () => () => undefined;

/** How long «کپی شد» stays before the button reads «کپی» again (ms). */
const COPIED_MS = 2000;

/**
 * Copies a code block's text: «کپی» turns into «کپی شد» for two seconds (announced politely). The
 * text and copy come in as props, so this island ships no messages. Without the clipboard API (an
 * insecure origin) it renders nothing rather than a button that cannot work.
 */
export function CopyCode({ text, label, copied }: { text: string; label: string; copied: string }) {
    const [done, setDone] = useState(false);
    const supported = useSyncExternalStore(
        subscribeNothing,
        () => Boolean(navigator.clipboard),
        () => false,
    );
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );
    if (!supported) return null;
    return (
        <button
            type="button"
            onClick={() => {
                navigator.clipboard.writeText(text).then(
                    () => {
                        setDone(true);
                        if (timer.current) clearTimeout(timer.current);
                        timer.current = setTimeout(() => setDone(false), COPIED_MS);
                    },
                    () => setDone(false),
                );
            }}
            className={cn(
                "-me-2 inline-flex h-8 items-center gap-1.5 rounded-control px-2 font-sans text-meta font-medium text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground",
                done && "text-success-ink hover:text-success-ink",
                FOCUS_RING,
            )}
        >
            {done ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
            <span aria-live="polite">{done ? copied : label}</span>
        </button>
    );
}
