"use client";

import { cn } from "@raayti/shared";
import { BellRing, CircleCheck, TrendingDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { subscribeAlert } from "#/actions/alerts";
import { useMoney } from "#/components/money";
import { Button } from "#/components/ui/button";
import { Checkbox, Field, Input } from "#/components/ui/field";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { type AlertChannel, type AlertType, type AlertViewer, validateAlertForm } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

export interface ActiveAlertRef {
    type: AlertType;
    variation_id?: number | null;
}

/**
 * "موجود شد خبرم کن" on a sold-out variant and "کاهش قیمت را خبرم کن" on any priced one. Each opens a
 * small inline form: SMS (signed-in shoppers — the phone is their account's) and/or email (guests type
 * one). A price-drop alert takes an optional target price, otherwise any drop counts. Subscribing
 * again just refreshes the existing alert, and an alert the shopper already has shows as such.
 */
export function ProductAlerts({
    productId,
    variationId,
    stock,
    price,
    viewer,
    active,
}: {
    productId: number;
    variationId: number | null;
    stock: "in_stock" | "out_of_stock" | "on_backorder" | null | undefined;
    price: number | null | undefined;
    viewer: AlertViewer;
    active: ActiveAlertRef[];
}) {
    const t = useTranslations("alerts");
    const [open, setOpen] = useState<AlertType | null>(null);
    const [done, setDone] = useState<ActiveAlertRef[]>([]);
    const soldOut = stock === "out_of_stock";
    const has = (type: AlertType) =>
        [...active, ...done].some((alert) => alert.type === type && (alert.variation_id ?? null) === variationId);

    return (
        <div className="space-y-3" data-testid="product-alerts">
            {soldOut ? (
                has("back_in_stock") ? (
                    <Subscribed text={t("subscribedStock")} />
                ) : open === "back_in_stock" ? null : (
                    <Button variant="soft" size="lg" className="w-full" onClick={() => setOpen("back_in_stock")}>
                        <BellRing aria-hidden="true" className="size-5" />
                        {t("notifyStock")}
                    </Button>
                )
            ) : null}
            {price !== null && price !== undefined ? (
                has("price_drop") ? (
                    <Subscribed text={t("subscribedPrice")} />
                ) : open === "price_drop" ? null : (
                    <button
                        type="button"
                        onClick={() => setOpen("price_drop")}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink hover:underline"
                    >
                        <TrendingDown aria-hidden="true" className="size-4" />
                        {t("notifyPrice")}
                    </button>
                )
            ) : null}
            {open ? (
                <AlertForm
                    key={`${open}-${variationId ?? "-"}`}
                    type={open}
                    productId={productId}
                    variationId={variationId}
                    price={price ?? null}
                    viewer={viewer}
                    onClose={() => setOpen(null)}
                    onDone={() => {
                        setDone((current) => [...current, { type: open, variation_id: variationId }]);
                        setOpen(null);
                    }}
                />
            ) : null}
        </div>
    );
}

function Subscribed({ text }: { text: string }) {
    const t = useTranslations("alerts");
    return (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-success-soft px-3.5 py-2.5 text-sm text-success-ink">
            <CircleCheck aria-hidden="true" className="size-4.5 shrink-0" />
            <span className="flex-1">{text}</span>
            <Link href={routes.account.alerts.generate()} className="text-xs font-semibold underline">
                {t("manage")}
            </Link>
        </p>
    );
}

function AlertForm({
    type,
    productId,
    variationId,
    price,
    viewer,
    onClose,
    onDone,
}: {
    type: AlertType;
    productId: number;
    variationId: number | null;
    price: number | null;
    viewer: AlertViewer;
    onClose: () => void;
    onDone: () => void;
}) {
    const t = useTranslations("alerts");
    const { config, format } = useMoney();
    const run = useActionRunner();
    const pathname = usePathname();
    const [channels, setChannels] = useState<AlertChannel[]>(viewer.signedIn ? ["sms"] : ["email"]);
    const [email, setEmail] = useState("");
    const [target, setTarget] = useState("");
    const [error, setError] = useState<{ field: string; text: string } | null>(null);
    const [pending, startTransition] = useTransition();
    const needsEmailField = channels.includes("email") && !viewer.email;

    const toggle = (channel: AlertChannel, on: boolean) =>
        setChannels((current) => (on ? [...new Set([...current, channel])] : current.filter((c) => c !== channel)));

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const checked = validateAlertForm({ type, channels, email, target }, viewer, price, config);
        if (!checked.ok) {
            const { field, reason } = checked.problem;
            setError({ field, text: t(`problem.${field}.${reason}`) });
            return;
        }
        setError(null);
        startTransition(async () => {
            const result = await run(() =>
                subscribeAlert({
                    productId,
                    variationId,
                    type,
                    channels,
                    email: checked.email,
                    targetPrice: checked.targetPrice,
                }),
            );
            if (result.ok) onDone();
            else setError({ field: result.field ?? "form", text: result.error });
        });
    };

    return (
        <form
            onSubmit={submit}
            className="space-y-3 rounded-xl border border-border bg-muted/50 p-4"
            aria-label={type === "back_in_stock" ? t("notifyStock") : t("notifyPrice")}
        >
            <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-bold text-foreground">
                    {type === "back_in_stock" ? t("formStockTitle") : t("formPriceTitle")}
                </p>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("close")}
                    className="-me-1 -mt-1 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted"
                >
                    <X aria-hidden="true" className="size-4" />
                </button>
            </div>
            <fieldset className="space-y-1">
                <legend className="mb-1 text-xs text-muted-foreground">{t("channels")}</legend>
                <Checkbox
                    label={t("sms")}
                    checked={channels.includes("sms")}
                    disabled={!viewer.signedIn}
                    onChange={(event) => toggle("sms", event.target.checked)}
                    hint={
                        viewer.signedIn ? undefined : (
                            <Link
                                href={routes.login.generate(undefined, { next: pathname })}
                                className="font-semibold text-accent-ink underline"
                            >
                                {t("preferSms")} {t("signInForSms")}
                            </Link>
                        )
                    }
                />
                <Checkbox
                    label={t("email")}
                    checked={channels.includes("email")}
                    onChange={(event) => toggle("email", event.target.checked)}
                />
                {error?.field === "channels" ? <p className="text-xs text-danger-ink">{error.text}</p> : null}
            </fieldset>
            {needsEmailField ? (
                <Field
                    label={t("emailLabel")}
                    htmlFor={`alert-email-${type}`}
                    error={error?.field === "email" ? error.text : null}
                >
                    <Input
                        id={`alert-email-${type}`}
                        type="email"
                        dir="ltr"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        className="text-start"
                    />
                </Field>
            ) : null}
            {type === "price_drop" ? (
                <Field
                    label={t("targetLabel", { currency: config.symbol })}
                    htmlFor="alert-target"
                    optionalLabel={t("optional")}
                    hint={price !== null ? t("targetHint", { price: format(price) }) : undefined}
                    error={error?.field === "target" ? error.text : null}
                >
                    <Input
                        id="alert-target"
                        inputMode="numeric"
                        dir="ltr"
                        value={target}
                        onChange={(event) => setTarget(event.target.value)}
                        className="text-start"
                    />
                </Field>
            ) : null}
            {error && !["channels", "email", "target"].includes(error.field) ? (
                <p role="alert" className="text-sm text-danger-ink">
                    {error.text}
                </p>
            ) : null}
            <Button type="submit" className={cn("w-full")} loading={pending}>
                {t("submit")}
            </Button>
            <p className="text-xs leading-5 text-muted-foreground">{t("once")}</p>
        </form>
    );
}
