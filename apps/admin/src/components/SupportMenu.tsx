"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { AlertTriangle, ChevronEnd, LifeBuoy, ListOrdered, MessageCirclePlus } from "#/icons";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { Link, usePathname, useRouter } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { useDismissSetupGuide, useSetupGuide } from "#/lib/queries/setup-guide";
import { useRecentSupportTickets, useSupportCounts, useSupportMeta } from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { useCan, useShop } from "#/lib/shop/shop-context";
import { refFromPath } from "#/lib/support/entry";
import { registerSupportReporter } from "#/lib/support/report";
import { cn } from "#/lib/utils";
import { useOpenNewTicket } from "#/views/support/new/use-open-new-ticket";
import { HoursCard } from "#/views/support/parts/hours-card";

/**
 * The top bar's help button (`docs/support.md` §2 "Entry points"): a ghost lifebuoy between the
 * theme toggle and the bell, dotted while a ticket waits on the shop. Its popover offers «تیکت
 * جدید», the member's open tickets («منتظر پاسخ شما» first), an active incident, and the published
 * hours with whether the team is in now. The meta and recent tickets load only once it opens.
 */
export function SupportMenu() {
    const t = useTranslations("Support.shell");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const counts = useSupportCounts({ staleTime: 60_000 });
    const meta = useSupportMeta({ enabled: open });
    const recent = useRecentSupportTickets(open);
    const openNew = useOpenNewTicket();
    const waiting = counts.data?.awaiting_you ?? 0;
    const incident = meta.data?.incidents[0] ?? null;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={(props) => (
                    <IconButton
                        {...props}
                        variant="ghost"
                        size="sm"
                        aria-label={waiting > 0 ? t("labelWaiting", { count: formatNumber(waiting, locale) }) : t("label")}
                        className="relative"
                        data-testid="support-menu-trigger"
                    >
                        <LifeBuoy className="size-4" aria-hidden="true" />
                        {waiting > 0 ? (
                            <span aria-hidden="true" className="absolute end-1 top-1 size-1.5 rounded-full bg-warning-dot" />
                        ) : null}
                    </IconButton>
                )}
            />
            <PopoverContent align="end" sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1 p-1.5">
                <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
                    <p className="font-semibold text-ui">{t("title")}</p>
                    <Link
                        href={routes.support.list.generate() as never}
                        onClick={() => setOpen(false)}
                        className="text-link text-meta underline-offset-4 hover:underline"
                    >
                        {waiting > 0 ? t("myTicketsWaiting", { count: formatNumber(waiting, locale) }) : t("myTickets")}
                    </Link>
                </div>
                <Button
                    variant="secondary"
                    size="sm"
                    className="justify-start"
                    onClick={() => {
                        setOpen(false);
                        openNew({});
                    }}
                >
                    <MessageCirclePlus className="size-4" aria-hidden="true" />
                    {t("newTicket")}
                </Button>
                {open ? <ReopenGuideItem onDone={() => setOpen(false)} /> : null}
                {incident ? (
                    <div className="mt-1 flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle px-2.5 py-2 text-meta">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block font-medium text-warning">{incident.title}</span>
                            <span className="line-clamp-2 text-foreground">{incident.latest_update?.body ?? incident.body}</span>
                        </span>
                    </div>
                ) : null}
                {(recent.data ?? []).length > 0 ? (
                    <ul className="mt-1 flex flex-col border-border-subtle border-t pt-1">
                        {(recent.data ?? []).map((ticket) => (
                            <li key={ticket.id}>
                                <Link
                                    href={routes.support.detail.generate({ id: ticket.id }) as never}
                                    onClick={() => setOpen(false)}
                                    className="flex h-9 items-center gap-2 rounded-md px-2 text-ui hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                                >
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            "size-1.5 shrink-0 rounded-full",
                                            ticket.unread ? "bg-unread-dot" : "bg-transparent",
                                        )}
                                    />
                                    <span className="shrink-0 text-muted-foreground tabular-nums">
                                        #{formatOrderNumber(ticket.number, locale)}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{ticket.subject}</span>
                                    {ticket.status === "awaiting_you" ? (
                                        <span className="shrink-0 text-micro text-warning">{t("yourTurn")}</span>
                                    ) : null}
                                    <ChevronEnd className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                ) : null}
                {meta.data ? <HoursCard hours={meta.data.hours} className="mt-1" /> : null}
            </PopoverContent>
        </Popover>
    );
}

/**
 * «راهنمای راه‌اندازی فروشگاه», while the setup guide is put away with steps left: brings it back and goes
 * to the dashboard, where it lives. Asked for only once the popover opens.
 */
function ReopenGuideItem({ onDone }: { onDone: () => void }) {
    const t = useTranslations("Support.shell");
    const router = useRouter();
    const canManage = useCan("settings.manage");
    const { impersonatedBy } = useShop();
    const { data: guide } = useSetupGuide({ enabled: canManage && impersonatedBy === null });
    const reopen = useDismissSetupGuide();
    if (guide === undefined || !guide.dismissed || guide.complete) return null;
    const onReopen = async () => {
        const result = await runWithToast(() => reopen.mutateAsync(false), { error: t("setupGuideFailed") });
        if (result === undefined) return;
        onDone();
        router.push(routes.dashboard.generate() as never);
    };
    return (
        <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            isLoading={reopen.isPending}
            onClick={() => void onReopen()}
            data-testid="reopen-setup-guide"
        >
            <ListOrdered className="size-4" aria-hidden="true" />
            {t("setupGuide")}
        </Button>
    );
}

/**
 * Lets an error toast offer «گزارش به پشتیبانی» (`#/lib/support/report`): registers, for as long as
 * the shop shell is mounted, how to open the new-ticket page with the failed call's request id and
 * the page's record.
 */
export function SupportReporterBridge() {
    const t = useTranslations("Support.shell");
    const openNew = useOpenNewTicket();
    const pathname = usePathname();
    useEffect(() => {
        registerSupportReporter({
            label: t("reportToast"),
            open: (requestId) => openNew({ requestId: requestId ?? undefined, ref: refFromPath(pathname) }),
            openEntry: (entry) => openNew(entry),
        });
        return () => registerSupportReporter(null);
    }, [t, openNew, pathname]);
    return null;
}
