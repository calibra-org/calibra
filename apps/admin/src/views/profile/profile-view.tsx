"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import * as z from "zod";

import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { refreshSessionIdentityAction } from "#/lib/auth-actions";
import { useHydrated } from "#/lib/hooks/use-hydrated";
import { useAccountRouter } from "#/lib/i18n/navigation";
import {
    type AdminProfile,
    type ContactKind,
    useChangePassword,
    useProfile,
    useReauth,
    useReauthCode,
    useUpdateProfile,
} from "#/lib/queries/profile";
import { cn } from "#/lib/utils";
import { SettingsSaveButton, SettingsSaveScope, useSettingsSave } from "#/views/settings/settings-save";

import { AvatarField } from "./avatar-field";
import { ContactChange } from "./contact-change";
import { apiErrorCode, apiErrorField } from "./errors";

const detailsSchema = z.object({
    display_name: z.string().trim().max(120),
    locale: z.enum(["fa", "en"]),
});
type DetailsValues = z.infer<typeof detailsSchema>;

const passwordSchema = z
    .object({
        current_password: z.string(),
        password: z.string().min(8).max(200),
        password_confirmation: z.string(),
    })
    .refine((v) => v.password === v.password_confirmation, { path: ["password_confirmation"], message: "mismatch" })
    .refine((v) => v.password !== v.current_password, { path: ["password"], message: "unchanged" });
type PasswordValues = z.infer<typeof passwordSchema>;

/**
 * The signed-in person's account page (`/account`, `docs/multi-workspace.md` §5.2.6): one profile
 * for every shop they belong to. Name, language and photo save at once; email and phone change in
 * two steps (the current password, then a code sent to the new address); a password change signs
 * every other session out. Saving the name re-stamps the identity cached in the session cookie, so
 * the top bar updates without a new sign-in.
 */
export function ProfileView({
    addEmail = false,
}: {
    /** `?add=email`: the setup guide's step, with the email form already open. */ addEmail?: boolean;
}) {
    const t = useTranslations("Profile");
    const profile = useProfile();
    /** Match the server HTML first: the cache may fill before this page hydrates. */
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
                <p className="rounded-md bg-info-subtle px-3 py-2 text-info text-ui">{t("everyShop")}</p>
                <RecordCard title={t("details.title")} description={t("details.description")}>
                    {data === undefined && !profile.isError && (
                        <div className="flex flex-col gap-4" aria-busy="true">
                            <Skeleton className="h-16 w-full" />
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
                {data !== undefined && (
                    <RecordCard title={t("contact.title")} description={t("contact.description")}>
                        <div className="flex flex-col divide-y divide-border">
                            <ContactRow kind="email" profile={data} startOpen={addEmail} />
                            <ContactRow kind="phone" profile={data} />
                        </div>
                    </RecordCard>
                )}
                <RecordCard title={t("password.title")} description={t("password.description")}>
                    <PasswordForm hasPhone={data?.phone_verified === true} />
                </RecordCard>
            </section>
        </SettingsSaveScope>
    );
}

/** The details form the page header's Save submits. */
const DETAILS_FORM_ID = "profile-details-form";

function DetailsForm({ profile }: { profile: AdminProfile }) {
    const t = useTranslations("Profile");
    const router = useAccountRouter();
    const update = useUpdateProfile();
    const defaults = (): DetailsValues => ({ display_name: profile.display_name ?? "", locale: profile.locale });
    const {
        register,
        handleSubmit,
        reset,
        control,
        formState: { isDirty, isSubmitting },
    } = useForm<DetailsValues>({ resolver: zodResolver(detailsSchema), defaultValues: defaults() });

    useEffect(() => {
        reset({ display_name: profile.display_name ?? "", locale: profile.locale });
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
                locale: values.locale,
            });
            await refreshSessionIdentityAction({
                email: data.email ?? "",
                displayName: data.display_name ?? data.email ?? data.phone ?? `#${data.id}`,
            });
            router.refresh();
            toast.add({ title: t("details.saved"), timeout: 2500, data: { tone: "success" } });
        } catch {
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
            <div className="grid gap-2">
                <span className="font-medium text-foreground text-ui" id="profile-locale-label">
                    {t("details.language")}
                </span>
                <Controller
                    control={control}
                    name="locale"
                    render={({ field }) => (
                        <SegmentedControl
                            aria-labelledby="profile-locale-label"
                            value={field.value}
                            onValueChange={(value) => field.onChange(value as DetailsValues["locale"])}
                            className="w-fit"
                        >
                            <SegmentedControlItem value="fa">{t("details.languages.fa")}</SegmentedControlItem>
                            <SegmentedControlItem value="en">{t("details.languages.en")}</SegmentedControlItem>
                        </SegmentedControl>
                    )}
                />
                <p className="text-muted-foreground text-meta">{t("details.languageHint")}</p>
            </div>
        </form>
    );
}

/**
 * One contact (email or phone): the current value, whether it is verified, and the two-step change.
 * An unverified address offers «Verify» first, which runs the same two steps on the current value.
 */
