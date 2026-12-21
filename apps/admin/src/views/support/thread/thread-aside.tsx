"use client";

import { ClientPartLine, ClientScreenLine, parseClientBrowser, parseClientScreen } from "@raayti/panel-kit/client-context";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { UserPlus, X } from "#/icons";
import { formatDateTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    type SupportNotificationPrefs,
    type SupportTicket,
    useSupportMeta,
    useSupportPrefs,
    useUpdateSupportPrefs,
    useUpdateSupportTicket,
} from "#/lib/queries/support";
import { useTeamMembers } from "#/lib/queries/team";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { routes } from "#/lib/routes";
import { useCan, useShop } from "#/lib/shop/shop-context";

import { RefChip } from "../parts/linked-records";
import { AgentAvatar, PersonAvatar } from "../parts/people";
import { topicName } from "../parts/start-fields";

/**
 * The thread's aside: what the ticket is about (topic, impact, the topic's answers, linked records,
 * the captured context), who is in it (the creator, CC'd teammates, shared with the shop), the
 * temporary panel access and the caller's notifications (this ticket's mute, and their per-channel
 * Support switches for the shop). The switches settle before they write (`useSettleMutation`), and the
 * API ignores a same-value PATCH, so flicking one back and forth leaves no trace.
 */
export function ThreadAside({ ticket }: { ticket: SupportTicket }) {
    return (
        <>
            <AboutCard ticket={ticket} />
            <PeopleCard ticket={ticket} />
            <ContextCard ticket={ticket} />
            {ticket.can.grant_access || ticket.can.revoke_access || ticket.access_granted_until ? (
                <AccessCard ticket={ticket} />
            ) : null}
            <NotifyCard ticket={ticket} />
        </>
    );
}

const CHANNELS = ["in_app", "email", "sms"] as const satisfies ReadonlyArray<keyof SupportNotificationPrefs>;

/**
 * «اعلان‌ها»: this ticket's mute (a participant only) and the member's per-channel Support switches,
 * which apply to every ticket of the shop. Hidden while a console operator is signed in as the member:
 * the API refuses those writes.
 */
function NotifyCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.notify");
    const { impersonatedBy } = useShop();
    const prefs = useSupportPrefs();
    if (impersonatedBy !== null) return null;
    return (
        <RecordCard title={t("title")}>
            <div className="flex flex-col gap-3">
                {ticket.my_muted !== null ? <MuteRow ticket={ticket} muted={ticket.my_muted} /> : null}
                {prefs.data ? (
                    <div className="flex flex-col gap-2">
                        <div className="flex flex-col gap-0.5">
                            <p className="font-medium text-ui">{t("channels")}</p>
                            <p className="text-meta text-muted-foreground">{t("channelsHint")}</p>
                        </div>
                        {CHANNELS.map((channel) => (
                            <ChannelRow key={channel} channel={channel} on={prefs.data[channel]} />
                        ))}
                    </div>
                ) : null}
            </div>
        </RecordCard>
    );
}

function MuteRow({ ticket, muted }: { ticket: SupportTicket; muted: boolean }) {
    const t = useTranslations("Support.thread.notify");
    const update = useUpdateSupportTicket(ticket.id);
    const mute = useSettleMutation({
        committedValue: muted,
        mutate: async (next: boolean) => {
            try {
                await update.mutateAsync({ muted: next });
            } catch {
                toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
            }
        },
    });
    return (
        <SettingRow
            htmlFor={`support-mute-${ticket.id}`}
            label={t("mute")}
            hint={t("muteHint")}
            control={
                <Switch
                    id={`support-mute-${ticket.id}`}
                    checked={mute.pending}
                    onCheckedChange={(next) => mute.setPending(next === true)}
                />
            }
        />
    );
}

function ChannelRow({ channel, on }: { channel: (typeof CHANNELS)[number]; on: boolean }) {
    const t = useTranslations("Support.thread.notify");
    const update = useUpdateSupportPrefs();
    const toggle = useSettleMutation({
        committedValue: on,
        mutate: async (next: boolean) => {
            try {
                await update.mutateAsync({ [channel]: next });
            } catch {
                toast.add({ title: t("failed"), timeout: 4000, data: { tone: "error" } });
            }
        },
    });
    return (
        <SettingRow
            htmlFor={`support-channel-${channel}`}
            label={t(channel)}
            control={
                <Switch
                    id={`support-channel-${channel}`}
                    checked={toggle.pending}
                    onCheckedChange={(next) => toggle.setPending(next === true)}
                />
            }
        />
    );
}

function AboutCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.about");
    const locale = useLocale() as Locale;
    const meta = useSupportMeta();
    const topic = meta.data?.topics.find((item) => item.key === ticket.category_key);
    const fieldLabel = (key: string) => {
        const field = topic?.fields.find((item) => item.key === key);
        return field ? field.label[locale] || field.label.fa : key;
    };
    return (
        <RecordCard title={t("title")}>
            <KeyValueList>
                <KeyValue label={t("topic")} value={topic ? topicName(topic, locale) : ticket.category_key} />
                {ticket.impact === "shop_down" ? <KeyValue label={t("impact")} value={t("emergency")} /> : null}
                {Object.entries(ticket.fields).map(([key, value]) => (
                    <KeyValue key={key} label={fieldLabel(key)} value={<bdi>{value}</bdi>} />
                ))}
                {ticket.created_at ? <KeyValue label={t("opened")} value={formatDateTime(ticket.created_at, locale)} /> : null}
                {ticket.followups.length > 0 ? (
                    <KeyValue
                        label={t("followups")}
                        value={
                            <span className="flex flex-wrap gap-1.5">
                                {ticket.followups.map((item) => (
                                    <Link
                                        key={item.id}
                                        href={routes.support.detail.generate({ id: item.id }) as never}
                                        className="text-link tabular-nums underline-offset-4 hover:underline"
                                    >
                                        #{item.number}
                                    </Link>
                                ))}
                            </span>
                        }
                    />
                ) : null}
            </KeyValueList>
            {ticket.refs.length > 0 ? (
                <div className="mt-3 flex flex-col gap-1.5">
                    <p className="text-meta text-muted-foreground">{t("refs")}</p>
                    <div className="flex flex-wrap gap-1.5">
                        {ticket.refs.map((ref) => (
                            <RefLink
                                key={`${ref.kind}:${ref.id}`}
                                kind={ref.kind}
                                id={ref.id}
                                label={ref.label}
                                exists={ref.exists}
                            />
                        ))}
                    </div>
                </div>
            ) : null}
        </RecordCard>
    );
}

/** Context keys drawn by {@link ContextCard} in this order; anything else follows as text. */
const CONTEXT_ORDER = ["page", "plan", "role", "browser", "screen", "locale", "timezone", "app_build", "failed_requests"];

/**
 * «اطلاعات همراه»: what the member's dashboard sent with the ticket, as dense aligned rows: the page
 * (a link back when it is a dashboard page, the path always left to right), the plan as a badge, the
 * role in words, the browser and the operating system with their logos and versions, the screen with
 * a phone or monitor icon, the language and time zone.
 */
function ContextCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.about");
    const people = useTranslations("Support.thread.people");
    const locale = useLocale() as Locale;
    const context = ticket.context;
    const keys = Object.keys(context).sort((a, b) => {
        const ia = CONTEXT_ORDER.indexOf(a);
        const ib = CONTEXT_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    if (keys.length === 0) return null;
    const label = (key: string) => (t.has(`contextKeys.${key}`) ? t(`contextKeys.${key}` as never) : key);
    const rows: Array<{ key: string; label: string; value: ReactNode }> = [];
    for (const key of keys) {
        const value = context[key];
        if (value === null || value === undefined || value === "") continue;
        switch (key) {
            case "page": {
                const path = String(value);
                const internal = path.startsWith("/") && !path.startsWith("//");
                rows.push({
                    key,
                    label: label(key),
                    value: internal ? (
                        <Link
                            href={path as never}
                            className="block truncate text-link underline-offset-4 hover:underline"
                            title={path}
                        >
                            <bdi dir="ltr">{path}</bdi>
                        </Link>
                    ) : (
                        <span className="block truncate" title={path}>
                            <bdi dir="ltr">{path}</bdi>
                        </span>
                    ),
                });
                break;
            }
            case "plan":
                rows.push({
                    key,
                    label: label(key),
                    value: (
                        <span className="inline-flex h-5 items-center rounded-full bg-accent-subtle px-2 font-medium text-accent-subtle-foreground text-meta">
                            <bdi>{String(value)}</bdi>
                        </span>
                    ),
                });
                break;
            case "role": {
                const role = MEMBER_ROLES.find((item) => item === value);
                rows.push({ key, label: label(key), value: role ? people(`roles.${role}`) : <bdi>{String(value)}</bdi> });
                break;
            }
            case "browser": {
                const parsed = parseClientBrowser(value);
                if (parsed.browser === null && parsed.os === null) {
                    rows.push({
                        key,
                        label: label(key),
                        value: (
                            <span className="block truncate">
                                <bdi>{String(value)}</bdi>
                            </span>
                        ),
                    });
                    break;
                }
                if (parsed.browser) {
                    rows.push({ key, label: label(key), value: <ClientPartLine part={parsed.browser} locale={locale} /> });
                }
                if (parsed.os) {
                    rows.push({ key: "os", label: label("os"), value: <ClientPartLine part={parsed.os} locale={locale} /> });
                }
                break;
            }
            case "screen": {
                const screen = parseClientScreen(value);
                rows.push({
                    key,
                    label: label(key),
                    value: screen ? (
                        <ClientScreenLine screen={screen} label={t(`screenKinds.${screen.kind}`)} />
                    ) : (
                        <bdi>{String(value)}</bdi>
                    ),
                });
                break;
            }
            case "locale":
                rows.push({
                    key,
                    label: label(key),
                    value: t.has(`locales.${String(value)}`) ? t(`locales.${String(value)}` as never) : String(value),
                });
                break;
            case "failed_requests":
                if (Array.isArray(value) && value.length > 0) {
                    rows.push({ key, label: label(key), value: t("failedCount", { count: value.length }) });
                }
                break;
            default:
                rows.push({
                    key,
                    label: label(key),
                    value: (
                        <span className="block truncate" title={String(value)}>
                            <bdi dir="auto">{typeof value === "object" ? JSON.stringify(value) : String(value)}</bdi>
                        </span>
                    ),
                });
        }
    }
    if (rows.length === 0) return null;
    return (
        <RecordCard title={t("context")}>
            <dl className="flex flex-col">
                {rows.map((row) => (
                    <div
                        key={row.key}
                        className="grid min-h-8 grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 border-border-subtle border-b last:border-b-0"
                    >
                        <dt className="text-meta text-muted-foreground">{row.label}</dt>
                        <dd className="min-w-0 text-ui">{row.value}</dd>
                    </div>
                ))}
            </dl>
        </RecordCard>
    );
}

/** A linked record as a chip that opens it (when the panel has a page for it and it still exists). */
function RefLink({
    kind,
    id,
    label,
    exists,
}: {
    kind: SupportTicket["refs"][number]["kind"];
    id: number;
    label: string | null;
    exists: boolean;
}) {
    const chip = <RefChip value={{ kind, id, label }} />;
    const href = refHref(kind, id);
    if (!exists || href === null) return chip;
    return (
        <Link
            href={href as never}
            className="rounded-md outline-none hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring"
        >
            {chip}
        </Link>
    );
}

function refHref(kind: string, id: number): string | null {
    switch (kind) {
        case "order":
            return routes.orders.detail.generate({ id });
        case "product":
            return routes.products.detail.generate({ id });
        case "customer":
            return routes.customers.detail.generate({ id });
        case "return":
            return routes.returns.detail.generate({ id });
        case "page":
            return routes.pages.detail.generate({ id });
        default:
            return null;
    }
}

/**
 * «افراد»: who is in the ticket. The requester and each CC'd teammate as a row (face, name, role in
 * the shop, and their email or phone as a quiet second line that truncates instead of wrapping), the
 * Raayti agent handling it, and the sharing switch as its own tight row.
 */
function PeopleCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.people");
    const { membership } = useShop();
    const update = useUpdateSupportTicket(ticket.id);
    const share = useSettleMutation({
        committedValue: ticket.shared_with_shop,
        mutate: (next: boolean) => update.mutateAsync({ shared_with_shop: next }),
    });
    const requester = ticket.participants.find((person) => person.role === "requester");
    const cc = ticket.participants.filter((person) => person.role === "cc");
    const removeCc = async (userId: number) => {
        try {
            await update.mutateAsync({ cc_user_ids: cc.map((person) => person.user_id).filter((id) => id !== userId) });
        } catch {
            toast.add({ title: t("ccFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };
    const agent = ticket.assignee;
    return (
        <RecordCard title={t("title")}>
            <div className="flex flex-col gap-3">
                <ul className="flex flex-col gap-0.5" aria-label={t("title")}>
                    {requester ? (
                        <PersonRow person={requester} me={requester.user_id === membership.id} caption={t("requester")} />
                    ) : ticket.requester ? (
                        <PersonRow
                            person={{ ...ticket.requester, member_role: null, contact: null }}
                            me={ticket.requester.user_id === membership.id}
                            caption={t("requester")}
                        />
                    ) : null}
                    {cc.map((person) => (
                        <PersonRow
                            key={person.user_id}
                            person={person}
                            me={person.user_id === membership.id}
                            onRemove={ticket.can.cc ? () => void removeCc(person.user_id) : undefined}
                        />
                    ))}
                </ul>
                {cc.length === 0 ? <p className="text-meta text-muted-foreground">{t("ccEmpty")}</p> : null}
                {ticket.can.cc ? <CcPicker ticket={ticket} /> : null}
                <div className="flex items-center gap-2.5 border-border-subtle border-t pt-3">
                    <AgentAvatar name={agent?.name} src={agent?.avatar_url} />
                    <div className="flex min-w-0 flex-col">
                        <span className="text-meta text-muted-foreground">{t("agent")}</span>
                        <span className="truncate font-medium text-ui">{agent?.name ?? t("agentPending")}</span>
                    </div>
                </div>
                {ticket.can.share ? (
                    <div className="flex items-center justify-between gap-3 border-border-subtle border-t pt-3">
                        <label htmlFor={`support-share-${ticket.id}`} className="flex min-w-0 flex-col">
                            <span className="font-medium text-ui">{t("share")}</span>
                            <span className="text-meta text-muted-foreground">
                                {share.pending ? t("shareOn") : t("shareOff")}
                            </span>
                        </label>
                        <Switch
                            id={`support-share-${ticket.id}`}
                            checked={share.pending}
                            onCheckedChange={(next) => share.setPending(next === true)}
                        />
                    </div>
                ) : null}
            </div>
        </RecordCard>
    );
}

const MEMBER_ROLES = ["owner", "admin", "staff"] as const;

/** One person: face, name («شما» for the viewer), shop role, contact; an optional remove on hover / focus. */
function PersonRow({
    person,
    me,
    caption,
    onRemove,
}: {
    person: Pick<SupportTicket["participants"][number], "user_id" | "name" | "avatar_url" | "member_role" | "contact">;
    me: boolean;
    caption?: string;
    onRemove?: () => void;
}) {
    const t = useTranslations("Support.thread.people");
    const name = person.name ?? person.contact ?? t("unknown");
    const contact = person.contact && person.contact !== person.name ? person.contact : null;
    const role = MEMBER_ROLES.find((value) => value === person.member_role);
    return (
        <li className="group/person relative flex items-center gap-2.5 rounded-md py-1.5">
            <PersonAvatar name={name} src={person.avatar_url} />
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    <bdi className="truncate font-medium text-ui" title={name}>
                        {name}
                    </bdi>
                    {me ? <span className="shrink-0 text-meta text-muted-foreground">({t("you")})</span> : null}
                    {role ? (
                        <span className="inline-flex h-[18px] shrink-0 items-center rounded bg-secondary px-1.5 text-micro text-muted-foreground">
                            {t(`roles.${role}`)}
                        </span>
                    ) : null}
                </span>
                <span className="flex min-w-0 items-center gap-1 text-meta text-muted-foreground">
                    {caption ? <span className="shrink-0">{caption}</span> : null}
                    {caption && contact ? <span aria-hidden="true">·</span> : null}
                    {contact ? (
                        <bdi dir="ltr" className="truncate" title={contact}>
                            {contact}
                        </bdi>
                    ) : null}
                </span>
            </div>
            {onRemove ? (
                <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t("remove", { name })}
                    onClick={onRemove}
                    className="opacity-0 focus-visible:opacity-100 group-hover/person:opacity-100 pointer-coarse:opacity-100"
                >
                    <X className="size-3.5" aria-hidden="true" />
                </Button>
            ) : null}
        </li>
    );
}

/** «افزودن همکار»: teammates to CC (owners and admins can list the team; the API checks the rest). */
function CcPicker({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.people");
    const canManageTeam = useCan("team.manage");
    const canList = canManageTeam;
    const members = useTeamMembers(canList);
    const update = useUpdateSupportTicket(ticket.id);
    const meta = useSupportMeta();
    const max = meta.data?.limits.cc_max ?? 5;
    const current = ticket.participants.filter((person) => person.role === "cc").map((person) => person.user_id);
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState<number[]>(current);
    if (!canList) return null;
    const requesterId = ticket.requester?.user_id ?? null;
    const save = async () => {
        try {
            await update.mutateAsync({ cc_user_ids: picked });
            setOpen(false);
        } catch {
            toast.add({ title: t("ccFailed"), timeout: 4000, data: { tone: "error" } });
        }
    };
    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (next) setPicked(current);
            }}
        >
            <PopoverTrigger
                render={(props) => (
                    <Button {...props} size="sm" variant="secondary" className="w-full">
                        <UserPlus className="size-3.5" aria-hidden="true" />
                        {t("addCc")}
                    </Button>
                )}
            />
            <PopoverContent align="start" className="flex w-64 flex-col gap-1 p-1.5">
                <p className="px-2 pt-1 pb-1.5 text-meta text-muted-foreground">{t("ccHint", { max })}</p>
                <ul className="flex max-h-60 flex-col overflow-y-auto">
                    {(members.data ?? [])
                        .filter((member) => member.account_id !== requesterId)
                        .map((member) => {
                            const checked = picked.includes(member.account_id);
                            const id = `support-cc-${member.account_id}`;
                            return (
                                <li key={member.account_id}>
                                    <label
                                        htmlFor={id}
                                        className="flex h-9 items-center gap-2 rounded-md px-2 text-ui hover:bg-accent"
                                    >
                                        <Checkbox
                                            id={id}
                                            checked={checked}
                                            disabled={!checked && picked.length >= max}
                                            onCheckedChange={(next) =>
                                                setPicked((list) =>
                                                    next === true
                                                        ? [...list, member.account_id]
                                                        : list.filter((value) => value !== member.account_id),
                                                )
                                            }
                                        />
                                        <span className="truncate">{member.display_name ?? member.email ?? member.phone}</span>
                                    </label>
                                </li>
                            );
                        })}
                </ul>
                <Button size="sm" variant="secondary" isLoading={update.isPending} onClick={() => void save()}>
                    {t("ccSave")}
                </Button>
            </PopoverContent>
        </Popover>
    );
}

/** «اجازه دسترسی موقت پشتیبانی به پنل»: on for 72 hours, off at any time; until when, in words. */
function AccessCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.access");
    const locale = useLocale() as Locale;
    const meta = useSupportMeta();
    const update = useUpdateSupportTicket(ticket.id);
    const active = ticket.access_granted_until !== null;
    const access = useSettleMutation({
        committedValue: active,
        mutate: (next: boolean) => update.mutateAsync({ access_grant: next }),
    });
    const canToggle = active ? ticket.can.revoke_access : ticket.can.grant_access;
    return (
        <RecordCard title={t("title")}>
            <SettingRow
                htmlFor={`support-access-${ticket.id}`}
                label={t("label")}
                hint={
                    active && ticket.access_granted_until
                        ? t("until", { when: formatDateTime(ticket.access_granted_until, locale) })
                        : t("hint", { hours: meta.data?.limits.access_grant_hours ?? 72 })
                }
                control={
                    <Switch
                        id={`support-access-${ticket.id}`}
                        checked={access.pending}
                        disabled={!canToggle}
                        onCheckedChange={(next) => access.setPending(next === true)}
                    />
                }
            />
        </RecordCard>
    );
}
