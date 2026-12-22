"use client";

import type { ConstraintReason, ThemeSettings } from "@raayti/composer";
import { Info, Lightbulb, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { useEditor, useEditorEqual, useEditorStore } from "../../state/context";
import type { EditorState } from "../../state/store";
import { cn, fieldClasses, IconButton, ScrollArea, Toggle, ToggleGroup } from "../../ui";

import { ChoiceGrid } from "./choice-grid";
import { ImageField } from "./image-field";
import { contrastNote, cornerRadius, cssColor, hexFor, pairingFonts, sameColor } from "./model";

/**
 * The Composer's theme panel (top bar → "پوسته"): identity (name, tagline, logo, favicon), 6
 * ready-made themes, the brand colour (16 vetted swatches or a custom colour, with the engine's
 * live contrast feedback), the neutral ramp, corner style and the vetted font pairings. Every
 * change is ONE undoable command on the draft (`{ op: "theme" }` / `{ op: "theme_preset" }`),
 * validated by the package, autosaved, and previewed in the canvas instantly by `ThemeLiveSync`.
 * There is no free CSS, size or colour input beyond the brand colour.
 */
export function ThemePanel({ onClose }: { onClose: () => void }) {
    const t = useTranslations("composer.theme");
    const store = useEditorStore();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const disabled = !writable;

    /** A manual change leaves any preset (the preset is informational: the values are the truth). */
    const update = useCallback(
        (patch: Partial<ThemeSettings>, label: string, coalesceKey?: string): ConstraintReason | null =>
            store.dispatch({ op: "theme", patch: { preset: null, ...patch } }, label, { coalesceKey }),
        [store],
    );

    return (
        <section
            aria-labelledby="composer-theme-title"
            className="flex h-full min-h-0 flex-col"
            data-testid="composer-theme-panel"
        >
            <header className="flex items-start gap-2 border-b border-border px-4 py-3">
                <div className="min-w-0 flex-1">
                    <h2 id="composer-theme-title" className="text-title-sm font-bold">
                        {t("panel.title")}
                    </h2>
                    <p className="text-body-sm text-muted-foreground">{t("panel.subtitle")}</p>
                </div>
                <IconButton label={t("panel.close")} size="sm" onClick={onClose}>
                    <X className="size-4" />
                </IconButton>
            </header>
            {disabled ? (
                <p aria-live="polite" className="border-b border-border bg-muted px-4 py-2 text-body-sm text-muted-foreground">
                    {t("panel.readOnly")}
                </p>
            ) : null}
            <ScrollArea className="min-h-0 flex-1" label={t("panel.title")}>
                <div className="flex flex-col gap-6 px-4 py-4">
                    <Group title={t("sections.identity")}>
                        <IdentityGroup disabled={disabled} update={update} />
                    </Group>
                    <Group title={t("sections.presets")} help={t("presets.hint")}>
                        <PresetsGroup disabled={disabled} />
                    </Group>
                    <Group title={t("sections.brand")}>
                        <BrandGroup disabled={disabled} update={update} />
                    </Group>
                    <Group title={t("sections.neutral")} help={t("neutral.help")}>
                        <NeutralGroup disabled={disabled} update={update} />
                    </Group>
                    <Group title={t("sections.corners")}>
                        <CornersGroup disabled={disabled} update={update} />
                    </Group>
                    <Group title={t("sections.fonts")}>
                        <FontsGroup disabled={disabled} update={update} />
                    </Group>
                    <Group title={t("sections.login")} help={t("login.help")}>
                        <LoginGroup disabled={disabled} update={update} />
                    </Group>
                </div>
            </ScrollArea>
        </section>
    );
}

const selectIdentity = (s: EditorState) => s.doc.theme.identity;

type Update = (patch: Partial<ThemeSettings>, label: string, coalesceKey?: string) => ConstraintReason | null;

/**
 * Each group below subscribes to its own part of the theme only, so dragging the colour picker
 * (one theme change per frame) re-renders the colour field, not the presets, corners and fonts.
 */
const IdentityGroup = memo(function IdentityGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const identity = useEditorEqual(selectIdentity);
    const preset = useEditor((s) => s.doc.theme.preset);
    return <Identity identity={identity} preset={preset} disabled={disabled} update={update} />;
});

const PresetsGroup = memo(function PresetsGroup({ disabled }: { disabled: boolean }) {
    const t = useTranslations("composer.theme");
    const store = useEditorStore();
    const preset = useEditor((s) => s.doc.theme.preset);
    const presets = useEditor((s) => s.manifest.theme.presets);
    const choices = useMemo(
        () =>
            presets.map((item) => ({
                value: item.key,
                label: t(`presets.${item.key}`),
                content: (
                    <>
                        <PresetPreview values={item.values} />
                        <span className="truncate text-body-sm font-medium">{t(`presets.${item.key}`)}</span>
                    </>
                ),
            })),
        [presets, t],
    );
    return (
        <ChoiceGrid
            label={t("sections.presets")}
            look="card"
            className="grid grid-cols-2 gap-2"
            testId="composer-theme-presets"
            value={preset}
            disabled={disabled}
            onChange={(key) => store.dispatch({ op: "theme_preset", preset: key }, t(`presets.${key}`))}
            choices={choices}
        />
    );
});

