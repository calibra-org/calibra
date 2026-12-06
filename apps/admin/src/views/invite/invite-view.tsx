"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState, useTransition } from "react";

import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { acceptInviteAction, registerAndAcceptAction, type RegisterState, signOutForInviteAction } from "#/lib/account-actions";
import { AccountLink } from "#/lib/i18n/navigation";
import type { Arrival, InvitationLookup } from "#/lib/invitations/arrival";
import { accountRoutes } from "#/lib/routes";

interface InviteViewProps {
    arrival: Arrival;
    locale: string;
}

/** Accept errors this page explains; anything else reads as a generic failure. */
const ACCEPT_ERRORS = new Set([
    "E_INVITATION_EMAIL_MISMATCH",
    "E_INVITATION_EXPIRED",
    "E_INVITATION_ACCEPTED",
    "E_INVITATION_NOT_FOUND",
    "E_ALREADY_MEMBER",
    "E_TENANT_UNAVAILABLE",
]);

/** The accept-invite card for one {@link Arrival} state (`docs/multi-workspace.md` §5.2.6). */
export function InviteView({ arrival, locale }: InviteViewProps) {
    const t = useTranslations("Invite");
    if (arrival.kind === "notFound" || arrival.kind === "expired" || arrival.kind === "accepted") {
        return (
            <Card>
                <CardHeader className="items-center text-center">
                    <CardTitle className="text-heading">
                        <h1>{t(`${arrival.kind}.title`)}</h1>
                    </CardTitle>
                    <CardDescription>{t(`${arrival.kind}.description`)}</CardDescription>
                </CardHeader>
                <CardContent className="flex justify-center">
                    <Button render={<AccountLink href={accountRoutes.root.generate()} />}>{t("continue")}</Button>
                </CardContent>
            </Card>
        );
    }
    return (
        <Card>
            <InvitationHeader invitation={arrival.invitation} />
            <CardContent className="flex flex-col gap-4">
                {arrival.kind === "ready" && <AcceptButton locale={locale} />}
                {arrival.kind === "attachEmail" && (
                    <>
                        <p className="text-muted-foreground text-ui">
                            {t("attachEmail")} <bdi dir="ltr">{arrival.invitation.email}</bdi>
                        </p>
                        <AcceptButton locale={locale} />
                    </>
                )}
                {arrival.kind === "mismatch" && (
                    <Mismatch invitation={arrival.invitation} signedInAs={arrival.signedInAs} locale={locale} />
                )}
                {arrival.kind === "signedOut" &&
                    (arrival.accountExists ? (
                        <div className="flex flex-col gap-3">
                            <p className="text-muted-foreground text-ui">
                                {t("signIn.description")} <bdi dir="ltr">{arrival.invitation.email}</bdi>
                            </p>
                            <Button
                                variant="primary"
                                render={
                                    <AccountLink
                                        href={{ pathname: accountRoutes.login.generate(), query: { next: "/invite" } }}
                                    />
                                }
                            >
                                {t("signIn.action")}
                            </Button>
                        </div>
                    ) : (
                        <RegisterForm invitation={arrival.invitation} locale={locale} />
                    ))}
            </CardContent>
        </Card>
    );
}

function InvitationHeader({ invitation }: { invitation: InvitationLookup }) {
    const t = useTranslations("Invite");
    const roles = useTranslations("Roles");
    return (
        <CardHeader className="items-center gap-2 text-center">
            {invitation.shop.logo && (
                // oxlint-disable-next-line nextjs/no-img-element -- the inviting shop's own logo from the media bucket
                <img src={invitation.shop.logo} alt="" className="size-12 rounded-md border border-border object-contain" />
            )}
            <CardTitle className="text-heading">
                <h1>{t("title")}</h1>
            </CardTitle>
            <CardDescription>
                {invitation.inviter
                    ? t("invitedBy", { inviter: invitation.inviter, shop: invitation.shop.name, role: roles(invitation.role) })
                    : t("invited", { shop: invitation.shop.name, role: roles(invitation.role) })}
            </CardDescription>
        </CardHeader>
    );
}

