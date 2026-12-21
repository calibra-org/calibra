"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useLeaveGuardController } from "#/components/record/leave-guard";
import { toast } from "#/components/ui/toast";
import { apiGet, proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type SalesInvoice,
    type SalesInvoiceSettings,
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
    emptyInvoiceForm,
    formFromInvoice,
    formTotals,
    type InvoiceFormState,
    isDirty,
    reapplyParts,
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

/** The version the member's edits started from, and the form as it was then. */
interface Base {
    invoice: SalesInvoice | null;
    form: InvoiceFormState;
}

/**
 * The editor's state and saving (`docs/invoices.md` §6.3). Nothing is written to the server until a
 * save; the crash buffer holds unsaved work locally. A document that changes under a clean form is
 * adopted silently; under unsaved edits it surfaces as a version conflict on save, which loads the
 * colleague's version and offers the member's own changes back.
 */
export function useInvoiceEditor({ invoice, settings, presetCustomerId = null, store }: InvoiceEditorOptions) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();

    const [base, setBase] = useState<Base>(() => ({
        invoice,
        form: invoice === null ? emptyInvoiceForm(settings) : formFromInvoice(invoice),
    }));
    const [form, setForm] = useState(base.form);
    const [clientRef, setClientRef] = useState(() => crypto.randomUUID());
    const [saving, setSaving] = useState(false);
    const dirty = useMemo(() => isDirty(form, base.form), [form, base.form]);

    /** A newer version under a clean form: show it. Under unsaved edits the save's conflict handles it. */
    if (invoice !== null && !dirty && !saving && base.invoice !== null && invoice.version > base.invoice.version) {
        const next = formFromInvoice(invoice);
        setBase({ invoice, form: next });
        setForm(next);
    }

    const patch = useCallback((next: Partial<InvoiceFormState>) => setForm((current) => ({ ...current, ...next })), []);

    useEffect(() => {
        if (presetCustomerId === null) return;
        let gone = false;
        void fetchCustomer(presetCustomerId, locale)
            .then((customer) => {
                if (gone) return;
                setBase((current) => ({ ...current, form: adoptCustomer(current.form, customer) }));
                setForm((current) => adoptCustomer(current, customer));
            })
            .catch(() => undefined);
        return () => {
            gone = true;
        };
    }, [presetCustomerId, locale]);

    const version = base.invoice?.version ?? null;
    const buffer = useCrashBuffer({
        storageKey: crashBufferKey(shop, base.invoice?.id ?? null),
        clientRef,
        version,
        form,
        dirty,
        enabled: true,
        store,
        onRecover: (entry: CrashBufferEntry) => {
            setForm(entry.form);
            if (version === null) setClientRef(entry.clientRef);
            toast.add({ title: t("editor.recovered"), timeout: 5000, data: { tone: "success" } });
        },
    });
    const guard = useLeaveGuardController(dirty && !saving);

    const paying = invoice?.state === "paying";
    /** Rows keep their ids within a version, so the live answer's warnings match the form's rows. */
    const warningSource = invoice !== null && invoice.version === base.invoice?.version ? invoice : base.invoice;
    const warnings = useMemo(() => warningsByLine(warningSource), [warningSource]);
    const totals = useMemo(() => formTotals(form), [form]);

    const { mutateAsync: create } = useCreateSalesInvoice();
    const { mutateAsync: update } = useUpdateSalesInvoice();
    /** An earlier create failed without an answer: it may have been stored, with older content. */
    const createTried = useRef(false);

    const adopt = useCallback((saved: SalesInvoice) => {
        const next = formFromInvoice(saved);
        setBase({ invoice: saved, form: next });
        setForm(next);
    }, []);

    /** «این فاکتور را همکارتان تغییر داد»: their version on screen, this member's own edits one click away. */
    const resolveConflict = async (id: number) => {
        const mine = form;
        const parts = changedParts(form, base.form);
        const latest = (await apiGet<{ data: SalesInvoice }>(`sales-invoices/${id}`, { locale, shop })).data;
        adopt(latest);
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
                    const body = writeBody({ ...form, lines: form.lines.map((line) => ({ ...line, id: null })) });
                    saved = (await update({ id: saved.id, body: { ...body, expected_version: saved.version } })).data;
                }
            } else {
                saved = (await update({ id: current.id, body: { ...writeBody(form), expected_version: current.version } })).data;
            }
            await buffer.clear();
            adopt(saved);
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
        /** Drops unsaved edits (leaving a read-only state behind). */
        discard: () => setForm(base.form),
    };
}

export type InvoiceEditor = ReturnType<typeof useInvoiceEditor>;
