"use client";

import { Toast as BaseToast } from "@base-ui/react/toast";
import { cn } from "@calibra/shared";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CheckCircle2, Info, TriangleAlert, X, XCircle } from "../icons";
import { Spinner } from "../spinner";

/** Single app-wide toast manager. Import it from anywhere to enqueue notifications. */
export const toast = BaseToast.createToastManager();

export type ToastTone = "success" | "error" | "warning" | "info" | "loading";

/**
 * Optional action button rendered inside the toast. When set on `data.action`, the toast renders
 * a filled primary button beneath its description; clicking it fires `onAction` and closes the
 * toast automatically.
 */
export interface ToastAction {
    label: string;
    onAction: () => void;
}

export interface ToasterProps {
    /** Optional override label for the close button. Defaults to the localized `PanelKit.close`. */
    closeLabel?: string;
}

function toneIcon(tone: ToastTone): ReactNode {
    const base = "size-[1.125rem] shrink-0";
    switch (tone) {
        case "success":
            return <CheckCircle2 className={cn(base, "text-success")} aria-hidden="true" />;
        case "error":
            return <XCircle className={cn(base, "text-danger")} aria-hidden="true" />;
        case "warning":
            return <TriangleAlert className={cn(base, "text-warning")} aria-hidden="true" />;
        case "loading":
            return <Spinner className={cn(base, "text-muted-foreground")} />;
        default:
            return <Info className={cn(base, "text-info")} aria-hidden="true" />;
    }
}

/**
 * Renders the active toast queue using {@link BaseToast.Root} children. Mount once near the root
 * of the app inside a {@link BaseToast.Provider}. Each toast picks up its tone from the optional
 * `data.tone` value supplied via {@link toast.add}.
 *
 * Stacking model mirrors the iOS / Sonner pattern: only the front toast is fully interactive;
 * earlier toasts peek behind it, shrunk by `--scale`. Hovering or focusing the viewport flips
 * every toast to `data-expanded`, which moves each one to its full slot via `--offset-y` and
 * reveals their close buttons. Pointer-leave collapses the stack again.
 *
 * Swipe-to-dismiss is wired for down / left / right (matches the bottom-end anchor). The
 * `data-[swipe-direction=…]` rules pick the right exit transform so the toast leaves toward the
 * swiped edge instead of jumping straight down.
 */
