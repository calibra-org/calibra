"use client";

import { cn } from "@calibra/shared";
import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from "react";

import { type ProfilePatch, requestEmailChange, updateProfileFields } from "#/actions/account-area";
import { BirthDateInput } from "#/components/account/birth-date-input";
import { Button } from "#/components/ui/button";
import { Field, Input, RadioCard } from "#/components/ui/field";
import { Badge, Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import type { ShopperProfile } from "#/lib/account-data";
import { localDigits } from "#/lib/format";
import { formatBirthDate } from "#/lib/jalali";
import { isValidNationalId } from "#/lib/national-id";
import { useActionRunner } from "#/lib/use-action";

type EditKey = "name" | "nationalId" | "birthDate" | "gender" | "email";

/** One cell of the info grid: label, value (or "not set"), and its own edit pencil. */
function InfoCell({
    label,
    value,
    badge,
    editLabel,
    onEdit,
    editing,
    children,
    className,
}: {
    label: string;
    value: ReactNode;
    badge?: ReactNode;
    editLabel?: string;
    onEdit?: () => void;
    editing: boolean;
    children?: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("border-border p-4", editing && "bg-muted/40", className)}>
            <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-bold text-foreground">{label}</p>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        {value}
                        {badge}
                    </div>
                </div>
                {onEdit && !editing ? (
                    <button
                        type="button"
                        onClick={onEdit}
                        aria-label={editLabel}
                        className="grid size-9 shrink-0 place-items-center rounded-lg text-accent-ink transition hover:bg-accent-soft"
                    >
                        <Pencil aria-hidden="true" className="size-4" />
                    </button>
                ) : null}
            </div>
            {editing ? <div className="mt-3">{children}</div> : null}
        </div>
    );
}

