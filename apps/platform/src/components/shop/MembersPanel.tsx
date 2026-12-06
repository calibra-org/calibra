"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { accountSheet } from "#/components/accounts/account-sheet-definition";
import { Code } from "#/components/Code";
import { Panel } from "#/components/Panel";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Radio, RadioGroup } from "#/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import { Mail, RefreshCw, Trash2, UserPlus, X } from "#/icons";
import { fieldErrors, serverMessage } from "#/lib/errors";
import { formatDateTime, formatGrouped, formatRelativeTime } from "#/lib/format";
import {
    type AddMemberInput,
    MEMBER_ROLES,
    useAddShopMember,
    useChangeMemberRole,
    useRemoveShopMember,
    useResendShopInvitation,
    useRevokeShopInvitation,
    useShopMembers,
} from "#/lib/queries";
import { useFlushOnUnmount, useSettleMutation } from "#/lib/queries/use-settle-mutation";
import type { MemberRole, ShopInvitation, ShopMember, TenantDetail } from "#/lib/types";

type MembersT = ReturnType<typeof useTranslations<"Members">>;

const ROLE_TONE: Record<MemberRole, PillTone> = { owner: "info", admin: "success", staff: "neutral" };

/** What a member is reachable by: the email, else the phone, else the membership id. */
function memberLogin(member: Pick<ShopMember, "email" | "phone" | "id">): string {
    return member.email ?? member.phone ?? `#${member.id}`;
}

/**
 * The shop's team (`docs/multi-workspace.md` §3.4): every live member with their role, verified
 * contacts and last sign-in, plus the invitations still waiting for an answer. The role select is a
 * settle-then-persist control (one PATCH after the operator stops changing it; the API keeps at least
 * one owner and answers the same role with no write). Adding attaches an account whose email is
 * already verified, or sends an invitation the person accepts from the link. A member's name opens
 * their account sheet, where every shop they belong to, their shop limit and their credentials live.
 */
