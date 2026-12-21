"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { EmptyState } from "#/components/empty-state";
import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { SearchField } from "#/components/ui/search-field";
import { toast } from "#/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { ArrowUpDown, Mail, Plus } from "#/icons";
import { acceptInviteByIdAction, declineInviteAction } from "#/lib/account-actions";
import { AccountLink } from "#/lib/i18n/navigation";
import { useShopsSummary } from "#/lib/queries/shops-summary";
import { accountRoutes } from "#/lib/routes";

import { ShopCard } from "./shop-card";
import { filterShops, SHOP_SORTS, type ShopEntry, type ShopSort, sortShops, TOOLBAR_FROM } from "./shop-summary";

type Membership = AdminSchemas["schemas"]["StaffMembership"];
type PendingInvitation = AdminSchemas["schemas"]["PendingInvitation"];

interface ShopsViewProps {
    memberships: Membership[];
    invitations: PendingInvitation[];
    emailUnverified: boolean;
    /** The account's shop-CREATION quota: shops it created against its cap (not its memberships). */
    meter: { used: number; max: number };
    /** The last shop this browser opened (a hint, never authority). */
    lastShop: string | null;
}

const SORT_LABEL: Record<ShopSort, "sortRecent" | "sortName" | "sortSales" | "sortAttention"> = {
    recent: "sortRecent",
    name: "sortName",
    sales: "sortSales",
    attention: "sortAttention",
};

/**
 * The shop list (`/shops`): one card per membership with the shop's brand, address, status, plan,
 * 30-day sales, today's orders, the work waiting in it and the team's last activity (from
 * `GET /staff/shops/summary`, streamed in after the cards paint from `/staff/me`), search and sort
 * from {@link TOOLBAR_FROM} shops, pending invitations first (they wait on you), and the one primary, "Create shop", with the
 * account's creation quota beside it (off at the cap, with the reason).
 */
export function ShopsView({ memberships, invitations, emailUnverified, meter, lastShop }: ShopsViewProps) {
    const t = useTranslations("Shops");
    const locale = useLocale();
    const summary = useShopsSummary();
    const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState<ShopSort>("recent");

    const entries = useMemo<ShopEntry[]>(() => {
        const byId = new Map((summary.data?.data ?? []).map((row) => [row.shop_id, row]));
        return memberships
            .filter((membership) => !left.has(membership.membership_id))
            .map((membership) => ({ membership, summary: byId.get(membership.shop.id) }));
    }, [memberships, left, summary.data]);
    const shown = useMemo(
        () => sortShops(filterShops(entries, query), sort, lastShop, locale),
        [entries, query, sort, lastShop, locale],
    );
    const days = summary.data?.meta.days ?? 30;
    const showToolbar = entries.length >= TOOLBAR_FROM;

    const atCap = meter.max > 0 && meter.used >= meter.max;
    const quota = (
        <Tooltip>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the quota line is plain text; focus lets keyboard users reach its explanation */}
            <TooltipTrigger render={<span tabIndex={0} />}>
                <span className="text-meta text-muted-foreground tabular-nums">
                    {t("quota", { used: meter.used, max: meter.max })}
                </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-72">
                {atCap ? t("capReached", { max: meter.max }) : t("quotaHint", { used: meter.used, max: meter.max })}
            </TooltipContent>
        </Tooltip>
    );
    const createButton = atCap ? (
        <Tooltip>
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a disabled button takes no focus or hover, so the wrapper carries them and keyboard users still reach the cap reason */}
            <TooltipTrigger render={<span tabIndex={0} />}>
                <Button variant="primary" size="sm" disabled>
                    <Plus aria-hidden="true" />
                    {t("create")}
                </Button>
            </TooltipTrigger>
            <TooltipContent className="max-w-72">{t("capReached", { max: meter.max })}</TooltipContent>
        </Tooltip>
    ) : (
        // oxlint-disable-next-line raayti/single-primary-action -- the live twin of the disabled "Create shop" above; the two never render together
        <Button variant="primary" size="sm" render={<AccountLink href={accountRoutes.shopsNew.generate()} />}>
            <Plus aria-hidden="true" />
            {t("create")}
        </Button>
    );

    return (
        <section className="mx-auto flex w-full max-w-6xl flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle", { count: entries.length })}
                actions={quota}
                primaryAction={createButton}
            />
            {(invitations.length > 0 || emailUnverified) && (
                <Invitations invitations={invitations} emailUnverified={emailUnverified} />
            )}
            {showToolbar && (
                <div className="flex flex-wrap items-center gap-2">
                    <SearchField
                        value={query}
                        onValueChange={setQuery}
                        placeholder={t("toolbar.search")}
                        clearLabel={t("toolbar.clear")}
                        debounceMs={0}
                        className="w-full sm:w-72"
                    />
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={(props) => (
                                <Button {...props} variant="outline" size="sm" className="ms-auto">
                                    <ArrowUpDown aria-hidden="true" />
                                    {t("toolbar.sort", { label: t(`toolbar.${SORT_LABEL[sort]}`) })}
                                    <MenuTriggerChevron />
                                </Button>
                            )}
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuRadioGroup value={sort} onValueChange={(next) => setSort(next as ShopSort)}>
                                {SHOP_SORTS.map((key) => (
                                    <DropdownMenuRadioItem key={key} value={key}>
                                        {t(`toolbar.${SORT_LABEL[key]}`)}
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            )}
            {entries.length === 0 && (
                <div className="rounded-lg border border-border bg-card">
                    <EmptyState
                        intent="first-use"
                        size="page"
                        illustration="generic"
                        title={t("empty.title")}
                        description={t("empty.description")}
                        action={
                            atCap ? undefined : (
                                <Button render={<AccountLink href={accountRoutes.shopsNew.generate()} />}>
                                    <Plus aria-hidden="true" />
                                    {t("create")}
                                </Button>
                            )
                        }
                    />
                </div>
            )}
            {entries.length > 0 && shown.length === 0 && (
                <div className="rounded-lg border border-border bg-card">
                    <EmptyState
                        intent="no-results"
                        size="card"
                        title={t("noResults.title")}
                        description={t("noResults.description", { query })}
                        action={{ label: t("noResults.clear"), onClick: () => setQuery("") }}
                    />
                </div>
            )}
            {shown.length > 0 && (
                <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {shown.map((entry) => (
                        <ShopCard
                            key={entry.membership.membership_id}
                            entry={entry}
                            loading={summary.isPending}
                            failed={summary.isError}
                            onRetry={() => void summary.refetch()}
                            days={days}
                            lastUsed={entry.membership.shop.slug === lastShop && entries.length > 1}
                            onLeft={() => setLeft((current) => new Set(current).add(entry.membership.membership_id))}
                        />
                    ))}
                </ul>
            )}
        </section>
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
