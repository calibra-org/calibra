"use client";

import { useEffect, useRef, useState } from "react";

import { X } from "#/icons";

import { LeadForm, type LeadStrings } from "./lead-form";
import { type LeadRef, readLeadRef } from "./lead-state";

interface LeadDialogProps {
    strings: LeadStrings;
    title: string;
    intro: string;
    closeLabel: string;
}

/** A plain left click with no modifier: anything else (new tab, download) keeps the link's own behaviour. */
function isPlainClick(event: MouseEvent): boolean {
    return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * The «شروع رایگان» dialog (PLAN P5.9, craft §2.12): a native modal `<dialog>`, 440px and centred
 * from 768px, a bottom sheet on a phone, holding the same lead form as the final CTA.
 *
 * Every `StartLink` is a real link to `/#start` (the inline form), so with no JavaScript, or in a
 * browser without `HTMLDialogElement.showModal`, a click simply jumps to the form. Once this island
 * hydrates it catches those clicks (one delegated listener; a link opts in with `data-ref`, which
 * also names the CTA for the lead's `source_ref`) and opens the dialog instead.
 *
 * The platform does the hard parts: `showModal` traps focus and makes the page inert, Esc closes it
 * (`cancel`), and a click on the scrim closes it too. Opening puts focus in the number field; on
 * close, focus goes back to the link that opened it. The form mounts only while the dialog is open, so the closed dialog is one empty
 * element in the page's HTML, and each opening starts a fresh form.
 *
 * Motion lives in CSS (`.mk-lead-dialog` in `globals.css`): the scrim fades and the panel rises 8px
 * from .98 over 260ms on the admin's overlay curve; reduced motion fades only.
 */
export function LeadDialog({ strings, title, intro, closeLabel }: LeadDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const openerRef = useRef<HTMLElement | null>(null);
    const [from, setFrom] = useState<LeadRef | null>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || typeof dialog.showModal !== "function") return;

        const onClick = (event: MouseEvent) => {
            if (event.defaultPrevented || !isPlainClick(event)) return;
            const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-ref]");
            const ref = readLeadRef(link?.dataset.ref);
            if (!link || !ref) return;
            event.preventDefault();
            openerRef.current = link;
            setFrom(ref);
        };
        /** A click on the dialog box itself, not its content, is a click on the scrim. */
        const onScrim = (event: MouseEvent) => {
            if (event.target === dialog) dialog.close();
        };
        document.addEventListener("click", onClick);
        dialog.addEventListener("click", onScrim);
        return () => {
            document.removeEventListener("click", onClick);
            dialog.removeEventListener("click", onScrim);
        };
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!from || !dialog || dialog.open) return;
        dialog.showModal();
        /** `showModal` focuses the first control (the close button); the visitor came to type the number. */
        dialog.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
    }, [from]);

    const close = () => dialogRef.current?.close();

    const onClose = () => {
        setFrom(null);
        openerRef.current?.focus({ preventScroll: true });
        openerRef.current = null;
    };

    return (
        <dialog ref={dialogRef} aria-labelledby="lead-dialog-title" className="mk-lead-dialog" onClose={onClose}>
            {from ? (
                <div className="p-6 max-md:px-5 max-md:pt-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                    <div className="flex items-start justify-between gap-4">
                        <h2 id="lead-dialog-title" className="text-mk-title text-foreground-heading">
                            {title}
                        </h2>
                        <button
                            type="button"
                            onClick={close}
                            aria-label={closeLabel}
                            className="-me-2 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground mk-focus-ring transition-colors duration-(--mk-hover-out) mk-hover:bg-accent mk-hover:text-foreground motion-reduce:transition-none"
                        >
                            <X aria-hidden className="size-4.5" />
                        </button>
                    </div>
                    <p className="mt-2 text-mk-body text-muted-foreground">{intro}</p>
                    <div className="mt-6">
                        <LeadForm strings={strings} from={from} idPrefix="lead-dialog" />
                    </div>
                </div>
            ) : null}
        </dialog>
    );
}
