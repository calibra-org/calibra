"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Code } from "#/components/Code";
import { Field } from "#/components/Panel";
import { ShopStatusCell } from "#/components/shop/ShopCells";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Copy, KeyRound, TriangleAlert } from "#/icons";
import { accountLabel } from "#/lib/accounts";
import { ApiError } from "#/lib/api-client";
import { copyText } from "#/lib/clipboard";
import { fieldErrors, serverMessage } from "#/lib/errors";
import { formatDateTime, formatGrouped } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useAccount, useResetAccountCredentials, useUpdateAccount } from "#/lib/queries";
import { routes } from "#/lib/routes";
import { SheetFrame, SheetLoading, SheetNotFound } from "#/lib/sheets";
import type { MemberRole, PlatformAccountDetail } from "#/lib/types";

import { accountSheet } from "./account-sheet-definition";

type AccountsT = ReturnType<typeof useTranslations<"Accounts">>;

const ROLE_TONE: Record<MemberRole, PillTone> = { owner: "info", admin: "success", staff: "neutral" };

/**
 * The account sheet (`docs/multi-workspace.md` §3.10): one global staff account with every shop it
 * belongs to (closed ones included), its self-serve shop limit (used against the default or the
 * operator's override), deactivation, and a password reset that signs it out of every shop.
 */
export function AccountSheet(): ReactNode {
    const target = accountSheet.useParams();
    if (target === null) return <SheetNotFound />;
    return <AccountDetail id={target.id} />;
}

function AccountDetail({ id }: { id: number }) {
    const t = useTranslations("Accounts");
    const tc = useTranslations("Common");
    const account = useAccount(id);
    if (account.isPending) return <SheetLoading />;
    if (account.isError) {
        if (account.error instanceof ApiError && account.error.status === 404) return <SheetNotFound />;
        return (
            <SheetFrame title={t("title")}>
                <div className="flex flex-col items-start gap-3 text-sm">
                    <span className="inline-flex items-center gap-2 text-danger">
                        <TriangleAlert className="size-4" aria-hidden="true" />
                        {tc("errorTitle")}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => account.refetch()}>
                        {tc("retry")}
                    </Button>
                </div>
            </SheetFrame>
        );
    }
    return <AccountBody account={account.data} t={t} />;
}

