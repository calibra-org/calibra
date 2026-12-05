"use client";

import { useEffect, useRef, useState } from "react";

import { X } from "#/icons";

import type { LeadStrings } from "./lead-form";
import { type LeadRef, readLeadRef } from "./lead-state";

type LeadFormComponent = typeof import("./lead-form").LeadForm;

/** The form module, fetched once per page: the layout mounts this island everywhere, the form is not in the shared chunk. */
let leadFormModule: Promise<typeof import("./lead-form")> | null = null;

function loadLeadForm(): Promise<LeadFormComponent> {
    leadFormModule ??= import("./lead-form");
    return leadFormModule.then((module) => module.LeadForm);
}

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
 * close, focus goes back to the link that opened it. Until the first opening the dialog is one
 * empty element in the page's HTML; after it the content stays mounted through the exit fade (so the
 * panel fades out, not an empty box), and each opening remounts a fresh form (`opening.n` is its key).
 *
 * The island stamps the time it hydrated and hands it to the form as `startedAt`: the API's 2 s bot
 * check measures from when the page became usable, not from the click that opened the dialog
 * (`apps/api/AGENTS.md`, caller contract), so a visitor who autofills and submits at once is not
 * dropped as `too_fast`. Once the number is taken, the intro line asking for it hides
 * (`.mk-lead-intro` in `styles/page-end.css`).
 *
 * The form itself is imported on demand (`loadLeadForm`): this island sits in the root layout, so a
 * static import would put the whole form in every page's shared first-load JS. It is prefetched
 * once the browser is idle after hydration, so it is normally ready before the first click; a click
 * that beats it waits for the module before `showModal`. If the module cannot load (offline), the
 * click falls back to the link's own `/#start` jump. On `/` the final CTA already ships the form, so
 * the import resolves without a request.
 *
 * Motion lives in CSS (`.mk-lead-dialog` in `globals.css`): the scrim fades and the panel rises 8px
 * from .98 over 260ms on the admin's overlay curve; reduced motion fades only.
 */
export function LeadDialog({ strings, title, intro, closeLabel }: LeadDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const openerRef = useRef<HTMLElement | null>(null);
    /** When this island hydrated (ms since epoch): the form's `form_started_at`. */
    const hydratedAt = useRef(0);
    /** The latest opening: its CTA, a count of openings (the form's key) and the hydration stamp; `null` until the first. */
    const [opening, setOpening] = useState<{ from: LeadRef; n: number; startedAt: number } | null>(null);
    /** The lazily imported form component; `null` until its module has loaded. */
    const [Form, setForm] = useState<LeadFormComponent | null>(null);

    useEffect(() => {
        hydratedAt.current = Date.now();
        const dialog = dialogRef.current;
        if (!dialog || typeof dialog.showModal !== "function") return;

        const onClick = (event: MouseEvent) => {
            if (event.defaultPrevented || !isPlainClick(event)) return;
            const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-ref]");
            const ref = readLeadRef(link?.dataset.ref);
            if (!link || !ref) return;
            event.preventDefault();
            openerRef.current = link;
            const startedAt = hydratedAt.current;
            setOpening((previous) => ({ from: ref, n: (previous?.n ?? 0) + 1, startedAt }));
        };
        /** A click on the dialog box itself, not its content, is a click on the scrim. */
        const onScrim = (event: MouseEvent) => {
            if (event.target === dialog) dialog.close();
        };
        document.addEventListener("click", onClick);
        dialog.addEventListener("click", onScrim);
        const prefetch = () => {
            loadLeadForm().then(
                (component) => setForm(() => component),
                () => undefined,
            );
        };
        const hasIdle = typeof window.requestIdleCallback === "function";
        const idle = hasIdle ? window.requestIdleCallback(prefetch) : setTimeout(prefetch, 1500);
        return () => {
            if (hasIdle) window.cancelIdleCallback(idle as number);
            else clearTimeout(idle);
            document.removeEventListener("click", onClick);
            dialog.removeEventListener("click", onScrim);
        };
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!opening || !dialog || dialog.open) return;
        if (!Form) {
            loadLeadForm().then(
                (component) => setForm(() => component),
                () => {
                    const href = openerRef.current?.getAttribute("href");
                    if (href) window.location.assign(href);
                },
            );
            return;
        }
        dialog.showModal();
        /** `showModal` focuses the first control (the close button); the visitor came to type the number. */
        dialog.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
    }, [opening, Form]);

    const close = () => dialogRef.current?.close();

    const onClose = () => {
        openerRef.current?.focus({ preventScroll: true });
        openerRef.current = null;
    };

    return (
        <dialog ref={dialogRef} aria-labelledby="lead-dialog-title" className="mk-lead-dialog" onClose={onClose}>
            {opening && Form ? (
                <div className="p-6 max-md:px-5 max-md:pt-5 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                    <div className="flex items-start justify-between gap-4">
                        <h2 id="lead-dialog-title" className="text-mk-title text-foreground-heading">
                            {title}
                        </h2>
                        <button
                            type="button"
                            onClick={close}
                            aria-label={closeLabel}
                            className="-me-3 -mt-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground mk-focus-ring transition-colors duration-(--mk-hover-out) mk-hover:bg-accent mk-hover:text-foreground motion-reduce:transition-none"
                        >
                            <X aria-hidden className="size-4.5" />
                        </button>
                    </div>
                    <p className="mk-lead-intro mt-2 text-mk-body text-muted-foreground">{intro}</p>
                    <div className="mt-6">
                        <Form
                            key={opening.n}
                            strings={strings}
                            from={opening.from}
                            idPrefix="lead-dialog"
                            startedAt={opening.startedAt}
                        />
                    </div>
                </div>
            ) : null}
        </dialog>
    );
}
