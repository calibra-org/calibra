"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { ReactNode } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { User } from "#/icons";
import { cn } from "#/lib/utils";

/** The three square WebP renditions the API returns for a profile photo (64 / 128 / 256 px). */
export type UserAvatarImage = AdminSchemas["schemas"]["AdminAvatar"];

/**
 * Up to two initials for the avatar: the first letters of the name's first two words, or the first
 * letter of the email's local part when the name is empty or is the email itself. A phone number (an
 * account opened by SMS, before it has a name) gives "?", never its first digit. `max: 1` keeps
 * only the first letter (the table avatar, which never crams two Persian letters into 24px).
 */
export function accountInitials(displayName: string, email: string, options: { max?: 1 | 2 } = {}): string {
    const name = displayName.trim();
    const source = name.length > 0 && !name.includes("@") ? name : (email.split("@")[0] ?? "");
    if (/^[+\d\s]*$/.test(source)) return "?";
    const words = source.split(/[\s._-]+/).filter(Boolean);
    const max = name.includes("@") || name.length === 0 ? 1 : (options.max ?? 2);
    const letters = words.slice(0, max).map((word) => Array.from(word)[0]?.toLocaleUpperCase());
    return letters.join("") || "?";
}

/**
 * The `src` + `srcSet` for a photo rendered `px` CSS pixels wide: the smallest rendition that covers
 * 1x, and the one that covers 2x as the high-density candidate, so a 28px top-bar button loads the
 * 64px file and an 80px profile avatar the 256px one.
 */
export function avatarSources(image: UserAvatarImage, px: number): { src: string; srcSet: string } {
    const ladder: Array<[number, string]> = [
        [64, image.small],
        [128, image.medium],
        [256, image.large],
    ];
    const cover = (target: number) => (ladder.find(([size]) => size >= target) ?? ladder[ladder.length - 1]!)[1];
    const oneX = cover(px);
    const twoX = cover(px * 2);
    return { src: oneX, srcSet: oneX === twoX ? `${oneX} 1x` : `${oneX} 1x, ${twoX} 2x` };
}

interface UserAvatarProps {
    /** The photo, or `null` / `undefined` for none (or not loaded yet) — the initials show instead. */
    image: UserAvatarImage | null | undefined;
    displayName: string;
    email: string;
    /** Rendered size in CSS pixels; picks the rendition. Set the matching `size-*` in `className`. */
    px: number;
    /** How many initials the disc shows: 2 (default) or 1 (table rows). */
    letters?: 1 | 2;
    /** Shown in the disc when there is no name to take initials from; a person glyph by default. */
    fallback?: ReactNode;
    className?: string;
}

/**
 * An operator's avatar: their profile photo, or the neutral initials disc while the photo
 * loads, when it fails, and when there is none. Decorative (`aria-hidden`): the surrounding control
 * or text always names the person. Built on panel-kit's Base UI `Avatar`, whose fallback renders
 * until the image's `load` event fires, so there is never an empty circle.
 */
export function UserAvatar({ image, displayName, email, px, letters = 2, fallback, className }: UserAvatarProps) {
    const initials = accountInitials(displayName, email, { max: letters });
    const sources = image ? avatarSources(image, px) : null;
    return (
        <Avatar aria-hidden="true" data-testid="user-avatar" className={cn("shrink-0", className)}>
            {sources !== null && (
                <AvatarImage
                    src={sources.src}
                    srcSet={sources.srcSet}
                    alt=""
                    width={px}
                    height={px}
                    decoding="async"
                    className="object-cover"
                />
            )}
            <AvatarFallback className="bg-muted text-[length:1em] font-bold text-muted-foreground">
                {initials === "?" ? (fallback ?? <User className="size-[1.15em]" />) : initials}
            </AvatarFallback>
        </Avatar>
    );
}
