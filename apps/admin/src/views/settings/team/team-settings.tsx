"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { UserAvatar } from "#/components/UserAvatar";
import { RefreshCw, Trash2, UserPlus } from "#/icons";
import { formatDate } from "#/lib/format";
import { getPathname } from "#/lib/i18n/navigation";
import { useReauth, useReauthCode } from "#/lib/queries/profile";
import {
    type TeamInvitation,
    type TeamMember,
    useChangeMemberRole,
    useCloseShop,
    useInviteMember,
    useLeaveShop,
    useRemoveMember,
    useResendInvitation,
    useRevokeInvitation,
    useTeamInvitations,
    useTeamMembers,
    useTransferOwnership,
} from "#/lib/queries/team";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { accountRoutes } from "#/lib/routes";
import { isAllowed, type MemberRole } from "#/lib/shop/capabilities";
import { useShop } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";
import { apiErrorCode } from "#/views/profile/errors";

import { type Gate, grantableRoles, leaveGate, ownerCount, removeGate, roleGate, transferCandidates } from "./team-rules";

/** The API refusals the team page explains; anything else reads as a generic failure. */
const KNOWN_ERRORS = new Set([
    "E_LAST_OWNER",
    "E_CANNOT_CHANGE_OWN_ROLE",
    "E_CANNOT_REMOVE_SELF",
    "E_ALREADY_MEMBER",
    "E_INVITATION_PENDING",
    "E_ROLE_REQUIRED",
    "E_REAUTH_FAILED",
    "E_REAUTH_REQUIRED",
    "E_REAUTH_CODE_INVALID",
    "E_REAUTH_PHONE_REQUIRED",
    "E_TOO_MANY_REQUESTS",
]);

function useErrorText(): (error: unknown) => string {
    const t = useTranslations("Team.errors");
    return (error) => {
        const code = apiErrorCode(error);
        return code !== null && KNOWN_ERRORS.has(code) ? t(code) : t("failed");
    };
}

/**
 * Settings → Team (`/<shop>/settings/team`, `docs/multi-workspace.md` §5.2.7): the shop's members
 * with their roles, pending invitations, inviting someone by email, and the owner's danger zone
 * (hand the shop over, close it). Role changes are settle-then-persist; removals, invitations and
 * the danger zone are discrete commits behind a confirmation. Controls the caller's role cannot use
 * are disabled with the reason, never hidden; the API re-checks every rule.
 */
export function TeamSettings() {
    const t = useTranslations("Team");
    const { capabilities, membership } = useShop();
    const members = useTeamMembers();
    const invitations = useTeamInvitations();
    const [inviting, setInviting] = useState(false);
    const owners = ownerCount(members.data ?? []);

    return (
        <section className={cn(RECORD_WIDTH.single, RECORD_STACK)}>
            <RecordHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button variant="primary" size="sm" onClick={() => setInviting(true)}>
                        <UserPlus aria-hidden="true" />
                        {t("invite.action")}
                    </Button>
                }
            />
            <RecordCard title={t("members.title")} description={t("members.description")}>
                {members.isPending && <RowsSkeleton />}
                {members.isError && <p className="text-danger text-ui">{t("loadFailed")}</p>}
                {members.data && (
                    <ul className="flex flex-col divide-y divide-border">
                        {members.data.map((member) => (
                            <MemberRow key={member.id} member={member} owners={owners} />
                        ))}
                    </ul>
                )}
            </RecordCard>
            <RecordCard title={t("invitations.title")} description={t("invitations.description")}>
                {invitations.isPending && <RowsSkeleton />}
                {invitations.data && invitations.data.length === 0 && (
                    <p className="text-muted-foreground text-ui">{t("invitations.empty")}</p>
                )}
                {invitations.data && invitations.data.length > 0 && (
                    <ul className="flex flex-col divide-y divide-border">
                        {invitations.data.map((invitation) => (
                            <InvitationRow key={invitation.id} invitation={invitation} />
                        ))}
                    </ul>
                )}
            </RecordCard>
            <LeaveCard myRole={membership.role} owners={owners} />
            {isAllowed(capabilities, "shop.close") && members.data && <DangerZone members={members.data} />}
            <InviteDialog open={inviting} onOpenChange={setInviting} />
        </section>
    );
}

