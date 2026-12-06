"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import * as z from "zod";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { refreshSessionIdentityAction } from "#/lib/auth-actions";
import { formatWithPattern, getActiveDateTimeConfig } from "#/lib/format";
import { useHydrated } from "#/lib/hooks/use-hydrated";
import { useRouter } from "#/lib/i18n/navigation";
import { ProxyError } from "#/lib/queries/api-client";
import { type AdminProfile, useChangePassword, useProfile, useUpdateProfile } from "#/lib/queries/profile";
import { cn } from "#/lib/utils";
import { SettingsSaveButton, SettingsSaveScope, useSettingsSave } from "#/views/settings/settings-save";

import { AvatarField } from "./avatar-field";

const detailsSchema = z.object({
    display_name: z.string().trim().max(120),
    email: z.string().trim().email(),
    phone: z.string().trim().max(32),
});
type DetailsValues = z.infer<typeof detailsSchema>;

const passwordSchema = z
    .object({
        current_password: z.string().min(1),
        password: z.string().min(8).max(200),
        password_confirmation: z.string(),
        revoke_other_sessions: z.boolean(),
    })
    .refine((v) => v.password === v.password_confirmation, { path: ["password_confirmation"], message: "mismatch" })
    .refine((v) => v.password !== v.current_password, { path: ["password"], message: "unchanged" });
type PasswordValues = z.infer<typeof passwordSchema>;

/** The `field` an API error points at (`{ errors: [{ field }] }` or a VineJS `{ errors: [{ field }] }`). */
function errorField(error: unknown): string | null {
    if (!(error instanceof ProxyError)) return null;
    const body = error.body as { errors?: { field?: string }[] } | undefined;
    return body?.errors?.[0]?.field ?? null;
}

/**
 * The signed-in admin's profile: identity details (display name, email, phone) and a password
 * change that signs other devices out by default. Saving details also refreshes the name + email
 * cached in the session cookie, so the topbar updates without a re-login.
 */
export function ProfileView() {
    const t = useTranslations("Profile");
    const profile = useProfile();
    /** The shell's account menu may fill the profile cache before this page hydrates; match the server HTML first. */
    const hydrated = useHydrated();
    const data = hydrated ? profile.data : undefined;

    return (
        <SettingsSaveScope>
            <section className={cn(RECORD_WIDTH.single, RECORD_STACK)}>
                <RecordHeader
                    title={t("title")}
                    subtitle={t("subtitle")}
                    primaryAction={<SettingsSaveButton label={t("save")} />}
                />
                <RecordCard title={t("details.title")} description={t("details.description")}>
                    {data === undefined && !profile.isError && (
                        <div className="flex flex-col gap-4" aria-busy="true">
                            <Skeleton className="h-16 w-full" />
                            <Skeleton className="h-9 w-full" />
                            <Skeleton className="h-9 w-full" />
                        </div>
                    )}
                    {data !== undefined && (
                        <>
                            <AvatarField profile={data} />
                            <DetailsForm profile={data} />
                        </>
                    )}
                    {profile.isError && <p className="text-danger text-ui">{t("loadFailed")}</p>}
                </RecordCard>
                <RecordCard title={t("password.title")} description={t("password.description")}>
                    <PasswordForm />
                </RecordCard>
                {data !== undefined && <AccountFacts profile={data} />}
            </section>
        </SettingsSaveScope>
    );
}

/** The details form the page header's Save submits (the password card keeps its own, secondary, submit). */
const DETAILS_FORM_ID = "profile-details-form";

