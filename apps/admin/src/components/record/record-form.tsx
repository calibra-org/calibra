"use client";

import { useTranslations } from "next-intl";
import {
    createContext,
    type FormEvent,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useId,
    useRef,
    useState,
} from "react";
import { type FieldErrors, type FieldValues, type Path, useFormState, type UseFormReturn } from "react-hook-form";

import { Button } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";

import { type LeaveGuardController, useLeaveGuardController } from "./leave-guard";

/**
 * What a record form tells its page header (`docs/detail-pages.md` §1.4): which `<form>` the header
 * primary submits, whether it has changes, whether they can be saved, and how to throw them away.
 */
export interface RecordFormState {
    /** The `id` of the `<form>` the header's Save submits (`<button form={formId}>`). */
    formId: string;
    /** The form has unsaved changes. */
    dirty: boolean;
    /** How many fields changed («۳ تغییر ذخیره‌نشده»). */
    dirtyCount: number;
    /** The changes can be committed now (valid enough, nothing in flight, nothing blocking). */
    canSave: boolean;
    isSaving: boolean;
    /** Why the form cannot be saved right now, pristine included; the save button's `disabledReason`. */
    disabledReason?: string;
    /** Reset to the saved values, no confirmation. */
    discard: () => void;
}

const RecordFormContext = createContext<RecordFormState | null>(null);
const RegisterContext = createContext<((state: RecordFormState | null) => void) | null>(null);

/** True for ⌘S / Ctrl+S (no Shift / Alt). */
export function isSaveShortcut(event: KeyboardEvent): boolean {
    return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (event.key ?? "").toLowerCase() === "s";
}

/**
 * Holds the record form's state for the header. Pass `value` when the page made it with
 * {@link useRecordForm} (the usual record page); leave it out when the form lives further down and
 * registers itself with {@link useRegisterRecordForm} (the settings pages).
 *
 * The scope also owns ⌘S / Ctrl+S: on a record page it never opens the browser's save dialog, and it
 * submits the form only when there is something to save.
 */
export function RecordFormScope({ value, children }: { value?: RecordFormState; children: ReactNode }) {
    const [registered, setRegistered] = useState<RecordFormState | null>(null);
    const state = value ?? registered;
    const stateRef = useRef(state);
    useEffect(() => {
        stateRef.current = state;
    });

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!isSaveShortcut(event)) return;
            const current = stateRef.current;
            if (current === null) return;
            event.preventDefault();
            if (!current.canSave || current.isSaving) return;
            const form = document.getElementById(current.formId);
            if (form instanceof HTMLFormElement) form.requestSubmit();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    return (
        <RegisterContext.Provider value={value === undefined ? setRegistered : null}>
            <RecordFormContext.Provider value={state}>{children}</RecordFormContext.Provider>
        </RegisterContext.Provider>
    );
}

/** The nearest record form's state, or `null` outside a {@link RecordFormScope}. */
export function useRecordFormState(): RecordFormState | null {
    return useContext(RecordFormContext);
}

/**
 * Report a form's save state to the header from below the scope. A no-op outside a scope. Without a
 * `disabledReason` a pristine form says nothing changed yet and a dirty one asks to fix the marked errors.
 */
export function useRegisterRecordForm({
    formId,
    dirty,
    dirtyCount,
    canSave,
    isSaving,
    disabledReason,
    discard,
}: RecordFormState) {
    const register = useContext(RegisterContext);
    const reasons = useTranslations("Common.reasons");
    const reason = canSave || isSaving ? undefined : (disabledReason ?? reasons(dirty ? "fixErrors" : "nothingChanged"));
    useEffect(() => {
        register?.({ formId, dirty, dirtyCount, canSave, isSaving, disabledReason: reason, discard });
    }, [register, formId, dirty, dirtyCount, canSave, isSaving, reason, discard]);
    useEffect(() => () => register?.(null), [register]);
}

/**
 * How many fields changed, from react-hook-form's `dirtyFields`. A leaf `true` counts one; an array
 * counts once however many of its items changed (a list of emails is one field); a nested object
 * counts its leaves.
 */
