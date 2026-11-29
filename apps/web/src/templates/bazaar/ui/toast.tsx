"use client";

import { Toast } from "@base-ui/react/toast";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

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

const ICON: Record<ToastTone, ReactNode> = {
    success: <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />,
    error: <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />,
    info: <Info aria-hidden="true" className="size-5 shrink-0 text-info" />,
};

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
    const manager = Toast.useToastManager();
    return useMemo(
        () => (options: ToastOptions) => {
            const tone = options.tone ?? "info";
            manager.add({
                title: options.title,
                description: options.description,
                type: tone,
                priority: tone === "error" ? "high" : "low",
                timeout: options.timeout ?? 4000,
                actionProps: options.action ? { children: options.action.label, onClick: options.action.onClick } : undefined,
            });
        },
        [manager],
    );
}

function ToastList() {
    const { toasts } = Toast.useToastManager();
    const t = useTranslations("bazaar.common");
    return toasts.map((toast) => (
        <Toast.Root
            key={toast.id}
            toast={toast}
            swipeDirection={["down", "left", "right"]}
            className={cn(
                "absolute inset-x-0 bottom-0 mx-auto flex w-full items-start gap-3 rounded-tile bg-toast px-4 py-3 text-toast-foreground shadow-float select-none",
                "translate-x-(--toast-swipe-movement-x) translate-y-[calc(var(--toast-swipe-movement-y)-var(--toast-index)*0.5rem)] scale-[calc(1-var(--toast-index)*0.04)]",
                "transition-[translate,opacity,scale] duration-350 ease-(--ease-out-expo) data-starting-style:translate-y-full data-starting-style:opacity-0 data-ending-style:opacity-0 data-limited:opacity-0",
            )}
        >
            {ICON[(toast.type as ToastTone | undefined) ?? "info"] ?? ICON.info}
            <div className="min-w-0 flex-1">
                <Toast.Title className="text-body font-medium leading-6" />
                <Toast.Description className="text-body-sm text-toast-foreground/75" />
            </div>
            {toast.actionProps ? (
                <Toast.Action className="shrink-0 text-body font-bold text-accent-soft underline-offset-4 hover:underline" />
            ) : null}
            <Toast.Close
                aria-label={t("close")}
                className="-me-1 grid size-7 shrink-0 place-items-center rounded-full text-toast-foreground/70 hover:bg-toast-foreground/10"
            >
                <X aria-hidden="true" className="size-4" />
            </Toast.Close>
        </Toast.Root>
    ));
}

/**
 * The bazaar's toast host (Base UI Toast): a dark pill stack centred above the bottom nav on phones,
 * at the bottom start on desktop. Swipe down or sideways to dismiss. Mount once in the layout.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
    return (
        <Toast.Provider limit={3}>
            {children}
            <Toast.Portal>
                <Toast.Viewport className="fixed inset-x-4 bottom-[calc(var(--bottom-nav-space)+env(safe-area-inset-bottom,0px)+1rem)] z-toast mx-auto max-w-sm outline-none lg:inset-x-auto lg:start-6 lg:bottom-6 lg:w-96 lg:max-w-none">
                    <ToastList />
                </Toast.Viewport>
            </Toast.Portal>
        </Toast.Provider>
    );
}
