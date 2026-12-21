"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { INVOICE_LIMITS } from "@raayti/invoicing";
import { useTranslations } from "next-intl";

import { Input } from "#/components/ui/input";
import { MENU_ITEM_CLASS, MENU_MOTION_CLASS } from "#/components/ui/menu-item";
import { cn } from "#/lib/utils";

/** What Iranian shops sell by; any other word can be typed. */
export const UNIT_SUGGESTIONS = ["عدد", "بسته", "جفت", "دست", "متر", "متر مربع", "کیلوگرم", "گرم", "لیتر", "ساعت", "روز", "جلسه"];

/** The row's unit: free text with suggestions. */
export function UnitField({ id, value, onChange }: { id: string; value: string; onChange: (next: string) => void }) {
    const t = useTranslations("SalesInvoices.lines");
    return (
        <Autocomplete.Root items={UNIT_SUGGESTIONS} value={value} onValueChange={onChange} openOnInputClick filter={null}>
            <Autocomplete.Input
                id={id}
                maxLength={INVOICE_LIMITS.unit.max}
                aria-label={t("unit")}
                render={<Input />}
                onFocus={(event) => event.currentTarget.select()}
            />
            <Autocomplete.Portal>
                <Autocomplete.Positioner sideOffset={4} align="start" className="z-(--z-popover)">
                    <Autocomplete.Popup
                        className={cn(
                            "max-h-64 min-w-(--anchor-width) overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground text-ui shadow-popover outline-none",
                            MENU_MOTION_CLASS,
                        )}
                    >
                        <Autocomplete.List>
                            {(unit: string) => (
                                <Autocomplete.Item key={unit} value={unit} className={MENU_ITEM_CLASS}>
                                    {unit}
                                </Autocomplete.Item>
                            )}
                        </Autocomplete.List>
                    </Autocomplete.Popup>
                </Autocomplete.Positioner>
            </Autocomplete.Portal>
        </Autocomplete.Root>
    );
}
