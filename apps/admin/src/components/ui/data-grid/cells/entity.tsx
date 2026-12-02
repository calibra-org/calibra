"use client";

import { useTranslations } from "next-intl";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { UserAvatar, type UserAvatarImage } from "#/components/UserAvatar";
import { ImageIcon, User } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import { SECONDARY_LINE_CLASS } from "./shared";

/** Thumbnail sizes: 28px in one-line tables, 32px in two-line tables, 40px in detail-page item tables. */
export type CellThumbSize = 7 | 8 | 10;

const THUMB_SIZE: Record<CellThumbSize, string> = { 7: "size-7", 8: "size-8", 10: "size-10" };

export interface DataGridCellImageProps {
    src: string | null | undefined;
    alt?: string;
    /** 7 = 28px (one-line tables, default), 8 = 32px (two-line tables), 10 = 40px (detail item tables). */
    size?: CellThumbSize;
    /** `contain` (default) for product cut-outs and logos; `cover` for photos (media library). */
    fit?: "contain" | "cover";
    /** The fallback glyph (default `ImageIcon`); a media file passes its kind's glyph. */
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    className?: string;
}

/**
 * The table thumbnail: a `rounded-md` tile on `bg-inset` with a `ring-border-subtle` hairline, so
 * white-background cut-outs and wide logos sit on a surface. With no image, the same tile holds a
 * 14px glyph in `text-faint`.
 */
export function DataGridCellImage({
    src,
    alt = "",
    size = 7,
    fit = "contain",
    icon: Icon = ImageIcon,
    className,
}: DataGridCellImageProps) {
    const tile = cn("shrink-0 overflow-hidden rounded-md bg-inset ring-1 ring-border-subtle", THUMB_SIZE[size], className);
    if (src === null || src === undefined || src === "") {
        return (
            <span className={cn("inline-grid place-items-center text-faint", tile)} aria-hidden="true">
                <Icon className="size-3.5" />
            </span>
        );
    }
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- lazy-loaded thumbnail of an arbitrary media URL
        <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            className={cn(tile, fit === "cover" ? "object-cover" : "object-contain")}
        />
    );
}
DataGridCellImage.displayName = "DataGridCellImage";

export interface DataGridCellAvatarProps {
    /** The person's display name; empty for an unnamed person (the person glyph shows). */
    name: string | null | undefined;
    image?: UserAvatarImage | null;
    /** 6 = 24px (one-line tables, default), 7 = 28px (two-line tables). */
    size?: 6 | 7;
}

/** The table avatar: a neutral `bg-muted` circle with one initial (or the photo), never violet. */
export function DataGridCellAvatar({ name, image, size = 6 }: DataGridCellAvatarProps) {
    return (
        <UserAvatar
            image={image}
            displayName={name ?? ""}
            email=""
            px={size === 6 ? 24 : 28}
            letters={1}
            fallback={<User className="size-3.5" aria-hidden="true" />}
            className={cn("text-meta [&_[data-slot=avatar-fallback]]:font-medium", size === 6 ? "size-6" : "size-7")}
        />
    );
}
DataGridCellAvatar.displayName = "DataGridCellAvatar";

export interface DataGridCellEntityProps {
    /** A `DataGridCellImage` thumbnail, a `DataGridCellAvatar`, a `ProviderLogo`, a type circle, or nothing. */
    media?: ReactNode;
    /** The name. `null` / empty renders the muted «بی‌نام» (a nameless person is not "empty"). */
    name: string | null | undefined;
    /** The muted second line (SKU, phone, slug). Strings get a `title`. */
    secondary?: ReactNode;
    /** At most one neutral inline label after the name («مهمان», «پیش‌فرض»). */
    label?: string;
    /** When set, the name is the row's link (hover underline, no colour change). */
    href?: string;
    /**
     * `true` (default): the name is the row's anchor at 500. `false`: a supporting entity at 400
     * (restraint rule 5: one anchor per row).
     */
    anchor?: boolean;
    /** Wrap the name in `<bdi dir="ltr">` (a Latin name such as a file name). */
    ltr?: boolean;
}

/**
 * Kind 3, the entity: a media slot, then the name over a muted secondary line, `gap-2.5`. Put a fact
 * in the secondary line when it would otherwise need its own low-value column.
 */
export function DataGridCellEntity({ media, name, secondary, label, href, anchor = true, ltr = false }: DataGridCellEntityProps) {
    const t = useTranslations("DataGrid.cells");
    const unnamed = name === null || name === undefined || name.trim() === "";
    const text = unnamed ? t("unnamed") : name;
    const nameClass = cn(
        "min-w-0 truncate text-ui",
        unnamed ? "text-muted-foreground" : "text-foreground",
        anchor && !unnamed && "font-medium",
    );
    const nameText = ltr && !unnamed ? <bdi dir="ltr">{text}</bdi> : text;
    const nameNode = href ? (
        <Link prefetch={false} href={href as never} title={text} className={cn(nameClass, "underline-offset-4 hover:underline")}>
            {nameText}
        </Link>
    ) : (
        <span title={text} className={nameClass}>
            {nameText}
        </span>
    );
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            {media}
            <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    {nameNode}
                    {label ? (
                        <span className="inline-flex h-5 shrink-0 items-center rounded-sm bg-secondary px-1.5 font-medium text-meta text-muted-foreground">
                            {label}
                        </span>
                    ) : null}
                </span>
                {secondary === undefined || secondary === null || secondary === "" ? null : (
                    <span className={SECONDARY_LINE_CLASS} title={typeof secondary === "string" ? secondary : undefined}>
                        {secondary}
                    </span>
                )}
            </span>
        </span>
    );
}
DataGridCellEntity.displayName = "DataGridCellEntity";
