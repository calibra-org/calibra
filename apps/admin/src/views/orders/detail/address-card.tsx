"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CopyButton } from "#/components/record/copy-field";
import { RecordCard } from "#/components/record/record-card";
import { IconButton } from "#/components/ui/button";
import { Pencil } from "#/icons";
import { formatPhone } from "#/lib/customer-display";
import { runWithToast } from "#/lib/mutation-toast";
import { useUpdateOrderAddress } from "#/lib/queries/orders";
import type { AdminOrder, AdminOrderAddress } from "#/lib/types";
import { AddressLocality, AddressName, AddressPlaqueUnit, LtrValue, UserText } from "#/views/orders/shared/address-parts";

import { AddressForm, type AddressFormSubmit } from "./address-form";

/** Two address snapshots describe the same place and person (billing «مشابه آدرس ارسال»). */
export function sameAddress(a: AdminOrderAddress, b: AdminOrderAddress): boolean {
    const norm = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ");
    const keys: (keyof AdminOrderAddress)[] = [
        "firstName",
        "lastName",
        "company",
        "addressLine1",
        "addressLine2",
        "city",
        "regionText",
        "postcode",
        "plaque",
        "unit",
        "phone",
    ];
    return keys.every((key) => norm(a[key] as string | null) === norm(b[key] as string | null));
}

function isEmptyAddress(address: AdminOrderAddress): boolean {
    return !address.firstName && !address.lastName && !address.addressLine1 && !address.city;
}

/** One string for the clipboard, in reading order. */
export function addressText(address: AdminOrderAddress): string {
    const name = [address.firstName, address.lastName].filter(Boolean).join(" ");
    const place = [address.regionText, address.city].filter(Boolean).join("، ");
    const plaque = [address.plaque, address.unit].filter(Boolean).join(" / ");
    return [name, address.company, address.addressLine1, address.addressLine2, plaque, place, address.postcode, address.phone]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .join("\n");
}

function toSubmit(address: AdminOrderAddress): AddressFormSubmit {
    return {
        first_name: address.firstName,
        last_name: address.lastName,
        company: address.company,
        address_line_1: address.addressLine1,
        address_line_2: address.addressLine2,
        city: address.city,
        region_text: address.regionText,
        postcode: address.postcode || null,
        country: address.country || "IR",
        phone: address.phone || null,
        email: null,
        national_id: address.nationalId,
        customer_note: null,
    };
}

/**
 * «آدرس ارسال» (`docs/detail-pages.md` §3.4 (2)): the address printed once with copy and a visible edit
 * pencil, then «آدرس صورت‌حساب: مشابه آدرس ارسال», or the billing address in full when it differs.
 * Editing swaps the block for the shared address form; a locked order shows it read-only.
 */
export function AddressCard({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record.address");
    const update = useUpdateOrderAddress();
    const [editing, setEditing] = useState<"billing" | "shipping" | null>(null);
    const editable = !order.isLocked && order.isSample !== true;
    const same = sameAddress(order.billingAddress, order.shippingAddress);

    const save = (kind: "billing" | "shipping", values: AddressFormSubmit) =>
        runWithToast(() => update.mutateAsync({ id: order.id, kind, address: values }), {
            success: t("saved"),
            error: t("saveFailed"),
        }).then((result) => {
            if (result !== undefined) setEditing(null);
        });

    return (
        <RecordCard
            title={t("title")}
            id="order-address"
            action={
                editing === null ? (
                    <span className="flex items-center">
                        {!isEmptyAddress(order.shippingAddress) && (
                            <CopyButton value={addressText(order.shippingAddress)} label={t("copy")} />
                        )}
                        {editable && (
                            <IconButton type="button" size="xs" aria-label={t("edit")} onClick={() => setEditing("shipping")}>
                                <Pencil aria-hidden="true" />
                            </IconButton>
                        )}
                    </span>
                ) : undefined
            }
        >
            {editing === "shipping" ? (
                <AddressForm
                    kind="shipping"
                    initial={order.shippingAddress}
                    onSubmit={(values) => save("shipping", values)}
                    onCancel={() => setEditing(null)}
                    onCopyFromBilling={() => void save("shipping", toSubmit(order.billingAddress))}
                    isSaving={update.isPending}
                />
            ) : (
                <AddressView address={order.shippingAddress} emptyText={t("empty")} />
            )}

            {editing !== "shipping" && (
                <div className="flex flex-col gap-1.5 border-border-subtle border-t pt-3">
                    {editing === "billing" ? (
                        <>
                            <h3 className="font-medium text-meta text-muted-foreground">{t("billing")}</h3>
                            <AddressForm
                                kind="billing"
                                initial={order.billingAddress}
                                onSubmit={(values) => save("billing", values)}
                                onCancel={() => setEditing(null)}
                                isSaving={update.isPending}
                            />
                        </>
                    ) : same || isEmptyAddress(order.billingAddress) ? (
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-meta text-muted-foreground">{t("billingSame")}</p>
                            {editable && (
                                <IconButton
                                    type="button"
                                    size="xs"
                                    aria-label={t("editBilling")}
                                    onClick={() => setEditing("billing")}
                                >
                                    <Pencil aria-hidden="true" />
                                </IconButton>
                            )}
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between gap-2">
                                <h3 className="font-medium text-meta text-muted-foreground">{t("billing")}</h3>
                                {editable && (
                                    <IconButton
                                        type="button"
                                        size="xs"
                                        aria-label={t("editBilling")}
                                        onClick={() => setEditing("billing")}
                                    >
                                        <Pencil aria-hidden="true" />
                                    </IconButton>
                                )}
                            </div>
                            <AddressView address={order.billingAddress} emptyText={t("empty")} />
                        </>
                    )}
                </div>
            )}
        </RecordCard>
    );
}

function AddressView({ address, emptyText }: { address: AdminOrderAddress; emptyText: string }) {
    const locale = useLocale() as Locale;
    if (isEmptyAddress(address)) return <p className="text-muted-foreground text-ui">{emptyText}</p>;
    return (
        <address className="flex flex-col gap-0.5 text-ui not-italic" data-testid="address-view">
            <span className="font-medium text-foreground">
                <AddressName address={address} />
            </span>
            {address.company && (
                <span className="text-muted-foreground">
                    <UserText value={address.company} />
                </span>
            )}
            <span>
                <UserText
                    value={[address.addressLine1, address.addressLine2].filter(Boolean).join("، ")}
                    locale={locale}
                    digits
                />
            </span>
            <AddressPlaqueUnit address={address} locale={locale} className="block" />
            <span className="text-muted-foreground">
                <AddressLocality address={address} locale={locale} />
            </span>
            {address.phone && (
                <span className="text-muted-foreground">
                    <LtrValue>{formatPhone(address.phone, locale)}</LtrValue>
                </span>
            )}
        </address>
    );
}
