"use client";

import { Briefcase, ChevronDown, House, MapPin, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useEffect } from "react";

import {
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    type AddressLabelKind,
    type AddressOwner,
    ownerHasName,
} from "#/lib/address";
import { useCities } from "#/lib/client/use-cities";
import type { Region } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { Checkbox } from "../ui/controls";
import { Field, Input, Textarea } from "../ui/field";
import { chipClasses, fieldClasses } from "../ui/styles";

const LABEL_ICONS: Record<AddressLabelKind, typeof House> = { home: House, work: Briefcase, other: MapPin };

/**
 * A section subhead (address / recipient). Floated, so a `<legend>` sits inside its fieldset like any
 * other heading instead of on the fieldset's border line; `clear-both` on what follows.
 */
const SUBHEAD_CLASS = "float-start mb-3 flex w-full items-center gap-2 text-body font-bold text-foreground";
const SUBHEAD_ICON_CLASS = "size-4.5 shrink-0 text-muted-foreground";

/** A native select styled as a bazaar field: the platform picker is the best long-list UI on phones. */
function NativeSelect({ invalid, className, children, ...rest }: { invalid?: boolean } & ComponentProps<"select">) {
    return (
        <span className="relative block">
            <select
                aria-invalid={invalid || undefined}
                className={fieldClasses({ invalid, className: cn("h-11 appearance-none pe-9", className) })}
                {...rest}
            >
                {children}
            </select>
            <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
        </span>
    );
}