function EditorActions({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
    const tc = useTranslations("common");
    return (
        <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm" loading={pending}>
                {pending ? tc("saving") : tc("save")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={pending}>
                {tc("cancel")}
            </Button>
        </div>
    );
}

/**
 * The newsletter switch, settle-then-persist: the switch flips instantly, and only once the shopper
 * stops toggling (1.2s quiet) does a single request go out — and none at all when they land back on
 * the saved value. On failure it snaps back to the saved value.
 */
function NewsletterSwitch({ committed }: { committed: boolean }) {
    const t = useTranslations("personal");
    const run = useActionRunner();
    const toast = useToast();
    const [pending, setPending] = useState(committed);
    const [saved, setSaved] = useState(committed);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    const flip = () => {
        const next = !pending;
        setPending(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(async () => {
            if (next === saved) return;
            const res = await run(() => updateProfileFields({ newsletter: next }));
            if (res.ok) {
                setSaved(next);
                toast({ tone: "success", title: next ? t("newsletterOn") : t("newsletterOff") });
            } else {
                setPending(saved);
                toast({ tone: "error", title: res.error });
            }
        }, 1200);
    };

    return (
        <button
            type="button"
            role="switch"
            aria-checked={pending}
            aria-label={t("newsletter")}
            onClick={flip}
            className={cn(
                "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none",
                pending ? "bg-accent" : "bg-border-strong",
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "inline-block size-5 rounded-full bg-surface shadow-xs transition-transform",
                    pending ? "translate-x-6 rtl:-translate-x-6" : "translate-x-1 rtl:-translate-x-1",
                )}
            />
        </button>
    );
}

/**
 * Personal info, Digikala-style: a grid of fields, each with its own pencil that opens an inline
 * editor (name, national ID with checksum, Jalali/Gregorian birthday, gender, email with a one-time
 * verification link). The phone is the sign-in identity and stays read-only.
 */
export function PersonalInfo({ profile }: { profile: ShopperProfile }) {
    const t = useTranslations("personal");
    const locale = useLocale();
    const run = useActionRunner();
    const toast = useToast();
    const [editing, setEditing] = useState<EditKey | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const [firstName, setFirstName] = useState(profile.first_name);
    const [lastName, setLastName] = useState(profile.last_name);
    const [nationalId, setNationalId] = useState(profile.national_id ?? "");
    const [birthDate, setBirthDate] = useState<string | null>(profile.birth_date);
    const [gender, setGender] = useState<"male" | "female" | null>(profile.gender);
    const [email, setEmail] = useState(profile.pending_email ?? profile.email ?? "");

    const open = (key: EditKey) => {
        setError(null);
        setEditing(key);
    };
    const close = () => {
        setError(null);
        setEditing(null);
    };

    const save = (patch: ProfilePatch) => (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
            const res = await run(() => updateProfileFields(patch));
            if (res.ok) {
                toast({ tone: "success", title: t("saved") });
                setEditing(null);
            } else {
                setError(res.error);
            }
        });
    };

    const submitNationalId = (event: FormEvent) => {
        if (nationalId.trim() !== "" && !isValidNationalId(nationalId)) {
            event.preventDefault();
            setError(t("nationalIdInvalid"));
            return;
        }
        save({ nationalId: nationalId.trim() === "" ? null : nationalId })(event);
    };

    const submitEmail = (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
            const res = await run(() => requestEmailChange(email));
            if (res.ok) {
                toast({
                    tone: "success",
                    title: t("linkSent"),
                    body: t("linkSentBody", { email: res.data.pending_email ?? email }),
                });
                setEditing(null);
            } else {
                setError(res.error);
            }
        });
    };

    const notSet = <span className="text-muted-foreground/80">{t("notSet")}</span>;
    const errorNotice = error ? (
        <Notice tone="danger" className="mt-3">
            {error}
        </Notice>
    ) : null;

    return (
        <div className="space-y-8">
            <section aria-labelledby="identity" className="space-y-3">
                <h2 id="identity" className="text-base font-bold text-foreground">
                    {t("identity")}
                </h2>
                <div className="grid overflow-hidden rounded-xl border border-border sm:grid-cols-2 [&>*]:border-b sm:[&>*:nth-child(even)]:border-e">
                    <InfoCell
                        label={t("fullName")}
                        value={[profile.first_name, profile.last_name].filter(Boolean).join(" ") || notSet}
                        editLabel={t("editField", { field: t("fullName") })}
                        onEdit={() => open("name")}
                        editing={editing === "name"}
                        className="sm:col-span-2 sm:border-e-0"
                    >
                        <form onSubmit={save({ firstName, lastName })} noValidate>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field label={t("firstName")} htmlFor="pi-first">
                                    <Input
                                        id="pi-first"
                                        value={firstName}
                                        onChange={(e) => setFirstName(e.target.value)}
                                        required
                                        maxLength={80}
                                        autoComplete="given-name"
                                    />
                                </Field>
                                <Field label={t("lastName")} htmlFor="pi-last">
                                    <Input
                                        id="pi-last"
                                        value={lastName}
                                        onChange={(e) => setLastName(e.target.value)}
                                        required
                                        maxLength={80}
                                        autoComplete="family-name"
                                    />
                                </Field>
                            </div>
                            {errorNotice}
                            <EditorActions pending={pending} onCancel={close} />
                        </form>
                    </InfoCell>
                    <InfoCell
                        label={t("nationalId")}
                        value={
                            profile.national_id ? (
                                <span className="tabular-nums">{localDigits(profile.national_id, locale)}</span>
                            ) : (
                                notSet
                            )
                        }
                        editLabel={t("editField", { field: t("nationalId") })}
                        onEdit={() => open("nationalId")}
                        editing={editing === "nationalId"}
                    >
                        <form onSubmit={submitNationalId} noValidate>
                            <Field label={t("nationalId")} htmlFor="pi-nid" hint={t("nationalIdHint")}>
                                <Input
                                    id="pi-nid"
                                    value={nationalId}
                                    onChange={(e) => setNationalId(e.target.value)}
                                    inputMode="numeric"
                                    dir="ltr"
                                    maxLength={14}
                                    className="text-start tabular-nums"
                                    aria-invalid={error ? true : undefined}
                                />
                            </Field>
                            {errorNotice}
                            <EditorActions pending={pending} onCancel={close} />
                        </form>
                    </InfoCell>
                    <InfoCell
                        label={t("birthDate")}
                        value={profile.birth_date ? formatBirthDate(profile.birth_date, locale) : notSet}
                        editLabel={t("editField", { field: t("birthDate") })}
                        onEdit={() => open("birthDate")}
                        editing={editing === "birthDate"}
                    >
                        <form onSubmit={save({ birthDate })} noValidate>
                            <BirthDateInput id="pi-birth" value={birthDate} onChange={setBirthDate} />
                            {errorNotice}
                            <EditorActions pending={pending} onCancel={close} />
                        </form>
                    </InfoCell>
                    <InfoCell
                        label={t("gender")}
                        value={profile.gender ? t(`genders.${profile.gender}`) : notSet}
                        editLabel={t("editField", { field: t("gender") })}
                        onEdit={() => open("gender")}
                        editing={editing === "gender"}
                    >
                        <form onSubmit={save({ gender })} noValidate>
                            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("gender")}>
                                {(["female", "male", null] as const).map((value) => (
                                    <RadioCard
                                        key={value ?? "none"}
                                        name="gender"
                                        checked={gender === value}
                                        onChange={() => setGender(value)}
                                        className="p-3"
                                    >
                                        <span className="text-sm">{value ? t(`genders.${value}`) : t("genders.none")}</span>
                                    </RadioCard>
                                ))}
                            </div>
                            {errorNotice}
                            <EditorActions pending={pending} onCancel={close} />
                        </form>
                    </InfoCell>
                </div>
            </section>

            <section aria-labelledby="contact" className="space-y-3">
                <h2 id="contact" className="text-base font-bold text-foreground">
                    {t("contact")}
                </h2>
                <div className="grid overflow-hidden rounded-xl border border-border sm:grid-cols-2 [&>*]:border-b sm:[&>*:nth-child(odd)]:border-e">
                    <InfoCell
                        label={t("phone")}
                        value={
                            profile.phone ? (
                                <span dir="ltr" className="tabular-nums">
                                    {localDigits(profile.phone, locale)}
                                </span>
                            ) : (
                                notSet
                            )
                        }
                        badge={profile.phone ? <Badge tone="success">{t("verified")}</Badge> : null}
                        editing={false}
                    />
                    <InfoCell
                        label={t("email")}
                        value={profile.email ? <span dir="ltr">{profile.email}</span> : notSet}
                        badge={
                            profile.pending_email ? (
                                <Badge tone="warning">{t("awaitingVerification")}</Badge>
                            ) : profile.email ? (
                                <Badge tone={profile.email_verified ? "success" : "warning"}>
                                    {profile.email_verified ? t("verified") : t("unverified")}
                                </Badge>
                            ) : null
                        }
                        editLabel={t("editField", { field: t("email") })}
                        onEdit={() => open("email")}
                        editing={editing === "email"}
                    >
                        <form onSubmit={submitEmail} noValidate>
                            <Field label={t("email")} htmlFor="pi-email" hint={t("emailHint")}>
                                <Input
                                    id="pi-email"
                                    type="email"
                                    dir="ltr"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    autoComplete="email"
                                    className="text-start"
                                    required
                                />
                            </Field>
                            {errorNotice}
                            <div className="mt-3 flex gap-2">
                                <Button type="submit" size="sm" loading={pending}>
                                    {t("sendLink")}
                                </Button>
                                <Button type="button" size="sm" variant="ghost" onClick={close} disabled={pending}>
                                    {t("cancelEdit")}
                                </Button>
                            </div>
                        </form>
                    </InfoCell>
                </div>
                {profile.pending_email ? (
                    <Notice tone="info">{t("pendingNotice", { email: profile.pending_email })}</Notice>
                ) : null}
                <p className="text-xs text-muted-foreground">{t("phoneHint")}</p>
            </section>

            <section aria-labelledby="prefs" className="space-y-3">
                <h2 id="prefs" className="text-base font-bold text-foreground">
                    {t("preferences")}
                </h2>
                <div className="flex items-center gap-4 rounded-xl border border-border p-4">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-foreground">{t("newsletter")}</p>
                        <p className="text-sm text-muted-foreground">{t("newsletterHint")}</p>
                    </div>
                    <NewsletterSwitch committed={profile.newsletter} />
                </div>
            </section>
        </div>
    );
}
