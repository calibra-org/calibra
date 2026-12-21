"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type LeaveGuardController, useLeaveGuardController } from "#/components/record/leave-guard";
import { toast } from "#/components/ui/toast";
import { apiGet, proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type SalesInvoice,
    type SalesInvoiceSettings,
    type SalesInvoiceWriteRequest,
    salesInvoiceErrorCode,
    useCreateSalesInvoice,
    useUpdateSalesInvoice,
} from "#/lib/queries/sales-invoices";
import { useShopSlug } from "#/lib/shop/shop-context";
import { fetchCustomer } from "#/views/orders/shared/customer-search";

import { type CrashBufferEntry, type CrashBufferStore, crashBufferKey, useCrashBuffer } from "./crash-buffer";
import {
    adoptCustomer,
    changedParts,
    documentRevision,
    emptyInvoiceForm,
    formFromInvoice,
    formTotals,
    type InvoiceFormState,
    isDirty,
    isNewerInvoice,
    reapplyParts,
    rebaseForm,
    saveBlocker,
    sendBlocker,
    warningsByLine,
    writeBody,
} from "./sales-invoice-form";

export interface InvoiceEditorOptions {
    /** The stored document, or `null` for a new one. */
    invoice: SalesInvoice | null;
    settings: SalesInvoiceSettings;
    /** `?customer=` on the new page. */
    presetCustomerId?: number | null;
    store?: CrashBufferStore;
}

/** The document the member's edits started from, and the form as it was then. */
interface Base {
    invoice: SalesInvoice | null;
    form: InvoiceFormState;
}

/** Held together, so a newer document and the edits kept over it always change in one step. */
interface EditorState {
    base: Base;
    form: InvoiceFormState;
}

const discarded = (state: EditorState): EditorState => ({ ...state, form: state.base.form });

/** What a save names as its starting point. A draft's version never moves, so its last write stands in for it. */
function expectedRevision(invoice: SalesInvoice): Pick<SalesInvoiceWriteRequest, "expected_version" | "expected_updated_at"> {
    return {
        expected_version: invoice.version,
        ...(invoice.status === "draft" && invoice.updated_at !== null ? { expected_updated_at: invoice.updated_at } : {}),
    };
}

/**
 * The editor's state and saving (`docs/invoices.md` §6.3). Nothing is written to the server until a
 * save; the crash buffer holds unsaved work locally. A document that changes under a clean form is
 * adopted silently; under unsaved edits it surfaces as a conflict on save, which loads the colleague's
 * version and offers the member's own changes back. What a sent document gains without a new version
 * (the address its customer typed) joins the form at once. A paid or cancelled document takes no edits.
 */
