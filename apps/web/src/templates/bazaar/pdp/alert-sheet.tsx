"use client";

import { Checkbox } from "@base-ui/react/checkbox";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Check, Mail, MessageSquareText, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useId, useState, useTransition } from "react";

import { subscribeAlert } from "#/actions/alerts";
import { useMoney } from "#/components/money";
import { formatNumber, majorInputToMinor, minorToMajorInput } from "#/lib/format";
import { usePathname } from "#/lib/i18n/navigation";
import { type AlertChannel, type AlertType, suggestedTargets, validateAlertForm } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ProductImage } from "../product/product-image";
import { AmountInput } from "../ui/amount-input";
import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";
import { Notice } from "../ui/notice";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

import { usePurchase } from "./purchase";

/** When a price-drop alert fires: at any drop, at a suggested price (its minor units), or at a typed one. */
type Goal = "any" | "own" | `${number}`;

const GROUP_TITLE = "text-body font-bold text-foreground";
const CHOICE = cn(
    "flex min-h-16 cursor-pointer items-center gap-3 rounded-tile border border-border-strong bg-surface px-3.5 py-2.5 text-start transition-colors",
    "hover:border-control-border data-checked:border-accent data-checked:bg-accent-soft/60",
    FOCUS_RING,
);

/** The back-in-stock / price-drop alert form, while the purchase state has it open. */
export function AlertSheet() {
    const { alertSheet } = usePurchase();
    if (alertSheet.payload === null) return null;
    return <AlertForm key={alertSheet.session} type={alertSheet.payload} />;
}

/**
 * Subscribe to an alert for the current variation. It opens with what is being followed (photo, chosen
 * options, today's price); a price-drop alert then asks how much cheaper, with ready prices to tap and
 * an own amount; then how to be told: a guest simply types an email (SMS needs a phone proven by
 * signing in, offered as a link), a signed-in shopper picks SMS and / or email. Validation and the
 * write are the shared ones (`validateAlertForm`, `subscribeAlert`).
 */