function AccountBody({ account, t }: { account: PlatformAccountDetail; t: AccountsT }) {
    const locale = useLocale();
    const [resetting, setResetting] = useState(false);
    const login = account.email ?? account.phone;

    return (
        <SheetFrame
            title={accountLabel(account)}
            description={login ? <Code>{login}</Code> : undefined}
            bodyClassName="flex flex-col gap-6"
        >
            {account.deactivated ? (
                <output className="block rounded-md bg-danger-subtle px-3 py-2 text-danger text-sm">
                    {t("deactivatedBanner")}
                </output>
            ) : null}

            <section className="flex flex-col gap-3">
                <h3 className="font-medium text-sm">{t("contact")}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label={t("email")}>
                        <ContactValue value={account.email} verified={account.email_verified} t={t} />
                    </Field>
                    <Field label={t("phone")}>
                        <ContactValue value={account.phone} verified={account.phone_verified} t={t} />
                    </Field>
                    <Field label={t("language")}>
                        <span className="text-sm">{t(`locale_${account.locale}`)}</span>
                    </Field>
                    <Field label={t("lastLogin")}>
                        <span className="text-sm">
                            {account.last_login_at ? formatDateTime(account.last_login_at, locale) : t("never")}
                        </span>
                    </Field>
                    <Field label={t("joined")}>
                        <span className="text-sm">{formatDateTime(account.created_at, locale)}</span>
                    </Field>
                </div>
            </section>

            <section className="flex flex-col gap-3">
                <h3 className="font-medium text-sm">
                    {t("shopsTitle", { count: formatGrouped(account.memberships.length, locale) })}
                </h3>
                {account.memberships.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("noShops")}</p>
                ) : (
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                        {account.memberships.map((membership) => (
                            <li key={membership.membership_id} className="flex items-center justify-between gap-3 px-3 py-2">
                                <span className="flex min-w-0 flex-col">
                                    <Link
                                        href={routes.tenants.detail.generate({ id: membership.shop.id }, { tab: "access" })}
                                        className="truncate font-medium text-sm hover:underline"
                                    >
                                        {membership.shop.name}
                                    </Link>
                                    <Code bare className="text-muted-foreground text-xs">
                                        {membership.shop.slug}
                                    </Code>
                                </span>
                                <span className="flex shrink-0 items-center gap-2">
                                    <StatusPill tone={ROLE_TONE[membership.role]}>{t(`role_${membership.role}`)}</StatusPill>
                                    <ShopStatusCell status={membership.shop.status} />
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <ShopLimit account={account} t={t} />

            <section className="flex flex-col gap-3">
                <h3 className="font-medium text-sm">{t("access")}</h3>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => setResetting(true)} data-testid="account-reset">
                        <KeyRound className="size-4" aria-hidden="true" />
                        {t("resetPassword")}
                    </Button>
                    <DeactivateButton account={account} t={t} />
                </div>
                <p className="text-muted-foreground text-xs">{t("accessHint")}</p>
            </section>

            <OverlayTarget target={resetting ? account : null}>
                {(shown, { open }) => <ResetPasswordDialog account={shown} open={open} onOpenChange={setResetting} />}
            </OverlayTarget>
        </SheetFrame>
    );
}

function ContactValue({ value, verified, t }: { value: string | null; verified: boolean; t: AccountsT }) {
    if (!value) return <span className="text-muted-foreground text-sm">—</span>;
    return (
        <span className="flex flex-wrap items-center gap-2">
            <Code bare className="text-sm">
                {value}
            </Code>
            <StatusPill tone={verified ? "success" : "warning"}>{verified ? t("verified") : t("unverified")}</StatusPill>
        </span>
    );
}

/**
 * The self-serve shop limit: shops this account created that are open, or closed within the
 * cooldown, against the operator's override or the platform default. Typing a number is a discrete
 * save («ذخیره»); «پیش‌فرض» clears the override. The API answers an unchanged value with no write.
 */
function ShopLimit({ account, t }: { account: PlatformAccountDetail; t: AccountsT }) {
    const locale = useLocale();
    const update = useUpdateAccount(account.id);
    const [draft, setDraft] = useState<number | null>(account.shops.max_override);
    const [error, setError] = useState<string | null>(null);
    const dirty = draft !== account.shops.max_override;

    function save(next: number | null) {
        setError(null);
        update.mutate(
            { max_shops: next },
            {
                onSuccess: (result) => {
                    setDraft(result.account.shops.max_override);
                    toast.add({ title: t("limitSaved"), data: { tone: "success" } });
                },
                onError: (err) => setError(fieldErrors(err).max_shops ?? serverMessage(err) ?? t("limitFailed")),
            },
        );
    }

    return (
        <section className="flex flex-col gap-3">
            <h3 className="font-medium text-sm">{t("limitTitle")}</h3>
            <p className="text-sm">
                {t("limitUsage", {
                    used: formatGrouped(account.shops.used, locale),
                    max: formatGrouped(account.shops.max, locale),
                })}
            </p>
            <p className="text-muted-foreground text-xs">
                {t("limitHint", {
                    days: formatGrouped(account.shops.cooldown_days, locale),
                    default: formatGrouped(account.shops.default_max, locale),
                })}
            </p>
            <div className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="account-max-shops">{t("limitOverride")}</Label>
                    <NumberField
                        id="account-max-shops"
                        value={draft}
                        onValueChange={setDraft}
                        nullable
                        min={0}
                        max={1000}
                        placeholder={formatGrouped(account.shops.default_max, locale)}
                        className="w-32"
                        aria-invalid={error !== null}
                    />
                </div>
                <Button variant="primary" disabled={!dirty} isLoading={update.isPending} onClick={() => save(draft)}>
                    {t("limitSave")}
                </Button>
                {account.shops.max_override !== null ? (
                    <Button variant="outline" disabled={update.isPending} onClick={() => save(null)}>
                        {t("limitDefault")}
                    </Button>
                ) : null}
            </div>
            {error ? (
                <p role="alert" className="text-danger text-xs">
                    {error}
                </p>
            ) : null}
        </section>
    );
}

/** Deactivate (signs the account out everywhere and blocks sign-in) or reactivate, behind a confirm. */
function DeactivateButton({ account, t }: { account: PlatformAccountDetail; t: AccountsT }) {
    const tc = useTranslations("Common");
    const update = useUpdateAccount(account.id);
    const [open, setOpen] = useState(false);
    const next = !account.deactivated;

    return (
        <>
            <Button variant="outline" tone={next ? "danger" : undefined} onClick={() => setOpen(true)}>
                {next ? t("deactivate") : t("reactivate")}
            </Button>
            <ConfirmDialog
                open={open}
                onOpenChange={setOpen}
                title={
                    next
                        ? t("deactivateTitle", { login: accountLabel(account) })
                        : t("reactivateTitle", { login: accountLabel(account) })
                }
                description={next ? t("deactivateBody") : t("reactivateBody")}
                confirmLabel={next ? t("deactivate") : t("reactivate")}
                cancelLabel={tc("cancel")}
                tone={next ? "danger" : "default"}
                onConfirm={() =>
                    update.mutateAsync({ deactivated: next }).then(
                        () => {
                            toast.add({ title: next ? t("deactivated") : t("reactivated"), data: { tone: "success" } });
                            setOpen(false);
                        },
                        (err: unknown) => toast.add({ title: serverMessage(err) ?? tc("errorTitle"), data: { tone: "error" } }),
                    )
                }
            />
        </>
    );
}

/**
 * «بازنشانی رمز»: asks for an audited reason, then shows the one-time password once. It mounts
 * through `OverlayTarget`, so every opening starts blank and a revealed secret never survives a close.
 */
function ResetPasswordDialog({
    account,
    open,
    onOpenChange,
}: {
    account: PlatformAccountDetail;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Accounts");
    const tc = useTranslations("Common");
    const reset = useResetAccountCredentials(account.id);
    const [reason, setReason] = useState("");
    const [password, setPassword] = useState<string | null>(null);
    const valid = reason.trim().length >= 3;

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={password ? t("resetDoneTitle") : t("resetTitle", { login: accountLabel(account) })}
            description={password ? t("resetDoneBody") : t("resetBody")}
            footer={
                password ? (
                    <Button variant="primary" onClick={() => onOpenChange(false)}>
                        {t("done")}
                    </Button>
                ) : (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            tone="danger"
                            disabled={!valid}
                            isLoading={reset.isPending}
                            onClick={() => reset.mutate(reason.trim(), { onSuccess: (r) => setPassword(r.temporary_password) })}
                        >
                            {t("resetConfirm")}
                        </Button>
                    </div>
                )
            }
        >
            {password ? (
                <div className="flex items-center gap-1">
                    <code dir="ltr" className="flex-1 truncate rounded bg-muted px-2 py-1.5 font-mono text-sm tabular-nums">
                        {password}
                    </code>
                    <IconButton
                        variant="ghost"
                        aria-label={t("copyPassword")}
                        onClick={() => copyText(password, t("copied"), t("copyFailed"))}
                    >
                        <Copy className="size-4" aria-hidden="true" />
                    </IconButton>
                </div>
            ) : (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="account-reset-reason">{t("reason")}</Label>
                    <Textarea
                        id="account-reset-reason"
                        value={reason}
                        maxLength={500}
                        onChange={(e) => setReason(e.target.value)}
                        rows={3}
                    />
                    {reset.isError ? (
                        <p role="alert" className="text-danger text-xs">
                            {serverMessage(reset.error) ?? tc("errorTitle")}
                        </p>
                    ) : null}
                </div>
            )}
        </Dialog>
    );
}
