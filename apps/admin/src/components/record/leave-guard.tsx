"use client";

import { useTabUnsaved } from "@raayti/panel-kit/tab";
import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";

import { ConfirmDialog } from "#/components/ui/alert-dialog";

/** The key the guard writes into its history sentinel entry (`history.state[GUARD_STATE_KEY] = id`). */
export const GUARD_STATE_KEY = "__recordLeaveGuard";

/** How long `leave` waits for the browser to report the sentinel's `popstate` before it moves on. */
const POP_TIMEOUT_MS = 400;

/** What a page (or anything inside it) uses to navigate away on its own terms while the guard is armed. */
export interface LeaveGuardApi {
    /** Ask «تغییرات ذخیره نشده‌اند» when the guard is armed; resolves `true` straight away otherwise. */
    confirm: () => Promise<boolean>;
    /**
     * Disarm the guard, drop its history sentinel and then run `navigate` (a `router.push` after a
     * delete, a `router.replace` after a create). Never call the router directly while the guard is
     * armed: the sentinel would stay behind as a dead Back step.
     */
    leave: (navigate: () => void) => Promise<void>;
}

/** How a page lets the guard try to settle before asking. */
export interface LeaveGuardOptions {
    /**
     * Runs before the question on an in-app link or Back: resolves `true` once the unsaved work is
     * safe (the post editor's draft saved), and the page then leaves without asking. `false` asks.
     */
    settle?: () => Promise<boolean>;
    /**
     * Whether the browser tab shows the unsaved dot; follows `when` by default. The post editor saves
     * its draft by itself, so its guard is armed for a moment at every pause and the dot would flicker.
     */
    unsaved?: boolean;
}

/** The guard's whole state: its API plus the dialog it drives. */
export interface LeaveGuardController extends LeaveGuardApi {
    /** Armed: the form has unsaved changes. */
    when: boolean;
    dialogOpen: boolean;
    /** Settle the open question (`true` = leave and drop the changes). */
    answer: (leave: boolean) => void;
}

const LeaveGuardContext = createContext<LeaveGuardApi | null>(null);

const DISARMED: LeaveGuardApi = {
    confirm: () => Promise.resolve(true),
    leave: async (navigate) => navigate(),
};

/** The nearest record page's guard, or a pass-through when there is none. */
export function useLeaveGuard(): LeaveGuardApi {
    return useContext(LeaveGuardContext) ?? DISARMED;
}

/**
 * Same-origin `<a>` clicks that would move the page somewhere else; everything else passes through.
 * A link marked `data-sheet-link` only stacks a `?sheets=` layer over the page (a taxonomy chip), so
 * the form stays where it is and needs no confirmation.
 */
export function interceptableAnchor(event: MouseEvent): HTMLAnchorElement | null {
    if (event.defaultPrevented || event.button !== 0) return null;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
    const target = event.target;
    if (!(target instanceof Element)) return null;
    const anchor = target.closest("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return null;
    if (anchor.target !== "" && anchor.target !== "_self") return null;
    if (anchor.hasAttribute("download") || anchor.hasAttribute("data-sheet-link")) return null;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin) return null;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
    return anchor;
}

function onSentinel(id: string): boolean {
    const state = window.history.state as Record<string, unknown> | null;
    return state !== null && typeof state === "object" && state[GUARD_STATE_KEY] === id;
}

/**
 * The leave guard's state machine (`docs/detail-pages.md` §1.4 (7)). While `when` is true it asks
 * before each of the three ways out:
 *
 * - **In-app links**: a capture-phase click listener on `document` stops internal `<a href>` clicks
 *   (the back arrow, the sidebar, the top bar, record links) before the router sees them.
 * - **Browser back / forward**: one sentinel entry is pushed onto the history stack; a `popstate` off
 *   it re-pushes the sentinel and asks, and confirming steps back past it (`history.go(-2)`).
 * - **Tab close and reload**: `beforeunload`.
 *
 * When the form is clean again (saved or discarded) the sentinel is popped, so Back never has a dead
 * step. `window.confirm` is never used: the question is `ConfirmLeaveDialog`.
 */
