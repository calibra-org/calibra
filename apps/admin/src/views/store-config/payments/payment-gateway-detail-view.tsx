"use client";

import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";
import { Controller, type UseFormReturn, useForm } from "react-hook-form";

import { CopyField } from "#/components/record/copy-field";
import { Field, FieldGrid } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordSaveButton, useRecordForm } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { Input } from "#/components/ui/input";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Copy } from "#/icons";
import { formatDateTime, formatMoney, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { attemptDisplayStatus } from "#/lib/payment-status";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type OrderPaymentAttempt,
    type PaymentGatewayUpdate,
    useGatewayPaymentAttempts,
    usePaymentGateway,
    useUpdatePaymentGateway,
} from "#/lib/queries/payments";
import { routes } from "#/lib/routes";
import type { AdminPaymentGateway, MoneyMinor, PaymentSettingField } from "#/lib/types";
import { useReportMenuItem } from "#/views/support/report-problem";

/**
 * Setting keys the API masks on read (mirrors `SENSITIVE_KEYS` in the api's payment-gateway
 * transformer). These render as password inputs that start empty; leaving one empty keeps the
 * stored secret.
 */
const SENSITIVE_KEYS = new Set([
    "merchant_id",
    "api_key",
    "secret",
    "secret_key",
    "client_secret",
    "private_key",
    "password",
    "token",
    "access_token",
]);

/**
 * Settings each live adapter actually reads, so the form shows them even before the first save.
 * `bank_transfer` stamps these onto the customer's order confirmation; other gateways only expose
 * whatever keys are already stored on the row.
 */
const KNOWN_SETTINGS: Record<string, readonly string[]> = {
    bank_transfer: ["iban", "account_name", "bank_name", "notes"],
};

/** Settings rendered as a multi-line textarea in the instructions card instead of the grid. */
const LONG_TEXT_KEYS = new Set(["notes"]);

/** The provider's test-mode switch; it lives in the «وضعیت» card beside «فعال». */
const SANDBOX_KEY = "sandbox";

interface GatewayForm {
    enabled: boolean;
    settings: Record<string, string>;
}

/** Provider-declared fields first (their order is the form order), then known + stored extras. */
export function settingKeys(gateway: AdminPaymentGateway): string[] {
    const keys = new Set([
        ...gateway.settingsSchema.map((field) => field.key),
        ...(KNOWN_SETTINGS[gateway.code] ?? []),
        ...Object.keys(gateway.settings),
    ]);
    return [...keys];
}

function schemaField(gateway: AdminPaymentGateway, key: string): PaymentSettingField | undefined {
    return gateway.settingsSchema.find((field) => field.key === key);
}

/** Masked on read: the static list, or anything the provider declares as `secret`. */
function isSecret(gateway: AdminPaymentGateway, key: string): boolean {
    return SENSITIVE_KEYS.has(key) || schemaField(gateway, key)?.type === "secret";
}

/** The gateway runs against the PSP's sandbox (its `sandbox` setting, or the schema default). */
export function isSandbox(gateway: AdminPaymentGateway, value?: string): boolean {
    const field = schemaField(gateway, SANDBOX_KEY);
    if (field?.type !== "boolean") return false;
    const raw = value ?? gateway.settings[SANDBOX_KEY] ?? "";
    return (raw === "" ? String(field.default ?? "") : raw) === "true";
}

function toForm(gateway: AdminPaymentGateway): GatewayForm {
    const settings: Record<string, string> = {};
    for (const key of settingKeys(gateway)) {
        settings[key] = isSecret(gateway, key) ? "" : (gateway.settings[key] ?? "");
    }
    return { enabled: gateway.enabled, settings };
}

/**
 * Builds the PATCH body from the dirty fields only. An empty sensitive field means "keep the stored
 * secret", so it never reaches the payload.
 */
