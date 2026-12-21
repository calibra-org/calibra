"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupRoot } from "@base-ui/react/radio-group";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Input } from "#/components/ui/input";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { RadioCard, RadioGroup } from "#/components/ui/radio";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Textarea } from "#/components/ui/textarea";
import { Sparkles } from "#/icons";
import { usePaymentGateways } from "#/lib/queries/payments";
import type { SupportImpact, SupportImpactCard, SupportTopic } from "#/lib/queries/support";
import { cn } from "#/lib/utils";

import { useDurationText, useMomentText } from "../reply-by";
import { topicIcon } from "../topic-icon";

/**
 * The classify-later half of the start flow (`docs/support.md` §2 steps 3–5): the topic chip row
 * (the inferred topic carries «پیشنهادی»; one tap changes it), the four impact cards instead of a
 * priority field, each with this plan's live first-reply target, and the topic's own fields.
 */

export function topicName(topic: Pick<SupportTopic, "name">, locale: Locale): string {
    return topic.name[locale] || topic.name.fa || topic.name.en;
}

export function TopicChips({
    topics,
    value,
    inferred,
    onChange,
}: {
    topics: SupportTopic[];
    value: string | null;
    inferred: string | null;
    onChange: (key: string) => void;
}) {
    const t = useTranslations("Support.new.topic");
    const locale = useLocale() as Locale;
    return (
        <RadioGroupRoot
            value={value ?? ""}
            onValueChange={(next) => {
                if (typeof next === "string" && next.length > 0) onChange(next);
            }}
            aria-label={t("label")}
            className="flex flex-wrap gap-1.5"
        >
            {topics.map((topic) => {
                const Icon = topicIcon(topic.icon);
                const suggested = topic.key === inferred;
                return (
                    <Radio.Root
                        key={topic.key}
                        value={topic.key}
                        className={cn(
                            "group inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border-strong bg-card px-2.5 text-muted-foreground text-ui outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground hover:duration-0",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                            "data-[checked]:border-selected-edge data-[checked]:bg-selected data-[checked]:text-foreground",
                            suggested && "border-dashed data-[checked]:border-solid",
                        )}
                    >
                        <Icon
                            className="size-3.5 text-muted-foreground group-data-[checked]:text-selected-foreground"
                            aria-hidden="true"
                        />
                        {topicName(topic, locale)}
                        {suggested ? <span className="text-link text-micro">{t("suggested")}</span> : null}
                    </Radio.Root>
                );
            })}
        </RadioGroupRoot>
    );
}

/** Where the topic guess came from (the topic card's description), so the member knows it is a guess. */
export function TopicSourceHint({ source }: { source: "route" | "keywords" | "both" | "entry" | null }) {
    const t = useTranslations("Support.new.topic");
    if (source === null) return null;
    return (
        <span className="inline-flex items-center gap-1">
            <Sparkles className="size-3.5 text-link" aria-hidden="true" />
            {t(`source.${source}`)}
        </span>
    );
}

/** How bad each impact is, as the dot before its name (danger → none). */
const IMPACT_DOT: Record<SupportImpact, string> = {
    shop_down: "bg-danger-dot",
    feature_broken: "bg-warning-dot",
    workaround: "bg-info-dot",
    question: "bg-control",
};

/** The four impact cards; each names the first-reply target this plan gets for it. */
export function ImpactCards({
    impacts,
    value,
    onChange,
}: {
    impacts: SupportImpactCard[];
    value: SupportImpact | null;
    onChange: (impact: SupportImpact) => void;
}) {
    const t = useTranslations("Support.new.impact");
    const duration = useDurationText();
    const moment = useMomentText();
    return (
        <RadioGroup
            value={value ?? ""}
            onValueChange={(next) => onChange(next as SupportImpact)}
            aria-label={t("label")}
            className="grid gap-2 sm:grid-cols-2"
        >
            {impacts.map((card) => {
                const target =
                    card.typical_first_response_minutes !== null
                        ? t("typical", { duration: duration(card.typical_first_response_minutes, card.clock) })
                        : card.first_response_minutes !== null
                          ? t("target", { duration: duration(card.first_response_minutes, card.clock) })
                          : null;
                return (
                    <RadioCard key={card.impact} value={card.impact} className="items-start py-2.5">
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="flex items-center gap-1.5 font-medium text-ui">
                                <span
                                    aria-hidden="true"
                                    className={cn("size-1.5 shrink-0 rounded-full", IMPACT_DOT[card.impact])}
                                />
                                {t(`options.${card.impact}`)}
                            </span>
                            {target ? (
                                <span className="ps-3 text-meta text-muted-foreground">
                                    {target}
                                    {card.expected_first_reply_at ? ` · ${moment(card.expected_first_reply_at)}` : ""}
                                </span>
                            ) : null}
                        </span>
                    </RadioCard>
                );
            })}
        </RadioGroup>
    );
}

