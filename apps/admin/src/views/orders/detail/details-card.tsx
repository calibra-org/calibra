"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { Disclosure } from "#/components/record/disclosure";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { Check, Plus, Trash2 } from "#/icons";
import { formatDateTime, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { useDeleteOrderMeta, useUpsertOrderMeta } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import type { AdminOrder } from "#/lib/types";

const BROWSER_MATCHERS: Array<{ name: string; pattern: RegExp }> = [
    { name: "Edge", pattern: /Edg\/(\d+)/ },
    { name: "Chrome", pattern: /Chrome\/(\d+)/ },
    { name: "Firefox", pattern: /Firefox\/(\d+)/ },
    { name: "Safari", pattern: /Version\/(\d+).*Safari/ },
];

/** The operating system a user agent names, or `null`. */
function osOf(ua: string): string | null {
    if (/Android/.test(ua)) return "Android";
    if (/iPhone|iPad/.test(ua)) return "iOS";
    if (/Windows/.test(ua)) return "Windows";
    if (/Mac/.test(ua)) return "macOS";
    if (/Linux/.test(ua)) return "Linux";
    return null;
}

/** A readable browser + OS from a user agent («Chrome 131 (Android)»); `null` when unknown. */
export function parseBrowser(ua: string | null): string | null {
    if (ua === null || ua.length === 0) return null;
    for (const matcher of BROWSER_MATCHERS) {
        const found = ua.match(matcher.pattern);
        if (found) {
            const os = osOf(ua);
            return os ? `${matcher.name} ${found[1]} (${os})` : `${matcher.name} ${found[1]}`;
        }
    }
    return null;
}

/** The channel the order came through, translated («فروشگاه آنلاین», «پنل مدیریت»). */
export function useChannelLabel(): (order: Pick<AdminOrder, "source" | "createdVia">) => string {
    const t = useTranslations("Orders.record.channels");
    return (order) => {
        const key = order.source ?? order.createdVia ?? null;
        return key !== null && t.has(key as never) ? t(key as never) : t("unknown");
    };
}

/**
 * «جزئیات سفارش» (`docs/detail-pages.md` §3.4 (3)): channel, the dates that matter, IP, browser and
 * referrer as read-only facts. The old «مبدا سفارش» card folds in here.
 */
export function DetailsCard({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record.details");
    const locale = useLocale() as Locale;
    const channel = useChannelLabel();
    const browser = parseBrowser(order.userAgent);
    return (
        <RecordCard title={t("title")} id="order-details">
            <KeyValueList>
                <KeyValue label={t("channel")} value={channel(order)} />
                {order.salesInvoice ? (
                    <KeyValue
                        label={t(`salesInvoice.${order.salesInvoice.kind}`)}
                        value={
                            <Link
                                href={routes.salesInvoices.detail.generate({ id: order.salesInvoice.id }) as never}
                                className="font-medium text-link underline-offset-4 hover:underline"
                                data-testid="order-sales-invoice"
                            >
                                {order.salesInvoice.number === null
                                    ? t("salesInvoice.open")
                                    : `#${formatOrderNumber(order.salesInvoice.number, locale)}`}
                            </Link>
                        }
                    />
                ) : null}
                <KeyValue label={t("placed")} value={formatDateTime(order.createdAt, locale)} />
                {order.paidAt !== null && <KeyValue label={t("paid")} value={formatDateTime(order.paidAt, locale)} />}
                {order.completedAt !== null && (
                    <KeyValue label={t("completed")} value={formatDateTime(order.completedAt, locale)} />
                )}
                {order.ipAddress && <KeyValue label={t("ip")} value={<bdi dir="ltr">{order.ipAddress}</bdi>} />}
                {browser !== null && (
                    <KeyValue label={t("browser")} value={<bdi dir="ltr">{browser}</bdi>} title={order.userAgent ?? undefined} />
                )}
                {order.referrer && (
                    <KeyValue
                        label={t("referrer")}
                        value={
                            <bdi dir="ltr" className="block truncate" title={order.referrer}>
                                {order.referrer}
                            </bdi>
                        }
                    />
                )}
            </KeyValueList>
        </RecordCard>
    );
}

/**
 * «فیلدهای سفارشی» (`docs/detail-pages.md` §3.4 (4)): a disclosure with a count summary. Each value
 * is saved with its own ✓ (an independent commit, never on blur); fields whose key starts with `_` stay
 * behind «نمایش فیلدهای مخفی».
 */
export function MetaFieldsCard({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record.fields");
    const locale = useLocale() as Locale;
    const upsert = useUpsertOrderMeta();
    const remove = useDeleteOrderMeta();
    const ids = { key: useId(), value: useId(), hidden: useId() };
    const [showHidden, setShowHidden] = useState(false);
    const [adding, setAdding] = useState(false);
    const [newKey, setNewKey] = useState("");
    const [newValue, setNewValue] = useState("");

    const visible = useMemo(() => Object.entries(order.metaVisible), [order.metaVisible]);
    const hidden = useMemo(() => Object.entries(order.metaHidden), [order.metaHidden]);
    const rows = showHidden ? [...visible, ...hidden] : visible;

    const save = (key: string, value: string) =>
        runWithToast(() => upsert.mutateAsync({ id: order.id, key, value }), { success: t("saved"), error: t("saveFailed") });
    const add = async () => {
        const key = newKey.trim();
        if (key === "") return;
        if (order.meta[key] !== undefined) {
            toast.add({ title: t("duplicate"), timeout: 3500, data: { tone: "error" } });
            return;
        }
        const done = await save(key, newValue);
        if (done !== undefined) {
            setNewKey("");
            setNewValue("");
            setAdding(false);
        }
    };

    const addForm = (
        <div className="flex flex-col gap-2 rounded-md bg-inset p-3">
            <label htmlFor={ids.key} className="font-medium text-foreground text-ui">
                {t("key")}
            </label>
            <Input id={ids.key} dir="ltr" value={newKey} onChange={(event) => setNewKey(event.target.value)} />
            <label htmlFor={ids.value} className="font-medium text-foreground text-ui">
                {t("value")}
            </label>
            <Input id={ids.value} value={newValue} onChange={(event) => setNewValue(event.target.value)} />
            <div className="flex gap-2">
                <Button
                    type="button"
                    size="sm"
                    onClick={() => void add()}
                    disabledReason={newKey.trim() === "" ? t("keyRequired") : undefined}
                    isLoading={upsert.isPending}
                >
                    {t("add")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
                    {t("cancel")}
                </Button>
            </div>
        </div>
    );

    if (visible.length === 0 && hidden.length === 0) {
        return (
            <RecordCard id="order-meta" bodyClassName="py-2.5">
                {adding ? (
                    addForm
                ) : (
                    <Button type="button" variant="ghost" size="sm" className="-mx-2 self-start" onClick={() => setAdding(true)}>
                        <Plus aria-hidden="true" />
                        {t("addField")}
                    </Button>
                )}
            </RecordCard>
        );
    }

    return (
        <RecordCard id="order-meta" bodyClassName="py-2.5">
            <Disclosure
                label={t("title")}
                summary={t("summary", { count: visible.length, label: formatNumber(visible.length, locale) })}
            >
                <ul className="flex flex-col gap-3">
                    {rows.map(([key, value]) => (
                        <MetaRow
                            key={key}
                            name={key}
                            initial={value}
                            onSave={(next) => save(key, next)}
                            onRemove={() =>
                                runWithToast(() => remove.mutateAsync({ id: order.id, key }), {
                                    success: t("removed"),
                                    error: t("removeFailed"),
                                })
                            }
                        />
                    ))}
                </ul>
                {hidden.length > 0 && (
                    <SettingRow
                        htmlFor={ids.hidden}
                        label={t("showHidden")}
                        control={<Switch id={ids.hidden} checked={showHidden} onCheckedChange={(next) => setShowHidden(next)} />}
                    />
                )}
                {adding ? (
                    addForm
                ) : (
                    <Button type="button" variant="ghost" size="sm" className="-mx-2 self-start" onClick={() => setAdding(true)}>
                        <Plus aria-hidden="true" />
                        {t("addField")}
                    </Button>
                )}
            </Disclosure>
        </RecordCard>
    );
}

function MetaRow({
    name,
    initial,
    onSave,
    onRemove,
}: {
    name: string;
    initial: string;
    onSave: (value: string) => Promise<unknown>;
    onRemove: () => Promise<unknown>;
}) {
    const t = useTranslations("Orders.record.fields");
    const id = useId();
    const [value, setValue] = useState(initial);
    const changed = value !== initial;
    return (
        <li className="flex flex-col gap-1">
            <label htmlFor={id} className="text-meta text-muted-foreground">
                <bdi dir="ltr" className="select-text">
                    {name}
                </bdi>
            </label>
            <div className="flex items-center gap-1">
                <Input id={id} value={value} onChange={(event) => setValue(event.target.value)} className="min-w-0 flex-1" />
                {changed && (
                    <IconButton type="button" size="xs" aria-label={t("save")} onClick={() => void onSave(value)}>
                        <Check aria-hidden="true" />
                    </IconButton>
                )}
                <IconButton type="button" size="xs" tone="danger" aria-label={t("remove")} onClick={() => void onRemove()}>
                    <Trash2 aria-hidden="true" />
                </IconButton>
            </div>
        </li>
    );
}
