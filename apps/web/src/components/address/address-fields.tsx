"use client";

import { cn } from "@calibra/shared";
import { Briefcase, House, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { loadCities } from "#/actions/location";
import { Checkbox, Field, Input, Select, Textarea } from "#/components/ui/field";
import type { AddressDraft, AddressErrors, AddressField, AddressLabelKind } from "#/lib/address";
import type { Region } from "#/lib/data";

/** Cities per province, shared by every form on the page (one request per province per visit). */
const cityCache = new Map<number, Region[]>();

/** Provinces whose city list failed to load (the form falls back to a typed city for them). */
const cityFailures = new Set<number>();

/**
 * The cities of a province, loaded once per visit and shared by every form on the page; `[]`
 * when the province has no city list. The list itself lives in a module cache, so the hook only
 * re-renders when a fetch lands.
 */
export function useCities(regionId: number | null): { cities: Region[]; loading: boolean } {
    const [, setVersion] = useState(0);
    useEffect(() => {
        if (!regionId || cityCache.has(regionId) || cityFailures.has(regionId)) return;
        let cancelled = false;
        loadCities(regionId)
            .then((result) => {
                if (result.ok) cityCache.set(regionId, result.data);
                else cityFailures.add(regionId);
            })
            .catch(() => cityFailures.add(regionId))
            .finally(() => {
                if (!cancelled) setVersion((v) => v + 1);
            });
        return () => {
            cancelled = true;
        };
    }, [regionId]);
    if (!regionId) return { cities: [], loading: false };
    const cities = cityCache.get(regionId);
    return { cities: cities ?? [], loading: cities === undefined && !cityFailures.has(regionId) };
}

const LABEL_ICONS: Record<AddressLabelKind, typeof House> = { home: House, work: Briefcase, other: MapPin };

/**
 * The smart address form's fields, controlled by the parent: label chips (home / work / other),
 * province → city (the city list comes from the API; a province without one falls back to a typed
 * city), street, plaque, unit, postal code, and the recipient. With `owner` set, an "I am the
 * recipient" switch fills the recipient from the account and hides those fields until unticked.
 *
 * Map seam: `locationSlot` renders above the street field — a future map picker (Neshan + reverse
 * geocoding) mounts there, writes `latitude` / `longitude` through `onChange` and can prefill
 * province / city / street. Nothing renders in it today.
 */
export function AddressFields({
    idPrefix,
    value,
    onChange,
    errors,
    messages,
    onBlurField,
    regions,
    owner,
    showDefault,
    locationSlot,
}: {
    idPrefix: string;
    value: AddressDraft;
    onChange: (next: AddressDraft) => void;
    errors: AddressErrors;
    /** Already-translated messages (from the API) that win over `errors` for a field. */
    messages?: Partial<Record<AddressField, string>>;
    onBlurField?: (field: AddressField) => void;
    regions: Region[];
    owner?: { firstName: string; lastName: string; phone: string } | null;
    showDefault?: boolean;
    locationSlot?: ReactNode;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const { cities, loading } = useCities(value.regionId);
    const ownerIsRecipient =
        owner !== null &&
        owner !== undefined &&
        owner.firstName !== "" &&
        value.firstName === owner.firstName &&
        value.lastName === owner.lastName &&
        value.phone === owner.phone;
    const [recipientOpen, setRecipientOpen] = useState(!ownerIsRecipient);
    /** A city list that arrives after the draft was loaded: match the typed city name to its id. */
    const cityMatch =
        value.cityId === null && value.city.trim() !== "" ? cities.find((city) => city.name === value.city.trim()) : undefined;
    useEffect(() => {
        if (cityMatch) onChange({ ...value, cityId: cityMatch.id });
    }, [cityMatch, onChange, value]);

    const set = <K extends keyof AddressDraft>(key: K, next: AddressDraft[K]) => onChange({ ...value, [key]: next });
    const id = (field: string) => `${idPrefix}-${field}`;
    const error = (field: AddressField) => messages?.[field] ?? (errors[field] ? t(`errors.${errors[field]}`) : null);
    const invalid = (field: AddressField) => (error(field) ? true : undefined);
    const describedBy = (field: AddressField) => (error(field) ? `${id(field)}-error` : undefined);

    return (
        <div className="space-y-4">
            <fieldset>
                <legend className="mb-2 text-sm font-medium text-foreground">{t("labelTitle")}</legend>
                <div className="flex flex-wrap gap-2">
                    {(["home", "work", "other"] as const).map((kind) => {
                        const Icon = LABEL_ICONS[kind];
                        const active = value.labelKind === kind;
                        return (
                            <label
                                key={kind}
                                className={cn(
                                    "inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition has-focus-visible:ring-4 has-focus-visible:ring-ring",
                                    active
                                        ? "border-accent-ink bg-accent-soft text-accent-ink"
                                        : "border-border-strong text-foreground hover:bg-muted",
                                )}
                            >
                                <input
                                    type="radio"
                                    name={id("label-kind")}
                                    value={kind}
                                    checked={active}
                                    onChange={() => set("labelKind", kind)}
                                    className="sr-only"
                                />
                                <Icon aria-hidden="true" className="size-4" />
                                {t(`labels.${kind}`)}
                            </label>
                        );
                    })}
                </div>
                {value.labelKind === "other" ? (
                    <Field label={t("labelName")} htmlFor={id("label")} error={error("label")} className="mt-3">
                        <Input
                            id={id("label")}
                            maxLength={60}
                            value={value.label}
                            placeholder={t("labelPlaceholder")}
                            onChange={(event) => set("label", event.target.value)}
                            onBlur={() => onBlurField?.("label")}
                            aria-invalid={invalid("label")}
                            aria-describedby={describedBy("label")}
                        />
                    </Field>
                ) : null}
            </fieldset>

            {locationSlot}

            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("province")} htmlFor={id("regionId")} error={error("regionId")}>
                    <Select
                        id={id("regionId")}
                        value={value.regionId ?? ""}
                        autoComplete="address-level1"
                        aria-invalid={invalid("regionId")}
                        aria-describedby={describedBy("regionId")}
                        aria-required
                        onChange={(event) => {
                            const regionId = Number(event.target.value) || null;
                            onChange({ ...value, regionId, cityId: null, city: "" });
                        }}
                        onBlur={() => onBlurField?.("regionId")}
                    >
                        <option value="">{t("chooseProvince")}</option>
                        {regions.map((region) => (
                            <option key={region.id} value={region.id}>
                                {region.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Field label={t("city")} htmlFor={id("city")} error={error("city")}>
                    {value.regionId && (cities.length > 0 || loading) ? (
                        <Select
                            id={id("city")}
                            value={value.cityId ?? ""}
                            disabled={loading && cities.length === 0}
                            autoComplete="address-level2"
                            aria-invalid={invalid("city")}
                            aria-describedby={describedBy("city")}
                            aria-required
                            onChange={(event) => {
                                const cityId = Number(event.target.value) || null;
                                const name = cities.find((city) => city.id === cityId)?.name ?? "";
                                onChange({ ...value, cityId, city: name });
                            }}
                            onBlur={() => onBlurField?.("city")}
                        >
                            <option value="">{loading && cities.length === 0 ? tc("loading") : t("chooseCity")}</option>
                            {cities.map((city) => (
                                <option key={city.id} value={city.id}>
                                    {city.name}
                                </option>
                            ))}
                        </Select>
                    ) : (
                        <Input
                            id={id("city")}
                            maxLength={120}
                            autoComplete="address-level2"
                            disabled={!value.regionId}
                            placeholder={value.regionId ? undefined : t("provinceFirst")}
                            value={value.city}
                            onChange={(event) => onChange({ ...value, city: event.target.value, cityId: null })}
                            onBlur={() => onBlurField?.("city")}
                            aria-invalid={invalid("city")}
                            aria-describedby={describedBy("city")}
                        />
                    )}
                </Field>
                <Field label={t("street")} htmlFor={id("addressLine1")} error={error("addressLine1")} className="sm:col-span-2">
                    <Textarea
                        id={id("addressLine1")}
                        rows={2}
                        maxLength={255}
                        autoComplete="street-address"
                        placeholder={t("streetPlaceholder")}
                        className="min-h-20"
                        value={value.addressLine1}
                        onChange={(event) => set("addressLine1", event.target.value)}
                        onBlur={() => onBlurField?.("addressLine1")}
                        aria-invalid={invalid("addressLine1")}
                        aria-describedby={describedBy("addressLine1")}
                    />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                    <Field label={t("plaque")} htmlFor={id("plaque")} error={error("plaque")}>
                        <Input
                            id={id("plaque")}
                            inputMode="numeric"
                            maxLength={12}
                            value={value.plaque}
                            onChange={(event) => set("plaque", event.target.value)}
                            onBlur={() => onBlurField?.("plaque")}
                            aria-invalid={invalid("plaque")}
                            aria-describedby={describedBy("plaque")}
                        />
                    </Field>
                    <Field label={t("unit")} htmlFor={id("unit")} optionalLabel={tc("optional")}>
                        <Input
                            id={id("unit")}
                            inputMode="numeric"
                            maxLength={12}
                            value={value.unit}
                            onChange={(event) => set("unit", event.target.value)}
                        />
                    </Field>
                </div>
                <Field label={t("postcode")} htmlFor={id("postcode")} error={error("postcode")} hint={t("postcodeHint")}>
                    <Input
                        id={id("postcode")}
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={12}
                        autoComplete="postal-code"
                        className="text-start"
                        value={value.postcode}
                        onChange={(event) => set("postcode", event.target.value)}
                        onBlur={() => onBlurField?.("postcode")}
                        aria-invalid={invalid("postcode")}
                        aria-describedby={describedBy("postcode") ?? `${id("postcode")}-hint`}
                    />
                </Field>
            </div>

            <fieldset className="space-y-3 rounded-lg border border-border p-4">
                <legend className="px-1 text-sm font-medium text-foreground">{t("recipient")}</legend>
                {owner ? (
                    <Checkbox
                        label={t("iAmRecipient")}
                        checked={!recipientOpen}
                        onChange={(event) => {
                            if (event.target.checked) {
                                setRecipientOpen(false);
                                onChange({ ...value, firstName: owner.firstName, lastName: owner.lastName, phone: owner.phone });
                            } else {
                                setRecipientOpen(true);
                            }
                        }}
                    />
                ) : null}
                {!owner || recipientOpen || error("firstName") || error("lastName") || error("phone") ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={t("firstName")} htmlFor={id("firstName")} error={error("firstName")}>
                            <Input
                                id={id("firstName")}
                                maxLength={80}
                                autoComplete="given-name"
                                value={value.firstName}
                                onChange={(event) => set("firstName", event.target.value)}
                                onBlur={() => onBlurField?.("firstName")}
                                aria-invalid={invalid("firstName")}
                                aria-describedby={describedBy("firstName")}
                            />
                        </Field>
                        <Field label={t("lastName")} htmlFor={id("lastName")} error={error("lastName")}>
                            <Input
                                id={id("lastName")}
                                maxLength={80}
                                autoComplete="family-name"
                                value={value.lastName}
                                onChange={(event) => set("lastName", event.target.value)}
                                onBlur={() => onBlurField?.("lastName")}
                                aria-invalid={invalid("lastName")}
                                aria-describedby={describedBy("lastName")}
                            />
                        </Field>
                        <Field
                            label={t("phone")}
                            htmlFor={id("phone")}
                            error={error("phone")}
                            hint={t("phoneHint")}
                            className="sm:col-span-2"
                        >
                            <Input
                                id={id("phone")}
                                type="tel"
                                inputMode="tel"
                                dir="ltr"
                                autoComplete="tel"
                                placeholder="09xxxxxxxxx"
                                className="text-start"
                                value={value.phone}
                                onChange={(event) => set("phone", event.target.value)}
                                onBlur={() => onBlurField?.("phone")}
                                aria-invalid={invalid("phone")}
                                aria-describedby={describedBy("phone") ?? `${id("phone")}-hint`}
                            />
                        </Field>
                    </div>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        {owner.firstName} {owner.lastName} · <bdi dir="ltr">{owner.phone}</bdi>
                    </p>
                )}
            </fieldset>

            {showDefault ? (
                <Checkbox
                    label={t("makeDefault")}
                    checked={value.isDefault}
                    onChange={(event) => set("isDefault", event.target.checked)}
                />
            ) : null}
        </div>
    );
}