const BrandGroup = memo(function BrandGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const t = useTranslations("composer.theme");
    const color = useEditor((s) => s.doc.theme.brand_color);
    const neutral = useEditor((s) => s.doc.theme.neutral);
    const swatches = useEditor((s) => s.manifest.theme.swatches);
    return (
        <BrandColor
            color={color}
            neutral={neutral}
            swatches={swatches}
            disabled={disabled}
            onChange={(next) => update({ brand_color: next }, t("sections.brand"), "theme.brand_color")}
        />
    );
});

const NeutralGroup = memo(function NeutralGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const t = useTranslations("composer.theme");
    const neutral = useEditor((s) => s.doc.theme.neutral);
    const neutrals = useEditor((s) => s.manifest.theme.neutrals);
    return (
        <ToggleGroup
            label={t("neutral.label")}
            value={neutral}
            disabled={disabled}
            className="w-full rounded-control bg-muted p-1"
            onValueChange={(next) => {
                if (next) update({ neutral: next }, t("sections.neutral"));
            }}
        >
            {neutrals.map((mode) => (
                <Toggle key={mode} value={mode} label={t(`neutral.${mode}`)} className="h-8 flex-1 text-body-sm">
                    {t(`neutral.${mode}`)}
                </Toggle>
            ))}
        </ToggleGroup>
    );
});

const CornersGroup = memo(function CornersGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const t = useTranslations("composer.theme");
    const corners = useEditor((s) => s.doc.theme.corners);
    const styles = useEditor((s) => s.manifest.theme.corners);
    const choices = useMemo(
        () =>
            styles.map((style) => ({
                value: style,
                label: t(`corners.${style}`),
                content: (
                    <>
                        <span
                            aria-hidden="true"
                            className="flex h-12 items-end gap-1 bg-muted p-1.5"
                            style={{ borderRadius: cornerRadius(style) }}
                        >
                            <span className="h-4 flex-1 bg-accent" style={{ borderRadius: cornerRadius(style) }} />
                            <span
                                className="h-6 flex-1 border border-border bg-surface"
                                style={{ borderRadius: cornerRadius(style) }}
                            />
                        </span>
                        <span className="text-center text-body-sm font-medium">{t(`corners.${style}`)}</span>
                    </>
                ),
            })),
        [styles, t],
    );
    return (
        <ChoiceGrid
            label={t("sections.corners")}
            look="card"
            className="grid grid-cols-3 gap-2"
            testId="composer-theme-corners"
            value={corners}
            disabled={disabled}
            onChange={(style) => update({ corners: style as ThemeSettings["corners"] }, t("sections.corners"))}
            choices={choices}
        />
    );
});

const FontsGroup = memo(function FontsGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const t = useTranslations("composer.theme");
    const fonts = useEditor((s) => s.doc.theme.fonts);
    const pairings = useEditor((s) => s.manifest.theme.fonts);
    const choices = useMemo(
        () =>
            pairings.map((font) => {
                const stacks = pairingFonts(font.key);
                return {
                    value: font.key,
                    label: t(`fonts.${font.key}`),
                    content: (
                        <>
                            <span className="text-caption text-muted-foreground">{t(`fonts.${font.key}`)}</span>
                            <span className="text-title-sm font-bold" style={{ fontFamily: stacks.heading }}>
                                {t("fonts.sampleHeading")}
                            </span>
                            <span className="text-body-sm" style={{ fontFamily: stacks.body }}>
                                {t("fonts.sampleBody")}
                            </span>
                        </>
                    ),
                };
            }),
        [pairings, t],
    );
    return (
        <ChoiceGrid
            label={t("sections.fonts")}
            look="card"
            className="flex flex-col gap-2"
            testId="composer-theme-fonts"
            value={fonts}
            disabled={disabled}
            onChange={(key) => update({ fonts: key }, t("sections.fonts"))}
            choices={choices}
        />
    );
});

