"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Disclosure } from "#/components/record/disclosure";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { UserPlus } from "#/icons";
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
    const impacts = useTranslations("Support.new.impact.options");
    const locale = useLocale() as Locale;
    const meta = useSupportMeta();
    const topic = meta.data?.topics.find((item) => item.key === ticket.category_key);
    const fieldLabel = (key: string) => {
        const field = topic?.fields.find((item) => item.key === key);
        return field ? field.label[locale] || field.label.fa : key;
    };
    const context = Object.entries(ticket.context).filter(
        ([key]) => key !== "failed_requests" && key !== "locale" && key !== "timezone",
    );
    const failed = Array.isArray(ticket.context.failed_requests) ? ticket.context.failed_requests.length : 0;
    return (
        <RecordCard title={t("title")}>
            <KeyValueList>
                <KeyValue label={t("topic")} value={topic ? topicName(topic, locale) : ticket.category_key} />
                {ticket.impact ? <KeyValue label={t("impact")} value={impacts(ticket.impact)} /> : null}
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
            {context.length > 0 || failed > 0 ? (
                <div className="mt-3">
                    <Disclosure
                        label={t("context")}
                        summary={t("contextSummary", { count: context.length + (failed > 0 ? 1 : 0) })}
                    >
                        <KeyValueList>
                            {context.map(([key, value]) => (
                                <KeyValue
                                    key={key}
                                    label={t.has(`contextKeys.${key}`) ? t(`contextKeys.${key}` as never) : key}
                                    value={<bdi dir="auto">{String(value)}</bdi>}
                                />
                            ))}
                            {failed > 0 ? (
                                <KeyValue label={t("contextKeys.failed_requests")} value={t("failedCount", { count: failed })} />
                            ) : null}
                        </KeyValueList>
                    </Disclosure>
                </div>
            ) : null}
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

function PeopleCard({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support.thread.people");
    const update = useUpdateSupportTicket(ticket.id);
    const share = useSettleMutation({
        committedValue: ticket.shared_with_shop,
        mutate: (next: boolean) => update.mutateAsync({ shared_with_shop: next }),
    });
    const requester = ticket.participants.find((person) => person.role === "requester");
    const cc = ticket.participants.filter((person) => person.role === "cc");
    return (
        <RecordCard title={t("title")} action={ticket.can.cc ? <CcPicker ticket={ticket} /> : undefined}>
            <KeyValueList>
                <KeyValue label={t("creator")} value={requester?.name ?? ticket.requester?.name ?? t("unknown")} />
                <KeyValue
                    label={t("cc")}
                    value={cc.length > 0 ? cc.map((person) => person.name ?? t("unknown")).join(t("namesJoin")) : t("noCc")}
                />
            </KeyValueList>
            {ticket.can.share ? (
                <SettingRow
                    className="mt-3"
                    htmlFor={`support-share-${ticket.id}`}
                    label={t("share")}
                    hint={t("shareHint")}
                    control={
                        <Switch
                            id={`support-share-${ticket.id}`}
                            checked={share.pending}
                            onCheckedChange={(next) => share.setPending(next === true)}
                        />
                    }
                />
            ) : null}
        </RecordCard>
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
                    <Button {...props} size="xs" variant="ghost">
                        <UserPlus className="size-3.5" aria-hidden="true" />
                        {t("addCc")}
                    </Button>
                )}
            />
            <PopoverContent align="end" className="flex w-64 flex-col gap-1 p-1.5">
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
