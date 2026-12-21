"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback } from "react";

import { Button } from "#/components/ui/button";
import type { ComboboxOption } from "#/components/ui/combobox";
import { MultiCombobox } from "#/components/ui/combobox/multi-combobox";
import { toAdminCustomer } from "#/lib/adapters/customers";
import { apiGet } from "#/lib/queries/api-client";
import type { AdminCustomer } from "#/lib/types";

interface CustomerHit {
    id: number | string;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    user?: { email?: string | null } | null;
}

/** One customer with their saved addresses, as the new-order and sales-invoice forms adopt them. */
export async function fetchCustomer(id: number, locale: Locale): Promise<AdminCustomer> {
    const payload = await apiGet<{ data: Parameters<typeof toAdminCustomer>[0] }>(`customers/${id}`, { locale });
    return toAdminCustomer(payload.data);
}

/**
 * Finds a customer by name, phone or email. Shared by «سفارش جدید» and the sales-invoice editor;
 * the page needs the `Orders.new.customer` messages.
 */
export function CustomerSearch({ onPick }: { onPick: (id: number) => void }) {
    const t = useTranslations("Orders.new.customer");
    const locale = useLocale() as Locale;
    const search = useCallback(
        async (query: string): Promise<ComboboxOption[]> => {
            const payload = await apiGet<{ data: CustomerHit[] }>("customers", {
                locale,
                query: { q: query.trim() || undefined, limit: 20 },
            });
            return (payload.data ?? []).map((row) => {
                const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
                const contact = row.phone ?? row.user?.email ?? "";
                return { id: Number(row.id), label: name || contact || `#${row.id}`, sublabel: name ? contact : undefined };
            });
        },
        [locale],
    );
    return (
        <MultiCombobox
            selectedIds={[]}
            onSelectionChange={() => undefined}
            onAdd={(option) => onPick(Number(option.id))}
            onSearch={search}
            hideChips
            fullWidth
            labels={{
                placeholder: t("search"),
                search: t("search"),
                empty: t("empty"),
                remove: t("change"),
                clearAll: t("change"),
            }}
        />
    );
}

/** The chosen customer: their name over a muted line (`children`), and «تغییر». */
export function CustomerChip({
    name,
    children,
    changeLabel,
    onChange,
    disabled,
    "data-testid": testId,
}: {
    name: string;
    children?: ReactNode;
    changeLabel: string;
    onChange: () => void;
    disabled?: boolean;
    "data-testid"?: string;
}) {
    return (
        <div className="flex min-w-0 items-center gap-3 rounded-md bg-inset px-3 py-2.5" data-testid={testId}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-ui">
                <bdi className="truncate font-medium text-foreground">{name}</bdi>
                <span className="flex min-w-0 flex-wrap gap-x-2 text-meta text-muted-foreground">{children}</span>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onChange} disabled={disabled}>
                {changeLabel}
            </Button>
        </div>
    );
}