const LoginGroup = memo(function LoginGroup({ disabled, update }: { disabled: boolean; update: Update }) {
    const t = useTranslations("composer.theme");
    const layout = useEditor((s) => s.doc.theme.login_layout);
    const preset = useEditor((s) => s.doc.theme.preset);
    const layouts = useEditor((s) => s.manifest.theme.loginLayouts);
    return (
        <ChoiceGrid
            label={t("sections.login")}
            look="card"
            className="grid grid-cols-2 gap-2"
            testId="composer-theme-login"
            value={layout}
            disabled={disabled}
            /** The layout is not part of a preset, so choosing one keeps the preset. */
            onChange={(next) => update({ preset, login_layout: next as ThemeSettings["login_layout"] }, t("sections.login"))}
            choices={layouts.map((item) => ({
                value: item,
                label: t(`login.${item}`),
                content: (
                    <>
                        <LoginPreview layout={item} />
                        <span className="text-center text-body-sm font-medium">{t(`login.${item}`)}</span>
                    </>
                ),
            }))}
        />
    );
});

/** A sign-in layout's miniature: the form's lines and button, beside a panel or on a card. */
function LoginPreview({ layout }: { layout: ThemeSettings["login_layout"] }) {
    const form = (
        <>
            <span className="h-1.5 w-2/3 rounded-full bg-foreground/60" />
            <span className="h-2.5 rounded-sm border border-border-strong" />
            <span className="h-2.5 rounded-sm bg-accent" />
        </>
    );
    if (layout === "centered") {
        return (
            <span aria-hidden="true" className="grid h-20 place-items-center rounded-control bg-accent-soft">
                <span className="flex w-16 flex-col gap-1.5 rounded-sm bg-surface p-2 shadow-xs">{form}</span>
            </span>
        );
    }
    return (
        <span aria-hidden="true" className="grid h-20 grid-cols-2 gap-2 rounded-control border border-border bg-surface p-1.5">
            <span className="flex flex-col justify-center gap-1.5 px-1">{form}</span>
            <span className="rounded-sm bg-accent" />
        </span>
    );
}

function Group({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-body font-bold text-foreground">{title}</h3>
            {help ? <p className="-mt-1 text-body-sm text-muted-foreground">{help}</p> : null}
            {children}
        </section>
    );
}

/** A preset card's miniature: brand fill, its corner style and the heading face. */
function PresetPreview({ values }: { values: { brand_color: string; corners: string; fonts: string } }) {
    const radius = cornerRadius(values.corners);
    return (
        <span
            aria-hidden="true"
            className="flex h-14 items-center gap-2 border border-border bg-background p-2"
            style={{ borderRadius: radius }}
        >
            <span
                className="size-7 shrink-0"
                style={{ background: cssColor(values.brand_color) ?? undefined, borderRadius: radius }}
            />
            <span className="min-w-0 truncate text-title-sm font-bold" style={{ fontFamily: pairingFonts(values.fonts).heading }}>
                آ ب پ
            </span>
        </span>
    );
}

/** The package's plain-text canonical form (trimmed, single spaces) for comparing typed text with the document. */
function canonical(text: string): string {
    return text.replace(/ {2,}/g, " ").trim();
}

/** Text fields keep their own draft so a refused keystroke (HTML) is explained, not silently dropped. */
function TextField({
    label,
    value,
    maxLength,
    placeholder,
    disabled,
    onCommit,
    testId,
}: {
    label: string;
    value: string;
    maxLength: number;
    placeholder?: string;
    disabled: boolean;
    onCommit: (value: string) => ConstraintReason | null;
    testId: string;
}) {
    const t = useTranslations("composer.theme.identity");
    const id = useId();
    const [text, setText] = useState(value);
    const [rejected, setRejected] = useState(false);
    const typed = useRef(value);
    /**
     * Adopt the document's value only when it changed elsewhere (undo, reload): the document holds
     * the canonical text (trimmed, single spaces), which must not fight the merchant's typing.
     */
    useEffect(() => {
        if (value === canonical(typed.current)) return;
        typed.current = value;
        setText(value);
        setRejected(false);
    }, [value]);
    return (
        <div className="flex flex-col gap-1">
            <label htmlFor={id} className="text-body-sm font-medium text-foreground">
                {label}
            </label>
            <input
                id={id}
                type="text"
                value={text}
                maxLength={maxLength}
                placeholder={placeholder}
                disabled={disabled}
                autoComplete="off"
                enterKeyHint="done"
                aria-invalid={rejected || undefined}
                data-testid={testId}
                className={fieldClasses({ invalid: rejected, className: "h-10" })}
                onChange={(event) => {
                    const next = event.target.value;
                    typed.current = next;
                    setText(next);
                    setRejected(onCommit(next) !== null);
                }}
            />
            {rejected ? (
                <p role="alert" className="text-caption text-danger-ink">
                    {t("rejected")}
                </p>
            ) : null}
        </div>
    );
}

