"use client";

import { cn } from "@raayti/shared";
import { Briefcase, EllipsisVertical, House, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Badge } from "#/components/ui/misc";
import { formatAddressLine, localMobile, type SavedAddressLike } from "#/lib/address";
import { localDigits } from "#/lib/format";

/** The localized chip text for an address: "خانه" / "محل کار" / its own name. */
export function useAddressLabel() {
    const t = useTranslations("addresses");
    return (address: SavedAddressLike) => {
        if (address.label_kind === "other" || (!address.label_kind && address.label)) return address.label || t("labels.other");
        return t(`labels.${address.label_kind === "work" ? "work" : "home"}`);
    };
}

export interface CardAction {
    label: string;
    onSelect: () => void;
    tone?: "danger";
}

/**
 * One saved address, Digikala-style: the label chip, the full postal line, then postal code, phone
 * and recipient. `actions` become a ⋮ menu (edit / set default / delete); `aside` renders at the
 * start (a radio in pickers). Plain markup — the parent decides whether the card is a button.
 */
export function AddressCard({
    address,
    provinceName,
    actions,
    aside,
    compact,
    className,
}: {
    address: SavedAddressLike;
    provinceName: string | null | undefined;
    actions?: CardAction[];
    aside?: ReactNode;
    compact?: boolean;
    className?: string;
}) {
    const t = useTranslations("addresses");
    const locale = useLocale();
    const label = useAddressLabel()(address);
    const Icon = address.label_kind === "work" ? Briefcase : address.label_kind === "other" ? MapPin : House;
    const line = formatAddressLine(address, provinceName, { plaque: t("plaque"), unit: t("unit") }, locale);
    const recipient = [address.first_name, address.last_name].filter(Boolean).join(" ");

    return (
        <div className={cn("flex gap-3", className)}>
            {aside}
            <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                    <p className="flex min-w-0 items-center gap-2 font-bold text-foreground">
                        <Icon aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{label}</span>
                        {address.is_default ? <Badge tone="accent">{t("default")}</Badge> : null}
                    </p>
                    {actions && actions.length > 0 ? <CardMenu actions={actions} label={t("actions", { label })} /> : null}
                </div>
                <p className="text-sm leading-7 text-foreground select-text">{line}</p>
                {!compact ? (
                    <ul className="space-y-1.5 text-sm text-muted-foreground select-text">
                        {address.postcode ? (
                            <li className="flex items-center gap-2">
                                <Mail aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("postcode")}:</span>
                                <bdi dir="ltr">{localDigits(address.postcode, locale)}</bdi>
                            </li>
                        ) : null}
                        {address.phone ? (
                            <li className="flex items-center gap-2">
                                <Phone aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("phone")}:</span>
                                <bdi dir="ltr">{localDigits(localMobile(address.phone), locale)}</bdi>
                            </li>
                        ) : null}
                        {recipient ? (
                            <li className="flex items-center gap-2">
                                <UserRound aria-hidden="true" className="size-4 shrink-0" />
                                <span className="sr-only">{t("recipient")}:</span>
                                {recipient}
                            </li>
                        ) : null}
                    </ul>
                ) : (
                    <p className="text-xs text-muted-foreground select-text">
                        {recipient}
                        {address.phone ? (
                            <>
                                {" · "}
                                <bdi dir="ltr">{localDigits(localMobile(address.phone), locale)}</bdi>
                            </>
                        ) : null}
                    </p>
                )}
            </div>
        </div>
    );
}

/** The ⋮ menu: a disclosure button + a small list; Escape or an outside click closes it. */
function CardMenu({ actions, label }: { actions: CardAction[]; label: string }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent | KeyboardEvent) => {
            if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", close);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", close);
        };
    }, [open]);
    return (
        <div ref={ref} className="relative shrink-0">
            <button
                type="button"
                aria-label={label}
                aria-expanded={open}
                aria-haspopup="menu"
                onClick={() => setOpen((v) => !v)}
                className="-m-1.5 grid size-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
                <EllipsisVertical aria-hidden="true" className="size-5" />
            </button>
            {open ? (
                <ul
                    role="menu"
                    className="absolute end-0 top-full z-20 mt-1 min-w-44 rounded-lg border border-border bg-raised p-1 shadow-pop"
                >
                    {actions.map((action) => (
                        <li key={action.label} role="none">
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    setOpen(false);
                                    action.onSelect();
                                }}
                                className={cn(
                                    "w-full rounded-md px-3 py-2 text-start text-sm transition hover:bg-muted",
                                    action.tone === "danger" ? "text-danger-ink hover:bg-danger-soft" : "text-foreground",
                                )}
                            >
                                {action.label}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}
