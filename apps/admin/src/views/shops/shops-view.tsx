"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { PageHeader } from "#/components/PageHeader";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { Mail, Plus, Store } from "#/icons";
import { acceptInviteByIdAction, declineInviteAction, leaveShopAction } from "#/lib/account-actions";
import { chooseShopAction } from "#/lib/auth-actions";
import { AccountLink, crossShopHref, useAccountRouter } from "#/lib/i18n/navigation";
import { accountRoutes, routes } from "#/lib/routes";
import { isAvailableShopStatus } from "#/lib/shop/shop-status";

type Membership = AdminSchemas["schemas"]["StaffMembership"];
type PendingInvitation = AdminSchemas["schemas"]["PendingInvitation"];

interface ShopsViewProps {
    memberships: Membership[];
    invitations: PendingInvitation[];
    emailUnverified: boolean;
    meter: { used: number; max: number };
}

/** Initials of a shop name for the logo fallback (first letters of the first two words). */
function initials(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    return words
        .slice(0, 2)
        .map((word) => [...word][0] ?? "")
        .join("");
}

/**
 * The shop list (`/shops`): one row per membership with its role and status, then pending
 * invitations, and the one primary, "Create shop" (off at the cap, with the reason). Opening a shop
 * writes the last-shop hint first and then does a full navigation, so nothing of another shop's
 * tree, cache or stream survives (`docs/multi-workspace.md` §2.1.2).
 */
export function ShopsView({ memberships, invitations, emailUnverified, meter }: ShopsViewProps) {
    const t = useTranslations("Shops");
    const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
    const shown = memberships.filter((membership) => !left.has(membership.membership_id));
    const atCap = meter.max > 0 && meter.used >= meter.max;
    const createButton = atCap ? (
        <Tooltip>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a disabled button takes no focus or hover, so the wrapper carries them and keyboard users still reach the cap reason */}
            <TooltipTrigger render={<span tabIndex={0} />}>
                <Button variant="primary" size="sm" disabled>
                    <Plus aria-hidden="true" />
                    {t("create")}
                </Button>
            </TooltipTrigger>
            <TooltipContent>{t("capReached", { max: meter.max })}</TooltipContent>
        </Tooltip>
    ) : (
        // oxlint-disable-next-line raayti/single-primary-action -- the live twin of the disabled "Create shop" above; the two never render together
        <Button variant="primary" size="sm" render={<AccountLink href={accountRoutes.shopsNew.generate()} />}>
            <Plus aria-hidden="true" />
            {t("create")}
        </Button>
    );

    return (
        <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t("meter", { used: meter.used, max: meter.max })}
                primaryAction={createButton}
            />
            {shown.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-border border-dashed px-6 py-10 text-center">
                    <Store className="size-6 text-muted-foreground" aria-hidden="true" />
                    <p className="font-medium text-body">{t("empty.title")}</p>
                    <p className="text-muted-foreground text-ui">{t("empty.description")}</p>
                </div>
            ) : (
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
                    {shown.map((membership) => (
                        <ShopRow
                            key={membership.membership_id}
                            membership={membership}
                            onLeft={() => setLeft((current) => new Set(current).add(membership.membership_id))}
                        />
                    ))}
                </ul>
            )}
            {(invitations.length > 0 || emailUnverified) && (
                <Invitations invitations={invitations} emailUnverified={emailUnverified} />
            )}
        </section>
    );
}

