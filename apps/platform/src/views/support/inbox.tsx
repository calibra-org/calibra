"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DebouncedSearch, Pager } from "#/components/billing/ListParts";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { ListFrame } from "#/components/ListFrame";
import { PageHeader } from "#/components/PageHeader";
import { FilterBar, Page } from "#/components/Panel";
import {
    localizedName,
    NameAvatar,
    PresenceDots,
    PriorityGlyph,
    SlaChip,
    SupportStatusPill,
    SupportSubnav,
    ticketNumber,
    useMinuteClock,
} from "#/components/support/SupportParts";
import { TabStrip } from "#/components/TabStrip";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog } from "#/components/ui/dialog";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import { Inbox, Trash2, TriangleAlert, X, Zap } from "#/icons";
import { formatDateTime, formatNumber, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { isEditableTarget } from "#/lib/keyboard";
import {
    SUPPORT_PRIORITIES,
    SUPPORT_SETTABLE_STATUSES,
    SUPPORT_VIEWS,
    type SupportBulkInput,
    useBulkSupportTickets,
    useMarkSupportSeen,
    useSetSupportAway,
    useSupportCategories,
    useSupportCounts,
    useSupportMacros,
    useSupportOperators,
    useSupportTeams,
    useSupportTickets,
    useSupportViewCrud,
    useSupportViews,
    useTakeNextTicket,
} from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { splitList } from "#/lib/support";
import type { SupportCategory, SupportTicketRow } from "#/lib/types";
import { cn } from "#/lib/utils";

const urlState = {
    view: parseAsStringLiteral(SUPPORT_VIEWS).withDefault("open"),
    saved: parseAsInteger,
    q: parseAsString.withDefault(""),
    priority: parseAsString.withDefault(""),
    category: parseAsString.withDefault(""),
    team: parseAsString.withDefault(""),
    shop: parseAsInteger,
    page: parseAsInteger.withDefault(1),
};

const ALL = "__all";
/** The priority filter's extra choice: tickets the shop flagged «the shop is down» (`emergency=true`). */
const EMERGENCY = "emergency";
const COLUMNS = 9;

type SupportT = ReturnType<typeof useTranslations<"Support">>;

/**
 * Console → Support inbox (`docs/support.md` §3): system views with live counts, the operator's
 * saved views, filters on priority / topic / team, a search that jumps on `#1234`, and one row per
 * ticket sorted by the nearest SLA due time (the server's order, never creation time). Rows carry
 * the SLA chip, priority, number, subject, shop and plan, topic, requester, assignee, last activity
 * and who else is on the ticket. Selecting rows opens the bulk bar (assign, status, priority, tags,
 * macro). The view refetches every 15 s, the counts every minute. `j` / `k` move, `x` selects,
 * Enter opens.
 */
export function SupportInboxView({ selfId, role }: { selfId: number; role: string }) {
    const t = useTranslations("Support");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const router = useRouter();
    const now = useMinuteClock();
    const [url, setUrl] = useQueryStates(urlState, { history: "replace" });
    const counts = useSupportCounts();
    const categories = useSupportCategories();
    const teams = useSupportTeams();
    const views = useSupportViews();
    const list = useSupportTickets({
        view: url.saved === null ? url.view : undefined,
        viewId: url.saved ?? undefined,
        q: url.q || undefined,
        priority: url.priority && url.priority !== EMERGENCY ? url.priority : undefined,
        emergency: url.priority === EMERGENCY || undefined,
        category: url.category || undefined,
        team: url.team || undefined,
        shop: url.shop ?? undefined,
        page: url.page,
    });
    /** The shop filter comes from a shop's Tickets tab; its name is read off the first row. */
    const shopName =
        url.shop === null ? null : ((list.data?.data ?? []).find((row) => row.shop.id === url.shop)?.shop.name ?? `#${url.shop}`);
    const rows = useMemo(() => list.data?.data ?? [], [list.data]);
    const meta = list.data?.meta;
    const [picked, setPicked] = useState<Set<number>>(() => new Set());
    const [rawCursor, setCursor] = useState(-1);
    const bodyRef = useRef<HTMLTableSectionElement>(null);
    const seen = useMarkSupportSeen();
    const markSeen = seen.mutate;

    /** Opening the inbox clears the new-ticket badge; the Mentions view clears the mention badge. */
    useEffect(() => {
        markSeen({ tickets: true, mentions: url.view === "mentions" && url.saved === null });
    }, [markSeen, url.view, url.saved]);

    /** New rows (a page switch or a poll) clamp the keyboard cursor and leave out any selection that left the page. */
    const selected = useMemo(() => {
        const ids = new Set(rows.map((row) => row.id));
        return new Set([...picked].filter((id) => ids.has(id)));
    }, [picked, rows]);
    const cursor = Math.min(rawCursor, rows.length - 1);

    const toggle = useCallback(
        (id: number) => {
            setPicked((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
            });
        },
        [setPicked],
    );

    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            if (isEditableTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
            if (rows.length === 0) return;
            if (event.code === "KeyJ") {
                event.preventDefault();
                setCursor(Math.min(rows.length - 1, cursor + 1));
            } else if (event.code === "KeyK") {
                event.preventDefault();
                setCursor(Math.max(0, cursor - 1));
            } else if (event.code === "KeyX" && cursor >= 0 && rows[cursor]) {
                event.preventDefault();
                toggle(rows[cursor].id);
            } else if (event.key === "Enter" && cursor >= 0 && rows[cursor]) {
                event.preventDefault();
                router.push(routes.support.ticket.generate({ id: rows[cursor].id }));
            } else if (event.key === "Escape") {
                setCursor(-1);
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [rows, cursor, router, toggle]);

    useEffect(() => {
        if (cursor < 0) return;
        bodyRef.current?.querySelector<HTMLElement>(`[data-row="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
    }, [cursor]);

    const categoryByKey = useMemo(() => new Map((categories.data ?? []).map((c) => [c.key, c])), [categories.data]);
    const onSearch = useCallback((next: string) => void setUrl({ q: next || null, page: null }), [setUrl]);
    const filtered = url.q !== "" || url.priority !== "" || url.category !== "" || url.team !== "";
    const savedView = url.saved === null ? null : (views.data ?? []).find((v) => v.id === url.saved);
    const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

    return (
        <Page fill>
            <PageHeader
                title={t("inbox.title")}
                description={t("inbox.subtitle")}
                actions={<InboxActions selfId={selfId} t={t} />}
            />
            <SupportSubnav />

            <TabStrip
                label={t("inbox.viewsLabel")}
                value={url.saved === null ? url.view : ("" as never)}
                onChange={(key) => void setUrl({ view: key === "open" ? null : key, saved: null, page: null })}
                items={SUPPORT_VIEWS.map((key) => ({ key, label: t(`view.${key}`), count: counts.data?.views[key] }))}
            />

            <FilterBar
                end={
                    <SavedViews
                        role={role}
                        activeId={url.saved}
                        onPick={(id) => void setUrl({ saved: id, page: null })}
                        current={{
                            q: url.q || undefined,
                            priority: url.priority && url.priority !== EMERGENCY ? [url.priority] : undefined,
                            emergency: url.priority === EMERGENCY || undefined,
                            category: url.category ? [url.category] : undefined,
                            team: url.team ? [url.team] : undefined,
                            ...viewFilters(url.view),
                        }}
                        t={t}
                    />
                }
            >
                <DebouncedSearch value={url.q} onCommit={onSearch} placeholder={t("inbox.search")} className="min-w-48 flex-1" />
                <ConsoleSelect
                    ariaLabel={t("inbox.filterPriority")}
                    value={url.priority || ALL}
                    onValueChange={(v) => void setUrl({ priority: v === ALL ? null : v, page: null })}
                    className="h-8 w-44"
                    options={[
                        { value: ALL, label: t("inbox.anyPriority") },
                        ...SUPPORT_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
                        { value: EMERGENCY, label: t("inbox.emergency") },
                    ]}
                />
                <ConsoleSelect
                    ariaLabel={t("inbox.filterTopic")}
                    value={url.category || ALL}
                    onValueChange={(v) => void setUrl({ category: v === ALL ? null : v, page: null })}
                    className="h-8 w-44"
                    options={[
                        { value: ALL, label: t("inbox.anyTopic") },
                        ...(categories.data ?? []).map((c) => ({ value: c.key, label: localizedName(c.name, locale, c.key) })),
                    ]}
                />
                <ConsoleSelect
                    ariaLabel={t("inbox.filterTeam")}
                    value={url.team || ALL}
                    onValueChange={(v) => void setUrl({ team: v === ALL ? null : v, page: null })}
                    className="h-8 w-40"
                    options={[
                        { value: ALL, label: t("inbox.anyTeam") },
                        ...(teams.data ?? []).map((team) => ({
                            value: team.key,
                            label: localizedName(team.name, locale, team.key),
                        })),
                    ]}
                />
                {shopName !== null ? (
                    <Badge variant="outline" className="h-7 gap-1.5 px-2">
                        <bdi dir="auto">{t("inbox.shopActive", { name: shopName })}</bdi>
                        <button
                            type="button"
                            onClick={() => void setUrl({ shop: null, page: null })}
                            aria-label={t("inbox.clearShop")}
                            className="rounded-sm text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-3" aria-hidden="true" />
                        </button>
                    </Badge>
                ) : null}
                {savedView ? (
                    <Badge variant="outline" className="h-7 gap-1.5 px-2">
                        {t("inbox.savedActive", { name: savedView.name })}
                        <button
                            type="button"
                            onClick={() => void setUrl({ saved: null, page: null })}
                            aria-label={t("inbox.clearSaved")}
                            className="rounded-sm text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-3" aria-hidden="true" />
                        </button>
                    </Badge>
                ) : null}
            </FilterBar>

            {selected.size > 0 ? <BulkBar ids={[...selected]} onDone={() => setPicked(new Set())} t={t} /> : null}

            <ListFrame busy={list.isPlaceholderData} rows={rows.length} meta={meta} pending={list.isPending}>
                {list.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        description={tc("error")}
                        action={
                            <Button variant="outline" onClick={() => list.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : !list.isPending && rows.length === 0 ? (
                    <EmptyState
                        icon={Inbox}
                        title={filtered ? t("inbox.emptyFiltered") : t("inbox.empty")}
                        description={filtered ? undefined : t("inbox.emptyBody")}
                    />
                ) : (
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-10">
                                        <Checkbox
                                            checked={allSelected}
                                            indeterminate={!allSelected && selected.size > 0}
                                            onCheckedChange={(v) =>
                                                setPicked(v === true ? new Set(rows.map((r) => r.id)) : new Set())
                                            }
                                            aria-label={t("inbox.selectAll")}
                                        />
                                    </TableHead>
                                    <TableHead className="w-36">{t("inbox.colSla")}</TableHead>
                                    <TableHead className="w-24">{t("inbox.colNumber")}</TableHead>
                                    <TableHead className="min-w-64">{t("inbox.colSubject")}</TableHead>
                                    <TableHead className="w-36">{t("inbox.colShop")}</TableHead>
                                    <TableHead className="w-36">{t("inbox.colTopic")}</TableHead>
                                    <TableHead className="w-44">{t("inbox.colRequester")}</TableHead>
                                    <TableHead className="w-36">{t("inbox.colAssignee")}</TableHead>
                                    <TableHead className="w-28">{t("inbox.colActivity")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <SettledTableBody ref={bodyRef}>
                                {list.isPending
                                    ? ["r1", "r2", "r3", "r4", "r5", "r6"].map((k) => (
                                          <TableRow key={k}>
                                              <TableCell colSpan={COLUMNS}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          </TableRow>
                                      ))
                                    : rows.map((row, index) => (
                                          <TicketRow
                                              key={row.id}
                                              row={row}
                                              index={index}
                                              active={index === cursor}
                                              selected={selected.has(row.id)}
                                              onToggle={() => toggle(row.id)}
                                              onOpen={() => router.push(routes.support.ticket.generate({ id: row.id }))}
                                              category={categoryByKey.get(row.category_key)}
                                              selfId={selfId}
                                              now={now}
                                              locale={locale}
                                              t={t}
                                          />
                                      ))}
                            </SettledTableBody>
                        </Table>
                    </div>
                )}
            </ListFrame>

            {meta ? (
                <Pager
                    page={meta.page}
                    limit={meta.limit}
                    total={meta.total}
                    lastPage={meta.lastPage}
                    onPage={(next) => void setUrl({ page: next <= 1 ? null : next })}
                />
            ) : null}
        </Page>
    );
}

/** A system view as saved-view filters, so «ذخیرهٔ نما» keeps what the operator is looking at. */
function viewFilters(view: string): Record<string, unknown> {
    switch (view) {
        case "mine":
            return { assignee: "me", status: ["new", "open", "on_hold", "awaiting_customer"] };
        case "unassigned":
            return { assignee: "none", status: ["new", "open", "on_hold", "awaiting_customer"] };
        case "urgent":
            return { priority: ["urgent"], status: ["new", "open", "on_hold", "awaiting_customer"] };
        case "waiting":
            return { status: ["awaiting_customer"] };
        case "on_hold":
            return { status: ["on_hold"] };
        case "solved":
            return { status: ["solved"] };
        case "sla":
            return { sla: "due_soon" };
        case "open":
            return { status: ["new", "open", "on_hold", "awaiting_customer"] };
        default:
            return {};
    }
}

function TicketRow({
    row,
    index,
    active,
    selected,
    onToggle,
    onOpen,
    category,
    selfId,
    now,
    locale,
    t,
}: {
    row: SupportTicketRow;
    index: number;
    active: boolean;
    selected: boolean;
    onToggle: () => void;
    onOpen: () => void;
    category: SupportCategory | undefined;
    selfId: number;
    now: Date;
    locale: string;
    t: SupportT;
}) {
    return (
        <TableRow
            data-row={index}
            data-state={selected ? "selected" : undefined}
            aria-selected={active || undefined}
            onClick={onOpen}
            className={cn(
                "cursor-pointer transition-colors hover:bg-accent",
                selected && "bg-selected hover:bg-selected-hover",
                active && "outline-2 outline-ring -outline-offset-2",
            )}
        >
            <TableCell onClick={(event) => event.stopPropagation()}>
                <Checkbox
                    checked={selected}
                    onCheckedChange={onToggle}
                    aria-label={t("inbox.selectRow", { n: ticketNumber(row.number, locale) })}
                />
            </TableCell>
            <TableCell>
                <SlaChip sla={row.sla} now={now} compact />
            </TableCell>
            <TableCell>
                <span className="inline-flex items-center gap-1.5">
                    <PriorityGlyph priority={row.priority} />
                    <bdi dir="ltr" className="font-mono text-muted-foreground text-xs tabular-nums">
                        #{ticketNumber(row.number, locale)}
                    </bdi>
                </span>
            </TableCell>
            <TableCell className="max-w-0">
                <div className="flex min-w-0 items-center gap-2">
                    <PresenceDots presence={row.presence} selfId={selfId} />
                    <bdi dir="auto" className="min-w-0 truncate font-medium" title={row.subject}>
                        {row.subject}
                    </bdi>
                    {row.status !== "new" && row.status !== "open" ? <SupportStatusPill status={row.status} /> : null}
                    {row.escalated ? (
                        <Badge variant="secondary" tone="danger">
                            {t("inbox.escalated")}
                        </Badge>
                    ) : null}
                    {row.impact === "shop_down" ? (
                        <Badge variant="secondary" tone="danger" className="shrink-0">
                            {t("inbox.emergency")}
                        </Badge>
                    ) : null}
                </div>
            </TableCell>
            <TableCell className="max-w-0">
                <span className="flex min-w-0 items-center gap-1.5">
                    <bdi dir="auto" className="truncate" title={row.shop.name}>
                        {row.shop.name}
                    </bdi>
                    {row.shop.plan_key ? (
                        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                            {row.shop.plan_key}
                        </Badge>
                    ) : null}
                </span>
            </TableCell>
            <TableCell className="max-w-0 truncate text-muted-foreground">
                {localizedName(category?.name, locale, row.category_key)}
            </TableCell>
            <TableCell className="max-w-0">
                <span className="flex min-w-0 items-baseline gap-1" title={row.requester?.name ?? undefined}>
                    <bdi dir="auto" className="min-w-0 truncate">
                        {row.requester?.name ?? "—"}
                    </bdi>
                    {row.requester?.role ? (
                        <span className="shrink-0 text-muted-foreground text-xs">
                            · {t(`role.${row.requester.role}` as never)}
                        </span>
                    ) : null}
                </span>
            </TableCell>
            <TableCell className="max-w-0">
                {row.assignee ? (
                    <span className="flex min-w-0 items-center gap-1.5">
                        <NameAvatar name={row.assignee.name} src={row.assignee.avatar_url} className="size-5" />
                        <bdi dir="auto" className="truncate">
                            {row.assignee.name}
                        </bdi>
                    </span>
                ) : (
                    <span className="text-faint">{t("inbox.unassigned")}</span>
                )}
            </TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground" title={formatDateTime(row.last_message_at, locale)}>
                {formatRelativeTime(row.last_message_at, locale)}
            </TableCell>
        </TableRow>
    );
}

/** «بعدی» (take the most urgent unassigned ticket of my teams) and the «غایب» switch. */
function InboxActions({ selfId, t }: { selfId: number; t: SupportT }) {
    const router = useRouter();
    const takeNext = useTakeNextTicket();
    const operators = useSupportOperators();
    const away = useSetSupportAway();
    const me = (operators.data ?? []).find((op) => op.id === selfId);
    return (
        <>
            <label className="flex items-center gap-2 text-muted-foreground text-sm" title={t("inbox.awayHint")}>
                <Switch
                    checked={me?.away ?? false}
                    disabled={me === undefined || away.isPending}
                    onCheckedChange={(next) => away.mutate(next)}
                />
                {t("inbox.away")}
            </label>
            <Button
                variant="primary"
                disabled={takeNext.isPending}
                onClick={() =>
                    takeNext.mutate(undefined, {
                        onSuccess: (ticket) => {
                            if (ticket) router.push(routes.support.ticket.generate({ id: ticket.id }));
                            else toast.add({ title: t("inbox.queueEmpty"), data: { tone: "info" } });
                        },
                    })
                }
            >
                <Zap className="size-4" aria-hidden="true" />
                {t("inbox.takeNext")}
            </Button>
        </>
    );
}

/** Saved views: pick one, save the current filters as one (shared views are the owner's), delete the active one. */
function SavedViews({
    role,
    activeId,
    onPick,
    current,
    t,
}: {
    role: string;
    activeId: number | null;
    onPick: (id: number | null) => void;
    current: Record<string, unknown>;
    t: SupportT;
}) {
    const views = useSupportViews();
    const crud = useSupportViewCrud({ saved: t("views.saved"), deleted: t("views.deleted") });
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [shared, setShared] = useState(false);
    const rows = views.data ?? [];
    const active = rows.find((v) => v.id === activeId);
    const filters = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== undefined));
    return (
        <>
            <ConsoleSelect
                ariaLabel={t("views.pick")}
                value={activeId === null ? ALL : String(activeId)}
                onValueChange={(v) => onPick(v === ALL ? null : Number(v))}
                className="h-8 w-44"
                options={[
                    { value: ALL, label: t("views.none") },
                    ...rows.map((v) => ({
                        value: String(v.id),
                        label: v.shared ? t("views.sharedName", { name: v.name }) : v.name,
                    })),
                ]}
            />
            {active && (active.owner_platform_user_id !== null || role === "owner") ? (
                <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={t("views.delete")}
                    title={t("views.delete")}
                    onClick={() => crud.remove.mutate(active.id, { onSuccess: () => onPick(null) })}
                >
                    <Trash2 className="size-4" aria-hidden="true" />
                </IconButton>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                {t("views.save")}
            </Button>
            <Dialog
                open={open}
                onOpenChange={setOpen}
                title={t("views.saveTitle")}
                description={t("views.saveBody")}
                size="sm"
                footer={
                    <>
                        <Button variant="ghost" onClick={() => setOpen(false)}>
                            {t("common.cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            disabled={name.trim() === "" || crud.create.isPending}
                            onClick={() =>
                                crud.create.mutate(
                                    { name: name.trim(), filters, shared },
                                    {
                                        onSuccess: (result) => {
                                            setOpen(false);
                                            setName("");
                                            const id = (result.data as { id?: number } | undefined)?.id;
                                            if (typeof id === "number") onPick(id);
                                        },
                                    },
                                )
                            }
                        >
                            {t("common.save")}
                        </Button>
                    </>
                }
            >
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="view-name">{t("views.name")}</Label>
                        <Input id="view-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                    </div>
                    {role === "owner" ? (
                        <label className="flex items-center gap-2 text-sm">
                            <Switch checked={shared} onCheckedChange={setShared} />
                            {t("views.shared")}
                        </label>
                    ) : null}
                </div>
            </Dialog>
        </>
    );
}

/**
 * The bulk bar over the selected rows: assign, status, priority, add tags or apply a macro. Each
 * action is one request; the toast says how many changed, were already so, or failed.
 */
function BulkBar({ ids, onDone, t }: { ids: number[]; onDone: () => void; t: SupportT }) {
    const locale = useLocale();
    const bulk = useBulkSupportTickets();
    const operators = useSupportOperators();
    const macros = useSupportMacros();
    const [tags, setTags] = useState("");

    function run(input: SupportBulkInput) {
        bulk.mutate(
            { ...input, ids },
            {
                onSuccess: (result) => {
                    toast.add({
                        title: t("bulk.done", {
                            changed: formatNumber(result.changed.length, locale),
                            unchanged: formatNumber(result.unchanged.length, locale),
                            failed: formatNumber(result.failed.length, locale),
                        }),
                        data: { tone: result.failed.length > 0 ? "warning" : "success" },
                    });
                    onDone();
                },
            },
        );
    }

    return (
        <div
            role="toolbar"
            aria-label={t("bulk.label")}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-selected-border bg-selected px-3 py-2"
        >
            <span className="font-medium text-selected-foreground text-sm">
                {t("bulk.selected", { n: formatNumber(ids.length, locale) })}
            </span>
            <ConsoleSelect
                ariaLabel={t("bulk.assign")}
                value=""
                onValueChange={(v) => run({ action: "assign", assignee_id: v === "none" ? null : Number(v) })}
                className="h-7 w-40"
                options={[
                    { value: "", label: t("bulk.assign") },
                    { value: "none", label: t("inbox.unassigned") },
                    ...(operators.data ?? []).map((op) => ({ value: String(op.id), label: op.name })),
                ]}
            />
            <ConsoleSelect
                ariaLabel={t("bulk.status")}
                value=""
                onValueChange={(v) => v && run({ action: "status", status: v })}
                className="h-7 w-40"
                options={[
                    { value: "", label: t("bulk.status") },
                    ...SUPPORT_SETTABLE_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
                ]}
            />
            <ConsoleSelect
                ariaLabel={t("bulk.priority")}
                value=""
                onValueChange={(v) => v && run({ action: "priority", priority: v })}
                className="h-7 w-32"
                options={[
                    { value: "", label: t("bulk.priority") },
                    ...SUPPORT_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
                ]}
            />
            <ConsoleSelect
                ariaLabel={t("bulk.macro")}
                value=""
                onValueChange={(v) => v && run({ action: "macro", macro_id: Number(v) })}
                className="h-7 w-44"
                options={[
                    { value: "", label: t("bulk.macro") },
                    ...(macros.data ?? []).map((m) => ({ value: String(m.id), label: m.title })),
                ]}
            />
            <form
                className="flex items-center gap-1"
                onSubmit={(event) => {
                    event.preventDefault();
                    const add = splitList(tags);
                    if (add.length === 0) return;
                    run({ action: "tags", add_tags: add });
                    setTags("");
                }}
            >
                <Input
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder={t("bulk.tagsPlaceholder")}
                    aria-label={t("bulk.tags")}
                    className="h-7 w-40"
                />
                <Button type="submit" size="sm" variant="secondary" disabled={tags.trim() === ""}>
                    {t("bulk.addTags")}
                </Button>
            </form>
            <Button size="sm" variant="ghost" className="ms-auto" onClick={onDone}>
                {t("bulk.clear")}
            </Button>
        </div>
    );
}