function ContactRow({ kind, profile, startOpen = false }: { kind: ContactKind; profile: AdminProfile; startOpen?: boolean }) {
    const t = useTranslations("Profile.contact");
    const value = kind === "email" ? profile.email : profile.phone;
    const verified = kind === "email" ? profile.email_verified : profile.phone_verified;
    const [mode, setMode] = useState<"verify" | "change" | null>(() => {
        if (!startOpen || verified) return null;
        return value ? "verify" : "change";
    });
    const close = () => setMode(null);
    const rowRef = useRef<HTMLDivElement>(null);
    /** Opened from the setup guide: bring the form into view, it sits below the fold on a phone. */
    useEffect(() => {
        if (startOpen) rowRef.current?.scrollIntoView({ block: "center" });
    }, [startOpen]);
    const smsProof = (): "offered" | "preferred" | undefined => {
        if (kind !== "email" || !profile.phone_verified) return undefined;
        /** No email yet means the account was opened by SMS: its password was made up and never shown. */
        return profile.email ? "offered" : "preferred";
    };
    return (
        <div ref={rowRef} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-foreground text-ui">{t(`${kind}.label`)}</span>
                    <span className="flex items-center gap-2 text-muted-foreground text-ui">
                        {value ? <bdi dir="ltr">{value}</bdi> : t(`${kind}.none`)}
                        {value ? (
                            <Badge variant="outline" tone={verified ? "success" : "warning"} dot>
                                {verified ? t("verified") : t("unverified")}
                            </Badge>
                        ) : null}
                    </span>
                </div>
                {mode === null && (
                    <div className="flex flex-wrap gap-2">
                        {value && !verified ? (
                            <Button size="sm" variant="primary" onClick={() => setMode("verify")}>
                                {t(`${kind}.verify`)}
                            </Button>
                        ) : null}
                        <Button size="sm" onClick={() => setMode("change")}>
                            {value ? t(`${kind}.change`) : t(`${kind}.add`)}
                        </Button>
                    </div>
                )}
            </div>
            {mode !== null && (
                <ContactChange
                    key={mode}
                    kind={kind}
                    current={mode === "verify" ? value : null}
                    smsProof={smsProof()}
                    onDone={() => {
                        close();
                        toast.add({ title: t(`${kind}.saved`), timeout: 2500, data: { tone: "success" } });
                    }}
                    onCancel={close}
                />
            )}
        </div>
    );
}

/**
 * The password change. The current password proves it is you; an account that signed up by SMS and
 * never set one (or forgot it) proves it with a code to its verified phone instead, which becomes a
 * five-minute re-auth token. Every other session of the account is signed out.
 */
function PasswordForm({ hasPhone }: { hasPhone: boolean }) {
    const t = useTranslations("Profile.password");
    const change = useChangePassword();
    const reauth = useReauth();
    const sendCode = useReauthCode();
    const [proof, setProof] = useState<"password" | "code">("password");
    const [code, setCode] = useState("");
    const [codeSent, setCodeSent] = useState(false);
    const [codeError, setCodeError] = useState<string | null>(null);
    const {
        register,
        handleSubmit,
        reset,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<PasswordValues>({
        resolver: zodResolver(passwordSchema),
        defaultValues: { current_password: "", password: "", password_confirmation: "" },
    });

    const submit = handleSubmit(async (values) => {
        setCodeError(null);
        try {
            if (proof === "password") {
                if (values.current_password.length === 0) {
                    setError("current_password", { message: t("errors.required") });
                    return;
                }
                await change.mutateAsync({
                    current_password: values.current_password,
                    password: values.password,
                    password_confirmation: values.password_confirmation,
                });
            } else {
                const token = await reauth.mutateAsync({ code: code.trim() }).catch((error: unknown) => {
                    setCodeError(apiErrorCode(error) === "E_REAUTH_CODE_INVALID" ? t("errors.code") : t("failed"));
                    return null;
                });
                if (token === null) return;
                await change.mutateAsync({
                    reauth_token: token.data.reauth_token,
                    password: values.password,
                    password_confirmation: values.password_confirmation,
                });
            }
            reset();
            setCode("");
            setCodeSent(false);
            toast.add({ title: t("changed"), description: t("othersSignedOut"), timeout: 4000, data: { tone: "success" } });
        } catch (error) {
            if (apiErrorField(error) === "current_password") {
                setError("current_password", { message: t("errors.current") });
                return;
            }
            toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
        }
    });

    const requestCode = async () => {
        setCodeError(null);
        try {
            await sendCode.mutateAsync();
            setCodeSent(true);
        } catch (error) {
            setCodeError(apiErrorCode(error) === "E_REAUTH_PHONE_REQUIRED" ? t("errors.noPhone") : t("errors.send"));
        }
    };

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
            {proof === "password" ? (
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
                    {hasPhone && (
                        <Button
                            variant="link"
                            size="sm"
                            type="button"
                            className="justify-self-start px-0"
                            onClick={() => setProof("code")}
                        >
                            {t("useCode")}
                        </Button>
                    )}
                </div>
            ) : (
                <div className="grid gap-2 sm:max-w-sm">
                    <Label htmlFor="profile-reauth-code">{t("code")}</Label>
                    <div className="flex gap-2">
                        <Input
                            id="profile-reauth-code"
                            inputMode="numeric"
                            dir="ltr"
                            autoComplete="one-time-code"
                            value={code}
                            onChange={(event) => setCode(event.target.value)}
                            aria-invalid={codeError !== null}
                        />
                        <Button type="button" onClick={requestCode} isLoading={sendCode.isPending} disabled={sendCode.isPending}>
                            {codeSent ? t("resendCode") : t("sendCode")}
                        </Button>
                    </div>
                    {codeSent && codeError === null && <p className="text-muted-foreground text-meta">{t("codeSent")}</p>}
                    {codeError !== null && <p className="text-danger text-meta">{codeError}</p>}
                    <Button
                        variant="link"
                        size="sm"
                        type="button"
                        className="justify-self-start px-0"
                        onClick={() => setProof("password")}
                    >
                        {t("usePassword")}
                    </Button>
                </div>
            )}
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
            <p className="text-muted-foreground text-meta">{t("othersHint")}</p>
            <div className="flex justify-start">
                <Button type="submit" disabled={isSubmitting} isLoading={isSubmitting}>
                    {t("submit")}
                </Button>
            </div>
        </form>
    );
}