function RowsSkeleton() {
    return (
        <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
        </div>
    );
}

/** A control that may be off: the reason shows as a tooltip on a focusable wrapper. */
function Gated({ gate, children }: { gate: Gate; children: React.ReactElement }) {
    const t = useTranslations("Team.reasons");
    if (gate.allowed || gate.reason === null) return children;
    return (
        <Tooltip>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a disabled control takes no focus or hover, so the wrapper carries them and keyboard users still reach the reason */}
            <TooltipTrigger render={<span tabIndex={0} className="inline-flex" />}>{children}</TooltipTrigger>
            <TooltipContent>{t(gate.reason)}</TooltipContent>
        </Tooltip>
    );
}

function MemberRow({ member, owners }: { member: TeamMember; owners: number }) {
    const t = useTranslations("Team");
    const roles = useTranslations("Roles");
    const locale = useLocale() as Locale;
    const errorText = useErrorText();
    const { capabilities } = useShop();
    const change = useChangeMemberRole();
    const remove = useRemoveMember();
    const [confirming, setConfirming] = useState<TeamMember | null>(null);
    const role = roleGate(member, capabilities, owners);
    const removal = removeGate(member, capabilities, owners);
    const { pending, isSaving, setPending } = useSettleMutation<MemberRole, unknown>({
        committedValue: member.role,
        mutate: (next) =>
            change.mutateAsync({ id: member.id, role: next }).catch((error: unknown) => {
                toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } });
                throw error;
            }),
    });
    const name = member.display_name?.trim() || member.email || member.phone || `#${member.account_id}`;
    const options = Array.from(new Set<MemberRole>([...grantableRoles(capabilities), member.role]));

    return (
        <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0" data-testid={`team-member-${member.id}`}>
            <UserAvatar image={member.avatar} displayName={name} email={member.email ?? ""} px={32} className="size-8" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 truncate font-medium text-body">
                    {name}
                    {member.is_you && <Badge variant="outline">{t("members.you")}</Badge>}
                </span>
                <span className="truncate text-meta text-muted-foreground">
                    {member.email ? <bdi dir="ltr">{member.email}</bdi> : null}
                    {member.email ? " · " : ""}
                    {t("members.joined", { date: formatDate(member.joined_at, locale) })}
                </span>
            </div>
            <Gated gate={role}>
                <Select value={pending} onValueChange={(value) => setPending(value as MemberRole)} disabled={!role.allowed}>
                    <SelectTrigger
                        className="h-8 w-32"
                        aria-label={t("members.role", { name })}
                        data-saving={isSaving ? "" : undefined}
                    >
                        <SelectValue>{(value) => roles(String(value))}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {options.map((option) => (
                            <SelectItem key={option} value={option}>
                                {roles(option)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Gated>
            <Gated gate={removal}>
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={!removal.allowed}
                    aria-label={t("members.remove", { name })}
                    onClick={() => setConfirming(member)}
                >
                    <Trash2 aria-hidden="true" />
                </Button>
            </Gated>
            <OverlayTarget target={confirming} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setConfirming(null)}
                        title={t("members.removeTitle", { name })}
                        description={t("members.removeBody")}
                        confirmLabel={t("members.removeConfirm")}
                        cancelLabel={t("cancel")}
                        tone="danger"
                        onConfirm={() =>
                            remove.mutateAsync({ id: row.id }).then(
                                () => toast.add({ title: t("members.removed"), timeout: 2500, data: { tone: "success" } }),
                                (error: unknown) => {
                                    toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } });
                                    throw error;
                                },
                            )
                        }
                    />
                )}
            </OverlayTarget>
        </li>
    );
}