export function MembersPanel({ shop }: { shop: TenantDetail }) {
    const t = useTranslations("Members");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const team = useShopMembers(shop.id);
    const members = team.data?.data ?? [];
    const invitations = team.data?.meta.invitations ?? [];
    const owners = members.filter((m) => m.role === "owner").length;
    const [adding, setAdding] = useState(false);
    const [removing, setRemoving] = useState<ShopMember | null>(null);
    const openAccount = accountSheet.useOpen();

    return (
        <Panel
            title={t("title")}
            description={t("subtitle", { count: formatGrouped(members.length, locale) })}
            flush
            action={
                <Button size="sm" variant="outline" onClick={() => setAdding(true)} data-testid="members-add">
                    <UserPlus className="size-4" aria-hidden="true" />
                    {t("add")}
                </Button>
            }
        >
            {team.isError ? (
                <div className="flex items-center justify-between gap-3 p-4 text-sm">
                    <span className="text-danger">{tc("errorTitle")}</span>
                    <Button size="sm" variant="outline" onClick={() => team.refetch()}>
                        {tc("retry")}
                    </Button>
                </div>
            ) : (
                <Table className="console-table">
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("member")}</TableHead>
                            <TableHead className="w-40">{t("role")}</TableHead>
                            <TableHead>{t("verified")}</TableHead>
                            <TableHead>{t("lastLogin")}</TableHead>
                            <TableHead className="w-12">
                                <span className="sr-only">{t("actions")}</span>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {team.isPending
                            ? ["m1", "m2"].map((k) => (
                                  <TableRow key={k}>
                                      {Array.from({ length: 5 }, (_, i) => (
                                          <TableCell key={i}>
                                              <Skeleton className="h-5 w-full" />
                                          </TableCell>
                                      ))}
                                  </TableRow>
                              ))
                            : members.map((member) => {
                                  const soleOwner = member.role === "owner" && owners <= 1;
                                  return (
                                      <TableRow key={member.id} data-testid="member-row">
                                          <TableCell>
                                              <button
                                                  type="button"
                                                  className="flex max-w-64 flex-col items-start gap-0.5 text-start hover:underline"
                                                  onClick={() => openAccount({ id: member.account_id })}
                                                  title={t("openAccount")}
                                              >
                                                  <span className="max-w-full truncate font-medium text-sm">
                                                      {member.display_name ?? memberLogin(member)}
                                                  </span>
                                                  {member.display_name ? (
                                                      <Code bare className="max-w-full truncate text-muted-foreground text-xs">
                                                          {memberLogin(member)}
                                                      </Code>
                                                  ) : null}
                                              </button>
                                              {member.deactivated ? (
                                                  <span className="mt-1 block">
                                                      <StatusPill tone="danger">{t("deactivated")}</StatusPill>
                                                  </span>
                                              ) : null}
                                          </TableCell>
                                          <TableCell>
                                              <RoleSelect tenantId={shop.id} member={member} soleOwner={soleOwner} t={t} />
                                          </TableCell>
                                          <TableCell>
                                              <VerifiedPills member={member} t={t} />
                                          </TableCell>
                                          <TableCell className="text-sm" title={formatDateTime(member.last_login_at, locale)}>
                                              {member.last_login_at
                                                  ? formatRelativeTime(member.last_login_at, locale)
                                                  : t("never")}
                                          </TableCell>
                                          <TableCell className="text-end">
                                              <IconButton
                                                  variant="ghost"
                                                  size="sm"
                                                  disabled={soleOwner}
                                                  title={soleOwner ? t("lastOwner") : t("remove")}
                                                  aria-label={t("removeFor", { login: memberLogin(member) })}
                                                  onClick={() => setRemoving(member)}
                                                  data-testid="member-remove"
                                              >
                                                  <Trash2 className="size-4" aria-hidden="true" />
                                              </IconButton>
                                          </TableCell>
                                      </TableRow>
                                  );
                              })}
                    </TableBody>
                </Table>
            )}

            {invitations.length > 0 ? <InvitationsList tenantId={shop.id} invitations={invitations} t={t} /> : null}

            <OverlayTarget target={adding ? shop : null}>
                {(shown, { open }) => <AddMemberDialog shop={shown} open={open} onOpenChange={setAdding} />}
            </OverlayTarget>
            <OverlayTarget target={removing} identity={(row) => row.id}>
                {(member, { open }) => (
                    <RemoveMemberDialog shop={shop} member={member} open={open} onClose={() => setRemoving(null)} />
                )}
            </OverlayTarget>
        </Panel>
    );
}

/** Verified email / phone, as two small pills (an unverified contact reads as such, not as missing). */
function VerifiedPills({ member, t }: { member: ShopMember; t: MembersT }) {
    return (
        <div className="flex flex-wrap gap-1">
            {member.email ? (
                <StatusPill tone={member.email_verified ? "success" : "warning"}>
                    {member.email_verified ? t("emailVerified") : t("emailUnverified")}
                </StatusPill>
            ) : null}
            {member.phone ? (
                <StatusPill tone={member.phone_verified ? "success" : "warning"}>
                    {member.phone_verified ? t("phoneVerified") : t("phoneUnverified")}
                </StatusPill>
            ) : null}
        </div>
    );
}

/**
 * Role is a conversational control (AGENTS.md settle-then-persist): the pick shows at once and one
 * PATCH goes out after the quiet window, only when it differs from the stored role. A refused write
 * (the last owner, 409) reaches the global error toast and the select falls back to the stored role.
 * The sole owner's select is disabled: their role can only change once someone else owns the shop.
 */
