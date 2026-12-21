"use client";

import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { Box } from "#/icons";
import { cn } from "#/lib/utils";

/**
 * Faces in a support thread: a member or an agent as their photo, else initials on a tint picked
 * from their name (so the same person keeps one colour everywhere), and Raayti itself as its violet
 * box mark. Decorative: the name always sits beside them.
 */

/** Tints for initials, one per name; static strings so Tailwind keeps them. */
const TINTS = [
    "bg-accent-subtle text-accent-subtle-foreground",
    "bg-info-subtle text-info",
    "bg-success-subtle text-success",
    "bg-warning-subtle text-warning",
    "bg-danger-subtle text-danger",
    "bg-secondary text-muted-foreground",
] as const;

/** A stable tint index for a name. */
export function tintIndex(seed: string): number {
    let hash = 0;
    for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
    return hash % TINTS.length;
}

/** Up to two initials from a name, or the first letter of an email's local part. */
export function personInitials(name: string | null | undefined): string {
    const source = (name ?? "").trim();
    if (source === "") return "?";
    if (source.includes("@")) return Array.from(source)[0]!.toLocaleUpperCase("en");
    const words = source.split(/\s+/).filter(Boolean);
    return words
        .slice(0, 2)
        .map((word) => Array.from(word)[0]!)
        .join("")
        .toLocaleUpperCase("en");
}

const SIZE = {
    sm: "size-6 text-[10px]",
    md: "size-8 text-[11px]",
} as const;

export function PersonAvatar({
    name,
    src,
    size = "md",
    className,
}: {
    name: string | null | undefined;
    src?: string | null;
    size?: keyof typeof SIZE;
    className?: string;
}) {
    return (
        <Avatar aria-hidden="true" className={cn("shrink-0", SIZE[size], className)}>
            {src ? <AvatarImage src={src} alt="" decoding="async" className="object-cover" /> : null}
            <AvatarFallback className={cn("font-semibold", TINTS[tintIndex(name ?? "?")])}>{personInitials(name)}</AvatarFallback>
        </Avatar>
    );
}

/** Raayti's mark: the violet box from the brand icon. */
export function RaaytiMark({ size = "md", className }: { size?: keyof typeof SIZE; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid shrink-0 place-items-center rounded-full bg-primary text-primary-foreground",
                SIZE[size],
                className,
            )}
        >
            <Box className={size === "sm" ? "size-3.5" : "size-4"} />
        </span>
    );
}

/**
 * An agent's face: their photo, else their initials, with Raayti's mark as a small badge on the
 * corner so a reply from the team is never mistaken for a teammate's. No agent at all: the mark alone.
 */
export function AgentAvatar({
    name,
    src,
    size = "md",
}: {
    name: string | null | undefined;
    src?: string | null;
    size?: keyof typeof SIZE;
}) {
    if (!name && !src) return <RaaytiMark size={size} />;
    return (
        <span className="relative inline-flex shrink-0">
            <PersonAvatar name={name} src={src} size={size} />
            <span
                aria-hidden="true"
                className="absolute -end-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-card"
            >
                <Box className="size-2" />
            </span>
        </span>
    );
}
