"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { TaxonomyField } from "#/components/business/taxonomy-field/taxonomy-field";
import type { TaxonomyNode } from "#/components/business/taxonomy-field/taxonomy-model";
import type { TaxonomySource } from "#/components/business/taxonomy-field/taxonomy-sources";
import { normalizeTagName } from "#/lib/customer-tags";
import { runWithToast } from "#/lib/mutation-toast";
import { useAttachCustomerTag, useCustomerTagSuggestions, useDetachCustomerTag } from "#/lib/queries/customers";
import type { AdminCustomer } from "#/lib/types";

/** What changed between two tag lists (by name). */
export function diffTags(before: readonly string[], after: readonly string[]): { added: string[]; removed: string[] } {
    return {
        added: after.filter((name) => !before.includes(name)),
        removed: before.filter((name) => !after.includes(name)),
    };
}

/**
 * «برچسب‌ها» (§4.B): the customer's tags as a {@link TaxonomyField} (the shop's tags as suggestions,
 * free entry with Enter, a comma or a pasted list). Customer tags are keyed by name, and each add or
 * remove is its own commit (it writes at once), never part of a form.
 */
export function TagsCard({ customer }: { customer: AdminCustomer }) {
    const t = useTranslations("Customers.detail");
    const attach = useAttachCustomerTag(customer.id);
    const detach = useDetachCustomerTag(customer.id);
    const suggestions = useCustomerTagSuggestions("");

    const source = useMemo<TaxonomySource>(() => {
        const names = new Set<string>([...(suggestions.data ?? []).map((tag) => tag.name), ...customer.tags]);
        const nodes: TaxonomyNode[] = [...names].map((name) => ({ id: name, name }));
        return {
            kind: "tag",
            nodes,
            isPending: false,
            /** The API creates a customer tag when it is first attached; normalise the name the way it will. */
            create: async (name) => {
                const normalized = normalizeTagName(name);
                return { id: normalized, name: normalized };
            },
        };
    }, [suggestions.data, customer.tags]);

    const onChange = async (next: readonly (number | string)[]) => {
        const { added, removed } = diffTags(customer.tags, next.map(String));
        const copy = { error: t("tagFailed") };
        for (const name of added) await runWithToast(() => attach.mutateAsync(name), copy);
        for (const name of removed) {
            const id =
                customer.tagItems.find((tag) => tag.name === name)?.id ??
                (suggestions.data ?? []).find((tag) => tag.name === name)?.id;
            if (id !== undefined) await runWithToast(() => detach.mutateAsync(id), copy);
        }
    };

    return (
        <TaxonomyField
            source={source}
            label={t("tags")}
            labelHidden
            value={customer.tags}
            onChange={(next) => void onChange(next)}
            addLabel={t("addTag")}
            emptyHint={null}
        />
    );
}