export function useLeaveGuardController(when: boolean, options: LeaveGuardOptions = {}): LeaveGuardController {
    const id = useId();
    useTabUnsaved(options.unsaved ?? when);
    const whenRef = useRef(when);
    const settleRef = useRef(options.settle);
    useEffect(() => {
        whenRef.current = when;
        settleRef.current = options.settle;
    }, [when, options.settle]);
    /** A sentinel of ours sits on the history stack. */
    const pushed = useRef(false);
    /** `leave` is running: every listener stands aside. */
    const bypass = useRef(false);
    /** `popstate`s we caused ourselves (popping the sentinel) and must not treat as the reader's Back. */
    const ownPops = useRef(0);
    const popWaiters = useRef<(() => void)[]>([]);
    const pending = useRef<((leave: boolean) => void) | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);

    const ask = useCallback(() => {
        pending.current?.(false);
        setDialogOpen(true);
        return new Promise<boolean>((resolve) => {
            pending.current = resolve;
        });
    }, []);

    /** Settles first when the page can (its unsaved work saved, the leave goes ahead unasked), else asks. */
    const resolveLeave = useCallback(async (): Promise<boolean> => {
        const settle = settleRef.current;
        if (settle !== undefined && (await settle().catch(() => false))) return true;
        return ask();
    }, [ask]);

    const answer = useCallback((leave: boolean) => {
        const resolve = pending.current;
        pending.current = null;
        setDialogOpen(false);
        resolve?.(leave);
    }, []);

    const popSentinel = useCallback((): Promise<void> => {
        if (!pushed.current) return Promise.resolve();
        pushed.current = false;
        if (!onSentinel(id)) return Promise.resolve();
        ownPops.current += 1;
        return new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, POP_TIMEOUT_MS);
            popWaiters.current.push(() => {
                window.clearTimeout(timer);
                resolve();
            });
            window.history.back();
        });
    }, [id]);

    const leave = useCallback(
        async (navigate: () => void) => {
            bypass.current = true;
            try {
                await popSentinel();
                navigate();
            } finally {
                bypass.current = false;
            }
        },
        [popSentinel],
    );

    const confirm = useCallback(() => (whenRef.current ? resolveLeave() : Promise.resolve(true)), [resolveLeave]);

    /** Arm: push the sentinel. Disarm: pop it again (unless `leave` is already doing so). */
    useEffect(() => {
        if (when && !pushed.current && !bypass.current) {
            const state = (window.history.state as Record<string, unknown> | null) ?? {};
            window.history.pushState({ ...state, [GUARD_STATE_KEY]: id }, "", window.location.href);
            pushed.current = true;
        } else if (!when && pushed.current && !bypass.current) {
            void popSentinel();
        }
    }, [when, id, popSentinel]);

    useEffect(() => {
        const onPopState = () => {
            if (ownPops.current > 0) {
                ownPops.current -= 1;
                const waiters = popWaiters.current;
                popWaiters.current = [];
                for (const resolve of waiters) resolve();
                return;
            }
            if (bypass.current || !whenRef.current || !pushed.current || onSentinel(id)) return;
            /** The reader pressed Back off the sentinel: put it back and ask. */
            const state = (window.history.state as Record<string, unknown> | null) ?? {};
            window.history.pushState({ ...state, [GUARD_STATE_KEY]: id }, "", window.location.href);
            void resolveLeave().then((ok) => {
                if (!ok) return;
                bypass.current = true;
                pushed.current = false;
                window.history.go(-2);
                window.setTimeout(() => {
                    bypass.current = false;
                }, POP_TIMEOUT_MS);
            });
        };
        const onClick = (event: MouseEvent) => {
            if (bypass.current || !whenRef.current) return;
            const anchor = interceptableAnchor(event);
            if (anchor === null) return;
            event.preventDefault();
            event.stopPropagation();
            void resolveLeave().then((ok) => {
                if (ok) void leave(() => anchor.click());
            });
        };
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            if (bypass.current || !whenRef.current) return;
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("popstate", onPopState);
        document.addEventListener("click", onClick, true);
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => {
            window.removeEventListener("popstate", onPopState);
            document.removeEventListener("click", onClick, true);
            window.removeEventListener("beforeunload", onBeforeUnload);
        };
    }, [id, resolveLeave, leave]);

    return useMemo(() => ({ when, confirm, leave, dialogOpen, answer }), [when, confirm, leave, dialogOpen, answer]);
}

/** «تغییرات ذخیره نشده‌اند»: a ghost «ماندن» and a destructive «رها کردن تغییرات». */
export function ConfirmLeaveDialog({ open, onAnswer }: { open: boolean; onAnswer: (leave: boolean) => void }) {
    const t = useTranslations("RecordPage.leave");
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onAnswer(false);
            }}
            title={t("title")}
            description={t("description")}
            confirmLabel={t("discard")}
            cancelLabel={t("stay")}
            tone="danger"
            onConfirm={() => onAnswer(true)}
        />
    );
}

/** Provides a controller made elsewhere (`useRecordForm` owns the record page's) and renders its dialog. */
export function LeaveGuardBoundary({ guard, children }: { guard: LeaveGuardController; children?: ReactNode }) {
    const api = useMemo<LeaveGuardApi>(() => ({ confirm: guard.confirm, leave: guard.leave }), [guard.confirm, guard.leave]);
    return (
        <LeaveGuardContext.Provider value={api}>
            {children}
            <ConfirmLeaveDialog open={guard.dialogOpen} onAnswer={guard.answer} />
        </LeaveGuardContext.Provider>
    );
}

/**
 * A standalone guard for forms that are not a `RecordPage` (`<LeaveGuard when={isDirty} />`).
 * Children can reach it with {@link useLeaveGuard}.
 */
export function LeaveGuard({
    when,
    settle,
    children,
}: {
    when: boolean;
    settle?: LeaveGuardOptions["settle"];
    children?: ReactNode;
}) {
    const guard = useLeaveGuardController(when, { settle });
    return <LeaveGuardBoundary guard={guard}>{children}</LeaveGuardBoundary>;
}
