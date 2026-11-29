"use client";

import { Briefcase, House, MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    type AddressLabelKind,
    type AddressOwner,
    addressFieldFor,
    ownerHasName,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import { useCities } from "#/lib/client/use-cities";
import type { CustomerAddress, Region } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/controls";
import { Field, Input, Textarea } from "../ui/field";
import { Notice } from "../ui/notice";
import { Select } from "../ui/select";
import { Sheet } from "../ui/sheet";
import { chipClasses } from "../ui/styles";

const LABEL_ICONS: Record<AddressLabelKind, typeof House> = { home: House, work: Briefcase, other: MapPin };

/**
 * The smart address form's fields in the bazaar look, on the shared rules (`lib/address.ts` drafts,
 * validation and API field mapping, `useCities` for province → city): label chips, province and
 * city, street, optional plaque and unit, postal code, then the recipient — "I'm the recipient"
 * (default for a signed-in owner) shows a one-line summary instead of name/phone fields; a profile
 * without a name is asked once. Controlled by the parent.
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
}: {
    idPrefix: string;
    value: AddressDraft;
    onChange: (next: AddressDraft) => void;
    errors: AddressErrors;
    /** Already-translated messages (from the API) that win over `errors` for a field. */
    messages?: Partial<Record<AddressField, string>>;
    onBlurField?: (field: AddressField) => void;
    regions: Region[];
    owner?: AddressOwner | null;
    showDefault?: boolean;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const locale = useLocale();
    const { cities, loading } = useCities(value.regionId);
    const self = owner ? value.recipientIsSelf : false;
    const askName = !self || !ownerHasName(owner);
    const askPhone = !self || !owner?.phone;
    const cityMatch =
        value.cityId === null && value.city.trim() !== "" ? cities.find((city) => city.name === value.city.trim()) : undefined;
    useEffect(() => {
        if (cityMatch) onChange({ ...value, cityId: cityMatch.id });
    }, [cityMatch, onChange, value]);

    const set = <K extends keyof AddressDraft>(key: K, next: AddressDraft[K]) => onChange({ ...value, [key]: next });
    const id = (field: string) => `${idPrefix}-${field}`;
    const error = (field: AddressField) => messages?.[field] ?? (errors[field] ? t(`errors.${errors[field]}`) : null);
    const aria = (field: AddressField) => ({
        "aria-invalid": error(field) ? true : undefined,
        "aria-describedby": error(field) ? `${id(field)}-message` : undefined,
    });

    return (
        <div className="flex flex-col gap-4">
            <fieldset>
                <legend className="mb-2 text-body-sm font-bold text-foreground">{t("labelTitle")}</legend>
                <div className="flex flex-wrap gap-2">
                    {(["home", "work", "other"] as const).map((kind) => {
                        const Icon = LABEL_ICONS[kind];
                        const active = value.labelKind === kind;
                        return (
                            <label
                                key={kind}
                                className={chipClasses({
                                    active,
                                    className: "h-10 cursor-pointer px-4 has-focus-visible:ring-2 has-focus-visible:ring-ring",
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
                    <Field label={t("labelName")} htmlFor={id("label")} error={error("label")} className="mt-3">
                        <Input
                            id={id("label")}
                            maxLength={60}
                            value={value.label}
                            placeholder={t("labelPlaceholder")}
                            onChange={(event) => set("label", event.target.value)}
                            onBlur={() => onBlurField?.("label")}
                            {...aria("label")}
                        />
                    </Field>
                ) : null}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("province")} htmlFor={id("regionId")} error={error("regionId")}>
                    <Select
                        id={id("regionId")}
                        value={value.regionId ? String(value.regionId) : null}
                        invalid={Boolean(error("regionId"))}
                        placeholder={t("chooseProvince")}
                        options={regions.map((region) => ({ value: String(region.id), label: region.name }))}
                        onValueChange={(next) => {
                            const regionId = Number(next) || null;
                            onChange({ ...value, regionId, cityId: null, city: "" });
                        }}
                    />
                </Field>
                <Field label={t("city")} htmlFor={id("city")} error={error("city")}>
                    {value.regionId && (cities.length > 0 || loading) ? (
                        <Select
                            id={id("city")}
                            value={value.cityId ? String(value.cityId) : null}
                            disabled={loading && cities.length === 0}
                            invalid={Boolean(error("city"))}
                            placeholder={loading && cities.length === 0 ? tc("loading") : t("chooseCity")}
                            options={cities.map((city) => ({ value: String(city.id), label: city.name }))}
                            onValueChange={(next) => {
                                const cityId = Number(next) || null;
                                const name = cities.find((city) => city.id === cityId)?.name ?? "";
                                onChange({ ...value, cityId, city: name });
                            }}
                        />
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
                            {...aria("city")}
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
                        {...aria("addressLine1")}
                    />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                    <Field label={t("plaque")} htmlFor={id("plaque")} error={error("plaque")} optional={tc("optional")}>
                        <Input
                            id={id("plaque")}
                            inputMode="numeric"
                            maxLength={12}
                            value={value.plaque}
                            onChange={(event) => set("plaque", event.target.value)}
                            onBlur={() => onBlurField?.("plaque")}
                            {...aria("plaque")}
                        />
                    </Field>
                    <Field label={t("unit")} htmlFor={id("unit")} optional={tc("optional")}>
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
                        aria-invalid={error("postcode") ? true : undefined}
                        aria-describedby={`${id("postcode")}-message`}
                    />
                </Field>
            </div>

            <fieldset className="flex flex-col gap-3 rounded-tile border border-divider p-4">
                <legend className="px-1 text-body-sm font-bold text-foreground">{t("recipient")}</legend>
                {owner ? (
                    <Checkbox
                        label={t("iAmRecipient")}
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
                            } else onChange({ ...value, recipientIsSelf: false, firstName: "", lastName: "", phone: "" });
                        }}
                    />
                ) : null}
                {self && !askName && !askPhone ? (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
                        <span>
                            {t("recipientSelf")}{" "}
                            <span className="font-medium text-foreground">
                                {owner!.firstName} {owner!.lastName}
                            </span>{" "}
                            · <bdi dir="ltr">{localDigits(owner!.phone, locale)}</bdi>
                        </span>
                        <Link href="/account/profile" className="font-bold text-accent-ink hover:underline">
                            {t("editPersonalInfo")}
                        </Link>
                    </p>
                ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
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
                                        maxLength={80}
                                        autoComplete="given-name"
                                        value={value.firstName}
                                        onChange={(event) => set("firstName", event.target.value)}
                                        onBlur={() => onBlurField?.("firstName")}
                                        {...aria("firstName")}
                                    />
                                </Field>
                                <Field
                                    label={self ? t("yourLastName") : t("lastName")}
                                    htmlFor={id("lastName")}
                                    error={error("lastName")}
                                >
                                    <Input
                                        id={id("lastName")}
                                        maxLength={80}
                                        autoComplete="family-name"
                                        value={value.lastName}
                                        onChange={(event) => set("lastName", event.target.value)}
                                        onBlur={() => onBlurField?.("lastName")}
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
                                    type="tel"
                                    inputMode="tel"
                                    dir="ltr"
                                    autoComplete="tel"
                                    placeholder="09xxxxxxxxx"
                                    className="text-start"
                                    value={value.phone}
                                    onChange={(event) => set("phone", event.target.value)}
                                    onBlur={() => onBlurField?.("phone")}
                                    aria-invalid={error("phone") ? true : undefined}
                                    aria-describedby={`${id("phone")}-message`}
                                />
                            </Field>
                        ) : (
                            <p className="text-body text-muted-foreground sm:col-span-2">
                                {t("phone")}: <bdi dir="ltr">{localDigits(owner!.phone, locale)}</bdi>
                            </p>
                        )}
                    </div>
                )}
            </fieldset>

            {showDefault ? (
                <Checkbox
                    label={t("makeDefault")}
                    checked={value.isDefault}
                    onCheckedChange={(checked) => set("isDefault", checked)}
                />
            ) : null}
        </div>
    );
}

/**
 * Add / edit an address in a sheet (bottom sheet on phones, centred dialog from `md`): validates in
 * place, focuses the first problem, maps the API's own field errors back onto the fields, and hands
 * the saved address to `onSaved` (a checkout can select it straight away).
 */
export function AddressEditorSheet({
    open,
    onOpenChange,
    addressId,
    initial,
    regions,
    owner,
    onSaved,
    showDefault = true,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    addressId: string | null;
    initial: AddressDraft;
    regions: Region[];
    owner?: AddressOwner | null;
    onSaved?: (address: CustomerAddress) => void;
    showDefault?: boolean;
}) {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const run = useActionRunner();
    const formId = useId();
    const [draft, setDraft] = useState<AddressDraft>(initial);
    const [errors, setErrors] = useState<AddressErrors>({});
    const [apiErrors, setApiErrors] = useState<Partial<Record<AddressField, string>>>({});
    const [problem, setProblem] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const idPrefix = `address-${addressId ?? "new"}`;

    const blur = (field: AddressField) => {
        const found = validateAddressField(field, draft);
        setErrors((current) => ({ ...current, [field]: found ?? undefined }));
    };

    const submit = () => {
        setProblem(null);
        const found = validateAddressDraft(draft);
        setErrors(found);
        setApiErrors({});
        const first = ADDRESS_FIELD_ORDER.find((field) => found[field]);
        if (first) {
            document.getElementById(`${idPrefix}-${first}`)?.focus();
            return;
        }
        startTransition(async () => {
            const result = await run(() => saveAddress({ id: addressId, draft }));
            if (result.ok) {
                onSaved?.(result.data);
                onOpenChange(false);
                return;
            }
            const field = addressFieldFor(result.field);
            if (field) {
                setApiErrors({ [field]: result.error });
                document.getElementById(`${idPrefix}-${field}`)?.focus();
            } else setProblem(result.error);
        });
    };

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={addressId ? t("editTitle") : t("addTitle")}
            className="md:max-w-2xl"
            footer={
                <Button type="submit" form={formId} block size="lg" loading={pending}>
                    {pending ? tc("saving") : t("saveAddress")}
                </Button>
            }
        >
            <form
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit();
                }}
                className={cn("flex flex-col gap-4", pending && "pointer-events-none opacity-80")}
            >
                <AddressFields
                    idPrefix={idPrefix}
                    value={draft}
                    onChange={(next) => {
                        setDraft(next);
                        setApiErrors({});
                    }}
                    errors={errors}
                    messages={apiErrors}
                    onBlurField={blur}
                    regions={regions}
                    owner={owner}
                    showDefault={showDefault}
                />
                {problem ? <Notice tone="danger">{problem}</Notice> : null}
            </form>
        </Sheet>
    );
}
