"use client";

import { cn } from "@raayti/shared";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";

/**
 * A bottom sheet on phones built on the native `<dialog>` (focus trap, Escape, inert background and
 * top-layer stacking come from the browser). Tapping the backdrop closes it. With
 * `desktop="dialog"` it becomes a centered modal from the `sm` breakpoint up (address forms and
 * pickers); the default stays a full-width bottom sheet everywhere.
 */
export function Sheet({
    open,
    onClose,
    title,
    children,
    footer,
    desktop = "sheet",
    flush = false,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: ReactNode;
    footer?: ReactNode;
    desktop?: "sheet" | "dialog";
    /** The body brings its own inline padding (edge-to-edge sections with dividers). */
    flush?: boolean;
}) {
    const t = useTranslations("common");
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [open]);

    return (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- backdrop tap-to-close; the keyboard path is the dialog's native Escape and the close button
        <dialog
            ref={ref}
            onClose={onClose}
            onClick={(event) => {
                if (event.target === ref.current) onClose();
            }}
            aria-label={title}
            className={cn(
                "m-0 mt-auto max-h-[88dvh] w-full max-w-none animate-sheet-in flex-col rounded-t-2xl border-t border-border bg-raised p-0 text-foreground shadow-pop backdrop:animate-fade-in backdrop:bg-overlay open:flex",
                desktop === "dialog" && "sm:m-auto sm:max-h-[85dvh] sm:max-w-xl sm:animate-fade-in sm:rounded-2xl sm:border",
            )}
        >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                <h2 className="text-base font-bold">{title}</h2>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("close")}
                    className="grid size-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                    <X aria-hidden="true" className="size-5" />
                </button>
            </div>
            <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", flush ? "py-1" : "px-4 py-4")}>
                {children}
            </div>
            {footer ? (
                <div className="border-t border-border px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">{footer}</div>
            ) : null}
        </dialog>
    );
}
