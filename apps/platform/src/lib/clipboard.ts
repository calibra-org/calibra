"use client";

import { toast } from "#/components/ui/toast";

/**
 * Copy text and confirm with a toast. Clipboard access can be denied (insecure origin, permission
 * policy) — the failure toasts instead of throwing so a copy button never leaves an unhandled
 * rejection behind.
 */
export async function copyText(text: string, copiedLabel: string, failedLabel: string): Promise<void> {
    try {
        await navigator.clipboard.writeText(text);
        toast.add({ title: copiedLabel, data: { tone: "success" } });
    } catch {
        toast.add({ title: failedLabel, data: { tone: "error" } });
    }
}