function AlertForm({ type }: { type: AlertType }) {
    const t = useTranslations("alerts");
    const id = useId();
    const toast = useToast();
    const { product, state, viewer, alertSheet, markAlert } = usePurchase();
    const { config } = useMoney();
    const run = useActionRunner();
    const [picked, setPicked] = useState<AlertChannel[]>(["sms"]);
    const [email, setEmail] = useState("");
    const [goal, setGoal] = useState<Goal>("any");
    const [own, setOwn] = useState("");
    const [error, setError] = useState<{ field: string; text: string } | null>(null);
    const [pending, startTransition] = useTransition();
    const price = state.effective;
    const channels: AlertChannel[] = viewer.signedIn ? picked : ["email"];
    const errorOf = (field: string) => (error?.field === field ? error.text : null);

    /** Show a problem and bring its field into view: on a phone it may be under the fold or the keyboard. */
    const refuse = (field: string, text: string) => {
        setError({ field, text });
        document.getElementById(`${id}-${field}`)?.focus();
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (goal === "own" && own.trim() === "") {
            refuse("target", t("problem.target.invalid"));
            return;
        }
        let target = "";
        if (goal === "own") target = own;
        else if (goal !== "any") target = minorToMajorInput(Number(goal), config);
        const checked = validateAlertForm({ type, channels, email, target }, viewer, price, config);
        if (!checked.ok) {
            const { field, reason } = checked.problem;
            refuse(field, t(`problem.${field}.${reason}`));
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
            } else refuse(result.field ?? "form", result.error);
        });
    };

    const emailField = (
        <Field
            label={viewer.signedIn ? t("emailLabel") : <span className={GROUP_TITLE}>{t("emailAsk")}</span>}
            htmlFor={`${id}-email`}
            error={errorOf("email")}
        >
            <Input
                id={`${id}-email`}
                type="email"
                inputMode="email"
                dir="ltr"
                autoComplete="email"
                enterKeyHint="done"
                placeholder="name@example.com"
                value={email}
                invalid={errorOf("email") !== null}
                aria-describedby={`${id}-email-message`}
                onChange={(event) => setEmail(event.target.value)}
            />
        </Field>
    );

    return (
        <Sheet
            {...alertSheet.props}
            title={type === "price_drop" ? t("formPriceTitle") : t("formStockTitle")}
            size="lg"
            className="md:max-w-lg"
            footer={
                <div className="flex flex-col gap-2.5">
                    <Button type="submit" form={id} size="lg" block loading={pending}>
                        {t("submit")}
                    </Button>
                    <p className="flex items-center justify-center gap-1.5 text-body-sm text-muted-foreground">
                        <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                        {t("once")}
                    </p>
                </div>
            }
        >
            <form id={id} noValidate onSubmit={submit} className="flex flex-col gap-6" data-testid="alert-form">
                <Followed />
                {type === "price_drop" && price !== null ? (
                    <GoalPicker
                        price={price}
                        fieldId={`${id}-target`}
                        goal={goal}
                        onGoal={(next) => {
                            setGoal(next);
                            setError(null);
                        }}
                        own={own}
                        onOwn={setOwn}
                        error={errorOf("target")}
                    />
                ) : null}
                <section className="flex flex-col gap-3">
                    {viewer.signedIn ? (
                        <>
                            <h3 id={`${id}-channels`} className={GROUP_TITLE}>
                                {t("channels")}
                            </h3>
                            <fieldset aria-labelledby={`${id}-channels`} className="grid gap-2 sm:grid-cols-2">
                                {(["sms", "email"] as const).map((channel) => (
                                    <ChannelChoice
                                        key={channel}
                                        icon={channel === "sms" ? <MessageSquareText /> : <Mail />}
                                        label={t(channel)}
                                        note={channel === "sms" ? t("smsNote") : (viewer.email ?? t("emailNote"))}
                                        checked={picked.includes(channel)}
                                        onCheckedChange={(on) => {
                                            setError(null);
                                            setPicked((now) => (on ? [...now, channel] : now.filter((c) => c !== channel)));
                                        }}
                                    />
                                ))}
                            </fieldset>
                            {errorOf("channels") ? (
                                <p role="alert" className="text-body-sm text-danger-ink">
                                    {errorOf("channels")}
                                </p>
                            ) : null}
                            {picked.includes("email") && !viewer.email ? emailField : null}
                        </>
                    ) : (
                        <>
                            {emailField}
                            <SmsOffer />
                        </>
                    )}
                </section>
                {error && !["channels", "email", "target"].includes(error.field) ? (
                    <Notice tone="danger" live>
                        {error.text}
                    </Notice>
                ) : null}
            </form>
        </Sheet>
    );
}

/** Guests can have SMS after signing in; they come back to this product. */
function SmsOffer() {
    const t = useTranslations("alerts");
    const pathname = usePathname();
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-body-sm text-muted-foreground">
            <MessageSquareText aria-hidden="true" className="size-4 shrink-0" />
            {t("preferSms")}
            <ShopLink
                href={routes.login.generate(undefined, { next: pathname })}
                className={cn("rounded-control font-bold text-accent-ink hover:underline", FOCUS_RING)}
            >
                {t("signInForSms")}
            </ShopLink>
        </p>
    );
}

/** What the alert is about: the photo, the name, the chosen options and today's price. */
function Followed() {
    const t = useTranslations("alerts");
    const { product, photo, chosen, state } = usePurchase();
    const { format } = useMoney();
    return (
        <div className="flex items-center gap-3.5 rounded-tile bg-muted p-3">
            <div className="relative size-18 shrink-0 overflow-hidden rounded-card bg-surface">
                <ProductImage src={photo} alt="" sizes="72px" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="line-clamp-2 text-body font-medium text-foreground">
                    <bdi>{product.name}</bdi>
                </p>
                {chosen.length > 0 ? (
                    <p className="flex flex-wrap gap-x-2 text-body-sm text-muted-foreground">
                        {chosen.map((label) => (
                            <bdi key={label}>{label}</bdi>
                        ))}
                    </p>
                ) : null}
                {state.effective !== null ? (
                    <p className="text-body-sm text-muted-foreground">
                        {t("todayPrice")} <span className="font-bold text-foreground">{format(state.effective)}</span>
                    </p>
                ) : null}
            </div>
        </div>
    );
}