function AcceptButton({ locale }: { locale: string }) {
    const t = useTranslations("Invite");
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const accept = () =>
        start(async () => {
            setError(null);
            const result = await acceptInviteAction(locale);
            if (result.ok && result.redirectTo) {
                window.location.assign(result.redirectTo);
                return;
            }
            setError(result.error !== null && ACCEPT_ERRORS.has(result.error) ? t(`errors.${result.error}`) : t("errors.failed"));
        });
    return (
        <div className="flex flex-col gap-3">
            {/* oxlint-disable-next-line raayti/single-primary-action -- the invite page renders exactly one branch (invalid, accept, wrong account, register), each with its one primary */}
            <Button variant="primary" onClick={accept} isLoading={pending} disabled={pending}>
                {t("accept")}
            </Button>
            {error !== null && <p className="text-danger text-ui">{error}</p>}
            <Button variant="ghost" render={<AccountLink href={accountRoutes.shops.generate()} />}>
                {t("notNow")}
            </Button>
        </div>
    );
}

/** Signed in with another email: say so plainly, and offer to switch accounts (the link stays valid). */
function Mismatch({ invitation, signedInAs, locale }: { invitation: InvitationLookup; signedInAs: string; locale: string }) {
    const t = useTranslations("Invite.mismatch");
    const [pending, start] = useTransition();
    const switchAccount = () =>
        start(async () => {
            const { redirectTo } = await signOutForInviteAction(locale);
            window.location.assign(redirectTo);
        });
    return (
        <div className="flex flex-col gap-3">
            <p className="rounded-md bg-warning-subtle px-3 py-2 text-ui text-warning">
                {t("description", { invited: invitation.email, current: signedInAs })}
            </p>
            {/* oxlint-disable-next-line raayti/single-primary-action -- the invite page renders exactly one branch (invalid, accept, wrong account, register), each with its one primary */}
            <Button variant="primary" onClick={switchAccount} isLoading={pending} disabled={pending}>
                {t("switch")}
            </Button>
            <Button variant="ghost" render={<AccountLink href={accountRoutes.shops.generate()} />}>
                {t("keep")}
            </Button>
        </div>
    );
}

const REGISTER_INITIAL: RegisterState = { ok: false, error: null };

/** Register errors this form explains; anything else reads as a generic failure. */
const REGISTER_ERRORS = new Set([
    "name_required",
    "password_short",
    "password_mismatch",
    "invalid",
    "E_ACCOUNT_EXISTS",
    "E_INVITATION_EXPIRED",
    "E_INVITATION_ACCEPTED",
    "E_INVITATION_NOT_FOUND",
    "E_TOO_MANY_REQUESTS",
]);

/** No account uses the invited email: create one here (name and password; the email comes from the invitation). */
function RegisterForm({ invitation, locale }: { invitation: InvitationLookup; locale: string }) {
    const t = useTranslations("Invite.register");
    const [state, action, pending] = useActionState(registerAndAcceptAction, REGISTER_INITIAL);
    const error =
        state.error === null ? null : REGISTER_ERRORS.has(state.error) ? t(`errors.${state.error}`) : t("errors.failed");
    return (
        <form action={action} className="grid gap-4" noValidate>
            <input type="hidden" name="__locale" value={locale} />
            <p className="text-muted-foreground text-ui">{t("description")}</p>
            <div className="grid gap-2">
                <Label htmlFor="invite-email">{t("email")}</Label>
                <Input id="invite-email" type="email" dir="ltr" value={invitation.email} readOnly autoComplete="username" />
            </div>
            <div className="grid gap-2">
                <Label htmlFor="invite-name">{t("name")}</Label>
                <Input
                    id="invite-name"
                    name="display_name"
                    autoComplete="name"
                    maxLength={120}
                    aria-invalid={state.field === "display_name"}
                />
            </div>
            <div className="grid gap-2">
                <Label htmlFor="invite-password">{t("password")}</Label>
                <Input
                    id="invite-password"
                    name="password"
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    aria-invalid={state.field === "password"}
                />
            </div>
            <div className="grid gap-2">
                <Label htmlFor="invite-confirm">{t("confirm")}</Label>
                <Input
                    id="invite-confirm"
                    name="password_confirmation"
                    type="password"
                    dir="ltr"
                    autoComplete="new-password"
                    aria-invalid={state.field === "password_confirmation"}
                />
            </div>
            {error !== null && <p className="text-danger text-ui">{error}</p>}
            {/* oxlint-disable-next-line raayti/single-primary-action -- the invite page renders exactly one branch (invalid, accept, wrong account, register), each with its one primary */}
            <Button type="submit" variant="primary" isLoading={pending} disabled={pending}>
                {t("submit")}
            </Button>
        </form>
    );
}
