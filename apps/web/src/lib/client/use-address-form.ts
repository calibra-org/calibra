"use client";

import { useState, useTransition } from "react";

import type { ActionResult } from "#/actions/result";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    addressFieldFor,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import { useActionRunner } from "#/lib/use-action";

/**
 * Add / edit one address, template-agnostic (the presentation is each template's
 * sheet): the draft, validation on blur and on save (the first problem is focused through
 * `${idPrefix}-${field}`), the API's own field errors mapped back onto the fields (already in the
 * shopper's language), and anything else as `problem`. `persist` is
 * where the draft goes (the address book, a sales invoice). `save()` resolves to what it answered, as
 * `{ saved }`, or `null` when nothing was saved.
 */
export function useAddressForm<T>({
    persist,
    initial,
    idPrefix,
}: {
    persist: (draft: AddressDraft) => Promise<ActionResult<T>>;
    initial: AddressDraft;
    idPrefix: string;
}) {
    const run = useActionRunner();
    const [draft, setDraftState] = useState<AddressDraft>(initial);
    const [errors, setErrors] = useState<AddressErrors>({});
    const [apiErrors, setApiErrors] = useState<Partial<Record<AddressField, string>>>({});
    const [problem, setProblem] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const setDraft = (next: AddressDraft) => {
        setDraftState(next);
        setApiErrors({});
    };

    const blur = (field: AddressField) => {
        const error = validateAddressField(field, draft);
        setErrors((current) => ({ ...current, [field]: error ?? undefined }));
    };

    const save = () =>
        new Promise<{ saved: T } | null>((resolve) => {
            setProblem(null);
            const found = validateAddressDraft(draft);
            setErrors(found);
            setApiErrors({});
            const first = ADDRESS_FIELD_ORDER.find((field) => found[field]);
            if (first) {
                document.getElementById(`${idPrefix}-${first}`)?.focus();
                resolve(null);
                return;
            }
            startTransition(async () => {
                const result = await run(() => persist(draft));
                if (result.ok) {
                    resolve({ saved: result.data });
                    return;
                }
                const field = addressFieldFor(result.field);
                if (field) {
                    setApiErrors({ [field]: result.error });
                    document.getElementById(`${idPrefix}-${field}`)?.focus();
                } else {
                    setProblem(result.error);
                }
                resolve(null);
            });
        });

    return { draft, setDraft, errors, apiErrors, problem, pending, blur, save };
}