function RoleSelect({
    tenantId,
    member,
    soleOwner,
    t,
}: {
    tenantId: number;
    member: ShopMember;
    soleOwner: boolean;
    t: MembersT;
}) {
    const change = useChangeMemberRole(tenantId);
    const settle = useSettleMutation({
        committedValue: member.role,
        mutate: (role: MemberRole) => change.mutateAsync({ memberId: member.id, role }),
    });
    useFlushOnUnmount(settle.isDebouncing, settle.flush);
    const items = MEMBER_ROLES.map((role) => ({ value: role, label: t(`role_${role}`) }));
    return (
        <Select
            value={settle.pending}
            onValueChange={(next) => settle.setPending(next as MemberRole)}
            items={items}
            disabled={soleOwner}
        >
            <SelectTrigger
                className="h-7 w-36 gap-1.5"
                loading={settle.isSaving}
                aria-busy={settle.isSaving}
                aria-label={t("roleFor", { login: memberLogin(member) })}
                title={soleOwner ? t("lastOwner") : undefined}
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        {item.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** Invitations still waiting for an answer: resend (a fresh link and expiry) or revoke. */
function InvitationsList({ tenantId, invitations, t }: { tenantId: number; invitations: ShopInvitation[]; t: MembersT }) {
    const locale = useLocale();
    const tc = useTranslations("Common");
    const resend = useResendShopInvitation(tenantId);
    const revoke = useRevokeShopInvitation(tenantId);
    const fail = (err: unknown) => toast.add({ title: serverMessage(err) ?? tc("errorTitle"), data: { tone: "error" } });

    return (
        <div className="border-border border-t">
            <h3 className="px-4 pt-4 pb-2 font-medium text-sm">
                {t("invitationsTitle", { count: formatGrouped(invitations.length, locale) })}
            </h3>
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("email")}</TableHead>
                        <TableHead>{t("role")}</TableHead>
                        <TableHead>{t("invitationStatus")}</TableHead>
                        <TableHead>{t("lastSent")}</TableHead>
                        <TableHead className="w-24">
                            <span className="sr-only">{t("actions")}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {invitations.map((invitation) => (
                        <TableRow key={invitation.id} data-testid="invitation-row">
                            <TableCell>
                                <Code bare className="text-xs">
                                    {invitation.email}
                                </Code>
                            </TableCell>
                            <TableCell>
                                <StatusPill tone={ROLE_TONE[invitation.role]}>{t(`role_${invitation.role}`)}</StatusPill>
                            </TableCell>
                            <TableCell className="text-sm">
                                {invitation.status === "expired" ? (
                                    <StatusPill tone="warning">{t("expired")}</StatusPill>
                                ) : (
                                    <span title={formatDateTime(invitation.expires_at, locale)}>
                                        {t("expires", { when: formatRelativeTime(invitation.expires_at, locale) })}
                                    </span>
                                )}
                            </TableCell>
                            <TableCell className="text-sm" title={formatDateTime(invitation.last_sent_at, locale)}>
                                {t("sent", {
                                    when: formatRelativeTime(invitation.last_sent_at, locale),
                                    count: formatGrouped(invitation.send_count, locale),
                                })}
                            </TableCell>
                            <TableCell className="text-end">
                                <div className="flex justify-end gap-1">
                                    <IconButton
                                        variant="ghost"
                                        size="sm"
                                        title={t("resend")}
                                        aria-label={t("resendTo", { email: invitation.email })}
                                        disabled={resend.isPending && resend.variables === invitation.id}
                                        onClick={() =>
                                            resend.mutate(invitation.id, {
                                                onSuccess: () =>
                                                    toast.add({
                                                        title: t("resent", { email: invitation.email }),
                                                        data: { tone: "success" },
                                                    }),
                                                onError: fail,
                                            })
                                        }
                                    >
                                        <RefreshCw className="size-4" aria-hidden="true" />
                                    </IconButton>
                                    <IconButton
                                        variant="ghost"
                                        size="sm"
                                        title={t("revoke")}
                                        aria-label={t("revokeFor", { email: invitation.email })}
                                        disabled={revoke.isPending && revoke.variables === invitation.id}
                                        onClick={() =>
                                            revoke.mutate(invitation.id, {
                                                onSuccess: () =>
                                                    toast.add({
                                                        title: t("revoked", { email: invitation.email }),
                                                        data: { tone: "success" },
                                                    }),
                                                onError: fail,
                                            })
                                        }
                                    >
                                        <X className="size-4" aria-hidden="true" />
                                    </IconButton>
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}

/** Add a member: an email, a role, and whether to attach a verified account now or send an invitation. */
function AddMemberDialog({
    shop,
    open,
    onOpenChange,
}: {
    shop: TenantDetail;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Members");
    const tc = useTranslations("Common");
    const add = useAddShopMember(shop.id);
    const [email, setEmail] = useState("");
    const [role, setRole] = useState<MemberRole>("staff");
    const [mode, setMode] = useState<AddMemberInput["mode"]>("invite");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [failure, setFailure] = useState<string | null>(null);
    const valid = /^\S+@\S+\.\S+$/.test(email.trim());

    function submit() {
        setErrors({});
        setFailure(null);
        const input = { email: email.trim(), role, mode };
        add.mutate(input, {
            onSuccess: (result) => {
                toast.add({
                    title: result.invitation ? t("invited", { email: input.email }) : t("attached", { email: input.email }),
                    data: { tone: "success" },
                });
                onOpenChange(false);
            },
            onError: (err) => {
                const fields = fieldErrors(err);
                setErrors(fields);
                if (Object.keys(fields).length === 0) setFailure(serverMessage(err) ?? tc("errorTitle"));
            },
        });
    }

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("addTitle")}
            description={t("addBody", { shop: shop.name })}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={!valid}
                        isLoading={add.isPending}
                        data-testid="members-add-confirm"
                        onClick={submit}
                    >
                        {mode === "invite" ? (
                            <Mail className="size-4" aria-hidden="true" />
                        ) : (
                            <UserPlus className="size-4" aria-hidden="true" />
                        )}
                        {mode === "invite" ? t("inviteConfirm") : t("attachConfirm")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="member-email">{t("email")}</Label>
                    <Input
                        id="member-email"
                        type="email"
                        dir="ltr"
                        autoComplete="off"
                        value={email}
                        aria-invalid={Boolean(errors.email)}
                        onChange={(e) => setEmail(e.target.value)}
                        data-testid="members-add-email"
                    />
                    {errors.email ? <span className="text-danger text-xs">{errors.email}</span> : null}
                </div>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-medium text-sm">{t("role")}</legend>
                    <RadioGroup value={role} onValueChange={(v) => setRole(v as MemberRole)} className="flex flex-col gap-2">
                        {MEMBER_ROLES.map((value) => (
                            <label key={value} className="grid grid-cols-[auto_1fr] items-start gap-x-2 text-sm">
                                <Radio value={value} className="row-span-2 mt-0.5" />
                                <span className="font-medium">{t(`role_${value}`)}</span>
                                <span className="text-muted-foreground text-xs">{t(`roleHint_${value}`)}</span>
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-medium text-sm">{t("how")}</legend>
                    <RadioGroup
                        value={mode}
                        onValueChange={(v) => setMode(v as AddMemberInput["mode"])}
                        className="flex flex-col gap-2"
                    >
                        {(["invite", "attach"] as const).map((value) => (
                            <label key={value} className="grid grid-cols-[auto_1fr] items-start gap-x-2 text-sm">
                                <Radio value={value} className="row-span-2 mt-0.5" />
                                <span className="font-medium">{t(`mode_${value}`)}</span>
                                <span className="text-muted-foreground text-xs">{t(`modeHint_${value}`)}</span>
                            </label>
                        ))}
                    </RadioGroup>
                </fieldset>
                {failure ? (
                    <p role="alert" className="text-danger text-sm">
                        {failure}
                    </p>
                ) : null}
            </div>
        </Dialog>
    );
}

function RemoveMemberDialog({
    shop,
    member,
    open,
    onClose,
}: {
    shop: TenantDetail;
    member: ShopMember;
    open: boolean;
    onClose: () => void;
}) {
    const t = useTranslations("Members");
    const tc = useTranslations("Common");
    const remove = useRemoveShopMember(shop.id);
    const login = memberLogin(member);

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => (next ? undefined : onClose())}
            title={t("removeTitle", { login })}
            description={t("removeBody", { shop: shop.name })}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        tone="danger"
                        isLoading={remove.isPending}
                        data-testid="member-remove-confirm"
                        onClick={() =>
                            remove.mutate(member.id, {
                                onSuccess: () => {
                                    toast.add({ title: t("removed", { login, shop: shop.name }), data: { tone: "success" } });
                                    onClose();
                                },
                                onError: (err) =>
                                    toast.add({ title: serverMessage(err) ?? tc("errorTitle"), data: { tone: "error" } }),
                            })
                        }
                    >
                        {t("removeConfirm")}
                    </Button>
                </div>
            }
        >
            {null}
        </Dialog>
    );
}