function InvitationRow({ invitation }: { invitation: TeamInvitation }) {
    const t = useTranslations("Team.invitations");
    const roles = useTranslations("Roles");
    const locale = useLocale() as Locale;
    const errorText = useErrorText();
    const resend = useResendInvitation();
    const revoke = useRevokeInvitation();
    const [confirming, setConfirming] = useState<TeamInvitation | null>(null);
    const expired = invitation.status === "expired";

    return (
        <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <bdi dir="ltr" className="truncate text-start font-medium text-body">
                    {invitation.email}
                </bdi>
                <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
                    <Badge variant="outline">{roles(invitation.role)}</Badge>
                    <Badge variant="outline" tone={expired ? "warning" : "info"} dot>
                        {expired ? t("expired") : t("pending")}
                    </Badge>
                    {t("expires", { date: formatDate(invitation.expires_at, locale) })}
                </span>
            </div>
            <Button
                size="sm"
                isLoading={resend.isPending}
                onClick={() =>
                    resend.mutateAsync({ id: invitation.id }).then(
                        () => toast.add({ title: t("resent"), timeout: 2500, data: { tone: "success" } }),
                        (error: unknown) => toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } }),
                    )
                }
            >
                <RefreshCw aria-hidden="true" />
                {t("resend")}
            </Button>
            <Button
                variant="ghost"
                size="sm"
                aria-label={t("revoke", { email: invitation.email })}
                onClick={() => setConfirming(invitation)}
            >
                <Trash2 aria-hidden="true" />
            </Button>
            <OverlayTarget target={confirming} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setConfirming(null)}
                        title={t("revokeTitle")}
                        description={t("revokeBody", { email: row.email })}
                        confirmLabel={t("revokeConfirm")}
                        cancelLabel={t("cancel")}
                        tone="danger"
                        onConfirm={() =>
                            revoke.mutateAsync({ id: row.id }).catch((error: unknown) => {
                                toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } });
                                throw error;
                            })
                        }
                    />
                )}
            </OverlayTarget>
        </li>
    );
}

function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("Team.invite");
    const roles = useTranslations("Roles");
    const errorText = useErrorText();
    const { capabilities } = useShop();
    const invite = useInviteMember();
    const [email, setEmail] = useState("");
    const [role, setRole] = useState<MemberRole>("staff");
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        const address = email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
            setError(t("emailInvalid"));
            return;
        }
        try {
            await invite.mutateAsync({ email: address, role });
            toast.add({ title: t("sent", { email: address }), timeout: 3000, data: { tone: "success" } });
            setEmail("");
            setRole("staff");
            onOpenChange(false);
        } catch (failure) {
            setError(errorText(failure));
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("title")}
            description={t("description")}
            footer={
                <>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" type="submit" form="team-invite-form" isLoading={invite.isPending}>
                        {t("submit")}
                    </Button>
                </>
            }
        >
            <form id="team-invite-form" onSubmit={submit} className="grid gap-4" noValidate>
                <div className="grid gap-2">
                    <Label htmlFor="team-invite-email">{t("email")}</Label>
                    <Input
                        id="team-invite-email"
                        type="email"
                        dir="ltr"
                        autoComplete="off"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        aria-invalid={error !== null}
                    />
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="team-invite-role">{t("role")}</Label>
                    <Select value={role} onValueChange={(value) => setRole(value as MemberRole)}>
                        <SelectTrigger id="team-invite-role">
                            <SelectValue>{(value) => roles(String(value))}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {grantableRoles(capabilities).map((option) => (
                                <SelectItem key={option} value={option}>
                                    {roles(option)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p className="text-muted-foreground text-meta">{t(`roleHints.${role}`)}</p>
                </div>
                {error !== null && <p className="text-danger text-ui">{error}</p>}
            </form>
        </Dialog>
    );
}

function LeaveCard({ myRole, owners }: { myRole: MemberRole; owners: number }) {
    const t = useTranslations("Team.leave");
    const locale = useLocale();
    const errorText = useErrorText();
    const leave = useLeaveShop();
    const gate = leaveGate(myRole, owners);
    return (
        <RecordCard title={t("title")} description={t("description")}>
            <div>
                <ConfirmDialog
                    trigger={
                        <Gated gate={gate}>
                            <Button size="sm" disabled={!gate.allowed}>
                                {t("action")}
                            </Button>
                        </Gated>
                    }
                    title={t("confirmTitle")}
                    description={t("confirmBody")}
                    confirmLabel={t("confirm")}
                    cancelLabel={t("cancel")}
                    tone="danger"
                    onConfirm={() =>
                        leave.mutateAsync().then(
                            () =>
                                window.location.assign(getPathname({ href: accountRoutes.shops.generate(), locale, shop: null })),
                            (error: unknown) => {
                                toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } });
                                throw error;
                            },
                        )
                    }
                />
            </div>
        </RecordCard>
    );
}

