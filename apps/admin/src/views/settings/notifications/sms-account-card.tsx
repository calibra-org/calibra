"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { QueryErrorState } from "#/components/shared/query-error-state";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { toast } from "#/components/ui/toast";
import { CheckCircle2, Copy, KeyRound, MessageSquare, XCircle } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type AdminSmsSettings,
    type AdminSmsSettingsUpdate,
    type AdminSmsTestResult,
    useSendTestSms,
    useSmsSettings,
    useUpdateSmsSettings,
} from "#/lib/queries/sms-settings";

type AccountChoice = "platform" | NonNullable<AdminSmsSettings["driver"]>;

const PHONE_RE = /^(\+?[0-9]{3,31})?$/;
const TEMPLATE_RE = /^[A-Za-z0-9_.:,-]*$/;

/**
 * The shop's SMS account: send through the platform's account (default) or connect the shop's own
 * Kavenegar / SMS.ir / Ghasedak account. The API key is write-only — the field shows a mask when a
 * key is stored and an empty field means "keep it". The test send goes through the saved account.
 */
export function SmsAccountCard() {
    const { data, isPending, refetch } = useSmsSettings();
    if (isPending) return <Skeleton className="h-80 w-full rounded-lg" />;
    if (data === undefined) return <QueryErrorState onRetry={() => void refetch()} />;
    return <SmsAccountForm key={`${data.driver ?? "platform"}:${data.api_key_set}`} data={data} />;
}

