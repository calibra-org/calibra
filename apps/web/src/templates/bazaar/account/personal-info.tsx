"use client";

import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { type ProfilePatch, requestEmailChange, updateProfileFields } from "#/actions/account-area";
import type { ShopperProfile } from "#/lib/account-data";
import { localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import {
    formatBirthDate,
    gregorianMonthLength,
    JALALI_MONTHS_FA,
    jalaliMonthLength,
    parseIsoDate,
    toGregorian,
    toIsoDate,
    toJalali,
} from "#/lib/jalali";
import { isValidNationalId } from "#/lib/national-id";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { RadioGroup, Switch } from "../ui/controls";
import { Field, Input } from "../ui/field";
import { Notice } from "../ui/notice";
import { useOverlay } from "../ui/overlay";
import { Select } from "../ui/select";
import { Sheet } from "../ui/sheet";
import { iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

type EditKey = "name" | "nationalId" | "birthDate" | "gender" | "email";

interface DateParts {
    year: number | null;
    month: number | null;
    day: number | null;
}

/**
 * Birthday as day / month / year selects: Jalali for Persian shoppers, Gregorian in English. In and
 * out it is always a Gregorian `YYYY-MM-DD` (what the API stores), or `null` until all three parts
 * are chosen; the day clamps to the month's length.
 */
function BirthDateFields({ value, onChange }: { value: string | null; onChange: (iso: string | null) => void }) {
    const t = useTranslations("personal");
    const locale = useLocale();
    const jalali = locale === "fa";
    const digits = useMemo(() => new Intl.NumberFormat(jalali ? "fa-IR" : "en-US", { useGrouping: false }), [jalali]);
    const [parts, setParts] = useState<DateParts>(() => {
        const g = parseIsoDate(value);
        if (!g) return { year: null, month: null, day: null };
        const d = jalali ? toJalali(g) : g;
        return { year: d.year, month: d.month, day: d.day };
    });
    const [today] = useState(() => new Date());
    const nowG = { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() };
    const maxYear = jalali ? toJalali(nowG).year : nowG.year;
    const minYear = jalali ? 1300 : 1921;
    const monthNames = jalali
        ? JALALI_MONTHS_FA
        : Array.from({ length: 12 }, (_, i) =>
              new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))),
          );
    const lengthOf = (p: DateParts) =>
        p.year && p.month ? (jalali ? jalaliMonthLength(p.year, p.month) : gregorianMonthLength(p.year, p.month)) : 31;

    const update = (next: DateParts) => {
        const length = lengthOf(next);
        const clamped = { ...next, day: next.day && next.day > length ? length : next.day };
        setParts(clamped);
        if (clamped.year && clamped.month && clamped.day) {
            const date = { year: clamped.year, month: clamped.month, day: clamped.day };
            onChange(toIsoDate(jalali ? toGregorian(date) : date));
        } else onChange(null);
    };
    const toValue = (n: number | null) => (n ? String(n) : null);

    return (
        <fieldset className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-2">
            <legend className="mb-1.5 text-body-sm font-bold text-foreground">{t("birthDate")}</legend>
            <Select
                value={toValue(parts.day)}
                placeholder={t("day")}
                onValueChange={(v) => update({ ...parts, day: v ? Number(v) : null })}
                options={Array.from({ length: lengthOf(parts) }, (_, i) => ({
                    value: String(i + 1),
                    label: digits.format(i + 1),
                }))}
            />
            <Select
                value={toValue(parts.month)}
                placeholder={t("month")}
                onValueChange={(v) => update({ ...parts, month: v ? Number(v) : null })}
                options={monthNames.map((name, i) => ({ value: String(i + 1), label: name }))}
            />
            <Select
                value={toValue(parts.year)}
                placeholder={t("year")}
                onValueChange={(v) => update({ ...parts, year: v ? Number(v) : null })}
                options={Array.from({ length: maxYear - minYear + 1 }, (_, i) => {
                    const y = maxYear - i;
                    return { value: String(y), label: digits.format(y) };
                })}
            />
        </fieldset>
    );
}