function Identity({
    identity,
    preset,
    disabled,
    update,
}: {
    identity: ThemeSettings["identity"];
    preset: ThemeSettings["preset"];
    disabled: boolean;
    update: (patch: Partial<ThemeSettings>, label: string, coalesceKey?: string) => ConstraintReason | null;
}) {
    const t = useTranslations("composer.theme.identity");
    const set = (patch: Partial<ThemeSettings["identity"]>, label: string, key?: string) =>
        update({ preset, identity: { ...identity, ...patch } }, label, key);
    return (
        <div className="flex flex-col gap-3">
            <TextField
                label={t("name")}
                value={identity.name}
                maxLength={120}
                disabled={disabled}
                testId="composer-theme-name"
                onCommit={(name) => set({ name }, t("name"), "theme.identity.name")}
            />
            <TextField
                label={t("tagline")}
                value={identity.tagline}
                maxLength={240}
                placeholder={t("taglinePlaceholder")}
                disabled={disabled}
                testId="composer-theme-tagline"
                onCommit={(tagline) => set({ tagline }, t("tagline"), "theme.identity.tagline")}
            />
            <ImageField
                label={t("logo")}
                help={t("logoHelp")}
                value={identity.logo}
                shape="wide"
                disabled={disabled}
                testId="composer-theme-logo"
                onChange={(logo) => set({ logo }, t("logo"))}
            />
            {identity.logo ? null : <Hint icon="tip">{t("noLogo")}</Hint>}
            <ImageField
                label={t("favicon")}
                help={t("faviconHelp")}
                value={identity.favicon}
                shape="square"
                disabled={disabled}
                testId="composer-theme-favicon"
                onChange={(favicon) => set({ favicon }, t("favicon"))}
            />
        </div>
    );
}

function Hint({ icon, children }: { icon: "tip" | "info"; children: ReactNode }) {
    const Icon = icon === "tip" ? Lightbulb : Info;
    return (
        <p className="flex items-start gap-2 rounded-control bg-muted px-2.5 py-2 text-body-sm text-muted-foreground">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-ink" />
            <span>{children}</span>
        </p>
    );
}

function BrandColor({
    color,
    neutral,
    swatches,
    disabled,
    onChange,
}: {
    color: string;
    neutral: string;
    swatches: string[];
    disabled: boolean;
    onChange: (color: string) => void;
}) {
    const t = useTranslations("composer.theme.brand");
    const customId = useId();
    const note = contrastNote(color, neutral);
    const selected = swatches.find((swatch) => sameColor(swatch, color)) ?? null;
    const custom = selected === null;
    return (
        <div className="flex flex-col gap-3">
            <ChoiceGrid
                label={t("swatches")}
                look="swatch"
                className="grid grid-cols-8 justify-items-center gap-y-2"
                testId="composer-theme-swatches"
                value={selected}
                disabled={disabled}
                onChange={onChange}
                choices={swatches.map((swatch, index) => ({
                    value: swatch,
                    label: t("swatch", { index: index + 1 }),
                    content: (
                        <span
                            aria-hidden="true"
                            className="size-7 rounded-full border border-foreground/10"
                            style={{ background: cssColor(swatch) ?? undefined }}
                        />
                    ),
                }))}
            />
            <label
                htmlFor={customId}
                aria-label={t("custom")}
                className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-tile border p-2",
                    custom ? "border-accent-ink bg-accent-soft/40" : "border-border",
                    disabled && "cursor-not-allowed opacity-60",
                )}
            >
                <span className="relative size-8 shrink-0 overflow-hidden rounded-full border border-foreground/10">
                    <input
                        id={customId}
                        type="color"
                        value={hexFor(color)}
                        disabled={disabled}
                        data-testid="composer-theme-custom-color"
                        className="absolute -inset-2 size-12 cursor-pointer border-0 p-0"
                        onChange={(event) => onChange(event.target.value)}
                    />
                </span>
                <span className="flex min-w-0 flex-col">
                    <span className="text-body-sm font-medium">{t("custom")}</span>
                    <span className="text-caption text-muted-foreground">{t("customHelp")}</span>
                </span>
            </label>
            <div
                className="flex flex-col gap-2 rounded-tile border border-border bg-background p-3"
                data-testid="composer-theme-contrast"
            >
                <span className="text-caption text-muted-foreground">{t("preview")}</span>
                <div className="flex flex-wrap items-center gap-3">
                    <span
                        className="inline-flex h-9 items-center rounded-control px-4 text-body-sm font-bold"
                        style={{ background: note.accent, color: note.onAccent }}
                    >
                        {t("sampleButton")}
                    </span>
                    <span className="text-body-sm font-bold" style={{ color: note.ink }}>
                        {t("sampleLink")}
                    </span>
                </div>
                <p className="flex items-start gap-2 text-body-sm text-muted-foreground" data-contrast={note.key}>
                    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>{t(note.key, { ratio: Number(note.ratio) })}</span>
                </p>
            </div>
        </div>
    );
}