export function toUpdate(
    gateway: AdminPaymentGateway,
    values: GatewayForm,
    dirty: Partial<Record<keyof GatewayForm, unknown>>,
): PaymentGatewayUpdate {
    const body: PaymentGatewayUpdate = {};
    if (dirty.enabled) body.enabled = values.enabled;
    const dirtySettings = (dirty.settings ?? {}) as Record<string, boolean | undefined>;
    const settings: Record<string, string> = {};
    for (const [key, isDirty] of Object.entries(dirtySettings)) {
        if (!isDirty) continue;
        const value = values.settings[key] ?? "";
        if (isSecret(gateway, key) && value === "") continue;
        settings[key] = value;
    }
    if (Object.keys(settings).length > 0) body.settings = settings;
    return body;
}

/**
 * `/payments/[code]` (`docs/detail-pages.md` §4.B): archetype B inside the settings rail. Resolves
 * the gateway by `code` from the cached list, then {@link PaymentGatewayForm}.
 */
export function PaymentGatewayDetailView({ code }: { code: string }) {
    const t = useTranslations("Payments.detail");
    const { data: gateway, isPending, refetch, isRefetching } = usePaymentGateway(code);

    if (isPending) return <RecordPageSkeleton archetype="single" mainCards={3} />;
    if (gateway === undefined || gateway === null) {
        return (
            <RecordPage
                archetype="single"
                header={{
                    title: t("resource"),
                    back: { href: routes.payments.list.generate(), label: t("backToList") },
                    sticky: false,
                }}
                main={
                    gateway === null ? (
                        <RecordNotFound
                            resource={t("resource")}
                            backHref={routes.payments.list.generate()}
                            backLabel={t("backToList")}
                        />
                    ) : (
                        <RecordLoadError onRetry={() => void refetch()} isRetrying={isRefetching} />
                    )
                }
            />
        );
    }
    return <PaymentGatewayForm key={gateway.id} gateway={gateway} />;
}

/**
 * One payment method (§4.B): «وضعیت» (on/off and test mode), «اتصال» (the credentials and the callback
 * address the provider's panel needs), the customer instructions for offline methods, then the recent
 * transactions that went through it. One header Save commits every change; ⌘S and the leave guard
 * come from the record form.
 */
