"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { Slider } from "@base-ui/react/slider";
import type { RangeField, SegmentedField, SelectField, Tone, ToneField } from "@raayti/composer";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { useLabel } from "../a11y/labels";
import { SectionIcon } from "../gallery/section-icon";
import { ChoiceGrid } from "../panels/theme/choice-grid";
import type { FieldControlProps } from "../registries";
import { useEditor } from "../state/context";
import { cn, FOCUS_RING, Select, Switch, Toggle, ToggleGroup } from "../ui";

import { FieldShell, fieldId } from "./kit";
import { OptionDrawing } from "./option-drawing";

/**
 * The choice controls: toggle (Switch), select (Select), segmented (ToggleGroup), range (Slider)
 * and tone (a radio group of the theme's own swatches: a section never gets a free colour). All are
 * Base UI underneath. Exploratory flips settle before they are saved (the store's autosave waits for
 * a quiet moment and an undo step coalesces repeated changes of the same setting).
 */
export function ToggleControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<boolean>) {
    const label = useLabel();
    const id = fieldId(sectionId, field);
    return (
        <div data-field={field.key} id={id}>
            <Switch
                checked={value === true}
                onCheckedChange={onChange}
                disabled={disabled}
                label={label(field.label)}
                description={field.help ? label(field.help) : undefined}
                className="min-h-10 py-1"
            />
        </div>
    );
}

export function SelectControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<string>) {
    const label = useLabel();
    const definition = field as SelectField;
    const id = fieldId(sectionId, field);
    return (
        <FieldShell id={id} field={field}>
            <Select
                id={id}
                value={value ?? definition.default}
                onValueChange={(next) => next !== null && onChange(next)}
                options={definition.options.map((option) => ({ value: option.value, label: label(option.label) }))}
                disabled={disabled}
            />
        </FieldShell>
    );
}

export function SegmentedControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<string>) {
    const label = useLabel();
    const definition = field as SegmentedField;
    const id = fieldId(sectionId, field);
    if (definition.look === "cards") {
        return (
            <FieldShell id={id} field={field} as="heading">
                <ChoiceGrid
                    label={label(field.label)}
                    look="card"
                    className="grid grid-cols-2 gap-2"
                    testId={`composer-choice-${field.key}`}
                    value={value ?? definition.default}
                    disabled={disabled}
                    onChange={onChange}
                    choices={definition.options.map((option) => ({
                        value: option.value,
                        label: label(option.label),
                        content: (
                            <>
                                <OptionDrawing name={option.drawing} />
                                <span className="text-center text-body-sm font-medium">{label(option.label)}</span>
                            </>
                        ),
                    }))}
                />
            </FieldShell>
        );
    }
    return (
        <FieldShell id={id} field={field} as="heading">
            <ToggleGroup
                value={value ?? definition.default}
                onValueChange={(next) => next !== null && onChange(next)}
                label={label(field.label)}
                disabled={disabled}
                className="grid w-full auto-cols-fr grid-flow-col gap-0.5 rounded-control bg-muted p-0.5"
            >
                {definition.options.map((option) => (
                    <Toggle
                        key={option.value}
                        value={option.value}
                        label={label(option.label)}
                        className="h-8 gap-1.5 text-body-sm data-[pressed]:bg-surface data-[pressed]:text-foreground data-[pressed]:shadow-xs"
                    >
                        {option.icon ? <SectionIcon name={option.icon} className="size-4 shrink-0" /> : null}
                        {label(option.label)}
                    </Toggle>
                ))}
            </ToggleGroup>
        </FieldShell>
    );
}

export function RangeControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<number>) {
    const definition = field as RangeField;
    const label = useLabel();
    const locale = useLocale();
    const id = fieldId(sectionId, field);
    const committed = typeof value === "number" ? value : definition.default;
    const [shown, setShown] = useState(committed);
    const [seen, setSeen] = useState(committed);
    if (seen !== committed) {
        /** An outside change (undo, another control): adopt it (React's "adjust state on prop change"). */
        setSeen(committed);
        setShown(committed);
    }
    return (
        <FieldShell
            id={id}
            field={field}
            as="heading"
            end={
                <output
                    htmlFor={id}
                    className="min-w-8 rounded-control bg-muted px-1.5 text-center text-body-sm font-bold tabular-nums"
                >
                    {new Intl.NumberFormat(locale).format(shown)}
                </output>
            }
        >
            <Slider.Root
                value={shown}
                min={definition.min}
                max={definition.max}
                step={definition.step}
                disabled={disabled}
                onValueChange={(next) => setShown(next as number)}
                onValueCommitted={(next) => onChange(next as number)}
                thumbAlignment="edge"
                className="w-full px-1"
            >
                <Slider.Control
                    data-base-ui-swipe-ignore=""
                    className="flex h-9 w-full cursor-pointer touch-none items-center select-none"
                >
                    <Slider.Track className="h-1 w-full rounded-pill bg-border">
                        <Slider.Indicator className="rounded-pill bg-accent" />
                        <Slider.Thumb
                            id={id}
                            aria-label={label(field.label)}
                            className="size-5 rounded-full border-2 border-accent bg-surface shadow-xs transition-[scale] duration-150 outline-none hover:scale-110 data-dragging:scale-110 has-focus-visible:ring-[3px] has-focus-visible:ring-ring"
                        />
                    </Slider.Track>
                </Slider.Control>
            </Slider.Root>
        </FieldShell>
    );
}

/** What each tone looks like (the theme's own tokens, so the swatch is the real colour of this shop). */
const TONE_SWATCH: Record<Tone, string> = {
    default: "bg-surface",
    muted: "bg-muted",
    accent_soft: "bg-accent-soft",
    accent: "bg-accent",
};

export function ToneControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<Tone>) {
    const t = useTranslations("composer.editor.tones");
    const definition = field as ToneField;
    const themeTones = useEditor((s) => s.manifest.theme.tones);
    const id = fieldId(sectionId, field);
    const tones = definition.allowed.filter((tone) => themeTones.includes(tone));
    return (
        <FieldShell id={id} field={field} as="heading">
            <BaseRadioGroup
                value={value ?? definition.default}
                onValueChange={(next) => onChange(next as Tone)}
                disabled={disabled}
                aria-labelledby={`${id}-label`}
                className="grid grid-cols-4 gap-2"
            >
                {tones.map((tone) => (
                    <label
                        key={tone}
                        className="flex cursor-pointer flex-col items-center gap-1 text-center text-caption text-muted-foreground"
                    >
                        <Radio.Root
                            value={tone}
                            aria-label={t(tone)}
                            className={cn(
                                "group/tone grid h-10 w-full place-items-center rounded-control ring-1 ring-border transition-[box-shadow,scale] duration-150 pressable data-checked:ring-2 data-checked:ring-accent-ink",
                                TONE_SWATCH[tone],
                                FOCUS_RING,
                            )}
                        >
                            <Radio.Indicator>
                                <Check
                                    aria-hidden="true"
                                    className={cn("size-4", tone === "accent" ? "text-accent-foreground" : "text-accent-ink")}
                                />
                            </Radio.Indicator>
                        </Radio.Root>
                        <span className="leading-4">{t(tone)}</span>
                    </label>
                ))}
            </BaseRadioGroup>
        </FieldShell>
    );
}
