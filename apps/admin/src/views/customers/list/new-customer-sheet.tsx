"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Radio, RadioGroup } from "#/components/ui/radio";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { formatCountry } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useCreateCustomer } from "#/lib/queries/customers";
import { routes } from "#/lib/routes";
import { useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { useRefusal } from "#/lib/shop/shop-context";

const passwordRule = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

const formSchema = z
    .object({
        kind: z.enum(["guest", "account"]),
        first_name: z.string().trim().min(1).max(80),
        last_name: z.string().trim().min(1).max(80),
        email: z.string().trim().email().optional().or(z.literal("")),
        password: z.string().optional().or(z.literal("")),
        phone: z.string().trim().min(4).max(32).optional().or(z.literal("")),
        country_default: z.string().trim().length(2),
    })
    .superRefine((values, ctx) => {
        if (values.kind === "account") {
            if (!values.email || values.email.length === 0) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["email"], message: "required" });
            }
            /** Empty means «email a set-password link»; a typed password must meet the rule. */
            if (values.password && !passwordRule.test(values.password)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["password"], message: "invalid" });
            }
        }
    });

type FormValues = z.infer<typeof formSchema>;

/**
 * Content of the `customers.create` stacked sheet (`?sheets=customers.create~new`). The form state
 * lives in this component, so closing the sheet (which unmounts it after the exit animation) resets
 * it for free; Cancel closes the layer through {@link useCloseSheet}.
 *
 * An account customer gets either a password or, when it is left empty, an email with a link to set
 * one. Choosing the password is admin and up (`customers.impersonate`, §4.2): staff see the field off
 * with the reason and always send the link.
 */
export function NewCustomerSheet(): ReactNode {
    const t = useTranslations("Customers");
    const rolesT = useTranslations("Roles");
    const passwordRefusal = useRefusal("customers.impersonate");
    const locale = useLocale() as Locale;
    const closeSheet = useCloseSheet();
    const router = useRouter();
    const create = useCreateCustomer();
    const [successId, setSuccessId] = useState<number | null>(null);

    const {
        register,
        handleSubmit,
        reset,
        setValue,
        watch,
        formState: { errors, isSubmitting, isDirty },
    } = useForm<FormValues>({
        resolver: zodResolver(formSchema),
        defaultValues: { kind: "guest", country_default: "IR", first_name: "", last_name: "", phone: "" },
    });

    const kind = watch("kind");
    const countryDefault = String(watch("country_default") ?? "IR");

    const submit = handleSubmit(async (values) => {
        const isAccount = values.kind === "account";
        const password = isAccount && passwordRefusal === null && values.password ? values.password : undefined;
        const result = await create.mutateAsync({
            first_name: values.first_name,
            last_name: values.last_name,
            email: isAccount ? values.email : undefined,
            password,
            send_password_reset_email: isAccount && password === undefined ? true : undefined,
            phone: values.phone && values.phone.length > 0 ? values.phone : undefined,
            country_default: values.country_default,
        });
        setSuccessId(Number(result.data.id));
        reset({ kind: "guest", country_default: "IR", first_name: "", last_name: "", phone: "" });
    });

    const close = () => closeSheet({ discard: true });

    return (
        <SheetGuard when={isDirty && successId === null && !isSubmitting}>
            <SheetHeader>
                <SheetTitle>{t("new.title")}</SheetTitle>
                <SheetDescription>{t("new.subtitle")}</SheetDescription>
            </SheetHeader>

            {successId !== null ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                    <div className="font-semibold text-heading">{t("new.successTitle")}</div>
                    <div className="text-muted-foreground text-ui">{t("new.successBody")}</div>
                    <div className="flex gap-2 pt-2">
                        <Button
                            variant="primary"
                            onClick={() => {
                                router.push(routes.customers.detail.generate({ id: successId }));
                            }}
                        >
                            {t("new.openProfile")}
                        </Button>
                        <Button variant="outline" onClick={() => setSuccessId(null)}>
                            {t("new.addAnother")}
                        </Button>
                    </div>
                </div>
            ) : (
                <form onSubmit={submit} className="flex flex-1 flex-col gap-4">
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1 text-muted-foreground text-meta">{t("new.kind")}</legend>
                        <RadioGroup
                            value={kind}
                            onValueChange={(v) => setValue("kind", v as "guest" | "account")}
                            className="flex gap-4"
                        >
                            <label htmlFor="customer-kind-guest" className="flex items-center gap-2 text-ui">
                                <Radio id="customer-kind-guest" value="guest" />
                                {t("new.guest")}
                            </label>
                            <label htmlFor="customer-kind-account" className="flex items-center gap-2 text-ui">
                                <Radio id="customer-kind-account" value="account" />
                                {t("new.hasAccount")}
                            </label>
                        </RadioGroup>
                    </fieldset>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <Label htmlFor="first_name">{t("new.firstName")}</Label>
                            <Input id="first_name" {...register("first_name")} />
                            {errors.first_name && <span className="text-danger text-meta">{t("new.required")}</span>}
                        </div>
                        <div className="flex flex-col gap-1">
                            <Label htmlFor="last_name">{t("new.lastName")}</Label>
                            <Input id="last_name" {...register("last_name")} />
                            {errors.last_name && <span className="text-danger text-meta">{t("new.required")}</span>}
                        </div>
                    </div>

                    <div className="flex flex-col gap-1">
                        <Label htmlFor="phone">{t("new.phone")}</Label>
                        <Input id="phone" type="tel" dir="ltr" {...register("phone")} placeholder="+98 912 345 6789" />
                    </div>

                    <div className="flex flex-col gap-1">
                        <Label htmlFor="country_default">{t("new.country")}</Label>
                        <Select value={countryDefault} onValueChange={(v) => setValue("country_default", String(v))}>
                            <SelectTrigger id="country_default">
                                <SelectValue>
                                    {(value) => (typeof value === "string" ? formatCountry(value, locale) : null)}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {["IR", "US", "DE", "GB"].map((code) => (
                                    <SelectItem key={code} value={code}>
                                        {formatCountry(code, locale)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {kind === "account" && (
                        <>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="email">{t("new.email")}</Label>
                                <Input id="email" type="email" {...register("email")} dir="ltr" />
                                {errors.email && <span className="text-danger text-meta">{t("new.invalidEmail")}</span>}
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="password">{t("new.password")}</Label>
                                <Input
                                    id="password"
                                    type="password"
                                    autoComplete="new-password"
                                    {...register("password")}
                                    dir="ltr"
                                    disabled={passwordRefusal !== null}
                                    aria-describedby="password-hint"
                                />
                                {errors.password ? (
                                    <span id="password-hint" className="text-danger text-meta">
                                        {t("new.passwordRule")}
                                    </span>
                                ) : (
                                    <span id="password-hint" className="text-muted-foreground text-meta">
                                        {passwordRefusal === null
                                            ? t("new.passwordHint")
                                            : t("new.linkOnly", {
                                                  requires: rolesT("requires", { role: rolesT(passwordRefusal) }),
                                              })}
                                    </span>
                                )}
                            </div>
                        </>
                    )}

                    <SheetFooter className="mt-auto flex-row justify-end gap-2 sm:flex-row sm:justify-end">
                        <Button type="button" variant="outline" onClick={close} disabled={isSubmitting}>
                            {t("new.cancel")}
                        </Button>
                        <Button variant="primary" type="submit" disabled={isSubmitting}>
                            {t("new.create")}
                        </Button>
                    </SheetFooter>
                </form>
            )}
        </SheetGuard>
    );
}