function ShopRow({ membership, onLeft }: { membership: Membership; onLeft: () => void }) {
    const t = useTranslations("Shops");
    const roles = useTranslations("Roles");
    const locale = useLocale();
    const [pending, startOpen] = useTransition();
    const { shop } = membership;
    const available = isAvailableShopStatus(shop.status);

    const open = () =>
        startOpen(async () => {
            const { ok } = await chooseShopAction(shop.slug);
            if (!ok) {
                toast.add({ title: t("openFailed"), timeout: 4000, data: { tone: "error" } });
                return;
            }
            window.location.assign(crossShopHref(shop.slug, routes.dashboard.generate(), locale));
        });

    return (
        <li className="flex items-center gap-3 px-4 py-3">
            {shop.logo ? (
                // oxlint-disable-next-line nextjs/no-img-element -- the shop's own logo from the media bucket; next/image remote patterns differ per environment
                <img src={shop.logo} alt="" className="size-10 shrink-0 rounded-md border border-border object-contain" />
            ) : (
                <span
                    className="grid size-10 shrink-0 place-items-center rounded-md bg-muted font-semibold text-muted-foreground text-ui"
                    aria-hidden="true"
                >
                    {initials(shop.name)}
                </span>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium text-body text-foreground-heading">{shop.name}</span>
                <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
                    <bdi dir="ltr">{shop.slug}</bdi>
                    <Badge variant="outline">{roles(membership.role)}</Badge>
                    {!available && (
                        <Badge variant="outline" tone="warning" dot>
                            {t(`status.${shop.status === "archived" ? "archived" : "suspended"}`)}
                        </Badge>
                    )}
                </span>
            </div>
            {available ? (
                <div className="flex shrink-0 items-center gap-2">
                    <LeaveShop slug={shop.slug} name={shop.name} onLeft={onLeft} />
                    <Button size="sm" onClick={open} isLoading={pending} disabled={pending}>
                        {t("open")}
                    </Button>
                </div>
            ) : (
                <span className="text-meta text-muted-foreground">{t("unavailable")}</span>
            )}
        </li>
    );
}

/** Refusals of `POST team/leave` with their own sentence; anything else reads as "didn't work". */
const LEAVE_ERRORS: ReadonlySet<string> = new Set(["E_LAST_OWNER", "E_TOO_MANY_REQUESTS"]);

/**
 * "Leave" on a shop row (`docs/multi-workspace.md` §4.2: anyone may leave unless they are the last
 * owner). The shop list is the one place every member reaches, staff included: the team settings
 * page is admin-only. The API holds the last-owner rule; its refusal comes back as a toast.
 */
function LeaveShop({ slug, name, onLeft }: { slug: string; name: string; onLeft: () => void }) {
    const t = useTranslations("Shops.leave");
    const locale = useLocale();
    const router = useAccountRouter();
    const leave = async () => {
        const result = await leaveShopAction(slug, locale);
        if (!result.ok) {
            const code = result.error ?? "failed";
            toast.add({ title: t(`errors.${LEAVE_ERRORS.has(code) ? code : "failed"}`), timeout: 4000, data: { tone: "error" } });
            throw new Error(code);
        }
        onLeft();
        toast.add({ title: t("done", { name }), timeout: 2500, data: { tone: "success" } });
        router.refresh();
    };
    return (
        <ConfirmDialog
            trigger={
                <Button size="sm" variant="ghost">
                    {t("action")}
                </Button>
            }
            title={t("confirmTitle", { name })}
            description={t("confirmBody")}
            confirmLabel={t("confirm")}
            cancelLabel={t("cancel")}
            tone="danger"
            onConfirm={leave}
        />
    );
}

function Invitations({ invitations, emailUnverified }: { invitations: PendingInvitation[]; emailUnverified: boolean }) {
    const t = useTranslations("Shops.invitations");
    const roles = useTranslations("Roles");
    const locale = useLocale();
    const [answered, setAnswered] = useState<ReadonlySet<number>>(new Set());
    const [busy, setBusy] = useState<number | null>(null);
    const visible = invitations.filter((invitation) => !answered.has(invitation.id));

    const answer = async (id: number, kind: "accept" | "decline") => {
        setBusy(id);
        const result = kind === "accept" ? await acceptInviteByIdAction(id, locale) : await declineInviteAction(id, locale);
        setBusy(null);
        if (!result.ok) {
            toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
            return;
        }
        if (result.redirectTo) {
            window.location.assign(result.redirectTo);
            return;
        }
        setAnswered((current) => new Set(current).add(id));
        toast.add({ title: t("declined"), timeout: 2500, data: { tone: "success" } });
    };

    return (
        <section className="flex flex-col gap-3" aria-labelledby="shops-invitations">
            <h2 id="shops-invitations" className="font-semibold text-heading">
                {t("title")}
            </h2>
            {emailUnverified && (
                <p className="rounded-md bg-info-subtle px-3 py-2 text-info text-ui">
                    {t.rich("emailUnverified", {
                        link: (chunks) => (
                            <AccountLink href={accountRoutes.account.generate()} className="font-medium underline">
                                {chunks}
                            </AccountLink>
                        ),
                    })}
                </p>
            )}
            {visible.length > 0 && (
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
                    {visible.map((invitation) => (
                        <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            <Mail className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate font-medium text-body">{invitation.shop.name}</span>
                                <span className="text-meta text-muted-foreground">
                                    {invitation.inviter
                                        ? t("from", { inviter: invitation.inviter, role: roles(invitation.role) })
                                        : t("asRole", { role: roles(invitation.role) })}
                                </span>
                            </div>
                            <div className="flex gap-2">
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => answer(invitation.id, "decline")}
                                    disabled={busy !== null}
                                >
                                    {t("decline")}
                                </Button>
                                <Button
                                    size="sm"
                                    onClick={() => answer(invitation.id, "accept")}
                                    isLoading={busy === invitation.id}
                                    disabled={busy !== null}
                                >
                                    {t("accept")}
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
