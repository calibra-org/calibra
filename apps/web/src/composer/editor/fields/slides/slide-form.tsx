"use client";

import type { LocalizedText, Slide, SlidesField } from "@calibra/composer";
import { type SlideStatus, slideStatus } from "@calibra/composer/bazaar";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { Button, Field, Input, Switch, Toggle, ToggleGroup } from "../../ui";

import { ImageSlot } from "./image-slot";
import {
    fromLocalInput,
    parseLink,
    scheduleLabel,
    SLIDE_TEXT,
    type SlideTextKey,
    textProblem,
    toLocalInput,
    windowProblem,
    withLocale,
} from "./model";

/** The shop paths offered as link suggestions (the merchant may type any other path or URL). */
const SHOP_PATHS = ["/", "/deals", "/products", "/categories", "/brands", "/search?q="];

export const STATUS_TONE: Record<SlideStatus, string> = {
    live: "bg-success-soft text-success-ink",
    scheduled: "bg-info-soft text-info-ink",
    ended: "bg-muted text-muted-foreground",
    off: "bg-warning-soft text-warning-ink",
};

/**
 * One slide's settings: artwork (desktop + optional phone), link, copy per locale (alt text
 * required in Persian), schedule and the on/off switch. Text and links keep a local draft while the
 * merchant types and are committed only when the package would accept them (an empty required alt
 * or an invalid link shows an inline error instead of a refused write); typing in one field is one
 * undo step (`coalesce`).
 */