function ToastList({ closeLabel }: ToasterProps) {
    const translate = useTranslations("PanelKit");
    const resolvedCloseLabel = closeLabel ?? translate("close");
    const { toasts } = BaseToast.useToastManager();
    return (
        <>
            {toasts.map((t) => {
                const tone = (t.data as { tone?: ToastTone } | undefined)?.tone ?? "info";
                const action = (t.data as { action?: ToastAction } | undefined)?.action;
                return (
                    <BaseToast.Root
                        key={t.id}
                        toast={t}
                        swipeDirection={["down", "left", "right"]}
                        className={cn(
                            "absolute end-0 bottom-0 box-border w-full cursor-default select-none",
                            "rounded-xl border border-border bg-popover bg-clip-padding p-4 text-popover-foreground shadow-modal outline-none",
                            "z-[calc(1090-var(--toast-index))]",
                            "[--gap:0.625rem] [--peek:0.625rem]",
                            "[--scale:calc(max(0,1-(var(--toast-index)*0.1)))]",
                            "[--shrink:calc(1-var(--scale))]",
                            "[--height:var(--toast-frontmost-height,var(--toast-height))]",
                            "[--offset-y:calc(var(--toast-offset-y)*-1+(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-movement-y))]",
                            "[transition:transform_0.5s_cubic-bezier(0.22,1,0.36,1),opacity_0.5s,height_0.15s] motion-reduce:transition-none",
                            "h-(--height)",
                            "transform-[translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))]",
                            "data-expanded:transform-[translateX(var(--toast-swipe-movement-x))_translateY(var(--offset-y))]",
                            "data-expanded:h-(--toast-height)",
                            "data-limited:opacity-0",
                            "data-starting-style:transform-[translateY(150%)]",
                            "data-ending-style:opacity-0",
                            "[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:transform-[translateY(150%)]",
                            "data-ending-style:data-[swipe-direction=down]:transform-[translateY(calc(var(--toast-swipe-movement-y)+150%))]",
                            "data-expanded:data-ending-style:data-[swipe-direction=down]:transform-[translateY(calc(var(--toast-swipe-movement-y)+150%))]",
                            "data-ending-style:data-[swipe-direction=left]:transform-[translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
                            "data-expanded:data-ending-style:data-[swipe-direction=left]:transform-[translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
                            "data-ending-style:data-[swipe-direction=right]:transform-[translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
                            "data-expanded:data-ending-style:data-[swipe-direction=right]:transform-[translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
                            "after:absolute after:inset-x-0 after:top-full after:h-[calc(var(--gap)+1px)] after:content-['']",
                        )}
                    >
                        <BaseToast.Content
                            className={cn(
                                "grid grid-cols-[auto_1fr_auto] items-start gap-x-3 transition-opacity duration-[250ms]",
                                "data-behind:pointer-events-none data-behind:opacity-0",
                                "data-expanded:pointer-events-auto data-expanded:opacity-100",
                            )}
                        >
                            <span className="col-start-1 row-start-1 flex shrink-0 self-start pt-px">{toneIcon(tone)}</span>
                            <div className="col-start-2 row-start-1 flex min-w-0 flex-col">
                                {t.title !== undefined && (
                                    <BaseToast.Title className="font-semibold text-foreground text-sm leading-5" />
                                )}
                                {t.description !== undefined && (
                                    <BaseToast.Description
                                        className={cn("text-muted-foreground text-sm leading-5", t.title !== undefined && "mt-1")}
                                    />
                                )}
                                {action !== undefined && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            action.onAction();
                                            toast.close(t.id);
                                        }}
                                        className={cn(
                                            "mt-3 inline-flex max-w-max items-center justify-center rounded-md px-2.5 py-1",
                                            "bg-primary font-medium text-primary-foreground text-xs hover:bg-primary/90",
                                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                                        )}
                                    >
                                        {action.label}
                                    </button>
                                )}
                            </div>
                            <BaseToast.Close
                                className={cn(
                                    "col-start-3 row-start-1 flex size-6 shrink-0 items-center justify-center self-start justify-self-end",
                                    "rounded border-none bg-transparent text-muted-foreground transition-colors",
                                    "hover:bg-muted hover:text-foreground",
                                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1",
                                )}
                                aria-label={resolvedCloseLabel}
                            >
                                <X className="size-4" aria-hidden="true" />
                            </BaseToast.Close>
                        </BaseToast.Content>
                    </BaseToast.Root>
                );
            })}
        </>
    );
}

/**
 * Mounts the toast provider, portal, viewport, and rendered queue. Wrap the authenticated app
 * shell in this once — child components fire toasts via the shared {@link toast} manager.
 *
 * Viewport sits on the toast layer (`z-(--z-toast)`), the top of the z scale, so toasts emitted
 * from within a sheet or dialog still surface above its backdrop instead of disappearing behind it.
 */
export function Toaster({ closeLabel }: ToasterProps = {}) {
    return (
        <BaseToast.Provider toastManager={toast} limit={3} timeout={5000}>
            <BaseToast.Portal>
                <BaseToast.Viewport className="fixed end-4 bottom-4 z-(--z-toast) mx-auto flex w-72 outline-0 sm:end-6 sm:bottom-6 sm:w-80">
                    <ToastList closeLabel={closeLabel} />
                </BaseToast.Viewport>
            </BaseToast.Portal>
        </BaseToast.Provider>
    );
}

/**
 * Convenience wrapper that fires a `loading` toast, then auto-replaces it with `success` or
 * `error` on settle. Inputs accept either strings (used as the description) or functions of
 * the resolved value / error.
 *
 * ```ts
 * toastPromise(saveProduct(payload), {
 *   loading: t("products.saving"),
 *   success: (product) => t("products.savedSuccessfully", { name: product.name }),
 *   error: (err) => t("products.saveFailed", { reason: err.message }),
 * });
 * ```
 */
export function toastPromise<T>(
    promise: Promise<T>,
    messages: {
        loading: ReactNode;
        success: ReactNode | ((value: T) => ReactNode);
        error: ReactNode | ((error: unknown) => ReactNode);
    },
): Promise<T> {
    const loadingId = toast.add({
        description: messages.loading,
        timeout: 0,
        data: { tone: "loading" satisfies ToastTone },
    });
    return promise.then(
        (value) => {
            toast.close(loadingId);
            toast.add({
                description: typeof messages.success === "function" ? messages.success(value) : messages.success,
                data: { tone: "success" satisfies ToastTone },
            });
            return value;
        },
        (error: unknown) => {
            toast.close(loadingId);
            toast.add({
                description: typeof messages.error === "function" ? messages.error(error) : messages.error,
                data: { tone: "error" satisfies ToastTone },
            });
            throw error;
        },
    );
}