/** How much cheaper: any drop, a ready price, or the shopper's own amount (its field opens below). */
function GoalPicker({
    fieldId,
    price,
    goal,
    onGoal,
    own,
    onOwn,
    error,
}: {
    fieldId: string;
    price: number;
    goal: Goal;
    onGoal: (goal: Goal) => void;
    own: string;
    onOwn: (text: string) => void;
    error: string | null;
}) {
    const t = useTranslations("alerts");
    const locale = useLocale();
    const id = useId();
    const { config, format } = useMoney();
    const typed = majorInputToMinor(own, config);
    const percent = typed !== null && typed > 0 ? Math.round((1 - typed / price) * 100) : 0;
    const choices: { value: Goal; label: string; note: string }[] = [
        { value: "any", label: t("goalAny"), note: t("goalAnyNote") },
        ...suggestedTargets(price, config).map((target) => ({
            value: `${target.price}` as Goal,
            label: t("goalPercent", { percent: formatNumber(target.percent, locale) }),
            note: format(target.price),
        })),
        { value: "own", label: t("goalOwn"), note: t("goalOwnNote") },
    ];
    return (
        <section className="flex flex-col gap-3">
            <h3 id={`${id}-goal`} className={GROUP_TITLE}>
                {t("goal")}
            </h3>
            <RadioGroup
                value={goal}
                onValueChange={(next) => onGoal(next as Goal)}
                aria-labelledby={`${id}-goal`}
                className="grid grid-cols-2 gap-2"
            >
                {choices.map((choice) => (
                    <Radio.Root key={choice.value} value={choice.value} className={cn(CHOICE, "group")}>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-body font-medium text-foreground group-data-checked:font-bold">
                                {choice.label}
                            </span>
                            <span className="text-body-sm text-muted-foreground">{choice.note}</span>
                        </span>
                    </Radio.Root>
                ))}
            </RadioGroup>
            {goal === "own" ? (
                <Field
                    label={t("goalOwn")}
                    htmlFor={fieldId}
                    error={error}
                    hint={
                        percent > 0
                            ? t("ownPercent", { percent: formatNumber(percent, locale) })
                            : t("ownHint", { price: format(price) })
                    }
                >
                    <AmountInput
                        id={fieldId}
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the shopper just asked to type this amount
                        autoFocus
                        end={config.symbol}
                        enterKeyHint="next"
                        value={own}
                        invalid={error !== null}
                        aria-describedby={`${fieldId}-message`}
                        onValueChange={onOwn}
                    />
                </Field>
            ) : null}
        </section>
    );
}

/** One way to be told, as a card that ticks. */
function ChannelChoice({
    icon,
    label,
    note,
    checked,
    onCheckedChange,
}: {
    icon: ReactNode;
    label: string;
    note: string;
    checked: boolean;
    onCheckedChange: (on: boolean) => void;
}) {
    return (
        <Checkbox.Root checked={checked} onCheckedChange={onCheckedChange} className={cn(CHOICE, "group")}>
            <span aria-hidden="true" className="text-muted-foreground group-data-checked:text-accent-ink [&_svg]:size-5">
                {icon}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body font-medium text-foreground">{label}</span>
                <span className="truncate text-body-sm text-muted-foreground">
                    <bdi>{note}</bdi>
                </span>
            </span>
            <span
                aria-hidden="true"
                className="grid size-5 shrink-0 place-items-center rounded-[0.3rem] border-2 border-control-border bg-field group-data-checked:border-accent group-data-checked:bg-accent"
            >
                <Checkbox.Indicator>
                    <Check strokeWidth={3} className="size-3.5 text-accent-foreground" />
                </Checkbox.Indicator>
            </span>
        </Checkbox.Root>
    );
}