function PaymentGatewayForm({ gateway }: { gateway: AdminPaymentGateway }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Payments.detail");
    const commonT = useTranslations("Common");
    const paymentsT = useTranslations("Payments");
    const fieldLabels = t.raw("fields") as Record<string, string>;
    const update = useUpdatePaymentGateway();
    const attempts = useGatewayPaymentAttempts(gateway.code);
    const copy = useCopyToClipboard();

    const form = useForm<GatewayForm>({ defaultValues: toForm(gateway) });
    const isStub = gateway.implementationStatus === "stub";
    const keys = settingKeys(gateway);
    const hasSandbox = schemaField(gateway, SANDBOX_KEY)?.type === "boolean";
    const gridKeys = keys.filter((key) => !LONG_TEXT_KEYS.has(key) && !(hasSandbox && key === SANDBOX_KEY));
    const longKeys = keys.filter((key) => LONG_TEXT_KEYS.has(key));
    const labelFor = (key: string) => schemaField(gateway, key)?.label[locale] ?? fieldLabels[key] ?? key;

    const record = useRecordForm({
        form,
        canSave: !isStub,
        disabledReason: isStub ? paymentsT("stub.tooltip") : undefined,
        onSubmit: async (values) => {
            const body = toUpdate(gateway, values, form.formState.dirtyFields as Partial<Record<keyof GatewayForm, unknown>>);
            const cleared = { ...values.settings };
            for (const key of Object.keys(cleared)) if (isSecret(gateway, key)) cleared[key] = "";
            if (Object.keys(body).length === 0) {
                form.reset({ ...values, settings: cleared });
                return;
            }
            try {
                await update.mutateAsync({ id: gateway.id, body });
                form.reset({ ...values, settings: cleared });
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            } catch (error) {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
            }
        },
    });

    const title = gateway.title[locale];
    const sandboxOn = isSandbox(gateway);
    const lastAttempt = attempts.data?.[0];
    const meta = [
        `${t("meta.code")} `,
        <bdi key="code" dir="ltr">
            {gateway.code}
        </bdi>,
        lastAttempt?.created_at
            ? ` · ${t("meta.lastTransaction", { time: formatRelativeTime(lastAttempt.created_at, locale) })}`
            : null,
    ];

    const reportItem = useReportMenuItem("payment", { topic: "payments", ref: { kind: "payment", id: gateway.id } });
    const overflow: RecordMenuItem[] = [
        ...(gateway.callbackUrl === null
            ? []
            : [
                  {
                      id: "copy-callback",
                      label: t("copyCallback"),
                      icon: <Copy aria-hidden="true" />,
                      onSelect: () => copy(gateway.callbackUrl ?? ""),
                  },
              ]),
        reportItem,
    ];

    useTabTitle(titleParts(titleValue(title, locale), t("resource")));

    let statusBadge: { tone: StatusTone; label: string };
    if (isStub) statusBadge = { tone: "neutral", label: paymentsT("stub.badge") };
    else if (gateway.enabled) statusBadge = { tone: "success", label: commonT("enabled") };
    else statusBadge = { tone: "neutral", label: commonT("disabled") };

    return (
        <RecordPage
            archetype="single"
            form={record}
            header={{
                title: (
                    <span className="flex min-w-0 items-center gap-2">
                        <ProviderLogo code={gateway.code} size="md" name={title} />
                        <span className="min-w-0 truncate">{title}</span>
                    </span>
                ),
                back: { href: routes.payments.list.generate(), label: t("backToList") },
                badges: (
                    <>
                        <StatusBadge tone={statusBadge.tone}>{statusBadge.label}</StatusBadge>
                        {sandboxOn && (
                            <StatusBadge tone="warning" dot={false}>
                                {t("sandboxBadge")}
                            </StatusBadge>
                        )}
                    </>
                ),
                subtitle: <span>{meta}</span>,
                overflow: <RecordOverflowMenu items={overflow} />,
                primaryAction: <RecordSaveButton label={t("save")} />,
            }}
            banner={
                isStub ? (
                    <RecordBanner tone="neutral">{paymentsT("stub.tooltip")}</RecordBanner>
                ) : gateway.devOnly ? (
                    <RecordBanner tone="info">{paymentsT("devOnly.help")}</RecordBanner>
                ) : undefined
            }
            main={
                <>
                    <RecordCard title={t("statusCard")}>
                        <SettingRowGroup>
                            <SettingRow
                                htmlFor={`gw-${gateway.code}-enabled`}
                                label={t("enabledLabel")}
                                hint={isStub ? paymentsT("stub.tooltip") : t("enabledHint")}
                                control={
                                    <Controller
                                        control={form.control}
                                        name="enabled"
                                        render={({ field }) => (
                                            <Switch
                                                id={`gw-${gateway.code}-enabled`}
                                                checked={isStub ? false : field.value}
                                                disabled={isStub}
                                                onCheckedChange={field.onChange}
                                            />
                                        )}
                                    />
                                }
                            />
                            {hasSandbox && (
                                <SandboxRow gateway={gateway} form={form} label={labelFor(SANDBOX_KEY)} locale={locale} />
                            )}
                        </SettingRowGroup>
                        <KeyValueList>
                            <KeyValue
                                label={t("refunds")}
                                value={gateway.supportsRefunds ? t("refundsAuto") : t("refundsManual")}
                            />
                        </KeyValueList>
                    </RecordCard>

                    {(gridKeys.length > 0 || (gateway.callbackUrl !== null && !gateway.offline)) && (
                        <RecordCard
                            title={gateway.offline ? t("accountCard") : t("connectionCard")}
                            description={t("configurationHelp")}
                        >
                            {gridKeys.length > 0 && (
                                <FieldGrid>
                                    {gridKeys.map((key) => (
                                        <SettingInput
                                            key={key}
                                            gateway={gateway}
                                            fieldKey={key}
                                            field={schemaField(gateway, key)}
                                            label={labelFor(key)}
                                            locale={locale}
                                            secret={isSecret(gateway, key)}
                                            form={form}
                                        />
                                    ))}
                                </FieldGrid>
                            )}
                            {gateway.callbackUrl !== null && !gateway.offline && (
                                <div className="flex flex-col gap-1">
                                    <CopyField value={gateway.callbackUrl} label={t("callbackUrl")} />
                                    <p className="text-meta text-muted-foreground">{t("callbackHint")}</p>
                                </div>
                            )}
                        </RecordCard>
                    )}

                    {longKeys.map((key) => (
                        <RecordCard key={key} title={labelFor(key)} description={t("customerInstructionsHelp")}>
                            <label htmlFor={`gw-${gateway.code}-${key}`} className="sr-only">
                                {labelFor(key)}
                            </label>
                            <Textarea id={`gw-${gateway.code}-${key}`} rows={5} {...form.register(`settings.${key}`)} />
                        </RecordCard>
                    ))}

                    <RecordCard title={t("recentCard")} bodyClassName="py-1">
                        <RecentAttempts
                            attempts={attempts.data ?? []}
                            gatewayCode={gateway.code}
                            isLoading={attempts.isPending}
                            locale={locale}
                        />
                    </RecordCard>
                </>
            }
        />
    );
}