export function useInvoiceEditor({ invoice, settings, presetCustomerId = null, store }: InvoiceEditorOptions) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();

    const [state, setState] = useState<EditorState>(() => {
        const initial = invoice === null ? emptyInvoiceForm(settings) : formFromInvoice(invoice);
        return { base: { invoice, form: initial }, form: initial };
    });
    const { base, form } = state;
    const setForm = useCallback(
        (action: SetStateAction<InvoiceFormState>) =>
            setState((current) => ({ ...current, form: typeof action === "function" ? action(current.form) : action })),
        [],
    );
    const patch = useCallback((next: Partial<InvoiceFormState>) => setForm((current) => ({ ...current, ...next })), [setForm]);
    const [clientRef, setClientRef] = useState(() => crypto.randomUUID());
    const [saving, setSaving] = useState(false);
    /** An earlier create may have been stored without its answer arriving, with older content. */
    const createTried = useRef(false);

    const closed = invoice?.state === "paid" || invoice?.state === "cancelled";
    const edited = useMemo(() => isDirty(form, base.form), [form, base.form]);
    const dirty = edited && !closed;

    /** Paid by the customer or cancelled by a colleague: nothing typed can be saved any more. */
    const [droppedOnClose, setDroppedOnClose] = useState(false);
    if (invoice !== null && closed && edited) {
        const next = formFromInvoice(invoice);
        setState({ base: { invoice, form: next }, form: next });
        setDroppedOnClose(true);
    } else if (invoice !== null && base.invoice !== null && !saving && isNewerInvoice(invoice, base.invoice)) {
        const next = formFromInvoice(invoice);
        const sameContent =
            invoice.version === base.invoice.version && invoice.status === "open" && base.invoice.status === "open";
        if (!edited) setState({ base: { invoice, form: next }, form: next });
        else if (sameContent) setState({ base: { invoice, form: next }, form: rebaseForm(next, form, base.form) });
    }

    /** The preset customer joins the base, so it and a recovered form settle the same way in either order. */
    useEffect(() => {
        if (presetCustomerId === null) return;
        let gone = false;
        void fetchCustomer(presetCustomerId, locale)
            .then((customer) => {
                if (gone) return;
                setState((current) => {
                    if (current.base.invoice !== null) return current;
                    const next = adoptCustomer(current.base.form, customer);
                    return { base: { invoice: null, form: next }, form: rebaseForm(next, current.form, current.base.form) };
                });
            })
            .catch(() => undefined);
        return () => {
            gone = true;
        };
    }, [presetCustomerId, locale]);

    /** Back to the stored document, or to an empty form that shares nothing with the one dropped. */
    const isNew = base.invoice === null;
    const discard = useCallback(() => {
        if (isNew) {
            createTried.current = false;
            setClientRef(crypto.randomUUID());
        }
        setState(discarded);
    }, [isNew]);

    const parts = useMemo(() => changedParts(form, base.form), [form, base.form]);
    const { clear: clearBuffer } = useCrashBuffer({
        storageKey: crashBufferKey(shop, base.invoice?.id ?? null, presetCustomerId),
        clientRef,
        revision: documentRevision(base.invoice),
        parts,
        form,
        dirty,
        enabled: !closed,
        store,
        onRecover: (entry: CrashBufferEntry) => {
            setState((current) => ({ ...current, form: reapplyParts(current.base.form, entry.form, entry.parts) }));
            if (isNew) {
                setClientRef(entry.clientRef);
                createTried.current = true;
            }
            toast.add({
                title: t("editor.recovered"),
                timeout: 10_000,
                data: {
                    tone: "success",
                    action: { label: t(isNew ? "editor.startEmpty" : "actions.discard"), onAction: discard },
                },
            });
        },
    });

    /** A closed document has nothing to recover on the next visit either. */
    useEffect(() => {
        if (closed) void clearBuffer();
    }, [closed, clearBuffer]);
    useEffect(() => {
        if (droppedOnClose) toast.add({ title: t("editor.closedUnsaved"), timeout: 8000, data: { tone: "warning" } });
    }, [droppedOnClose, t]);

    const leaveGuard = useLeaveGuardController(dirty && !saving);
    const guard = useMemo<LeaveGuardController>(
        () => ({
            ...leaveGuard,
            answer: (leave) => {
                /** «رها کردن تغییرات»: dropped work is not offered back; a crash or a reload never gets here. */
                if (leave) void clearBuffer();
                leaveGuard.answer(leave);
            },
        }),
        [leaveGuard, clearBuffer],
    );

    const paying = invoice?.state === "paying";
    /** Rows keep their ids within a revision, so the live answer's warnings match the form's rows. */
    const warningSource =
        invoice !== null && documentRevision(invoice) === documentRevision(base.invoice) ? invoice : base.invoice;
    const warnings = useMemo(() => warningsByLine(warningSource), [warningSource]);
    const totals = useMemo(() => formTotals(form), [form]);

    const { mutateAsync: create } = useCreateSalesInvoice();
    const { mutateAsync: update } = useUpdateSalesInvoice();

    /** The stored document on screen; anything changed since `submitted` was sent stays over it, unsaved. */
    const adopt = useCallback((saved: SalesInvoice, submitted: InvoiceFormState) => {
        const next = formFromInvoice(saved);
        setState((current) => ({
            base: { invoice: saved, form: next },
            form: rebaseForm(next, current.form, submitted),
        }));
    }, []);

    /** «این فاکتور را همکارتان تغییر داد»: their version on screen, this member's own edits one click away. */
    const resolveConflict = async (id: number) => {
        const mine = form;
        const latest = (await apiGet<{ data: SalesInvoice }>(`sales-invoices/${id}`, { locale, shop })).data;
        adopt(latest, mine);
        toast.add({
            title: t("editor.conflict"),
            description:
                parts.length === 0
                    ? undefined
                    : t("editor.conflictParts", { parts: parts.map((part) => t(`parts.${part}`)).join("، ") }),
            timeout: 0,
            data: {
                tone: "warning",
                ...(parts.length === 0
                    ? {}
                    : {
                          action: {
                              label: t("editor.reapply"),
                              onAction: () => setForm((current) => reapplyParts(current, mine, parts)),
                          },
                      }),
            },
        });
    };

    /** Saves the form; answers the stored document, or `null` when it was refused (the reason is in a toast). */
    const save = async (): Promise<SalesInvoice | null> => {
        const current = base.invoice;
        if (current !== null && !dirty) return current;
        setSaving(true);
        try {
            let saved: SalesInvoice;
            if (current === null) {
                const retry = createTried.current;
                createTried.current = true;
                saved = (await create({ ...writeBody(form), client_ref: clientRef })).data;
                if (retry) {
                    const body = writeBody({
                        ...form,
                        lines: form.lines.map((line) => ({ ...line, id: null })),
                        hasStoredAddress: saved.address !== null,
                        addressEdited: true,
                    });
                    saved = (await update({ id: saved.id, body: { ...body, ...expectedRevision(saved) } })).data;
                }
            } else {
                saved = (await update({ id: current.id, body: { ...writeBody(form), ...expectedRevision(current) } })).data;
            }
            await clearBuffer();
            adopt(saved, form);
            return saved;
        } catch (error) {
            if (current !== null && salesInvoiceErrorCode(error) === "E_SALES_INVOICE_VERSION_CONFLICT") {
                try {
                    await resolveConflict(current.id);
                    return null;
                } catch {
                    /** The newer version could not be read: say what the save said. */
                }
            }
            toast.add({
                title: t("editor.saveFailed"),
                description: proxyErrorMessage(error) ?? undefined,
                timeout: 6000,
                data: { tone: "error" },
            });
            return null;
        } finally {
            setSaving(false);
        }
    };

    return {
        form,
        setForm,
        patch,
        dirty,
        saving,
        paying,
        guard,
        warnings,
        totals,
        saveBlocker: saveBlocker(form, { paying }),
        sendBlocker: sendBlocker(form, { paying, warnings }),
        save,
        /** Drops unsaved edits. */
        discard,
    };
}

export type InvoiceEditor = ReturnType<typeof useInvoiceEditor>;