/** A topic's own questions (at most three): gateway, domain, order, or free text. */
export function TopicFields({
    topic,
    values,
    onChange,
    domainHint,
}: {
    topic: SupportTopic;
    values: Record<string, string>;
    onChange: (key: string, value: string) => void;
    domainHint: string | null;
}) {
    const locale = useLocale() as Locale;
    if (topic.fields.length === 0) return null;
    return (
        <div className="grid gap-3 sm:grid-cols-2">
            {topic.fields.slice(0, 3).map((field) => {
                const id = `support-field-${field.key}`;
                const label = field.label[locale] || field.label.fa;
                return (
                    <div key={field.key} className={cn("flex flex-col gap-1.5", field.kind === "textarea" && "sm:col-span-2")}>
                        <label htmlFor={id} className="font-medium text-ui">
                            {label}
                        </label>
                        <FieldControl
                            id={id}
                            kind={field.kind}
                            value={values[field.key] ?? ""}
                            onChange={(value) => onChange(field.key, value)}
                            domainHint={domainHint}
                        />
                    </div>
                );
            })}
        </div>
    );
}

function FieldControl({
    id,
    kind,
    value,
    onChange,
    domainHint,
}: {
    id: string;
    kind: string;
    value: string;
    onChange: (value: string) => void;
    domainHint: string | null;
}) {
    const t = useTranslations("Support.new.fields");
    if (kind === "gateway") return <GatewaySelect id={id} value={value} onChange={onChange} />;
    if (kind === "textarea") {
        return <Textarea id={id} rows={3} value={value} onChange={(event) => onChange(event.target.value)} maxLength={500} />;
    }
    return (
        <Input
            id={id}
            value={value}
            dir={kind === "domain" ? "ltr" : undefined}
            inputMode={kind === "order" ? "numeric" : undefined}
            placeholder={
                kind === "domain" ? (domainHint ?? t("domainPlaceholder")) : kind === "order" ? t("orderPlaceholder") : undefined
            }
            onChange={(event) => onChange(event.target.value)}
            maxLength={kind === "order" ? 40 : 200}
        />
    );
}

/** The shop's payment gateways with their logos (ProviderLogo registry). */
function GatewaySelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
    const t = useTranslations("Support.new.fields");
    const locale = useLocale() as Locale;
    const gateways = usePaymentGateways();
    const items = gateways.data ?? [];
    const title = (gateway: (typeof items)[number]) => gateway.title[locale] || gateway.title.fa || gateway.code;
    return (
        <Select value={value || null} onValueChange={(next) => onChange(typeof next === "string" ? next : "")}>
            <SelectTrigger id={id} className="w-full">
                <SelectValue placeholder={t("gatewayPlaceholder")}>
                    {(selected: unknown) => {
                        const gateway = items.find((item) => item.code === selected);
                        return gateway ? (
                            <span className="flex items-center gap-2">
                                <ProviderLogo code={gateway.code} size="xs" />
                                {title(gateway)}
                            </span>
                        ) : (
                            t("gatewayPlaceholder")
                        );
                    }}
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                {items.map((gateway) => (
                    <SelectItem key={gateway.code} value={gateway.code}>
                        <span className="flex items-center gap-2">
                            <ProviderLogo code={gateway.code} size="xs" />
                            {title(gateway)}
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