/** «حالت آزمایشی (Sandbox)»: the provider's boolean `sandbox` setting as a row beside «فعال». */
function SandboxRow({
    gateway,
    form,
    label,
    locale,
}: {
    gateway: AdminPaymentGateway;
    form: UseFormReturn<GatewayForm>;
    label: string;
    locale: Locale;
}) {
    const field = schemaField(gateway, SANDBOX_KEY);
    const fallback = field?.default === null || field?.default === undefined ? "" : String(field.default);
    const id = `gw-${gateway.code}-${SANDBOX_KEY}`;
    return (
        <SettingRow
            htmlFor={id}
            label={label}
            hint={field?.help?.[locale]}
            control={
                <Controller
                    control={form.control}
                    name={`settings.${SANDBOX_KEY}`}
                    render={({ field: control }) => (
                        <Switch
                            id={id}
                            checked={(control.value || fallback) === "true"}
                            onCheckedChange={(checked) => control.onChange(checked ? "true" : "false")}
                        />
                    )}
                />
            }
        />
    );
}

const ATTEMPT_TONE: Record<string, StatusTone> = {
    verified: "success",
    accepted: "success",
    failed: "danger",
    cancelled: "neutral",
    refunded: "neutral",
    initiated: "warning",
    awaiting_callback: "warning",
};

/** One attempt's status pill; an offline method's settled attempt reads «ثبت‌شده، بدون درگاه», never «پرداخت شده». */
function AttemptStatus({ status }: { status: string }) {
    const t = useTranslations("Orders.detail.paymentsCard.status");
    return <StatusBadge tone={ATTEMPT_TONE[status] ?? "neutral"}>{t.has(status) ? t(status as never) : status}</StatusBadge>;
}

