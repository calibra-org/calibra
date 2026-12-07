"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { SearchField } from "#/components/ui/search-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { UserAvatar } from "#/components/UserAvatar";
import { Mail, MoreHorizontal, RefreshCw, UserPlus } from "#/icons";
import { formatDate, formatNumber, formatRelativeDay, formatRelativeTime } from "#/lib/format";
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

import {
    filterMembers,
    type Gate,
    grantableRoles,
    leaveGate,
    memberIdentity,
    ownerCount,
    removeGate,
    roleCounts,
    roleGate,
    sortMembers,
    transferCandidates,
} from "./team-rules";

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

/** A team long enough to need finding someone: below it the filter and search stay out of the way. */
const FIND_THRESHOLD = 6;

/**
 * One column layout for member and invitation rows, so the two lists line up: who, role, activity,
 * actions. Under `md` a row is two lines: who + actions, then the role under the name.
 */
const ROW_GRID =
    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(0,1fr)_9rem_11rem_4.75rem] md:gap-x-4";
const CELL_WHO = "col-start-1 row-start-1";
const CELL_ROLE = "col-start-1 row-start-2 ps-11 md:col-start-2 md:row-start-1 md:ps-2";
const CELL_ACTIVITY = "max-md:hidden md:col-start-3 md:row-start-1";
const CELL_ACTIONS = "col-start-2 row-start-1 flex items-center justify-end gap-1 md:col-start-4";

type RoleFilter = MemberRole | "all";

function useErrorText(): (error: unknown) => string {
    const t = useTranslations("Team.errors");
    return (error) => {
        const code = apiErrorCode(error);
        return code !== null && KNOWN_ERRORS.has(code) ? t(code) : t("failed");
    };
}

/**
 * Settings → Team (`/<shop>/settings/team`, `docs/multi-workspace.md` §5.2.7): the shop's members
 * with their roles, pending invitations, inviting someone by email, and the membership zone (leave,
 * and for owners: hand the shop over, close it). Role changes are settle-then-persist; removals,
 * invitations and the zone are discrete commits behind a confirmation. A role the caller cannot
 * change shows disabled with the reason; a row they cannot remove has no actions menu (its one item
 * would only ever be off). The API re-checks every rule.
 */
export function TeamSettings() {
    const t = useTranslations("Team");
    const members = useTeamMembers();
    const invitations = useTeamInvitations();
    const [inviting, setInviting] = useState(false);
    const owners = ownerCount(members.data ?? []);
    const hasInvitations = (invitations.data?.length ?? 0) > 0;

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
            <MembersCard members={members.data} isPending={members.isPending} isError={members.isError} owners={owners} />
            {hasInvitations && invitations.data && <InvitationsCard invitations={invitations.data} />}
            {members.data && <MembershipZone members={members.data} owners={owners} />}
            <InviteDialog open={inviting} onOpenChange={setInviting} />
        </section>
    );
}

/** A count beside a card title, in the muted chip every count in the panel uses. */
function TitleCount({ value }: { value: number }) {
    const locale = useLocale() as Locale;
    return (
        <Badge variant="secondary" className="ms-2 align-[1px] tabular-nums">
            {formatNumber(value, locale)}
        </Badge>
    );
}