/** One row of the info list: label, value (or "not set"), badge, and its own edit pencil. */
function InfoRow({
    label,
    value,
    badge,
    editLabel,
    onEdit,
    className,
}: {
    label: string;
    value: ReactNode;
    badge?: ReactNode;
    editLabel?: string;
    onEdit?: () => void;
    className?: string;
}) {
    return (
        <div className={cn("flex min-h-18 items-center gap-3 bg-surface px-4 py-3", className)}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-body-sm text-muted-foreground">{label}</p>
                <div className="flex flex-wrap items-center gap-2 text-body font-medium text-foreground">
                    {value}
                    {badge}
                </div>
            </div>
            {onEdit ? (
                <button
                    type="button"
                    onClick={onEdit}
                    aria-label={editLabel}
                    title={editLabel}
                    className={iconButtonClasses({ size: "md", className: "text-accent-ink hover:bg-accent-soft" })}
                >
                    <Pencil aria-hidden="true" className="size-4.5" />
                </button>
            ) : null}
        </div>
    );
}

/**
 * The newsletter switch, settle-then-persist: the switch flips instantly, one request goes out only
 * after 1.2s without further toggles, and none at all when the shopper lands back on the saved
 * value. A failure snaps back.
 */
function NewsletterSwitch({ committed }: { committed: boolean }) {
    const t = useTranslations("personal");
    const run = useActionRunner();
    const toast = useToast();
    const [pending, setPending] = useState(committed);
    const saved = useRef(committed);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );
    const flip = (next: boolean) => {
        setPending(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(async () => {
            if (next === saved.current) return;
            const res = await run(() => updateProfileFields({ newsletter: next }));
            if (res.ok) {
                saved.current = next;
                toast({ tone: "success", title: next ? t("newsletterOn") : t("newsletterOff") });
            } else {
                setPending(saved.current);
                toast({ tone: "error", title: res.error });
            }
        }, 1200);
    };
    return <Switch checked={pending} onCheckedChange={flip} label={t("newsletter")} description={t("newsletterHint")} />;
}

/**
 * Personal info: identity (name, national ID with checksum, birthday, gender) and contact (the
 * read-only phone, email with a one-time verification link) as list rows, each with a pencil that
 * opens its editor in a sheet; then the newsletter preference.
 */
