"use client";

import { Toast } from "@base-ui/react/toast";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { attachToastHost, type ToastOptions, type ToastTone } from "./toast";

const ICON: Record<ToastTone, ReactNode> = {
    success: <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />,
    error: <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />,
    info: <Info aria-hidden="true" className="size-5 shrink-0 text-info" />,
};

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
                "motion-toast",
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
 * The toast host itself (Base UI Toast), loaded lazily by `ToastProvider` (`./toast`): a dark pill
 * stack centred above the bottom nav on phones, at the bottom start on desktop. Swipe down or
 * sideways to dismiss. It drains the toasts queued before it loaded, then takes new ones directly.
 */
export function ToastHost() {
    const [manager] = useState(() => Toast.createToastManager());
    useEffect(
        () =>
            attachToastHost((options: ToastOptions) => {
                const tone = options.tone ?? "info";
                manager.add({
                    title: options.title,
                    description: options.description,
                    type: tone,
                    priority: tone === "error" ? "high" : "low",
                    timeout: options.timeout ?? 4000,
                    actionProps: options.action ? { children: options.action.label, onClick: options.action.onClick } : undefined,
                });
            }),
        [manager],
    );
    return (
        <Toast.Provider toastManager={manager} limit={3}>
            <Toast.Portal>
                <Toast.Viewport className="fixed inset-x-4 bottom-[calc(var(--bottom-nav-space)+env(safe-area-inset-bottom,0px)+1rem)] z-toast mx-auto max-w-sm outline-none lg:inset-x-auto lg:start-6 lg:bottom-6 lg:w-96 lg:max-w-none">
                    <ToastList />
                </Toast.Viewport>
            </Toast.Portal>
        </Toast.Provider>
    );
}
