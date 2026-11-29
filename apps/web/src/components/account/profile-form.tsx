"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { updateProfile } from "#/actions/account";
import { Button } from "#/components/ui/button";
import { Field, Input } from "#/components/ui/field";
import { Notice } from "#/components/ui/misc";

/** Edit the shopper's name. The phone is the sign-in identity and is shown read-only. */
export function ProfileForm({ firstName, lastName, phone }: { firstName: string; lastName: string; phone: string | null }) {
    const t = useTranslations("account");
    const tc = useTranslations("common");
    const [pending, startTransition] = useTransition();
    const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(async () => {
            const res = await updateProfile({
                firstName: String(data.get("firstName") ?? ""),
                lastName: String(data.get("lastName") ?? ""),
            });
            setResult(res.ok ? { ok: true, message: t("profileSaved") } : { ok: false, message: res.error });
        });
    };
    return (
        <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("firstName")} htmlFor="p-first">
                    <Input
                        id="p-first"
                        name="firstName"
                        required
                        maxLength={80}
                        defaultValue={firstName}
                        autoComplete="given-name"
                    />
                </Field>
                <Field label={t("lastName")} htmlFor="p-last">
                    <Input
                        id="p-last"
                        name="lastName"
                        required
                        maxLength={80}
                        defaultValue={lastName}
                        autoComplete="family-name"
                    />
                </Field>
                <Field label={t("phone")} htmlFor="p-phone">
                    <Input id="p-phone" value={phone ?? ""} readOnly dir="ltr" className="bg-muted text-start" />
                </Field>
            </div>
            {result ? <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice> : null}
            <Button type="submit" loading={pending}>
                {pending ? tc("saving") : tc("save")}
            </Button>
        </form>
    );
}
