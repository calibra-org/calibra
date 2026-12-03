"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { ChipsCombobox } from "#/components/record/chips-combobox";
import type { ComboboxOption } from "#/components/ui/combobox";
import { runWithToast } from "#/lib/mutation-toast";
import { apiGet } from "#/lib/queries/api-client";
import { useAttachCustomerTag, useDetachCustomerTag } from "#/lib/queries/customers";
import type { AdminCustomer } from "#/lib/types";

/** What changed between two tag lists (by name). */
export function diffTags(before: readonly string[], after: readonly string[]): { added: string[]; removed: string[] } {
    return {
        added: after.filter((name) => !before.includes(name)),
        removed: before.filter((name) => !after.includes(name)),
    };
}

/**
 * «برچسب‌ها» (§4.B): the customer's tags with ×, and a creatable search to add one. Each add or remove
 * is its own commit (it writes at once), never part of a form.
 */
export function TagsCard({ customer }: { customer: AdminCustomer }) {
    const t = useTranslations("Customers.detail");
    const locale = useLocale() as Locale;
    const attach = useAttachCustomerTag(customer.id);
    const detach = useDetachCustomerTag(customer.id);
    const busy = attach.isPending || detach.isPending;

    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const q = query.trim();
            const payload = await apiGet<{ data: { id: string | number; name: string }[] }>("customer-tags", {
                locale,
                query: q === "" ? { limit: 50 } : { q, limit: 50 },
            });
            return (payload.data ?? []).map((tag) => ({ id: tag.name, label: tag.name }));
        },
        [locale],
    );

    /** An older API sends tag names only; find the id by an exact name match. */
    const lookupTagId = async (name: string): Promise<number | undefined> => {
        const payload = await apiGet<{ data: { id: string | number; name: string }[] }>("customer-tags", {
            locale,
            query: { q: name, limit: 50 },
        });
        const row = (payload.data ?? []).find((tag) => tag.name === name);
        return row === undefined ? undefined : Number(row.id);
    };

    const onChange = async (next: (number | string)[]) => {
        const { added, removed } = diffTags(customer.tags, next.map(String));
        const copy = { error: t("tagFailed") };
        for (const name of added) await runWithToast(() => attach.mutateAsync(name), copy);
        for (const name of removed) {
            const id = customer.tagItems.find((tag) => tag.name === name)?.id ?? (await lookupTagId(name));
            if (id !== undefined) await runWithToast(() => detach.mutateAsync(id), copy);
        }
    };

    return (
        <ChipsCombobox
            value={customer.tags}
            onChange={(next) => void onChange(next)}
            search={search}
            resolve={async (ids) => ids.map((id) => ({ id, label: String(id) }))}
            creatable
            onCreate={async (label) => ({ id: label.trim(), label: label.trim() })}
            placeholder={t("addTag")}
            disabled={busy}
        />
    );
}
