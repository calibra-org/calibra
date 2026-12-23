"use client";

import { Accordion } from "@base-ui/react/accordion";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { AddSamplesButton } from "#/components/samples/add-samples";
import { RemoveSamplesButton } from "#/components/samples/sample-notice";
import { Button, buttonVariants, IconButton } from "#/components/ui/button";
import { Progress } from "#/components/ui/progress";
import { Check, ExternalLink, X } from "#/icons";
import { formatDate, formatNumber } from "#/lib/format";
import { AccountLink, Link } from "#/lib/i18n/navigation";
import { runWithToast } from "#/lib/mutation-toast";
import { useSamples } from "#/lib/queries/samples";
import { type SetupGuide, type SetupStepKey, useDismissSetupGuide } from "#/lib/queries/setup-guide";
import { useShop } from "#/lib/shop/shop-context";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import type { WelcomeFacts } from "#/lib/signup-handoff";
import { cn } from "#/lib/utils";

import { SignupWelcomeSignOut } from "../signup-welcome-sign-out";

import { doneCount, openStep, stepTarget } from "./setup-guide-model";

interface SetupGuideCardProps {
    guide: SetupGuide;
    /** The sign-up's first visit: whose number this is, for a person who was handed somebody else's link. */
    welcome: WelcomeFacts | null;
}

/**
 * The setup guide on top of a new shop's dashboard: who the shop is and the way to see it, then the
 * first steps, ticked from what the shop really has. One step is open at a time (its reason and one
 * secondary button); the page keeps its one primary. The samples line and the sign-up's "is this your
 * number?" live here too, so a first visit meets one card and not three.
 */
export function SetupGuideCard({ guide, welcome }: SetupGuideCardProps) {
    const t = useTranslations("SetupGuide");
    const locale = useLocale() as Locale;
    const { shopName } = useShop();
    const [chosen, setChosen] = useState<SetupStepKey | null>(null);
    const open = openStep(guide.steps, chosen);
    const done = doneCount(guide.steps);
    const total = guide.steps.length;
    const inReview = guide.storefront.paused_reason === "signup_review";

    return (
        <section
            aria-labelledby="setup-guide-title"
            className="overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
            data-testid="setup-guide"
        >
            <header className="flex flex-col gap-3 px-4 pt-4 pb-3 sm:px-5">
                <div className="flex items-start gap-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <h2 id="setup-guide-title" className="text-balance font-semibold text-foreground-heading text-heading">
                            {welcome?.isNew ? t("titleNew", { shop: shopName }) : t("title", { shop: shopName })}
                        </h2>
                        <p className="max-w-[44rem] text-pretty text-muted-foreground text-ui">
                            {inReview ? t("review") : t("lede")}
                            {guide.trial_ends_at === null
                                ? null
                                : ` ${t("trial", {
                                      date: formatDate(guide.trial_ends_at, locale, {
                                          day: "numeric",
                                          month: "long",
                                          timeZone: "UTC",
                                      }),
                                  })}`}
                        </p>
                        {welcome === null ? null : <WelcomeLine welcome={welcome} />}
                    </div>
                    <div className="-me-1.5 flex shrink-0 items-center gap-1">
                        {inReview ? null : <ViewShopLink className="max-sm:hidden" />}
                        <HideGuideButton />
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <Progress
                        value={(done / total) * 100}
                        tone="success"
                        className="h-1 max-w-48"
                        aria-label={t("progressLabel")}
                    />
                    <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                        {t("progress", { done: formatNumber(done, locale), total: formatNumber(total, locale) })}
                    </span>
                    {inReview ? null : <ViewShopLink className="ms-auto sm:hidden" />}
                </div>
            </header>

            <Accordion.Root
                value={open === null ? [] : [open]}
                onValueChange={(value) => {
                    const next = value[0] as SetupStepKey | undefined;
                    /** One step always stays open: the card is a list with a next thing to do, not a set of drawers. */
                    if (next !== undefined) setChosen(next);
                }}
                className="flex flex-col border-border-subtle border-t"
                render={<ol />}
            >
                {guide.steps.map((step) =>
                    step.done ? (
                        <DoneStep key={step.key} step={step.key} />
                    ) : (
                        <TodoStep key={step.key} step={step.key} guide={guide} />
                    ),
                )}
            </Accordion.Root>

            <SamplesFooter guide={guide} />
        </section>
    );
}

/** The round mark at a row's start: a tick once done, an empty ring until then. */
function StepMark({ done }: { done: boolean }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full",
                done ? "bg-success-subtle text-success" : "border-[1.5px] border-border-strong",
            )}
        >
            {done ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
    );
}

const ROW = "flex min-h-11 w-full items-center gap-3 px-4 py-2 text-start text-ui sm:px-5";

function DoneStep({ step }: { step: SetupStepKey }) {
    const t = useTranslations("SetupGuide");
    return (
        <li className={cn(ROW, "border-border-subtle border-b last:border-b-0")} data-step={step} data-done="true">
            <StepMark done />
            <span className="text-muted-foreground">{t(`steps.${step}.title`)}</span>
            <span className="sr-only">{t("done")}</span>
        </li>
    );
}