export function countDirtyFields(dirty: unknown): number {
    if (dirty === true) return 1;
    if (Array.isArray(dirty)) return dirty.some((item) => countDirtyFields(item) > 0) ? 1 : 0;
    if (dirty !== null && typeof dirty === "object") {
        let n = 0;
        for (const value of Object.values(dirty)) n += countDirtyFields(value);
        return n;
    }
    return 0;
}

/** Every dotted path in a react-hook-form `errors` tree that carries a message, in tree order. */
export function errorPaths(errors: FieldErrors | Record<string, unknown>, prefix = ""): string[] {
    const out: string[] = [];
    for (const [key, value] of Object.entries(errors)) {
        if (value === null || typeof value !== "object") continue;
        const path = prefix === "" ? key : `${prefix}.${key}`;
        if ("message" in value || "type" in value) {
            out.push(path);
            continue;
        }
        out.push(...errorPaths(value as Record<string, unknown>, path));
    }
    return out;
}

/** The event a field's element dispatches so the `Disclosure` around it opens. */
export const REVEAL_EVENT = "record:reveal";

const FOCUSABLE = "input:not([type=hidden]), textarea, select, button, [tabindex]:not([tabindex='-1']), [contenteditable=true]";

/** The element that edits `path` inside `root`: `[name]`, then `#id`, then a `[data-field]` wrapper's first control. */
export function findFieldElement(root: ParentNode, path: string): HTMLElement | null {
    const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(path) : path.replace(/"/g, '\\"');
    const byName = root.querySelector<HTMLElement>(`[name="${escaped}"]`);
    if (byName !== null) return byName;
    const byId = root.querySelector<HTMLElement>(`#${escaped}`);
    if (byId !== null) return byId;
    const wrapper = root.querySelector<HTMLElement>(`[data-field="${escaped}"]`);
    if (wrapper === null) return null;
    return wrapper.querySelector<HTMLElement>(FOCUSABLE) ?? wrapper;
}

/** How many frames `revealField` waits for a `Disclosure` to unhide the field before it gives up. */
const REVEAL_ATTEMPTS = 10;

/**
 * Open whatever hides `element` (a `Disclosure`), then, once it is no longer inside a `[hidden]`
 * panel, scroll it to the middle of the view and focus it.
 */
export function revealField(element: HTMLElement) {
    element.dispatchEvent(new CustomEvent(REVEAL_EVENT, { bubbles: true }));
    const attempt = (left: number) => {
        if (element.closest("[hidden]") !== null && left > 0) {
            window.setTimeout(() => attempt(left - 1), 16);
            return;
        }
        element.scrollIntoView?.({ block: "center" });
        element.focus({ preventScroll: true });
    };
    window.setTimeout(() => attempt(REVEAL_ATTEMPTS), 0);
}

/** Order `paths` by `fieldOrder` first; anything it does not name keeps its own order after it. */
export function orderPaths(paths: string[], fieldOrder: readonly string[] | undefined): string[] {
    if (fieldOrder === undefined || fieldOrder.length === 0) return paths;
    const rank = (path: string) => {
        const index = fieldOrder.findIndex((name) => path === name || path.startsWith(`${name}.`));
        return index === -1 ? fieldOrder.length : index;
    };
    return [...paths].sort((a, b) => rank(a) - rank(b));
}

/** What `onSubmit` gets beside the values. */
export interface RecordSubmitHelpers {
    /** Drop the leave guard (and its history entry), then navigate: `router.replace` after a create. */
    leave: (navigate: () => void) => Promise<void>;
    /** Put a 422's field messages on their fields and focus the first one. */
    applyServerErrors: (fieldErrors: Record<string, string>) => void;
}

export interface UseRecordFormOptions<TValues extends FieldValues> {
    form: UseFormReturn<TValues>;
    /**
     * Commit the valid values, then `form.reset(values)` so the page is clean again. Leave the form
     * dirty on failure (catch, toast, `applyServerErrors`). Navigate away only through `leave`.
     */
    onSubmit: (values: TValues, helpers: RecordSubmitHelpers) => Promise<unknown> | unknown;
    /** Runs after the built-in invalid handling (reveal + focus the first field, toast the count). */
    onInvalid?: (errors: FieldErrors<TValues>) => void;
    /** Field names in reading order, so the first invalid field focused is the first one on screen. */
    fieldOrder?: readonly string[];
    /**
     * Why a dirty form cannot be saved right now (a slug check in flight, a taken code), or why the
     * record cannot be saved at all while `canSave` is `false`. A pristine form needs none: it says that
     * nothing changed yet.
     */
    disabledReason?: string;
    /** What a new record needs first («ابتدا کد را وارد کنید»), in place of "nothing changed yet" while it is pristine. */
    pristineReason?: string;
    /** Extra gate beside validity, e.g. a trashed record. Defaults to `true`. */
    canSave?: boolean;
    /** Save even while pristine (a `/new` page whose defaults are already a valid record). */
    savePristine?: boolean;
    /** Also arm the leave guard while true: unsaved work outside the form (the post editor's autosave queue). */
    holdLeave?: boolean;
    /**
     * Saves the {@link holdLeave} work when the operator heads off; `true` once it is safe. While the
     * form itself is clean, a leave that settles goes ahead without the «تغییرات ذخیره نشده‌اند» question.
     */
    settleLeave?: () => Promise<boolean>;
}

/** {@link RecordFormState} plus what the page needs to wire its `<form>` and leave on its own terms. */
export interface RecordFormController extends RecordFormState {
    /** Spread on the page's `<form>`. */
    formProps: { id: string; onSubmit: (event?: FormEvent) => Promise<void>; noValidate: true };
    /** The leave guard `RecordPage` renders (armed while dirty). */
    guard: LeaveGuardController;
    /** Put a server 422's field messages on their fields, then reveal and focus the first one. */
    applyServerErrors: (fieldErrors: Record<string, string>) => void;
}

/**
 * The one save model of a record page (`docs/detail-pages.md` §1.4) on a react-hook-form form:
 *
 * ```tsx
 * const form = useForm<CouponForm>({ defaultValues });
 * const record = useRecordForm({ form, onSubmit: save, fieldOrder: COUPON_FIELD_ORDER });
 * return (
 *     <RecordPage form={record} header={{ …, primaryAction: <RecordSaveButton /> }} main={…}>
 * ```
 *
 * `RecordPage` renders the `<form>` around the whole page (header, lead, main, aside), so fields can
 * sit in any column. The header shows «N تغییر ذخیره‌نشده» and
 * a ghost «انصراف» while dirty; ⌘S saves; an invalid submit opens the `Disclosure` holding the first
 * bad field, focuses it and toasts «N مورد نیاز به اصلاح دارد».
 */
export function useRecordForm<TValues extends FieldValues>({
    form,
    onSubmit,
    onInvalid,
    fieldOrder,
    disabledReason,
    pristineReason,
    canSave: canSaveOption = true,
    savePristine = false,
    holdLeave = false,
    settleLeave,
}: UseRecordFormOptions<TValues>): RecordFormController {
    const t = useTranslations("RecordPage");
    const reasons = useTranslations("Common.reasons");
    const formId = `record-form-${useId().replace(/:/g, "")}`;
    const { dirtyFields, isDirty, isSubmitting } = useFormState({ control: form.control });
    const dirtyCount = countDirtyFields(dirtyFields);
    /** RHF can report `isDirty` with no dirty leaf (a field set back to its default); trust the leaves. */
    const dirty = isDirty && dirtyCount > 0;

    const onSubmitRef = useRef(onSubmit);
    const onInvalidRef = useRef(onInvalid);
    useEffect(() => {
        onSubmitRef.current = onSubmit;
        onInvalidRef.current = onInvalid;
    });

    const revealFirst = useCallback(
        (paths: string[]) => {
            const root = document.getElementById(formId) ?? document;
            for (const path of orderPaths(paths, fieldOrder)) {
                const element = findFieldElement(root, path) ?? findFieldElement(document, path);
                if (element !== null) {
                    revealField(element);
                    return;
                }
            }
        },
        [formId, fieldOrder],
    );

    const handleInvalid = useCallback(
        (errors: FieldErrors<TValues>) => {
            const paths = errorPaths(errors);
            revealFirst(paths);
            toast.add({ title: t("invalid", { count: Math.max(1, paths.length) }), timeout: 4000, data: { tone: "warning" } });
            onInvalidRef.current?.(errors);
        },
        [revealFirst, t],
    );

    const applyServerErrors = useCallback(
        (fieldErrors: Record<string, string>) => {
            const paths = Object.keys(fieldErrors);
            for (const path of paths) {
                form.setError(path as Path<TValues>, { type: "server", message: fieldErrors[path] });
            }
            revealFirst(paths);
        },
        [form, revealFirst],
    );

    const discard = useCallback(() => form.reset(), [form]);
    const guard = useLeaveGuardController(dirty || holdLeave, { settle: dirty ? undefined : settleLeave, unsaved: dirty });
    const leave = guard.leave;

    const submit = useCallback(
        (event?: FormEvent) =>
            form.handleSubmit(async (values) => {
                await onSubmitRef.current(values, { leave, applyServerErrors });
            }, handleInvalid)(event),
        [form, handleInvalid, leave, applyServerErrors],
    );
    const blocked = disabledReason !== undefined || !canSaveOption;
    const canSave = (dirty || savePristine) && !isSubmitting && !blocked;
    const saveReason = (() => {
        if (canSave || isSubmitting) return undefined;
        if (!canSaveOption) return disabledReason ?? reasons("trashed");
        return dirty || savePristine ? disabledReason : (pristineReason ?? reasons("nothingChanged"));
    })();

    return {
        formId,
        dirty,
        dirtyCount,
        canSave,
        isSaving: isSubmitting,
        disabledReason: saveReason,
        discard,
        formProps: {
            id: formId,
            onSubmit: async (event?: FormEvent) => {
                /** A dialog's own form, portaled out of the page, still bubbles its React submit through here. */
                if (event !== undefined && event.target !== event.currentTarget) return;
                if (!canSave) {
                    event?.preventDefault();
                    return;
                }
                await submit(event);
            },
            noValidate: true,
        },
        guard,
        applyServerErrors,
    };
}

export interface RecordSaveButtonProps {
    /** The verb; «ذخیره» by default, the create verb on `/new` («ساخت کد تخفیف»). */
    label?: ReactNode;
    /** Overrides the scope's reason while the form cannot be saved. */
    disabledReason?: string;
    "data-testid"?: string;
}

/**
 * The page's one primary: submits the scope's form. Pristine, it renders disabled with the outline
 * look (design-system §5.1 (9)) and turns violet once there is something to commit. Whenever it cannot
 * save (nothing changed, a taken slug, a trashed record) it says why.
 */
export function RecordSaveButton({ label, disabledReason, "data-testid": testId }: RecordSaveButtonProps) {
    const t = useTranslations("RecordPage");
    const reasons = useTranslations("Common.reasons");
    const state = useRecordFormState();
    return (
        <Button
            variant="primary"
            size="sm"
            type="submit"
            form={state?.formId}
            disabledReason={state?.canSave === true ? undefined : (disabledReason ?? state?.disabledReason ?? reasons("loading"))}
            isLoading={state?.isSaving === true}
            data-testid={testId}
        >
            {label ?? t("save")}
        </Button>
    );
}

/** A ghost «انصراف» beside the header Save while the form has changes; resets without asking. */
export function RecordDiscardButton({ label }: { label?: ReactNode }) {
    const t = useTranslations("RecordPage");
    const state = useRecordFormState();
    if (state === null || !state.dirty) return null;
    return (
        <Button variant="ghost" size="sm" type="button" onClick={state.discard} disabled={state.isSaving}>
            {label ?? t("discard")}
        </Button>
    );
}

/** «۳ تغییر ذخیره‌نشده» while dirty; announced politely to screen readers. */
export function UnsavedNote() {
    const t = useTranslations("RecordPage");
    const state = useRecordFormState();
    const dirty = state?.dirty === true;
    return (
        <span aria-live="polite" className="text-meta text-muted-foreground tabular-nums empty:hidden">
            {dirty ? t("unsaved", { count: Math.max(1, state?.dirtyCount ?? 1) }) : null}
        </span>
    );
}
