"use client";

import { useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    addressFieldFor,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import type { CustomerAddress } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";

/**
 * Add / edit one address-book entry, template-agnostic (the presentation is each template's
 * sheet): the draft, validation on blur and on save (the first problem is focused through
 * `${idPrefix}-${field}`), the API's own field errors mapped back onto the fields (already in the
 * shopper's language), and anything else as `problem`. `save()` resolves to the saved address, or
 * `null` when nothing was saved.
 */
export function useAddressForm({
    addressId,
    initial,
    idPrefix,
}: {
    addressId: string | null;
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
        new Promise<CustomerAddress | null>((resolve) => {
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
                const result = await run(() => saveAddress({ id: addressId, draft }));
                if (result.ok) {
                    resolve(result.data);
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
