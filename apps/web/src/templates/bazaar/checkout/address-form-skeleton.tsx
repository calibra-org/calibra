import { Briefcase, ChevronDown, House, MapPin, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { Field } from "../ui/field";
import { chipClasses, fieldClasses } from "../ui/styles";

/** An input's box before the form works: the real frame, with its placeholder. */
function Box({ children, className }: { children?: ReactNode; className?: string }) {
    return (
        <span
            className={fieldClasses({
                className: cn("flex h-11 items-center justify-between gap-2 text-muted-foreground", className),
            })}
        >
            {children}
        </span>
    );
}

/**
 * The guest's address form before it works. Every label, chip and hint is known, so only the inputs'
 * boxes stand in for the inputs: it looks like the empty form, and nothing moves when that arrives.
 * Mirrors `address/address-fields.tsx` (no owner) plus checkout's own email field.
 */
export function AddressFormSkeleton() {
    const t = useTranslations("addresses");
    const tc = useTranslations("common");
    const tk = useTranslations("checkout");
    const ta = useTranslations("auth");
    const labels = [
        { kind: "home", Icon: House },
        { kind: "work", Icon: Briefcase },
        { kind: "other", Icon: MapPin },
    ] as const;
    const optional = tc("optional");
    return (
        <div inert className="space-y-4">
            <div className="divide-y divide-divider">
                <div className="pb-6">
                    <p className="mb-2 text-body-sm font-bold text-foreground">{t("labelTitle")}</p>
                    <div className="flex flex-wrap gap-2">
                        {labels.map(({ kind, Icon }) => (
                            <span
                                key={kind}
                                className={chipClasses({ active: kind === "home", className: "h-10 px-4 text-body" })}
                            >
                                <Icon aria-hidden="true" className="size-4" />
                                {t(`labels.${kind}`)}
                            </span>
                        ))}
                    </div>
                    <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 sm:gap-x-4">
                        <Field label={t("province")} htmlFor="sk-province" className="col-span-2">
                            <Box>
                                {t("chooseProvince")}
                                <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                            </Box>
                        </Field>
                        <Field label={t("city")} htmlFor="sk-city" className="col-span-2">
                            <Box className="bg-muted opacity-70">
                                {t("provinceFirst")}
                                <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                            </Box>
                        </Field>
                        <Field label={t("street")} htmlFor="sk-street" className="col-span-full">
                            <Box className="h-22 items-start py-2.5 leading-7">{t("streetPlaceholder")}</Box>
                        </Field>
                        <Field label={t("plaque")} htmlFor="sk-plaque" optional={optional}>
                            <Box />
                        </Field>
                        <Field label={t("unit")} htmlFor="sk-unit" optional={optional}>
                            <Box />
                        </Field>
                        <Field label={t("postcode")} htmlFor="sk-postcode" hint={t("postcodeHint")} className="col-span-2">
                            <Box />
                        </Field>
                    </div>
                </div>
                <div className="pt-6">
                    <p className="mb-3 flex items-center gap-2 text-body font-bold text-foreground">
                        <UserRound aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
                        {t("recipient")}
                    </p>
                    <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
                        <Field label={t("firstName")} htmlFor="sk-first">
                            <Box />
                        </Field>
                        <Field label={t("lastName")} htmlFor="sk-last">
                            <Box />
                        </Field>
                        <Field label={t("phone")} htmlFor="sk-phone" hint={t("phoneHint")} className="sm:col-span-2">
                            <Box className="justify-end">
                                <bdi dir="ltr">{ta("phonePlaceholder")}</bdi>
                            </Box>
                        </Field>
                    </div>
                </div>
            </div>
            <Field label={tk("email")} htmlFor="sk-email" optional={optional} hint={tk("emailHint")}>
                <Box />
            </Field>
        </div>
    );
}