function DetailsForm({ profile }: { profile: AdminProfile }) {
    const t = useTranslations("Profile");
    const router = useRouter();
    const update = useUpdateProfile();
    const {
        register,
        handleSubmit,
        reset,
        setError,
        formState: { errors, isDirty, isSubmitting },
    } = useForm<DetailsValues>({
        resolver: zodResolver(detailsSchema),
        defaultValues: { display_name: profile.display_name ?? "", email: profile.email ?? "", phone: profile.phone ?? "" },
    });

    useEffect(() => {
        reset({ display_name: profile.display_name ?? "", email: profile.email ?? "", phone: profile.phone ?? "" });
    }, [profile, reset]);

    useSettingsSave({
        formId: DETAILS_FORM_ID,
        dirty: isDirty,
        canSave: isDirty && !isSubmitting,
        isSaving: isSubmitting,
        onDiscard: reset,
    });

    const submit = handleSubmit(async (values) => {
        try {
            const { data } = await update.mutateAsync({
                display_name: values.display_name.length > 0 ? values.display_name : null,
                email: values.email.length > 0 ? values.email : undefined,
                phone: values.phone.length > 0 ? values.phone : null,
            });
            await refreshSessionIdentityAction({
                email: data.email ?? values.email,
                displayName: data.display_name ?? data.email ?? values.email,
            });
            router.refresh();
            toast.add({ title: t("details.saved"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            const field = errorField(error);
            if (field === "email" || field === "phone") {
                setError(field, { message: t(`details.errors.${field}`) });
                return;
            }
            toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
        }
    });

    return (
        <form id={DETAILS_FORM_ID} onSubmit={submit} className="grid gap-4" noValidate>
            <div className="grid gap-2">
                <Label htmlFor="profile-display-name">{t("details.displayName")}</Label>
                <Input id="profile-display-name" autoComplete="name" {...register("display_name")} />
                <p className="text-muted-foreground text-meta">{t("details.displayNameHint")}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                    <Label htmlFor="profile-email">{t("details.email")}</Label>
                    <Input
                        id="profile-email"
                        type="email"
                        dir="ltr"
                        autoComplete="email"
                        aria-invalid={errors.email !== undefined}
                        {...register("email")}
                    />
                    {errors.email && (
                        <p className="text-danger text-meta">{errors.email.message || t("details.errors.emailFormat")}</p>
                    )}
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="profile-phone">{t("details.phone")}</Label>
                    <Input
                        id="profile-phone"
                        type="tel"
                        dir="ltr"
                        autoComplete="tel"
                        placeholder={t("details.phonePlaceholder")}
                        aria-invalid={errors.phone !== undefined}
                        {...register("phone")}
                    />
                    {errors.phone && <p className="text-danger text-meta">{errors.phone.message}</p>}
                </div>
            </div>
        </form>
    );
}

function PasswordForm() {
    const t = useTranslations("Profile.password");
    const change = useChangePassword();
    const {
        register,
        handleSubmit,
        reset,
        setError,
        setValue,
        control,
        formState: { errors, isSubmitting },
    } = useForm<PasswordValues>({
        resolver: zodResolver(passwordSchema),
        defaultValues: { current_password: "", password: "", password_confirmation: "", revoke_other_sessions: true },
    });
    const revoke = useWatch({ control, name: "revoke_other_sessions" });

    const submit = handleSubmit(async (values) => {
        try {
            const { data } = await change.mutateAsync(values);
            reset();
            toast.add({
                title: t("changed"),
                description: data.revoked_sessions > 0 ? t("revoked", { count: data.revoked_sessions }) : undefined,
                timeout: 4000,
                data: { tone: "success" },
            });
        } catch (error) {
            const field = errorField(error);
            if (field === "current_password") {
                setError("current_password", { message: t("errors.current") });
                return;
            }
            toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
        }
    });

    const message = (key: keyof PasswordValues): string | null => {
        const issue = errors[key];
        if (issue === undefined) return null;
        if (issue.message === "mismatch") return t("errors.mismatch");
        if (issue.message === "unchanged") return t("errors.unchanged");
        if (key === "password") return t("errors.length");
        return issue.message || t("errors.required");
    };

    return (
        <form onSubmit={submit} className="grid gap-4" noValidate>
            <div className="grid gap-2 sm:max-w-sm">
                <Label htmlFor="profile-current-password">{t("current")}</Label>
                <Input
                    id="profile-current-password"
                    type="password"
                    dir="ltr"
                    autoComplete="current-password"
                    aria-invalid={errors.current_password !== undefined}
                    {...register("current_password")}
                />
                {message("current_password") && <p className="text-danger text-meta">{message("current_password")}</p>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                    <Label htmlFor="profile-new-password">{t("new")}</Label>
                    <Input
                        id="profile-new-password"
                        type="password"
                        dir="ltr"
                        autoComplete="new-password"
                        aria-invalid={errors.password !== undefined}
                        {...register("password")}
                    />
                    {message("password") && <p className="text-danger text-meta">{message("password")}</p>}
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="profile-confirm-password">{t("confirm")}</Label>
                    <Input
                        id="profile-confirm-password"
                        type="password"
                        dir="ltr"
                        autoComplete="new-password"
                        aria-invalid={errors.password_confirmation !== undefined}
                        {...register("password_confirmation")}
                    />
                    {message("password_confirmation") && (
                        <p className="text-danger text-meta">{message("password_confirmation")}</p>
                    )}
                </div>
            </div>
            <SettingRow
                htmlFor="profile-revoke-others"
                label={t("revokeOthers")}
                hint={t("revokeOthersHint")}
                control={
                    <Switch
                        id="profile-revoke-others"
                        checked={revoke}
                        onCheckedChange={(checked) => setValue("revoke_other_sessions", checked)}
                    />
                }
            />
            <div className="flex justify-start">
                <Button variant="secondary" type="submit" disabled={isSubmitting} isLoading={isSubmitting}>
                    {t("submit")}
                </Button>
            </div>
        </form>
    );
}

function AccountFacts({ profile }: { profile: AdminProfile }) {
    const t = useTranslations("Profile.facts");
    const locale = useLocale() as Locale;
    /** Date and time joined by a localized connector ("۷ آذر ۱۴۰۵، ساعت ۱۸:۳۷") instead of running together. */
    const format = (iso: string | null | undefined) => {
        if (iso === null || iso === undefined) return "—";
        const { dateFormat, timeFormat } = getActiveDateTimeConfig();
        return t("dateTime", {
            date: formatWithPattern(iso, dateFormat, locale),
            time: formatWithPattern(iso, timeFormat, locale),
        });
    };
    return (
        <RecordCard title={t("title")}>
            <KeyValueList>
                <KeyValue label={t("lastLogin")} value={format(profile.last_login_at)} />
                <KeyValue label={t("memberSince")} value={format(profile.created_at)} />
            </KeyValueList>
        </RecordCard>
    );
}
