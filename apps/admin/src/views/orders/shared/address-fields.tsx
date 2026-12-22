"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Field, FieldGrid } from "#/components/record/field";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { formatCountry } from "#/lib/format";

import type { NewOrderAddress } from "./address-value";

const COUNTRY_OPTIONS = ["IR", "TR", "AE", "DE"] as const;

/** What an order's address line holds. */
const LINE_MAX = 255;

/** The Iranian form's extra parts (the sales-invoice editor); «سفارش جدید» keeps the country select instead. */
interface IranianParts {
    province: string;
    plaque: string;
    unit: string;
}

export interface AddressFieldsProps<T extends NewOrderAddress> {
    idPrefix: string;
    value: T;
    locale: Locale;
    /** The recipient's name and phone default (as placeholders) to the customer's. */
    fallback: { first_name: string; last_name: string; phone: string };
    onChange: (next: T) => void;
    /** Province names: shows province, plaque and unit, and drops the country. */
    provinces?: T extends IranianParts ? readonly string[] : never;
    cityRequired?: boolean;
    disabled?: boolean;
}

/** Labelled address fields, shared by «سفارش جدید» and the sales-invoice editor (`Orders.new.address` messages). */
export function AddressFields<T extends NewOrderAddress>({
    idPrefix,
    value,
    locale,
    fallback,
    onChange,
    provinces,
    cityRequired = true,
    disabled,
}: AddressFieldsProps<T>) {
    const t = useTranslations("Orders.new.address");
    const set = (key: keyof NewOrderAddress | keyof IranianParts, next: string) => onChange({ ...value, [key]: next });
    const id = (key: string) => `${idPrefix}-${key}`;
    const parts = value as Partial<IranianParts>;
    return (
        <FieldGrid>
            <Field label={t("firstName")} htmlFor={id("first")}>
                <Input
                    id={id("first")}
                    disabled={disabled}
                    value={value.first_name}
                    placeholder={fallback.first_name}
                    onChange={(e) => set("first_name", e.target.value)}
                />
            </Field>
            <Field label={t("lastName")} htmlFor={id("last")}>
                <Input
                    id={id("last")}
                    disabled={disabled}
                    value={value.last_name}
                    placeholder={fallback.last_name}
                    onChange={(e) => set("last_name", e.target.value)}
                />
            </Field>
            <Field label={t("phone")} htmlFor={id("phone")}>
                <Input
                    id={id("phone")}
                    type="tel"
                    dir="ltr"
                    className="text-start"
                    disabled={disabled}
                    value={value.phone}
                    placeholder={fallback.phone}
                    onChange={(e) => set("phone", e.target.value)}
                />
            </Field>
            {provinces === undefined ? (
                <Field label={t("country")} htmlFor={id("country")}>
                    <Select
                        value={value.country}
                        onValueChange={(v) => set("country", typeof v === "string" ? v : "IR")}
                        disabled={disabled}
                    >
                        <SelectTrigger id={id("country")}>
                            <SelectValue>{(v) => (typeof v === "string" ? formatCountry(v, locale) : null)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {COUNTRY_OPTIONS.map((code) => (
                                <SelectItem key={code} value={code}>
                                    {formatCountry(code, locale)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
            ) : (
                <Field label={t("province")} htmlFor={id("province")}>
                    <Select
                        value={parts.province || null}
                        onValueChange={(v) => set("province", typeof v === "string" ? v : "")}
                        disabled={disabled}
                    >
                        <SelectTrigger id={id("province")}>
                            <SelectValue placeholder={t("pickProvince")}>
                                {(v) => (typeof v === "string" && v !== "" ? v : t("pickProvince"))}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {provinceOptions(provinces, parts.province).map((name) => (
                                <SelectItem key={name} value={name}>
                                    {name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
            )}
            <Field label={t("addressLine1")} htmlFor={id("line1")} span="full" required>
                <Input
                    id={id("line1")}
                    maxLength={LINE_MAX}
                    disabled={disabled}
                    value={value.address_line_1}
                    onChange={(e) => set("address_line_1", e.target.value)}
                />
            </Field>
            {provinces === undefined ? (
                <Field label={t("addressLine2")} htmlFor={id("line2")} span="full">
                    <Input
                        id={id("line2")}
                        maxLength={LINE_MAX}
                        disabled={disabled}
                        value={value.address_line_2}
                        onChange={(e) => set("address_line_2", e.target.value)}
                    />
                </Field>
            ) : (
                <>
                    <Field label={t("plaque")} htmlFor={id("plaque")}>
                        <Input
                            id={id("plaque")}
                            maxLength={20}
                            disabled={disabled}
                            value={parts.plaque ?? ""}
                            onChange={(e) => set("plaque", e.target.value)}
                        />
                    </Field>
                    <Field label={t("unit")} htmlFor={id("unit")}>
                        <Input
                            id={id("unit")}
                            maxLength={20}
                            disabled={disabled}
                            value={parts.unit ?? ""}
                            onChange={(e) => set("unit", e.target.value)}
                        />
                    </Field>
                </>
            )}
            <Field label={t("city")} htmlFor={id("city")} required={cityRequired}>
                <Input id={id("city")} disabled={disabled} value={value.city} onChange={(e) => set("city", e.target.value)} />
            </Field>
            <Field label={t("postcode")} htmlFor={id("postcode")}>
                <Input
                    id={id("postcode")}
                    dir="ltr"
                    className="text-start"
                    disabled={disabled}
                    value={value.postcode}
                    onChange={(e) => set("postcode", e.target.value)}
                />
            </Field>
        </FieldGrid>
    );
}

/** A saved province the registry spells differently stays selectable. */
function provinceOptions(provinces: readonly string[], current: string | undefined): readonly string[] {
    return current && !provinces.includes(current) ? [current, ...provinces] : provinces;
}