function TodoStep({ step, guide }: { step: SetupStepKey; guide: SetupGuide }) {
    const t = useTranslations("SetupGuide");
    const withSamples = step === "product" && guide.samples.products > 0;
    return (
        <Accordion.Item
            value={step}
            className="border-border-subtle border-b last:border-b-0"
            render={<li />}
            data-step={step}
            data-done="false"
        >
            <Accordion.Header className="flex">
                <Accordion.Trigger
                    className={cn(
                        ROW,
                        "font-medium text-foreground outline-none transition-colors duration-150 motion-reduce:transition-none",
                        "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:-outline-offset-2",
                        "not-data-[panel-open]:hover:bg-accent not-data-[panel-open]:hover:duration-0",
                    )}
                >
                    <StepMark done={false} />
                    {t(`steps.${step}.title`)}
                </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className="h-(--accordion-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none">
                <div className="flex flex-col items-start gap-3 ps-12 pe-4 pb-4 sm:ps-13 sm:pe-5">
                    <p className="max-w-[38rem] text-pretty text-muted-foreground text-ui">
                        {t(`steps.${step}.why`)}
                        {withSamples ? ` ${t("steps.product.whySamples")}` : null}
                    </p>
                    <StepButton step={step} />
                </div>
            </Accordion.Panel>
        </Accordion.Item>
    );
}

function StepButton({ step }: { step: SetupStepKey }) {
    const t = useTranslations("SetupGuide");
    const { href, outsideShop } = stepTarget(step);
    return (
        <Button
            size="sm"
            className="shrink-0 pointer-coarse:h-10 pointer-coarse:px-4"
            render={outsideShop ? <AccountLink href={href as never} /> : <Link href={href as never} />}
            data-testid={`setup-step-${step}`}
        >
            {t(`steps.${step}.action`)}
        </Button>
    );
}

function ViewShopLink({ className }: { className?: string }) {
    const t = useTranslations("SetupGuide");
    const href = storefrontHomeUrl(useShopInfo()?.storefrontUrl);
    if (href === null) return null;
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), className)}
            data-testid="setup-guide-view-shop"
        >
            {t("viewShop")}
            <ExternalLink aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </a>
    );
}

/** Puts the card away for the whole shop, and says where it went. */
function HideGuideButton() {
    const t = useTranslations("SetupGuide");
    const dismiss = useDismissSetupGuide();
    return (
        <IconButton
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("hide")}
            title={t("hide")}
            isLoading={dismiss.isPending}
            onClick={() => void runWithToast(() => dismiss.mutateAsync(true), { success: t("hidden"), error: t("hideFailed") })}
            data-testid="setup-guide-hide"
        >
            <X aria-hidden="true" />
        </IconButton>
    );
}

/**
 * Whose number this sign-in belongs to. A one-time sign-in link could have been planted by somebody
 * else (login CSRF), so the first view names the number and offers the way out.
 */
export function WelcomeLine({ welcome }: { welcome: WelcomeFacts }) {
    const t = useTranslations("SetupGuide.welcome");
    const locale = useLocale();
    /** The mask reads left to right inside a Persian sentence: isolate it (LRI … PDI). */
    const phone =
        welcome.phone === null ? null : `\u2066${locale === "fa" ? toPersianDigits(welcome.phone) : welcome.phone}\u2069`;
    let text: string;
    if (phone === null) text = t("noPhone");
    else text = welcome.isNew ? t("created", { phone }) : t("signedIn", { phone });
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-ui" data-testid="signup-welcome">
            {text}
            <SignupWelcomeSignOut label={t("signOut")} />
        </p>
    );
}

/** The samples on the card's last line: what they are and the way out, or the offer to fill an empty shop with them. */
function SamplesFooter({ guide }: { guide: SetupGuide }) {
    const t = useTranslations("SetupGuide.samples");
    const { state, products, orders } = guide.samples;
    const { data: samples } = useSamples();
    const offers = state !== "pending" && products === 0 && orders === 0 && samples?.can_add === true;
    const locale = useLocale() as Locale;
    let text: ReactNode = null;
    if (offers) text = t("offer");
    else if (state === "pending") text = t("pending");
    else if (state === "failed") text = t("failed");
    else if (products > 0 && orders > 0) {
        text = t("both", { products: formatNumber(products, locale), orders: formatNumber(orders, locale) });
    } else if (products > 0) text = t("products", { products: formatNumber(products, locale) });
    if (text === null) return null;
    return (
        <footer
            className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-border-subtle border-t bg-inset px-4 py-2 text-muted-foreground text-ui sm:px-5"
            data-testid="setup-guide-samples"
        >
            <span>{text}</span>
            {offers ? <AddSamplesButton variant="link" /> : null}
            {state === "ready" && !offers ? <RemoveSamplesButton /> : null}
        </footer>
    );
}