function MembersCard({
    members,
    isPending,
    isError,
    owners,
}: {
    members: TeamMember[] | undefined;
    isPending: boolean;
    isError: boolean;
    owners: number;
}) {
    const t = useTranslations("Team.members");
    const roles = useTranslations("Roles");
    const locale = useLocale() as Locale;
    const [role, setRole] = useState<RoleFilter>("all");
    const [query, setQuery] = useState("");
    const sorted = useMemo(() => sortMembers(members ?? []), [members]);
    const counts = roleCounts(sorted);
    const visible = filterMembers(sorted, role, query);
    const findable = sorted.length >= FIND_THRESHOLD;

    return (
        <RecordCard
            title={
                <>
                    {t("title")}
                    {members && <TitleCount value={members.length} />}
                </>
            }
            description={t("description")}
            bodyClassName="gap-0 p-0 pt-3"
        >
            {findable && (
                <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
                    <SegmentedControl<RoleFilter> value={role} onValueChange={setRole} aria-label={t("filterLabel")}>
                        {(["all", "owner", "admin", "staff"] as const).map((option) => (
                            <SegmentedControlItem key={option} value={option} disabled={option !== "all" && counts[option] === 0}>
                                {option === "all" ? t("filterAll") : roles(option)}
                                <span className="text-muted-foreground tabular-nums">{formatNumber(counts[option], locale)}</span>
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                    <SearchField
                        value={query}
                        onValueChange={setQuery}
                        debounceMs={0}
                        placeholder={t("search")}
                        clearLabel={t("clearSearch")}
                        className="ms-auto w-full sm:w-64"
                    />
                </div>
            )}
            <ColumnLabels who={t("columnWho")} role={t("columnRole")} activity={t("columnActivity")} />
            {isPending && <RowsSkeleton />}
            {isError && <p className="px-4 py-4 text-danger text-ui">{t("loadFailed")}</p>}
            {members && visible.length === 0 && (
                <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                    <p className="text-muted-foreground text-ui">{t("noMatch")}</p>
                    <Button
                        variant="link"
                        size="sm"
                        onClick={() => {
                            setRole("all");
                            setQuery("");
                        }}
                    >
                        {t("showAll")}
                    </Button>
                </div>
            )}
            {visible.length > 0 && (
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {visible.map((member) => (
                        <MemberRow key={member.id} member={member} owners={owners} />
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}

/** The quiet column labels over a list (decorative: each row names its own controls). */
function ColumnLabels({ who, role, activity }: { who: string; role: string; activity: string }) {
    return (
        <div
            aria-hidden="true"
            className={cn(
                ROW_GRID,
                "border-border-subtle border-y bg-[hsl(var(--table-header))] px-4 py-1.5 font-medium text-[hsl(var(--table-header-foreground))] text-meta max-md:hidden",
            )}
        >
            <span className={CELL_WHO}>{who}</span>
            <span className="md:col-start-2 md:row-start-1">{role}</span>
            <span className="md:col-start-3 md:row-start-1">{activity}</span>
        </div>
    );
}

function RowsSkeleton() {
    return (
        <div className="flex flex-col gap-3 px-4 py-3" aria-busy="true">
            {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-full" />
                    <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-40" />
                        <Skeleton className="h-3 w-56" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/** A control that may be off: the reason shows as a tooltip on a focusable wrapper. */
function Gated({ gate, children, className }: { gate: Gate; children: React.ReactElement; className?: string }) {
    const t = useTranslations("Team.reasons");
    if (gate.allowed || gate.reason === null) return children;
    return (
        <Tooltip>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a disabled control takes no focus or hover, so the wrapper carries them and keyboard users still reach the reason */}
            <TooltipTrigger render={<span tabIndex={0} className={cn("inline-flex", className)} />}>{children}</TooltipTrigger>
            <TooltipContent>{t(gate.reason)}</TooltipContent>
        </Tooltip>
    );
}

/** The role picker, quiet until hovered so a long list reads as text, not as a column of form fields. */
const QUIET_TRIGGER = cn(
    "-ms-2 h-7 w-auto justify-start gap-1.5 border-transparent bg-transparent px-2 font-medium",
    "hover:border-transparent not-data-[disabled]:hover:border-input not-data-[disabled]:hover:bg-field",
    /** Locked: plain muted text with a faded chevron and a not-allowed cursor; only the tooltip answers the pointer. */
    "data-[disabled]:cursor-not-allowed data-[disabled]:text-muted-foreground data-[disabled]:opacity-100 data-[disabled]:[&_svg]:opacity-40",
);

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
    const { name, detail } = memberIdentity(member);
    const options = Array.from(new Set<MemberRole>([...grantableRoles(capabilities), member.role]));
    const joined = t("members.joined", { date: formatDate(member.joined_at, locale) });

    return (
        <li className={cn(ROW_GRID, "px-4 py-2.5")} data-testid={`team-member-${member.id}`}>
            <div className={cn(CELL_WHO, "flex min-w-0 items-center gap-3")}>
                <UserAvatar
                    image={member.avatar}
                    displayName={name}
                    email={member.email ?? ""}
                    px={32}
                    className="size-8 shrink-0"
                />
                <div className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-2">
                        <bdi className="truncate font-medium text-foreground text-ui" title={name}>
                            {name}
                        </bdi>
                        {member.is_you && <Badge variant="outline">{t("members.you")}</Badge>}
                    </span>
                    {detail !== null && (
                        <span className="truncate text-meta text-muted-foreground" title={detail}>
                            <bdi dir="ltr">{detail}</bdi>
                        </span>
                    )}
                </div>
            </div>
            <div className={CELL_ROLE}>
                <Gated gate={role}>
                    <Select value={pending} onValueChange={(value) => setPending(value as MemberRole)} disabled={!role.allowed}>
                        <SelectTrigger className={QUIET_TRIGGER} aria-label={t("members.role", { name })} loading={isSaving}>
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
            </div>
            <div className={cn(CELL_ACTIVITY, "flex min-w-0 flex-col")} title={joined}>
                <span className="truncate text-ui text-foreground">
                    {member.last_login_at ? formatRelativeTime(member.last_login_at, locale) : t("members.neverSignedIn")}
                </span>
                <span className="truncate text-meta text-muted-foreground">{joined}</span>
            </div>
            <div className={CELL_ACTIONS}>
                {/** The menu's only action is removing; a row the caller cannot remove gets no menu at all. */}
                {removal.allowed && (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <IconButton {...props} size="sm" variant="ghost" aria-label={t("members.actions", { name })}>
                                    <MoreHorizontal aria-hidden="true" />
                                </IconButton>
                            )}
                        />
                        <DropdownMenuContent align="end" className="min-w-52">
                            <DropdownMenuItem variant="danger" onClick={() => setConfirming(member)}>
                                {t("members.removeAction")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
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

function InvitationsCard({ invitations }: { invitations: TeamInvitation[] }) {
    const t = useTranslations("Team.invitations");
    return (
        <RecordCard
            title={
                <>
                    {t("title")}
                    <TitleCount value={invitations.length} />
                </>
            }
            description={t("description")}
            bodyClassName="gap-0 p-0 pt-3"
        >
            <ul className="flex flex-col divide-y divide-border-subtle border-border-subtle border-t">
                {invitations.map((invitation) => (
                    <InvitationRow key={invitation.id} invitation={invitation} />
                ))}
            </ul>
        </RecordCard>
    );
}

/** «۵ روز دیگر» while it is close, the date otherwise. */
function expiryText(iso: string, locale: Locale): string {
    return formatRelativeDay(iso, locale) ?? formatDate(iso, locale);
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
    const inviter = invitation.invited_by?.kind === "member" ? invitation.invited_by.name : null;

    const resendNow = () =>
        resend.mutateAsync({ id: invitation.id }).then(
            () => toast.add({ title: t("resent"), timeout: 2500, data: { tone: "success" } }),
            (error: unknown) => toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } }),
        );

    return (
        <li className={cn(ROW_GRID, "px-4 py-2.5")}>
            <div className={cn(CELL_WHO, "flex min-w-0 items-center gap-3")}>
                <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border border-dashed text-muted-foreground"
                >
                    <Mail className="size-3.5" />
                </span>
                <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-foreground text-ui" title={invitation.email}>
                        <bdi dir="ltr">{invitation.email}</bdi>
                    </span>
                    <span className="truncate text-meta text-muted-foreground">
                        {inviter !== null ? t("invitedBy", { name: inviter }) : t("invitedByTeam")}
                    </span>
                </div>
            </div>
            <div className={cn(CELL_ROLE, "font-medium text-foreground text-ui md:px-0")}>{roles(invitation.role)}</div>
            <div className={cn(CELL_ACTIVITY, "flex min-w-0 flex-col")}>
                {expired ? (
                    <Badge dot tone="warning" tinted className="w-fit">
                        {t("expired")}
                    </Badge>
                ) : (
                    <>
                        <span className="truncate text-foreground text-ui">{t("waiting")}</span>
                        <span className="truncate text-meta text-muted-foreground">
                            {t("expires", { when: expiryText(invitation.expires_at, locale) })}
                        </span>
                    </>
                )}
            </div>
            <div className={CELL_ACTIONS}>
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <IconButton
                                size="sm"
                                variant="ghost"
                                aria-label={t("resendTo", { email: invitation.email })}
                                isLoading={resend.isPending}
                                onClick={resendNow}
                            />
                        }
                    >
                        <RefreshCw aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent>{t("resend")}</TooltipContent>
                </Tooltip>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={(props) => (
                            <IconButton
                                {...props}
                                size="sm"
                                variant="ghost"
                                aria-label={t("actions", { email: invitation.email })}
                            >
                                <MoreHorizontal aria-hidden="true" />
                            </IconButton>
                        )}
                    />
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={resendNow}>{t("resend")}</DropdownMenuItem>
                        <DropdownMenuItem variant="danger" onClick={() => setConfirming(invitation)}>
                            {t("revokeAction")}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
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
            <form id="team-invite-form" onSubmit={submit} className="grid gap-5" noValidate>
                <div className="grid gap-2">
                    <Label htmlFor="team-invite-email">{t("email")}</Label>
                    <Input
                        id="team-invite-email"
                        type="email"
                        dir="ltr"
                        autoComplete="off"
                        placeholder="name@example.com"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        aria-invalid={error !== null}
                    />
                </div>
                <fieldset className="grid gap-2">
                    <legend className="mb-2 font-medium text-foreground text-ui">{t("role")}</legend>
                    <RadioGroup value={role} onValueChange={(value) => setRole(value as MemberRole)} className="gap-2">
                        {[...grantableRoles(capabilities)].reverse().map((option) => (
                            <RadioCard key={option} value={option} className="items-start py-2.5">
                                <span className="flex min-w-0 flex-col gap-0.5">
                                    <span className="font-medium text-foreground text-ui">{roles(option)}</span>
                                    <span className="text-meta text-muted-foreground">{t(`roleHints.${option}`)}</span>
                                </span>
                            </RadioCard>
                        ))}
                    </RadioGroup>
                </fieldset>
                {error !== null && (
                    <p role="alert" className="text-danger text-ui">
                        {error}
                    </p>
                )}
            </form>
        </Dialog>
    );
}

/**
 * The membership zone, one card at the foot: leaving the shop (anyone but the last owner), and for
 * owners handing it over and closing it. Each is a row: what it does on the start side, the button at
 * the end. The card turns into the danger zone only when it holds the owner's irreversible actions.
 */
function MembershipZone({ members, owners }: { members: TeamMember[]; owners: number }) {
    const t = useTranslations("Team");
    const { shop, capabilities, membership } = useShop();
    const canClose = isAllowed(capabilities, "shop.close");
    return (
        <RecordCard
            title={canClose ? t("danger.title") : t("leave.cardTitle")}
            description={canClose ? t("danger.description") : undefined}
            className={canClose ? "border-danger-border" : undefined}
            bodyClassName="gap-0 py-1"
        >
            <div className="flex flex-col divide-y divide-border-subtle">
                <LeaveRow myRole={membership.role} owners={owners} />
                {canClose && isAllowed(capabilities, "ownership.transfer") && (
                    <TransferOwnership candidates={transferCandidates(members)} />
                )}
                {canClose && <CloseShop shop={shop} />}
            </div>
        </RecordCard>
    );
}

/** Every zone action looks the same: a red outline at one width; the solid red is kept for the dialog's final confirm. */
const ZONE_BUTTON = { size: "sm", variant: "outline", tone: "danger", className: "min-w-28" } as const;

/** One row of the zone: title and consequence on the start side, the action at the end. */
function ZoneRow({ title, description, action }: { title: string; description: string; action: React.ReactNode }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
            <div className="flex min-w-0 max-w-[36rem] flex-col gap-0.5">
                <span className="font-medium text-foreground text-ui">{title}</span>
                <span className="text-meta text-muted-foreground">{description}</span>
            </div>
            {action}
        </div>
    );
}

function LeaveRow({ myRole, owners }: { myRole: MemberRole; owners: number }) {
    const t = useTranslations("Team.leave");
    const locale = useLocale();
    const errorText = useErrorText();
    const leave = useLeaveShop();
    const [open, setOpen] = useState(false);
    const gate = leaveGate(myRole, owners);
    return (
        <>
            <ZoneRow
                title={t("title")}
                description={t("description")}
                action={
                    <Gated gate={gate}>
                        <Button {...ZONE_BUTTON} disabled={!gate.allowed} onClick={() => setOpen(true)}>
                            {t("action")}
                        </Button>
                    </Gated>
                }
            />
            <ConfirmDialog
                open={open}
                onOpenChange={setOpen}
                title={t("confirmTitle")}
                description={t("confirmBody")}
                confirmLabel={t("confirm")}
                cancelLabel={t("cancel")}
                tone="danger"
                onConfirm={() =>
                    leave.mutateAsync().then(
                        () => window.location.assign(getPathname({ href: accountRoutes.shops.generate(), locale, shop: null })),
                        (error: unknown) => {
                            toast.add({ title: errorText(error), timeout: 4000, data: { tone: "error" } });
                            throw error;
                        },
                    )
                }
            />
        </>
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
            <Button
                variant="link"
                size="sm"
                type="button"
                className="justify-self-start px-0"
                onClick={() => onChange(EMPTY_PROOF)}
            >
                {t("usePassword")}
            </Button>
        </div>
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
        <>
            <ZoneRow
                title={t("title")}
                description={t("description")}
                action={
                    <Button {...ZONE_BUTTON} onClick={() => setOpen(true)} disabled={candidates.length === 0}>
                        {t("action")}
                    </Button>
                }
            />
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
        </>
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
        <>
            <ZoneRow
                title={t("title")}
                description={t("description")}
                action={
                    <Button {...ZONE_BUTTON} onClick={() => setOpen(true)}>
                        {t("action")}
                    </Button>
                }
            />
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
        </>
    );
}