export function SlideForm({
    slide,
    field,
    now,
    disabled,
    onPatch,
    onRemove,
}: {
    slide: Slide;
    field: SlidesField;
    /** The editor's clock for the status chip (the parent's, so render stays pure). */
    now: number;
    disabled: boolean;
    /** `coalesce` names the field being typed in, so the keystrokes merge into one undo step. */
    onPatch: (patch: Partial<Slide>, coalesce?: string) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const uiLocale = useLocale();
    const [locale, setLocale] = useState<"fa" | "en">("fa");
    const status = slideStatus(slide, now);
    const has = (key: (typeof field.fields)[number]) => field.fields.includes(key);
    const copy: SlideTextKey[] = ["alt", ...(["title", "subtitle", "cta"] as const).filter((key) => has(key))];

    return (
        <div className="flex flex-col gap-4" data-testid="slide-form" data-slide-id={slide.id}>
            <div className="flex items-center justify-between gap-2">
                <span className={`rounded-pill px-2 py-0.5 text-caption font-bold ${STATUS_TONE[status]}`}>
                    {t(`status.${status}`)}
                </span>
                <Button
                    size="sm"
                    variant="danger-ghost"
                    disabled={disabled}
                    onClick={onRemove}
                    iconStart={<Trash2 className="size-4" />}
                >
                    {t("delete")}
                </Button>
            </div>

            <ImageSlot
                label={t("desktop_image")}
                mediaId={slide.image.media_id}
                aspect={field.aspect.desktop}
                disabled={disabled}
                onChange={(image) => onPatch({ image: { media_id: image.id } })}
                testId="slide-desktop-image"
            />
            {has("mobile_image") && field.aspect.mobile ? (
                <ImageSlot
                    label={`${t("mobile_image")} ${t("mobile_optional")}`}
                    hint={t("mobile_hint")}
                    mediaId={slide.mobile_image?.media_id ?? null}
                    aspect={field.aspect.mobile}
                    disabled={disabled}
                    onChange={(image) => onPatch({ mobile_image: { media_id: image.id } })}
                    onRemove={() => onPatch({ mobile_image: null })}
                    testId="slide-mobile-image"
                />
            ) : null}

            <LinkInput value={slide.link} disabled={disabled} onCommit={(link) => onPatch({ link }, `${slide.id}:link`)} />

            <fieldset className="flex flex-col gap-3">
                <legend className="sr-only">{t("language")}</legend>
                <ToggleGroup<"fa" | "en">
                    value={locale}
                    onValueChange={(next) => next && setLocale(next)}
                    label={t("language")}
                    className="self-start rounded-control bg-muted p-0.5"
                >
                    <Toggle value="fa" label="فارسی">
                        فارسی
                    </Toggle>
                    <Toggle value="en" label="English">
                        English
                    </Toggle>
                </ToggleGroup>
                {copy.map((key) => (
                    <TextInput
                        key={`${slide.id}:${key}:${locale}`}
                        label={t(key)}
                        hint={key === "alt" ? t("alt_hint") : locale === "en" ? t("en_falls_back") : undefined}
                        optional={key === "alt" && locale === "fa" ? undefined : t("optional")}
                        value={(slide[key] as LocalizedText | null | undefined)?.[locale] ?? ""}
                        max={SLIDE_TEXT[key]}
                        required={key === "alt" && locale === "fa"}
                        lang={locale}
                        disabled={disabled}
                        onCommit={(raw) => {
                            const next = withLocale(slide[key] as LocalizedText | null | undefined, locale, raw);
                            if (key === "alt") onPatch({ alt: next ?? { fa: "" } }, `${slide.id}:alt:${locale}`);
                            else onPatch({ [key]: next ?? undefined }, `${slide.id}:${key}:${locale}`);
                        }}
                    />
                ))}
            </fieldset>

            {has("schedule") ? (
                <Schedule
                    key={`${slide.starts_at ?? ""}|${slide.ends_at ?? ""}`}
                    startsAt={slide.starts_at ?? null}
                    endsAt={slide.ends_at ?? null}
                    locale={uiLocale}
                    disabled={disabled}
                    onCommit={(starts_at, ends_at) =>
                        onPatch({ starts_at: starts_at ?? undefined, ends_at: ends_at ?? undefined })
                    }
                />
            ) : null}

            <Switch
                checked={slide.active !== false}
                onCheckedChange={(on) => onPatch({ active: on ? undefined : false })}
                label={t("active")}
                description={t("active_hint")}
                disabled={disabled}
            />
        </div>
    );
}

/** A text input that commits only acceptable values; external changes (undo) reset its draft. */
function TextInput({
    label,
    hint,
    optional,
    value,
    max,
    required,
    lang,
    disabled,
    onCommit,
}: {
    label: string;
    hint?: string;
    optional?: string;
    value: string;
    max: number;
    required: boolean;
    lang: "fa" | "en";
    disabled: boolean;
    onCommit: (value: string) => void;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const id = useId();
    const [focused, setFocused] = useState(false);
    const [state, setState] = useState({ draft: value, base: value });
    if (state.base !== value && !focused) setState({ draft: value, base: value });
    const draft = state.draft;
    const problem = textProblem(draft, max, required);
    const error = problem ? t(problem, { max }) : null;
    return (
        <Field label={label} htmlFor={id} hint={hint} error={error} optional={optional}>
            <Input
                id={id}
                type="text"
                dir={lang === "en" ? "ltr" : "rtl"}
                lang={lang}
                value={draft}
                disabled={disabled}
                invalid={problem !== null}
                aria-describedby={`${id}-message`}
                autoComplete="off"
                enterKeyHint="done"
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(event) => {
                    const next = event.target.value;
                    const ok = textProblem(next, max, required) === null;
                    setState({ draft: next, base: ok ? next.trim() : state.base });
                    if (ok) onCommit(next);
                }}
            />
        </Field>
    );
}

function LinkInput({
    value,
    disabled,
    onCommit,
}: {
    value: string | null;
    disabled: boolean;
    onCommit: (link: string | null) => void;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const id = useId();
    const committed = value ?? "";
    const [focused, setFocused] = useState(false);
    const [state, setState] = useState({ draft: committed, base: committed });
    if (state.base !== committed && !focused) setState({ draft: committed, base: committed });
    const draft = state.draft;
    const parsed = parseLink(draft);
    return (
        <Field
            label={t("link")}
            htmlFor={id}
            hint={t("link_hint")}
            optional={t("optional")}
            error={parsed.problem ? t("link_invalid") : null}
        >
            <Input
                id={id}
                type="text"
                inputMode="url"
                dir="ltr"
                list={`${id}-paths`}
                value={draft}
                disabled={disabled}
                invalid={parsed.problem !== null}
                aria-describedby={`${id}-message`}
                autoComplete="off"
                enterKeyHint="done"
                spellCheck={false}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(event) => {
                    const next = event.target.value;
                    const result = parseLink(next);
                    setState({ draft: next, base: result.problem ? state.base : (result.value ?? "") });
                    if (!result.problem) onCommit(result.value);
                }}
            />
            <datalist id={`${id}-paths`}>
                {SHOP_PATHS.map((path) => (
                    <option key={path} value={path}>
                        {path}
                    </option>
                ))}
            </datalist>
        </Field>
    );
}

function Schedule({
    startsAt,
    endsAt,
    locale,
    disabled,
    onCommit,
}: {
    startsAt: string | null;
    endsAt: string | null;
    locale: string;
    disabled: boolean;
    onCommit: (startsAt: string | null, endsAt: string | null) => void;
}) {
    const t = useTranslations("composer.sections.slides_editor");
    const startId = useId();
    const endId = useId();
    const [start, setStart] = useState(toLocalInput(startsAt));
    const [end, setEnd] = useState(toLocalInput(endsAt));
    const problem = windowProblem(fromLocalInput(start), fromLocalInput(end));

    const commit = (nextStart: string, nextEnd: string) => {
        const from = fromLocalInput(nextStart);
        const to = fromLocalInput(nextEnd);
        if (windowProblem(from, to)) return;
        onCommit(from, to);
    };

    const summary = (iso: string | null) => (iso ? scheduleLabel(iso, locale) : null);
    return (
        <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-body-sm font-bold">{t("schedule")}</legend>
            <div className="grid grid-cols-2 gap-2">
                <Field label={t("starts_at")} htmlFor={startId} hint={summary(startsAt) ?? undefined}>
                    <Input
                        id={startId}
                        type="datetime-local"
                        dir="ltr"
                        value={start}
                        disabled={disabled}
                        aria-describedby={`${startId}-message`}
                        onChange={(event) => {
                            setStart(event.target.value);
                            commit(event.target.value, end);
                        }}
                    />
                </Field>
                <Field
                    label={t("ends_at")}
                    htmlFor={endId}
                    hint={summary(endsAt) ?? undefined}
                    error={problem ? t("window_order") : null}
                >
                    <Input
                        id={endId}
                        type="datetime-local"
                        dir="ltr"
                        value={end}
                        disabled={disabled}
                        invalid={problem !== null}
                        aria-describedby={`${endId}-message`}
                        onChange={(event) => {
                            setEnd(event.target.value);
                            commit(start, event.target.value);
                        }}
                    />
                </Field>
            </div>
            {startsAt || endsAt ? (
                <Button
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    disabled={disabled}
                    onClick={() => {
                        setStart("");
                        setEnd("");
                        onCommit(null, null);
                    }}
                >
                    {t("clear")}
                </Button>
            ) : (
                <p className="text-caption text-muted-foreground">{t("always")}</p>
            )}
        </fieldset>
    );
}