/**
 * The bazaar smart address form's fields, controlled by the parent. Same rules as the default
 * template's form (they share `lib/address` validation and the API calls): label chips (home /
 * work / other), province → city (the API's city list; a province without one takes a typed
 * city), street, optional plaque and unit, postal code, and the recipient.
 *
 * Layout: one grid on a 12 / 16 / 24px rhythm. Province + city share a row, the street spans it, and
 * plaque + unit + postal code share the last row (postal code twice as wide), so every label sits on
 * the same baseline and each hint or error stays under its own field. `sectioned` (the editor dialog)
 * adds an "address details" subhead; checkout already titles its card.
 *
 * Recipient: with a signed-in `owner`, "I'm the recipient" (ticked by default) replaces the name and
 * phone fields with a one-line summary of the account's details; a profile without a name asks for
 * it once inline (the API stores it on the profile). Unticked, the other person's name and mobile
 * are required. Errors come as `addresses.errors.*` keys, or as already-translated API `messages`.
 *
 * Map seam: `locationSlot` renders above the street field (a future map picker that fills
 * `latitude` / `longitude`, which pass through the draft untouched).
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
    showLabel = true,
    sectioned = false,
    locationSlot,
}: {
    idPrefix: string;
    value: AddressDraft;
    onChange: (next: AddressDraft) => void;
    errors: AddressErrors;
    messages?: Partial<Record<AddressField, string>>;
    onBlurField?: (field: AddressField) => void;
    regions: Region[];
    owner?: AddressOwner | null;
    showDefault?: boolean;
    /** The home / work / other chips; off for an address nobody keeps in a book. */
    showLabel?: boolean;
    sectioned?: boolean;
    locationSlot?: ReactNode;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const ta = useTranslations("auth");
    const locale = useLocale();
    const { cities, loading } = useCities(value.regionId);
    const self = owner ? value.recipientIsSelf : false;
    const askName = !self || !ownerHasName(owner);
    const askPhone = !self || !owner?.phone;
    /** A city list that arrives after the draft was loaded: match the typed city name to its id. */
    const cityMatch =
        value.cityId === null && value.city.trim() !== "" ? cities.find((city) => city.name === value.city.trim()) : undefined;
    useEffect(() => {
        if (cityMatch) onChange({ ...value, cityId: cityMatch.id });
    }, [cityMatch, onChange, value]);

    const set = <K extends keyof AddressDraft>(key: K, next: AddressDraft[K]) => onChange({ ...value, [key]: next });
    const id = (field: string) => `${idPrefix}-${field}`;
    const error = (field: AddressField) => messages?.[field] ?? (errors[field] ? t(`errors.${errors[field]}`) : null);
    const aria = (field: AddressField) => ({
        invalid: error(field) !== null,
        "aria-describedby": error(field) ? `${id(field)}-message` : undefined,
        onBlur: () => onBlurField?.(field),
    });
    const optional = tc("optional");

    const addressFields = (
        <>
            {showLabel ? (
                <fieldset>
                    <legend className="float-start mb-2 w-full text-body-sm font-bold text-foreground">{t("labelTitle")}</legend>
                    <div className="clear-both flex flex-wrap gap-2">
                        {(["home", "work", "other"] as const).map((kind) => {
                            const Icon = LABEL_ICONS[kind];
                            const active = value.labelKind === kind;
                            return (
                                <label
                                    key={kind}
                                    className={chipClasses({
                                        active,
                                        className:
                                            "relative h-10 cursor-pointer px-4 text-body has-focus-visible:ring-2 has-focus-visible:ring-ring",
                                    })}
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
                        <Field label={t("labelName")} htmlFor={id("label")} error={error("label")} className="mt-4">
                            <Input
                                id={id("label")}
                                enterKeyHint="next"
                                maxLength={60}
                                value={value.label}
                                placeholder={t("labelPlaceholder")}
                                onChange={(event) => set("label", event.target.value)}
                                {...aria("label")}
                            />
                        </Field>
                    ) : null}
                </fieldset>
            ) : null}

            <div className={cn("grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 sm:gap-x-4", showLabel && "mt-5")}>
                <Field label={t("province")} htmlFor={id("regionId")} error={error("regionId")} className="col-span-2">
                    <NativeSelect
                        id={id("regionId")}
                        value={value.regionId ?? ""}
                        autoComplete="address-level1"
                        aria-required
                        onChange={(event) => {
                            const regionId = Number(event.target.value) || null;
                            onChange({ ...value, regionId, cityId: null, city: "" });
                        }}
                        {...aria("regionId")}
                    >
                        <option value="">{t("chooseProvince")}</option>
                        {regions.map((region) => (
                            <option key={region.id} value={region.id}>
                                {region.name}
                            </option>
                        ))}
                    </NativeSelect>
                </Field>
                <Field label={t("city")} htmlFor={id("city")} error={error("city")} className="col-span-2">
                    {value.regionId && (cities.length > 0 || loading) ? (
                        <NativeSelect
                            id={id("city")}
                            value={value.cityId ?? ""}
                            disabled={loading && cities.length === 0}
                            autoComplete="address-level2"
                            aria-required
                            onChange={(event) => {
                                const cityId = Number(event.target.value) || null;
                                const name = cities.find((city) => city.id === cityId)?.name ?? "";
                                onChange({ ...value, cityId, city: name });
                            }}
                            {...aria("city")}
                        >
                            <option value="">{loading && cities.length === 0 ? tc("loading") : t("chooseCity")}</option>
                            {cities.map((city) => (
                                <option key={city.id} value={city.id}>
                                    {city.name}
                                </option>
                            ))}
                        </NativeSelect>
                    ) : (
                        <Input
                            id={id("city")}
                            enterKeyHint="next"
                            maxLength={120}
                            autoComplete="address-level2"
                            disabled={!value.regionId}
                            placeholder={value.regionId ? undefined : t("provinceFirst")}
                            value={value.city}
                            onChange={(event) => onChange({ ...value, city: event.target.value, cityId: null })}
                            {...aria("city")}
                        />
                    )}
                </Field>
                {locationSlot ? <div className="col-span-full">{locationSlot}</div> : null}
                <Field label={t("street")} htmlFor={id("addressLine1")} error={error("addressLine1")} className="col-span-full">
                    <Textarea
                        id={id("addressLine1")}
                        rows={2}
                        maxLength={255}
                        autoComplete="street-address"
                        placeholder={t("streetPlaceholder")}
                        className="min-h-22"
                        value={value.addressLine1}
                        onChange={(event) => set("addressLine1", event.target.value)}
                        {...aria("addressLine1")}
                    />
                </Field>
                <Field label={t("plaque")} htmlFor={id("plaque")} error={error("plaque")} optional={optional}>
                    <Input
                        id={id("plaque")}
                        enterKeyHint="next"
                        inputMode="numeric"
                        maxLength={12}
                        value={value.plaque}
                        onChange={(event) => set("plaque", event.target.value)}
                        {...aria("plaque")}
                    />
                </Field>
                <Field label={t("unit")} htmlFor={id("unit")} optional={optional}>
                    <Input
                        id={id("unit")}
                        enterKeyHint="next"
                        inputMode="numeric"
                        maxLength={12}
                        value={value.unit}
                        onChange={(event) => set("unit", event.target.value)}
                    />
                </Field>
                <Field
                    label={t("postcode")}
                    htmlFor={id("postcode")}
                    error={error("postcode")}
                    hint={t("postcodeHint")}
                    className="col-span-2"
                >
                    <Input
                        id={id("postcode")}
                        enterKeyHint="next"
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={12}
                        autoComplete="postal-code"
                        className="text-start"
                        value={value.postcode}
                        onChange={(event) => set("postcode", event.target.value)}
                        {...aria("postcode")}
                        aria-describedby={`${id("postcode")}-message`}
                    />
                </Field>
            </div>
        </>
    );

    return (
        <div className="divide-y divide-divider [&>*]:py-6 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
            {sectioned ? (
                <section aria-labelledby={id("details-heading")}>
                    <h3 id={id("details-heading")} className={SUBHEAD_CLASS}>
                        <MapPin aria-hidden="true" className={SUBHEAD_ICON_CLASS} />
                        {t("details")}
                    </h3>
                    <div className="clear-both">{addressFields}</div>
                </section>
            ) : (
                <div>{addressFields}</div>
            )}

            <fieldset>
                <legend className={SUBHEAD_CLASS}>
                    <UserRound aria-hidden="true" className={SUBHEAD_ICON_CLASS} />
                    {t("recipient")}
                </legend>
                <div className="clear-both space-y-3">
                    {owner ? (
                        <Checkbox
                            label={t("iAmRecipient")}
                            className="-mt-1.5"
                            checked={self}
                            onCheckedChange={(checked) => {
                                if (checked) {
                                    onChange({
                                        ...value,
                                        recipientIsSelf: true,
                                        firstName: ownerHasName(owner) ? owner.firstName : "",
                                        lastName: ownerHasName(owner) ? owner.lastName : "",
                                        phone: owner.phone,
                                    });
                                } else {
                                    onChange({ ...value, recipientIsSelf: false, firstName: "", lastName: "", phone: "" });
                                }
                            }}
                        />
                    ) : null}
                    {self && !askName && !askPhone ? (
                        <div className="flex items-center gap-3 rounded-tile bg-muted px-3 py-2.5">
                            <span
                                aria-hidden="true"
                                className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground"
                            >
                                <UserRound className="size-4.5" />
                            </span>
                            <p className="min-w-0 flex-1">
                                <span className="sr-only">{t("recipientSelf")} </span>
                                <span className="block truncate text-body font-bold text-foreground">
                                    {owner!.firstName} {owner!.lastName}
                                </span>
                                <bdi dir="ltr" className="block text-body-sm text-muted-foreground">
                                    {localDigits(owner!.phone, locale)}
                                </bdi>
                            </p>
                            <ShopLink
                                href={routes.account.profile.generate()}
                                className="shrink-0 rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink underline-offset-4 hover:underline"
                            >
                                {t("editPersonalInfo")}
                            </ShopLink>
                        </div>
                    ) : (
                        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
                            {askName ? (
                                <>
                                    <Field
                                        label={self ? t("yourFirstName") : t("firstName")}
                                        htmlFor={id("firstName")}
                                        error={error("firstName")}
                                        hint={self ? t("yourNameHint") : undefined}
                                    >
                                        <Input
                                            id={id("firstName")}
                                            enterKeyHint="next"
                                            maxLength={80}
                                            autoComplete="given-name"
                                            value={value.firstName}
                                            onChange={(event) => set("firstName", event.target.value)}
                                            {...aria("firstName")}
                                            aria-describedby={
                                                error("firstName") || self ? `${id("firstName")}-message` : undefined
                                            }
                                        />
                                    </Field>
                                    <Field
                                        label={self ? t("yourLastName") : t("lastName")}
                                        htmlFor={id("lastName")}
                                        error={error("lastName")}
                                    >
                                        <Input
                                            id={id("lastName")}
                                            enterKeyHint="next"
                                            maxLength={80}
                                            autoComplete="family-name"
                                            value={value.lastName}
                                            onChange={(event) => set("lastName", event.target.value)}
                                            {...aria("lastName")}
                                        />
                                    </Field>
                                </>
                            ) : null}
                            {askPhone ? (
                                <Field
                                    label={t("phone")}
                                    htmlFor={id("phone")}
                                    error={error("phone")}
                                    hint={t("phoneHint")}
                                    className="sm:col-span-2"
                                >
                                    <Input
                                        id={id("phone")}
                                        enterKeyHint="done"
                                        type="tel"
                                        inputMode="tel"
                                        dir="ltr"
                                        autoComplete="tel"
                                        placeholder={ta("phonePlaceholder")}
                                        className="text-start"
                                        value={value.phone}
                                        onChange={(event) => set("phone", event.target.value)}
                                        {...aria("phone")}
                                        aria-describedby={`${id("phone")}-message`}
                                    />
                                </Field>
                            ) : (
                                <p className="text-body-sm text-muted-foreground sm:col-span-2">
                                    {t("phone")}: <bdi dir="ltr">{localDigits(owner!.phone, locale)}</bdi>
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </fieldset>

            {showDefault ? (
                <div>
                    <Checkbox
                        label={t("makeDefault")}
                        className="-my-1.5"
                        checked={value.isDefault}
                        onCheckedChange={(next) => set("isDefault", next)}
                    />
                </div>
            ) : null}
        </div>
    );
}
