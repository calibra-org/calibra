"use client";

import { Link2 } from "lucide-react";

import { iconButtonClasses } from "#/templates/bazaar/ui/styles";
import { useToast } from "#/templates/bazaar/ui/toast";

/**
 * Copies the post's address to the clipboard and confirms with a toast. Copy comes in as props, so
 * this island ships no messages; without the clipboard API (an insecure origin) it says so.
 */
export function CopyLinkButton({
    url,
    label,
    copied,
    failed,
}: {
    url: string | null;
    label: string;
    copied: string;
    failed: string;
}) {
    const toast = useToast();
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className={iconButtonClasses({ variant: "surface" })}
            onClick={() => {
                const text = url ?? window.location.href.split("#")[0]!;
                if (!navigator.clipboard) {
                    toast({ tone: "error", title: failed });
                    return;
                }
                navigator.clipboard.writeText(text).then(
                    () => toast({ tone: "success", title: copied }),
                    () => toast({ tone: "error", title: failed }),
                );
            }}
        >
            <Link2 aria-hidden="true" className="size-5" />
        </button>
    );
}