/** What proves it is the owner: the current password, or a code texted to the verified phone. */
type ReauthProof = { kind: "password"; password: string } | { kind: "code"; code: string };

const EMPTY_PROOF: ReauthProof = { kind: "password", password: "" };

function proofIsEmpty(proof: ReauthProof): boolean {
    return proof.kind === "password" ? proof.password.length === 0 : proof.code.trim().length === 0;
}

/** A proof traded for a five-minute, single-use re-auth token (`POST /staff/auth/reauth`). */
function useReauthToken(): (proof: ReauthProof) => Promise<string> {
    const reauth = useReauth();
    return async (proof) =>
        (await reauth.mutateAsync(proof.kind === "password" ? { password: proof.password } : { code: proof.code.trim() })).data
            .reauth_token;
}

/**
 * The danger zone's proof field (`docs/multi-workspace.md`, P3-team review fixes): the password, or,
 * when the account has a verified phone, "send a code to my phone". An owner who signed up by SMS
 * and never saw their generated password can still hand over or close the shop.
 */
function ReauthField({ id, value, onChange }: { id: string; value: ReauthProof; onChange: (next: ReauthProof) => void }) {
    const t = useTranslations("Team.reauth");
    const { account } = useShop();
    const sendCode = useReauthCode();
    const [sent, setSent] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);
    const hasPhone = account.phone_verified === true;

    const requestCode = async () => {
        setSendError(null);
        try {
            await sendCode.mutateAsync();
            setSent(true);
        } catch (error) {
            setSendError(apiErrorCode(error) === "E_REAUTH_PHONE_REQUIRED" ? t("noPhone") : t("sendFailed"));
        }
    };

    if (value.kind === "password") {
        return (
            <div className="grid gap-2">
                <Label htmlFor={id}>{t("password")}</Label>
                <Input
                    id={id}
                    type="password"
                    dir="ltr"
                    autoComplete="current-password"
                    value={value.password}
                    onChange={(event) => onChange({ kind: "password", password: event.target.value })}
                />
                {hasPhone && (
                    <Button
                        variant="link"
                        size="sm"
                        type="button"
                        className="justify-self-start px-0"
                        onClick={() => onChange({ kind: "code", code: "" })}
                    >
                        {t("useCode")}
                    </Button>
                )}
            </div>
        );
    }
    return (
        <div className="grid gap-2">
            <Label htmlFor={id}>{t("code")}</Label>
            <div className="flex gap-2">
                <Input
                    id={id}
                    inputMode="numeric"
                    dir="ltr"
                    autoComplete="one-time-code"
                    value={value.code}
                    onChange={(event) => onChange({ kind: "code", code: event.target.value })}
                />
                <Button type="button" onClick={requestCode} isLoading={sendCode.isPending} disabled={sendCode.isPending}>
                    {sent ? t("resendCode") : t("sendCode")}
                </Button>
            </div>
            {sent && sendError === null && <p className="text-muted-foreground text-meta">{t("codeSent")}</p>}
            {sendError !== null && <p className="text-danger text-meta">{sendError}</p>}
            <Button variant="link" size="sm" type="button" className="justify-self-start px-0" onClick={() => onChange(EMPTY_PROOF)}>
                {t("usePassword")}
            </Button>
        </div>
    );
}

function DangerZone({ members }: { members: TeamMember[] }) {
    const t = useTranslations("Team.danger");
    const { shop, capabilities } = useShop();
    const candidates = transferCandidates(members);
    return (
        <RecordCard title={t("title")} description={t("description")} className="border-danger-border">
            <div className="flex flex-col divide-y divide-border">
                {isAllowed(capabilities, "ownership.transfer") && <TransferOwnership candidates={candidates} />}
                <CloseShop shop={shop} />
            </div>
        </RecordCard>
    );
}

