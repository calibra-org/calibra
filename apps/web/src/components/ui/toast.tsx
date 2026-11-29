"use client";

import { cn } from "@calibra/shared";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export type ToastTone = "success" | "error" | "info";

export interface ToastInput {
    tone?: ToastTone;
    title: string;
    body?: string;
    /** One action button (e.g. "Try again", "View cart"). */
    action?: { label: string; onClick: () => void };
    /** Milliseconds before auto-dismiss; errors with an action stay longer. */
    duration?: number;
}

interface ToastItem extends ToastInput {
    id: number;
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => {});

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info } as const;
const ICON_TONE = { success: "text-success-ink", error: "text-danger-ink", info: "text-accent-ink" } as const;

/** Show a non-blocking toast. */
export function useToast(): (toast: ToastInput) => void {
    return useContext(ToastContext);
}

function ToastCard({ item, onClose }: { item: ToastItem; onClose: () => void }) {
    const t = useTranslations("common");
    const tone = item.tone ?? "info";
    const Icon = ICONS[tone];
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const duration = item.duration ?? (tone === "error" ? (item.action ? 9000 : 6000) : 3800);

    const arm = useCallback(() => {
        timer.current = setTimeout(onClose, duration);
    }, [duration, onClose]);
    const disarm = () => {
        if (timer.current) clearTimeout(timer.current);
    };

    useEffect(() => {
        arm();
        return disarm;
    }, [arm]);

    return (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- hover/focus only pause the auto-dismiss timer so a toast can be read; nothing is activated
        <li
            role={tone === "error" ? "alert" : "status"}
            onMouseEnter={disarm}
            onMouseLeave={arm}
            onFocus={disarm}
            onBlur={arm}
            className="pointer-events-auto flex w-full animate-toast-in items-start gap-3 rounded-lg border border-border bg-raised p-3.5 text-sm text-foreground shadow-pop"
        >
            <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", ICON_TONE[tone])} />
            <div className="min-w-0 flex-1">
                <p className="leading-6 font-semibold">{item.title}</p>
                {item.body ? <p className="mt-0.5 leading-6 text-muted-foreground">{item.body}</p> : null}
                {item.action ? (
                    <button
                        type="button"
                        onClick={() => {
                            item.action!.onClick();
                            onClose();
                        }}
                        className="mt-2 rounded-sm text-sm font-bold text-accent-ink underline-offset-4 hover:underline"
                    >
                        {item.action.label}
                    </button>
                ) : null}
            </div>
            <button
                type="button"
                onClick={onClose}
                aria-label={t("close")}
                className="-me-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
                <X aria-hidden="true" className="size-4" />
            </button>
        </li>
    );
}

/**
 * Toast region: bottom-center on phones (above the tab bar and any sticky buy bar), bottom-end on
 * wide screens. At most three are kept; the newest is on top of the stack.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<ToastItem[]>([]);
    const nextId = useRef(1);
    const push = useCallback((toast: ToastInput) => {
        const id = nextId.current++;
        setItems((list) => [...list.slice(-2), { ...toast, id }]);
    }, []);
    const close = useCallback((id: number) => setItems((list) => list.filter((item) => item.id !== id)), []);
    const value = useMemo(() => push, [push]);
    return (
        <ToastContext.Provider value={value}>
            {children}
            <ol
                aria-live="polite"
                className="pointer-events-none fixed inset-x-0 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-full max-w-sm flex-col gap-2 px-4 md:end-6 md:start-auto md:bottom-6 md:mx-0"
            >
                {items.map((item) => (
                    <ToastCard key={item.id} item={item} onClose={() => close(item.id)} />
                ))}
            </ol>
        </ToastContext.Provider>
    );
}
