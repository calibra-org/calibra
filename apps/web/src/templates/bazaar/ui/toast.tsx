"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useState } from "react";

export type ToastTone = "success" | "error" | "info";

export interface ToastOptions {
    title: ReactNode;
    description?: ReactNode;
    tone?: ToastTone;
    /** An inline action ("undo", "view cart"). */
    action?: { label: string; onClick: () => void };
    /** Auto-dismiss delay; 0 keeps it until closed. Default 4s. */
    timeout?: number;
}

/**
 * The toast host (Base UI Toast and the toast markup) is not part of any page's first load: no page
 * shows a toast before the shopper acts, so `ToastProvider` loads it once the page has loaded and
 * gone idle, or at once when a toast is asked for earlier. Toasts asked for before it is there
 * wait in this queue.
 */
let deliver: ((options: ToastOptions) => void) | null = null;
const queued: ToastOptions[] = [];
let requestHost: (() => void) | null = null;

/** Called by the host when it mounts: drains the queue and takes later toasts directly. */
export function attachToastHost(show: (options: ToastOptions) => void): () => void {
    deliver = show;
    for (const options of queued.splice(0)) show(options);
    return () => {
        if (deliver === show) deliver = null;
    };
}

function showToast(options: ToastOptions) {
    if (deliver) {
        deliver(options);
        return;
    }
    queued.push(options);
    requestHost?.();
}

/**
 * Show a toast from any client component under the bazaar layout. Errors are announced urgently,
 * the rest politely.
 *
 * ```tsx
 * const toast = useToast();
 * toast({ tone: "error", title: result.error });
 * ```
 */
export function useToast(): (options: ToastOptions) => void {
    return showToast;
}

const ToastHost = dynamic(() => import("./toast-host").then((m) => m.ToastHost), { ssr: false });

/**
 * The bazaar's toasts: a dark pill stack centred above the bottom nav on phones, at the bottom start
 * on desktop (`toast-host.tsx`). Mount once in the layout. The host loads once the page has loaded
 * and gone idle (or when the first toast is asked for), so it stays out of the first load.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        const mount = () => setMounted(true);
        requestHost = mount;
        if (queued.length > 0) mount();
        /**
         * Idle after the `load` event, not just idle: on a slow link the main thread idles while the
         * LCP image is still downloading, and the host's chunk must not compete with it.
         */
        let idle: number | undefined;
        const schedule = () => {
            idle =
                typeof window.requestIdleCallback === "function"
                    ? window.requestIdleCallback(mount, { timeout: 5000 })
                    : window.setTimeout(mount, 1000);
        };
        if (document.readyState === "complete") schedule();
        else window.addEventListener("load", schedule, { once: true });
        return () => {
            if (requestHost === mount) requestHost = null;
            window.removeEventListener("load", schedule);
            if (idle === undefined) return;
            if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
            else window.clearTimeout(idle);
        };
    }, []);
    return (
        <>
            {children}
            {mounted ? <ToastHost /> : null}
        </>
    );
}
