"use client";

import { Briefcase, EllipsisVertical, House, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { formatAddressLine, localMobile, type SavedAddressLike } from "#/lib/address";
import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Badge } from "../ui/badge";
import { Menu, type MenuEntry } from "../ui/menu";
import { iconButtonClasses } from "../ui/styles";

/** The localized chip text of an address: "Home" / "Work" / its own name. */
export function useAddressLabel(): (address: SavedAddressLike) => string {
    const t = useTranslations("addresses");
    return (address) => {
        if (address.label_kind === "other" || (!address.label_kind && address.label)) return address.label || t("labels.other");
        return t(`labels.${address.label_kind === "work" ? "work" : "home"}`);
    };
}

/**
 * One saved address: label icon + name (+ "default"), the full postal line, then the recipient and
 * their mobile (and the postal code with `showPostcode`, as the address book does). Plain markup:
 * the parent decides whether it is a radio row, a summary or a list item. `end` renders at the top
 * end (a "change" link); `menu` renders a ⋮ action menu there instead.
 */
export function AddressCard({
    address,
    provinceName,
    end,
    menu,
    showPostcode = false,
    className,
}: {
    address: SavedAddressLike;
    provinceName: string | null | undefined;
    end?: ReactNode;
    menu?: MenuEntry[];
    showPostcode?: boolean;
    className?: string;
}) {
    const t = useTranslations("addresses");
    const locale = useLocale();
    const label = useAddressLabel()(address);
    const Icon = address.label_kind === "work" ? Briefcase : address.label_kind === "other" ? MapPin : House;
    const line = formatAddressLine(address, provinceName, { plaque: t("plaque"), unit: t("unit") }, locale);
    const recipient = [address.first_name, address.last_name].filter(Boolean).join(" ");
    const trailing =
        menu && menu.length > 0 ? (
            <Menu
                entries={menu}
                trigger={
                    <button
                        type="button"
                        aria-label={t("actions", { label })}
                        className={iconButtonClasses({ size: "md", className: "-m-2" })}
                    >
                        <EllipsisVertical aria-hidden="true" className="size-5" />
                    </button>
                }
            />
        ) : (
            end
        );
    return (
        <div className={cn("min-w-0 space-y-2", className)}>
            <div className="flex items-center gap-2">
                <Icon aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate text-body font-bold text-foreground">{label}</span>
                {address.is_default ? <Badge tone="accent">{t("default")}</Badge> : null}
                {trailing ? <span className="ms-auto shrink-0">{trailing}</span> : null}
            </div>
            <p className="text-body leading-7 text-foreground select-text">{line}</p>
            {recipient || address.phone || (showPostcode && address.postcode) ? (
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground select-text">
                    {recipient ? (
                        <span className="inline-flex items-center gap-1.5">
                            <UserRound aria-hidden="true" className="size-4" />
                            <span className="sr-only">{t("recipient")}:</span>
                            {recipient}
                        </span>
                    ) : null}
                    {address.phone ? (
                        <span className="inline-flex items-center gap-1.5">
                            <Phone aria-hidden="true" className="size-4" />
                            <span className="sr-only">{t("phone")}:</span>
                            <bdi dir="ltr">{localDigits(localMobile(address.phone), locale)}</bdi>
                        </span>
                    ) : null}
                    {showPostcode && address.postcode ? (
                        <span className="inline-flex items-center gap-1.5">
                            <Mail aria-hidden="true" className="size-4" />
                            <span className="sr-only">{t("postcode")}:</span>
                            <bdi dir="ltr">{localDigits(address.postcode, locale)}</bdi>
                        </span>
                    ) : null}
                </p>
            ) : null}
        </div>
    );
}
