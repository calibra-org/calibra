"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { subscribeAlert } from "#/actions/alerts";
import { useMoney } from "#/components/money";
import { usePathname } from "#/lib/i18n/navigation";
import { type AlertChannel, type AlertType, validateAlertForm } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ProductCard } from "../product/product-card";
import { ProductImage } from "../product/product-image";
import { Button, ButtonLink } from "../ui/button";
import { Checkbox } from "../ui/controls";
import { Field, Input } from "../ui/field";
import { Sheet } from "../ui/sheet";
import { useToast } from "../ui/toast";

import { usePurchase } from "./purchase";

/**
 * The sheets the purchase state opens: the back-in-stock / price-drop alert form and the "added to
 * cart" confirmation. Mounted once per page.
 */
export function PurchaseSheets({ image }: { image: string | null }) {
    return (
        <>
            <AlertSheet />
            <AddedSheet image={image} />
        </>
    );
}

function AlertSheet() {
    const t = useTranslations("alerts");
    const { alertSheet } = usePurchase();
    const type = alertSheet.payload;
    if (type === null) return null;
    return (
        <Sheet {...alertSheet.props} title={type === "price_drop" ? t("formPriceTitle") : t("formStockTitle")}>
            <AlertForm key={alertSheet.session} type={type} />
        </Sheet>
    );
}

/**
 * Subscribe to an alert for the current variation: SMS for signed-in shoppers (their account
 * phone), email for anyone; a price-drop alert takes an optional target price. Validation and the
 * write are the shared ones (`validateAlertForm`, `subscribeAlert`).
 */
function AlertForm({ type }: { type: AlertType }) {
    const t = useTranslations("alerts");
    const toast = useToast();
    const { product, state, viewer, alertSheet, markAlert } = usePurchase();
    const { config, format } = useMoney();
    const run = useActionRunner();
    const pathname = usePathname();
    const [channels, setChannels] = useState<AlertChannel[]>(viewer.signedIn ? ["sms"] : ["email"]);
    const [email, setEmail] = useState("");
    const [target, setTarget] = useState("");
    const [error, setError] = useState<{ field: string; text: string } | null>(null);
    const [pending, startTransition] = useTransition();
    const price = state.effective;
    const needsEmail = channels.includes("email") && !viewer.email;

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
                    productId: product.id,
                    variationId: state.variation?.id ?? null,
                    type,
                    channels,
                    email: checked.email,
                    targetPrice: checked.targetPrice,
                }),
            );
            if (result.ok) {
                markAlert(type);
                alertSheet.close();
                toast({ tone: "success", title: type === "price_drop" ? t("subscribedPrice") : t("subscribedStock") });
            } else setError({ field: result.field ?? "form", text: result.error });
        });
    };

    return (
        <form onSubmit={submit} className="flex flex-col gap-4" data-testid="alert-form">
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-body-sm font-bold text-foreground">{t("channels")}</legend>
                <Checkbox
                    label={t("sms")}
                    checked={channels.includes("sms")}
                    disabled={!viewer.signedIn}
                    onCheckedChange={(on) => toggle("sms", on)}
                />
                {!viewer.signedIn ? (
                    <ShopLink
                        href={routes.login.generate(undefined, { next: pathname })}
                        className="ms-7 text-body-sm font-bold text-accent-ink underline"
                    >
                        {t("signInForSms")}
                    </ShopLink>
                ) : null}
                <Checkbox label={t("email")} checked={channels.includes("email")} onCheckedChange={(on) => toggle("email", on)} />
                {error?.field === "channels" ? <p className="text-body-sm text-danger-ink">{error.text}</p> : null}
            </fieldset>
            {needsEmail ? (
                <Field label={t("emailLabel")} htmlFor="bz-alert-email" error={error?.field === "email" ? error.text : null}>
                    <Input
                        id="bz-alert-email"
                        type="email"
                        dir="ltr"
                        autoComplete="email"
                        value={email}
                        invalid={error?.field === "email"}
                        aria-describedby="bz-alert-email-message"
                        onChange={(event) => setEmail(event.target.value)}
                        className="text-start"
                    />
                </Field>
            ) : null}
            {type === "price_drop" ? (
                <Field
                    label={t("targetLabel", { currency: config.symbol })}
                    htmlFor="bz-alert-target"
                    optional={t("optional")}
                    hint={price !== null ? t("targetHint", { price: format(price) }) : undefined}
                    error={error?.field === "target" ? error.text : null}
                >
                    <Input
                        id="bz-alert-target"
                        inputMode="numeric"
                        dir="ltr"
                        value={target}
                        invalid={error?.field === "target"}
                        aria-describedby="bz-alert-target-message"
                        onChange={(event) => setTarget(event.target.value)}
                        className="text-start"
                    />
                </Field>
            ) : null}
            {error && !["channels", "email", "target"].includes(error.field) ? (
                <p role="alert" className="text-body-sm text-danger-ink">
                    {error.text}
                </p>
            ) : null}
            <Button type="submit" size="lg" block loading={pending}>
                {t("submit")}
            </Button>
            <p className="text-body-sm text-muted-foreground">{t("once")}</p>
        </form>
    );
}

function AddedSheet({ image }: { image: string | null }) {
    const t = useTranslations("bazaar.pdp");
    const { product, addedOpen, setAddedOpen, suggestions } = usePurchase();
    return (
        <Sheet
            open={addedOpen}
            onOpenChange={setAddedOpen}
            title={
                <span className="flex items-center gap-2 text-success-ink">
                    <CircleCheck aria-hidden="true" className="size-5" />
                    {t("addedTitle")}
                </span>
            }
            footer={
                <div className="flex gap-2">
                    <ButtonLink href={routes.cart.generate()} size="lg" className="flex-1" onClick={() => setAddedOpen(false)}>
                        {t("viewCart")}
                    </ButtonLink>
                    <Button variant="outline" size="lg" className="flex-1" onClick={() => setAddedOpen(false)}>
                        {t("continueShopping")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-4" data-testid="added-sheet">
                <div className="flex items-center gap-3">
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-card border border-divider bg-surface">
                        <ProductImage src={image} alt={product.name} sizes="64px" />
                    </div>
                    <p className="line-clamp-2 text-body font-medium text-foreground">
                        <bdi>{product.name}</bdi>
                    </p>
                </div>
                {suggestions.length > 0 ? (
                    <section aria-label={t("goesWellWith")} className="flex flex-col gap-1 border-t border-divider pt-3">
                        <h3 className="text-body font-bold text-foreground">{t("goesWellWith")}</h3>
                        <ul className="divide-y divide-divider">
                            {suggestions.slice(0, 4).map((item) => (
                                <li key={item.id}>
                                    <ProductCard product={item} variant="mini" />
                                </li>
                            ))}
                        </ul>
                    </section>
                ) : null}
            </div>
        </Sheet>
    );
}