/** «تراکنش‌های اخیر»: the last attempts through this gateway: status, amount, the order and when. */
function RecentAttempts({
    attempts,
    gatewayCode,
    isLoading,
    locale,
}: {
    attempts: OrderPaymentAttempt[];
    gatewayCode: string;
    isLoading: boolean;
    locale: Locale;
}) {
    const t = useTranslations("Payments.detail");
    if (isLoading) {
        return (
            <div className="flex flex-col gap-2 py-2" aria-busy="true">
                {["a", "b", "c"].map((key) => (
                    <Skeleton key={key} className="h-8 w-full" />
                ))}
            </div>
        );
    }
    if (attempts.length === 0) return <p className="py-2 text-muted-foreground text-ui">{t("recentEmpty")}</p>;
    return (
        <ul className="-mx-4 flex flex-col divide-y divide-border-subtle">
            {attempts.map((attempt) => (
                <li key={attempt.id}>
                    <Link
                        href={routes.orders.detail.generate({ id: attempt.order_id }) as never}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-ui outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:bg-accent sm:grid-cols-[7rem_minmax(0,1fr)_auto_8rem] motion-reduce:transition-none"
                    >
                        <span className="font-medium text-link tabular-nums">
                            {t("order", { number: formatOrderNumber(attempt.order_number ?? attempt.order_id, locale) })}
                        </span>
                        <span
                            className="order-3 col-span-2 text-meta text-muted-foreground sm:order-none sm:col-span-1 sm:text-ui"
                            title={attempt.created_at ? formatDateTime(attempt.created_at, locale) : undefined}
                        >
                            {attempt.created_at ? formatRelativeTime(attempt.created_at, locale) : "—"}
                        </span>
                        <span className="order-4 sm:order-none">
                            <AttemptStatus status={attemptDisplayStatus({ status: attempt.status, gateway_code: gatewayCode })} />
                        </span>
                        <span className="text-end font-medium tabular-nums">
                            {formatMoney(attempt.amount_minor as MoneyMinor, locale)}
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

/**
 * One settings control, typed by the provider's schema: `boolean` → a setting row, `select` → select,
 * `number` / `url` → typed input, `secret` → password input that starts empty (empty = keep the
 * stored value). Values travel as strings; the API's providers parse them.
 */
function SettingInput({
    gateway,
    fieldKey,
    field,
    label,
    locale,
    secret,
    form,
}: {
    gateway: AdminPaymentGateway;
    fieldKey: string;
    field: PaymentSettingField | undefined;
    label: string;
    locale: Locale;
    secret: boolean;
    form: UseFormReturn<GatewayForm>;
}) {
    const t = useTranslations("Payments.detail");
    const id = `gw-${gateway.code}-${fieldKey}`;
    const name = `settings.${fieldKey}` as const;
    const help = field?.help?.[locale];
    const fallback = field?.default === null || field?.default === undefined ? undefined : String(field.default);
    const hasStoredSecret = secret && (gateway.settings[fieldKey] ?? "") !== "";

    if (field?.type === "boolean") {
        return (
            <SettingRow
                className="col-span-full"
                htmlFor={id}
                label={label}
                hint={help}
                control={
                    <Controller
                        control={form.control}
                        name={name}
                        render={({ field: control }) => (
                            <Switch
                                id={id}
                                checked={(control.value || fallback) === "true"}
                                onCheckedChange={(checked) => control.onChange(checked ? "true" : "false")}
                            />
                        )}
                    />
                }
            />
        );
    }

    if (field?.type === "select" && field.options) {
        const options = field.options;
        return (
            <Field label={label} htmlFor={id} hint={help}>
                <Controller
                    control={form.control}
                    name={name}
                    render={({ field: control }) => (
                        <Select
                            value={control.value || fallback || ""}
                            onValueChange={(value) => control.onChange(String(value ?? ""))}
                        >
                            <SelectTrigger id={id}>
                                <SelectValue className="flex-1 truncate text-start">
                                    {(value) => options.find((o) => o.value === value)?.label[locale] ?? String(value ?? "")}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {options.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label[locale]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                />
            </Field>
        );
    }

    let inputType = "text";
    if (secret) inputType = "password";
    else if (field?.type === "number") inputType = "number";
    else if (field?.type === "url") inputType = "url";

    return (
        <Field label={label} htmlFor={id} hint={help ?? (hasStoredSecret ? t("secretKept") : undefined)}>
            <Input
                id={id}
                dir="ltr"
                className="text-start"
                type={inputType}
                autoComplete="off"
                placeholder={hasStoredSecret ? t("secretUnchanged") : secret ? undefined : fallback}
                {...form.register(name)}
            />
        </Field>
    );
}