export function PersonalInfo({ profile }: { profile: ShopperProfile }) {
    const t = useTranslations("personal");
    const tc = useTranslations("common");
    const locale = useLocale();
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const editor = useOverlay<EditKey>();
    /** Which field the sheet edits: kept while it animates out, so its title and form never blank. */
    const editing = editor.payload;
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
        editor.open(key);
    };
    const persist = (patch: ProfilePatch) =>
        startTransition(async () => {
            const res = await run(() => updateProfileFields(patch));
            if (res.ok) {
                toast({ tone: "success", title: t("saved") });
                editor.close();
                router.refresh();
            } else setError(res.error);
        });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        if (editing === "name") persist({ firstName, lastName });
        if (editing === "birthDate") persist({ birthDate });
        if (editing === "gender") persist({ gender });
        if (editing === "nationalId") {
            if (nationalId.trim() !== "" && !isValidNationalId(nationalId)) return setError(t("nationalIdInvalid"));
            persist({ nationalId: nationalId.trim() === "" ? null : nationalId });
        }
        if (editing === "email") {
            startTransition(async () => {
                const res = await run(() => requestEmailChange(email));
                if (res.ok) {
                    toast({
                        tone: "success",
                        title: t("linkSent"),
                        description: t("linkSentBody", { email: res.data.pending_email ?? email }),
                    });
                    editor.close();
                    router.refresh();
                } else setError(res.error);
            });
        }
    };

    const notSet = <span className="font-normal text-muted-foreground">{t("notSet")}</span>;
    const titles: Record<EditKey, string> = {
        name: t("fullName"),
        nationalId: t("nationalId"),
        birthDate: t("birthDate"),
        gender: t("gender"),
        email: t("email"),
    };

    return (
        <div className="flex flex-col gap-5">
            <section aria-labelledby="pi-identity" className="flex flex-col gap-2">
                <h2 id="pi-identity" className="text-title-sm font-bold text-foreground">
                    {t("identity")}
                </h2>
                <div className="grid gap-px overflow-hidden rounded-tile border border-divider bg-divider sm:grid-cols-2">
                    <InfoRow
                        label={t("fullName")}
                        value={[profile.first_name, profile.last_name].filter(Boolean).join(" ") || notSet}
                        editLabel={t("editField", { field: t("fullName") })}
                        onEdit={() => open("name")}
                    />
                    <InfoRow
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
                    />
                    <InfoRow
                        label={t("birthDate")}
                        value={profile.birth_date ? formatBirthDate(profile.birth_date, locale) : notSet}
                        editLabel={t("editField", { field: t("birthDate") })}
                        onEdit={() => open("birthDate")}
                    />
                    <InfoRow
                        label={t("gender")}
                        value={profile.gender ? t(`genders.${profile.gender}`) : notSet}
                        editLabel={t("editField", { field: t("gender") })}
                        onEdit={() => open("gender")}
                    />
                </div>
            </section>

            <section aria-labelledby="pi-contact" className="flex flex-col gap-2">
                <h2 id="pi-contact" className="text-title-sm font-bold text-foreground">
                    {t("contact")}
                </h2>
                <div className="grid gap-px overflow-hidden rounded-tile border border-divider bg-divider sm:grid-cols-2">
                    <InfoRow
                        label={t("phone")}
                        value={
                            profile.phone ? (
                                <bdi dir="ltr" className="tabular-nums">
                                    {localDigits(profile.phone, locale)}
                                </bdi>
                            ) : (
                                notSet
                            )
                        }
                        badge={profile.phone ? <Badge tone="success">{t("verified")}</Badge> : null}
                    />
                    <InfoRow
                        label={t("email")}
                        value={profile.email ? <bdi dir="ltr">{profile.email}</bdi> : notSet}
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
                    />
                </div>
                {profile.pending_email ? (
                    <Notice tone="info">{t("pendingNotice", { email: profile.pending_email })}</Notice>
                ) : null}
                <p className="text-body-sm text-muted-foreground">{t("phoneHint")}</p>
            </section>

            <section aria-labelledby="pi-prefs" className="flex flex-col gap-2">
                <h2 id="pi-prefs" className="text-title-sm font-bold text-foreground">
                    {t("preferences")}
                </h2>
                <div className="rounded-tile border border-divider bg-surface px-4">
                    <NewsletterSwitch committed={profile.newsletter} />
                </div>
            </section>

            <Sheet
                {...editor.props}
                title={editing ? titles[editing] : ""}
                footer={
                    <Button type="submit" form="pi-form" block size="lg" loading={pending}>
                        {editing === "email" ? t("sendLink") : pending ? tc("saving") : tc("save")}
                    </Button>
                }
            >
                <form id="pi-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
                    {editing === "name" ? (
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
                    ) : null}
                    {editing === "nationalId" ? (
                        <Field label={t("nationalId")} htmlFor="pi-nid" hint={t("nationalIdHint")}>
                            <Input
                                id="pi-nid"
                                value={nationalId}
                                onChange={(e) => setNationalId(e.target.value)}
                                inputMode="numeric"
                                dir="ltr"
                                maxLength={14}
                                className="text-start tabular-nums"
                                invalid={Boolean(error)}
                            />
                        </Field>
                    ) : null}
                    {editing === "birthDate" ? <BirthDateFields value={birthDate} onChange={setBirthDate} /> : null}
                    {editing === "gender" ? (
                        <RadioGroup
                            label={t("gender")}
                            variant="cards"
                            value={gender ?? "none"}
                            onValueChange={(v) => setGender(v === "none" ? null : (v as "male" | "female"))}
                            options={(["female", "male", "none"] as const).map((v) => ({ value: v, label: t(`genders.${v}`) }))}
                        />
                    ) : null}
                    {editing === "email" ? (
                        <Field label={t("email")} htmlFor="pi-email" hint={t("emailHint")}>
                            <Input
                                id="pi-email"
                                type="email"
                                dir="ltr"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete="email"
                                enterKeyHint="done"
                                className="text-start"
                                required
                            />
                        </Field>
                    ) : null}
                    {error ? <Notice tone="danger">{error}</Notice> : null}
                </form>
            </Sheet>
        </div>
    );
}
