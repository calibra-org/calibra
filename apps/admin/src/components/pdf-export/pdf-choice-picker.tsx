"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useRefusal } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { LayoutThumb, type PdfLayout } from "./layout-thumb";

export interface PdfChoice<L extends PdfLayout = PdfLayout> {
    value: L;
    name: string;
    hint: string;
    /** Marks the shop's default invoice layout. */
    isDefault?: boolean;
}

interface PdfChoicePickerProps<L extends PdfLayout> {
    label: string;
    choices: readonly PdfChoice<L>[];
    value: L;
    onChange: (value: L) => void;
    /** The pointer reached a choice: its file can be made before the click. */
    onIntent: (value: L) => void;
    note?: ReactNode;
    testId: string;
}

/** The documents or layouts of an export sheet: cards with a miniature beside the preview, names alone on a phone. */
export function PdfChoicePicker<L extends PdfLayout>({
    label,
    choices,
    value,
    onChange,
    onIntent,
    note,
    testId,
}: PdfChoicePickerProps<L>) {
    const t = useTranslations("PdfExport");
    const canEditDefault = useRefusal("settings.manage") === null;
    const labelId = `${testId}-choices`;
    return (
        <div className="flex shrink-0 flex-col gap-3 border-border border-b p-3 md:w-60 md:overflow-y-auto md:border-e md:border-b-0 md:p-4">
            <span id={labelId} className="hidden font-medium text-foreground text-ui md:block">
                {label}
            </span>
            <RadioGroup
                aria-labelledby={labelId}
                value={value}
                onValueChange={(next) => onChange(next as L)}
                className={cn("gap-2 md:grid-cols-1", choices.length === 3 ? "grid-cols-3" : "grid-cols-2")}
            >
                {choices.map((choice) => (
                    <RadioCard
                        key={choice.value}
                        value={choice.value}
                        onPointerEnter={() => onIntent(choice.value)}
                        className="flex-col items-stretch gap-2.5 p-2.5 [&>span:first-child]:hidden"
                        data-testid={`${testId}-${choice.value}`}
                    >
                        <span className="hidden md:block">
                            <LayoutThumb layout={choice.value} />
                        </span>
                        <span className="flex flex-col gap-0.5 px-0.5">
                            <span className="flex flex-wrap items-center gap-x-1.5 font-medium text-foreground text-ui">
                                {choice.name}
                                {choice.isDefault ? (
                                    <span className="rounded-full bg-muted px-1.5 font-normal text-micro text-muted-foreground">
                                        {t("default")}
                                    </span>
                                ) : null}
                            </span>
                            <span className="hidden text-meta text-muted-foreground md:block">{choice.hint}</span>
                        </span>
                    </RadioCard>
                ))}
            </RadioGroup>
            {note}
            {canEditDefault ? (
                <p className="hidden text-meta text-muted-foreground md:block">
                    {t.rich("defaultHint", {
                        link: (chunks) => (
                            <Link href={routes.settings.salesInvoices.generate()} className="text-link hover:underline">
                                {chunks}
                            </Link>
                        ),
                    })}
                </p>
            ) : null}
        </div>
    );
}
