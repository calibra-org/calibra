import {
    BadgeCheck,
    Clock,
    CreditCard,
    Gift,
    Headset,
    type LucideIcon,
    MapPin,
    PackageCheck,
    RotateCcw,
    ShieldCheck,
    Store,
    Truck,
    Wallet,
} from "lucide-react";

import { cn } from "#/templates/bazaar/lib/cn";

import type { BadgeItem } from "../lib/home";

/**
 * The glyph of every curated promise icon (`SERVICE_BADGE_ICONS` in `@calibra/composer/bazaar`; a
 * web test keeps the two lists equal). Only these can render: the validator refuses any other name.
 */
export const BADGE_ICONS: Record<string, LucideIcon> = {
    Truck,
    ShieldCheck,
    BadgeCheck,
    RotateCcw,
    Headset,
    CreditCard,
    Wallet,
    Gift,
    Clock,
    MapPin,
    PackageCheck,
    Store,
};

export const BADGE_ICON_NAMES: ReadonlySet<string> = new Set(Object.keys(BADGE_ICONS));

/**
 * The merchant's promises ("fast delivery", "genuine goods"): three or four icon + text rows on a
 * theme tone, two per row on phones and all in one row on desktop. Plain text only (the validator
 * refuses markup).
 */
export function ServiceBadges({
    label,
    items,
    surface,
}: {
    label: string;
    items: readonly BadgeItem[];
    /** Tone classes (`toneClasses()`). */
    surface: string;
}) {
    if (items.length === 0) return null;
    return (
        <section aria-label={label} className={cn("rounded-banner p-4 lg:p-5", surface)}>
            <ul className={cn("grid grid-cols-2 gap-4", items.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
                {items.map((item, index) => {
                    const Icon = BADGE_ICONS[item.icon] ?? BadgeCheck;
                    return (
                        <li key={`${item.icon}-${index}`} className="flex items-center gap-3">
                            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-accent-ink shadow-xs">
                                <Icon aria-hidden="true" strokeWidth={1.7} className="size-5.5" />
                            </span>
                            <span className="flex min-w-0 flex-col">
                                <span className="text-body-sm font-bold lg:text-body">{item.title}</span>
                                {item.body ? (
                                    <span className="text-caption text-muted-foreground lg:text-body-sm">{item.body}</span>
                                ) : null}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