function TransferOwnership({ candidates }: { candidates: TeamMember[] }) {
    const t = useTranslations("Team.danger.transfer");
    const errorText = useErrorText();
    const transfer = useTransferOwnership();
    const reauthToken = useReauthToken();
    const [open, setOpen] = useState(false);
    const [memberId, setMemberId] = useState<string>("");
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        if (memberId === "" || proofIsEmpty(proof)) {
            setError(t("required"));
            return;
        }
        try {
            const token = await reauthToken(proof);
            await transfer.mutateAsync({ member_id: Number(memberId), reauth_token: token });
            toast.add({ title: t("done"), timeout: 3000, data: { tone: "success" } });
            setOpen(false);
            window.location.reload();
        } catch (failure) {
            setError(errorText(failure));
        }
    };

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-body">{t("title")}</span>
                <span className="text-muted-foreground text-ui">{t("description")}</span>
            </div>
            <Button size="sm" onClick={() => setOpen(true)} disabled={candidates.length === 0}>
                {t("action")}
            </Button>
            <Dialog
                open={open}
                onOpenChange={setOpen}
                title={t("title")}
                description={t("dialogBody")}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button variant="destructive" type="submit" form="team-transfer-form" isLoading={transfer.isPending}>
                            {t("confirm")}
                        </Button>
                    </>
                }
            >
                <form id="team-transfer-form" onSubmit={submit} className="grid gap-4" noValidate>
                    <div className="grid gap-2">
                        <Label htmlFor="team-transfer-member">{t("member")}</Label>
                        <Select value={memberId} onValueChange={(value) => setMemberId(String(value))}>
                            <SelectTrigger id="team-transfer-member">
                                <SelectValue placeholder={t("pick")}>
                                    {(value) => {
                                        const member = candidates.find((row) => String(row.id) === value);
                                        return member
                                            ? (member.display_name ?? member.email ?? `#${member.account_id}`)
                                            : t("pick");
                                    }}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {candidates.map((member) => (
                                    <SelectItem key={member.id} value={String(member.id)}>
                                        {member.display_name ?? member.email ?? `#${member.account_id}`}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <ReauthField id="team-transfer-proof" value={proof} onChange={setProof} />
                    {error !== null && <p className="text-danger text-ui">{error}</p>}
                </form>
            </Dialog>
        </div>
    );
}

function CloseShop({ shop }: { shop: string }) {
    const t = useTranslations("Team.danger.close");
    const locale = useLocale();
    const errorText = useErrorText();
    const close = useCloseShop();
    const reauthToken = useReauthToken();
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState("");
    const [reason, setReason] = useState("");
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        if (typed.trim() !== shop) {
            setError(t("slugMismatch"));
            return;
        }
        if (proofIsEmpty(proof)) {
            setError(t("required"));
            return;
        }
        try {
            const token = await reauthToken(proof);
            await close.mutateAsync({
                confirm_slug: typed.trim(),
                reauth_token: token,
                ...(reason.trim() ? { reason: reason.trim() } : {}),
            });
            window.location.assign(getPathname({ href: accountRoutes.shops.generate(), locale, shop: null }));
        } catch (failure) {
            setError(errorText(failure));
        }
    };

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium text-body">{t("title")}</span>
                <span className="text-muted-foreground text-ui">{t("description")}</span>
            </div>
            <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
                {t("action")}
            </Button>
            <Dialog
                open={open}
                onOpenChange={setOpen}
                title={t("title")}
                description={t("dialogBody")}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button variant="destructive" type="submit" form="team-close-form" isLoading={close.isPending}>
                            {t("confirm")}
                        </Button>
                    </>
                }
            >
                <form id="team-close-form" onSubmit={submit} className="grid gap-4" noValidate>
                    <div className="grid gap-2">
                        <Label htmlFor="team-close-slug">{t("typeSlug", { slug: shop })}</Label>
                        <Input
                            id="team-close-slug"
                            dir="ltr"
                            autoComplete="off"
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                        />
                    </div>
                    <div className="grid gap-2">
                        <Label htmlFor="team-close-reason">{t("reason")}</Label>
                        <Input
                            id="team-close-reason"
                            maxLength={500}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                        />
                    </div>
                    <ReauthField id="team-close-proof" value={proof} onChange={setProof} />
                    {error !== null && <p className="text-danger text-ui">{error}</p>}
                </form>
            </Dialog>
        </div>
    );
}