function SmsAccountForm({ data }: { data: AdminSmsSettings }) {
    const t = useTranslations("Settings.notificationsPage.account");
    const reasons = useTranslations("Common.reasons");
    const update = useUpdateSmsSettings();
    const [choice, setChoice] = useState<AccountChoice>(data.driver ?? "platform");
    const [apiKey, setApiKey] = useState("");
    const [fromNumber, setFromNumber] = useState(data.from_number);
    const [templateOtp, setTemplateOtp] = useState(data.template_otp);

    const own = choice !== "platform";
    const needsKey = own && (choice !== data.driver || !data.api_key_set);
    const errors = {
        apiKey: needsKey && apiKey.trim().length === 0 ? t("errors.apiKey") : null,
        fromNumber: PHONE_RE.test(fromNumber.trim()) ? null : t("errors.phone"),
        templateOtp: TEMPLATE_RE.test(templateOtp.trim()) ? null : t("errors.template"),
    };
    const dirty =
        choice !== (data.driver ?? "platform") ||
        apiKey.trim().length > 0 ||
        fromNumber.trim() !== data.from_number ||
        templateOtp.trim() !== data.template_otp;
    const invalid = Object.values(errors).some((e) => e !== null);

    const save = () => {
        if (!dirty || invalid) return;
        const body: AdminSmsSettingsUpdate = {
            driver: own ? choice : null,
            from_number: fromNumber.trim(),
            template_otp: templateOtp.trim(),
        };
        if (own && apiKey.trim().length > 0) body.api_key = apiKey.trim();
        update.mutate(body, {
            onSuccess: () => toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } }),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        });
    };

    return (
        <Card>
            <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-body">
                        <KeyRound className="size-4 text-muted-foreground" aria-hidden />
                        {t("title")}
                    </CardTitle>
                    <Badge variant="secondary" tone={data.active_account === "shop" ? "success" : "default"} dot tinted>
                        {data.active_account === "shop" ? t("activeShop") : t("activePlatform")}
                    </Badge>
                </div>
                <CardDescription>{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 pt-0">
                <div className="flex flex-col gap-1.5">
                    <Label className="text-ui">{t("provider")}</Label>
                    <SegmentedControl aria-label={t("provider")} value={choice} onValueChange={setChoice} className="self-start">
                        <SegmentedControlItem value="platform">
                            <ProviderLogo code="platform" size="xs" />
                            {t("platformOption")}
                        </SegmentedControlItem>
                        {data.providers.map((provider) => (
                            <SegmentedControlItem key={provider.id} value={provider.id}>
                                <ProviderLogo code={provider.id} size="xs" name={provider.name} />
                                {provider.name}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                    <p className="text-muted-foreground text-meta">{own ? t("ownHelp") : t("platformHelp")}</p>
                </div>

                {own ? (
                    <Field id="sms-api-key" label={t("apiKey")} help={t("apiKeyHelp")} error={errors.apiKey}>
                        <Input
                            id="sms-api-key"
                            type="password"
                            dir="ltr"
                            autoComplete="off"
                            placeholder={data.api_key_set && choice === data.driver ? data.api_key : ""}
                            value={apiKey}
                            onChange={(event) => setApiKey(event.target.value)}
                            aria-invalid={errors.apiKey !== null}
                        />
                    </Field>
                ) : null}

                <Field
                    id="sms-from"
                    label={t("fromNumber")}
                    help={own ? t("fromNumberOwnHelp") : t("fromNumberHelp")}
                    error={errors.fromNumber}
                >
                    <Input
                        id="sms-from"
                        dir="ltr"
                        inputMode="tel"
                        value={fromNumber}
                        onChange={(event) => setFromNumber(event.target.value)}
                        aria-invalid={errors.fromNumber !== null}
                    />
                </Field>

                <Field id="sms-template" label={t("templateOtp")} help={t("templateOtpHelp")} error={errors.templateOtp}>
                    <Input
                        id="sms-template"
                        dir="ltr"
                        value={templateOtp}
                        onChange={(event) => setTemplateOtp(event.target.value)}
                        aria-invalid={errors.templateOtp !== null}
                    />
                </Field>

                {data.webhook_url ? <WebhookUrl url={data.webhook_url} /> : null}

                <div className="flex justify-end">
                    <Button
                        type="button"
                        onClick={save}
                        disabled={update.isPending}
                        disabledReason={
                            dirty
                                ? (errors.apiKey ?? errors.fromNumber ?? errors.templateOtp ?? undefined)
                                : reasons("nothingChanged")
                        }
                        className="gap-2"
                    >
                        {update.isPending ? <Spinner className="size-4" /> : null}
                        {t("save")}
                    </Button>
                </div>

                <TestSms disabled={dirty} />
            </CardContent>
        </Card>
    );
}

function Field({
    id,
    label,
    help,
    error,
    children,
}: {
    id: string;
    label: string;
    help: string;
    error: string | null;
    children: React.ReactNode;
}) {
    return (
        <div className="flex w-full max-w-md flex-col gap-1.5">
            <Label htmlFor={id} className="text-ui">
                {label}
            </Label>
            {children}
            {error ? <p className="text-danger text-meta">{error}</p> : <p className="text-muted-foreground text-meta">{help}</p>}
        </div>
    );
}

function WebhookUrl({ url }: { url: string }) {
    const t = useTranslations("Settings.notificationsPage.account");
    const copy = () => {
        void navigator.clipboard
            ?.writeText(url)
            .then(() => toast.add({ title: t("copied"), timeout: 2000, data: { tone: "success" } }));
    };
    return (
        <div className="flex flex-col gap-1.5">
            <Label className="text-ui">{t("webhookUrl")}</Label>
            <div className="flex max-w-2xl items-center gap-2 rounded-md border bg-inset px-3 py-2">
                <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-meta">
                    {url}
                </code>
                <Button type="button" variant="ghost" size="sm" onClick={copy} aria-label={t("copy")}>
                    <Copy className="size-3.5" aria-hidden />
                </Button>
            </div>
            <p className="text-muted-foreground text-meta">{t("webhookHelp")}</p>
        </div>
    );
}

function TestSms({ disabled }: { disabled: boolean }) {
    const t = useTranslations("Settings.notificationsPage.account.test");
    const send = useSendTestSms();
    const [to, setTo] = useState("");
    const [result, setResult] = useState<AdminSmsTestResult | null>(null);

    const submit = () => {
        if (to.trim().length < 4) return;
        send.mutate(to.trim(), {
            onSuccess: setResult,
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("error"), timeout: 4000, data: { tone: "error" } }),
        });
    };

    return (
        <div className="flex flex-col gap-3 border-border border-t pt-5">
            <div className="flex flex-col gap-0.5">
                <span className="flex items-center gap-2 font-medium text-ui">
                    <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
                    {t("title")}
                </span>
                <p className="text-muted-foreground text-meta">{disabled ? t("saveFirst") : t("subtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    dir="ltr"
                    inputMode="tel"
                    placeholder="09121234567"
                    value={to}
                    onChange={(event) => setTo(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") submit();
                    }}
                    aria-label={t("to")}
                    className="w-56"
                />
                <Button
                    type="button"
                    variant="outline"
                    onClick={submit}
                    disabled={send.isPending}
                    disabledReason={disabled ? t("saveFirst") : to.trim().length < 4 ? t("toRequired") : undefined}
                    className="gap-2"
                >
                    {send.isPending ? <Spinner className="size-4" /> : null}
                    {t("send")}
                </Button>
            </div>
            {result ? <TestResult result={result} /> : null}
        </div>
    );
}

function TestResult({ result }: { result: AdminSmsTestResult }) {
    const t = useTranslations("Settings.notificationsPage.account.test");
    const locale = useLocale();
    const rows: Array<[string, ReactNode]> = [
        [t("rows.account"), result.account === "shop" ? t("accountShop") : t("accountPlatform")],
        [
            t("rows.provider"),
            result.provider ? (
                <span className="inline-flex items-center gap-1.5 font-sans">
                    <ProviderLogo code={result.provider} size="xs" name={result.provider} />
                    {providerName(result.provider, locale) ?? result.provider}
                </span>
            ) : null,
        ],
        [t("rows.to"), result.to_masked],
        [t("rows.messageId"), result.message_id],
        [t("rows.providerStatus"), result.provider_status],
        [t("rows.error"), result.error ? `${result.error.kind} — ${result.error.message}` : null],
        [t("rows.credit"), result.credit ? `${result.credit.amount.toLocaleString()} ${t(`units.${result.credit.unit}`)}` : null],
    ];
    return (
        <output
            className={
                result.ok
                    ? "flex flex-col gap-2 rounded-md border border-success-border bg-success-subtle p-3"
                    : "flex flex-col gap-2 rounded-md border border-danger-border bg-danger-subtle p-3"
            }
        >
            <span className="flex items-center gap-2 font-medium text-ui">
                {result.ok ? (
                    <CheckCircle2 className="size-4 text-success" aria-hidden />
                ) : (
                    <XCircle className="size-4 text-danger" aria-hidden />
                )}
                {result.ok ? t("ok") : t("failed")}
            </span>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-meta">
                {rows
                    .filter(([, value]) => value !== null && value !== undefined && value !== "")
                    .map(([label, value]) => (
                        <div key={label} className="contents">
                            <dt className="text-muted-foreground">{label}</dt>
                            <dd dir="auto" className="break-all font-mono">
                                {value}
                            </dd>
                        </div>
                    ))}
            </dl>
        </output>
    );
}
