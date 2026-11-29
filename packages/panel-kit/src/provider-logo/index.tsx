"use client";

import { cn } from "@calibra/shared";
import { useState } from "react";

import { monogramLetter, resolveProviderLogo } from "./registry";

export {
    monogramLetter,
    type ProviderKind,
    type ProviderLogoEntry,
    type ProviderLogoIcon,
    type ProviderLogoImage,
    providerLogos,
    type ProviderName,
    providerName,
    type ResolvedProviderLogo,
    resolveProviderLogo,
} from "./registry";

export type ProviderLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

/** Tile edge per size: `xs` sits inside a 32px segmented control, `sm` beside body text, `lg`/`xl` in headers. */
const SIZE_CLASS: Record<ProviderLogoSize, string> = {
    xs: "size-4 rounded-[4px] text-[9px]",
    sm: "size-5 rounded-[5px] text-[10px]",
    md: "size-6 rounded-md text-[11px]",
    lg: "size-8 rounded-lg text-sm",
    xl: "size-10 rounded-[10px] text-base",
};

const ICON_SIZE_CLASS: Record<ProviderLogoSize, string> = {
    xs: "size-3",
    sm: "size-3.5",
    md: "size-4",
    lg: "size-5",
    xl: "size-6",
};

export interface ProviderLogoProps {
    /** The provider's machine code (`zarinpal`, `kavenegar`, `cod`, …). Unknown or empty codes render a monogram. */
    code: string | null | undefined;
    size?: ProviderLogoSize;
    /**
     * The label the screen shows for this provider. Only used as the monogram source for codes the
     * registry does not know, so the tile's letter matches the visible name.
     */
    name?: string;
    /**
     * Accessible name. Omit it (the default) when the provider's name is already visible beside the
     * tile — the logo is then decorative and hidden from assistive tech. Pass it for a logo shown alone.
     */
    alt?: string;
    className?: string;
}

/**
 * A third-party provider's official logo in a rounded square tile — payment gateways, SMS
 * providers, and any other integration a screen names. Every place an operator panel names a
 * provider shows this next to the name, so operators recognise it at a glance.
 *
 * The tile is a light chip in both themes (`bg-card` in light, `bg-foreground` in dark) with a
 * hairline ring, so dark marks (Kavenegar's grey, Zibal's navy) stay legible on dark surfaces.
 * Calibra's own options (COD, bank transfer, the platform account, the mock gateway) render an
 * icon from the registry instead of a logo, and unknown codes — or a logo that fails to load —
 * fall back to a monogram on a muted tile. Logos are local assets bundled from this package; there
 * is no remote fetch.
 *
 * ```tsx
 * <span className="inline-flex items-center gap-2">
 *   <ProviderLogo code={gateway.code} />
 *   {gateway.title[locale]}
 * </span>
 * ```
 */
export function ProviderLogo({ code, size = "sm", name, alt, className }: ProviderLogoProps) {
    const resolved = resolveProviderLogo(code, name);
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const a11y = alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true };
    const base = cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden ring-1",
        SIZE_CLASS[size],
        className,
    );

    if (resolved.type === "image" && failedSrc !== resolved.src) {
        return (
            <span
                data-slot="provider-logo"
                data-provider={code}
                className={cn(base, "bg-card ring-border dark:bg-foreground dark:ring-transparent")}
                {...a11y}
            >
                {/* oxlint-disable-next-line nextjs/no-img-element -- bundled static logo inside a fixed-size tile; next/image adds a loader for no gain */}
                <img
                    src={resolved.src}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="size-[78%] object-contain"
                    onError={() => setFailedSrc(resolved.src)}
                />
            </span>
        );
    }

    if (resolved.type === "icon") {
        const Icon = resolved.icon;
        return (
            <span
                data-slot="provider-logo"
                data-provider={code}
                className={cn(base, "bg-muted text-muted-foreground ring-border")}
                {...a11y}
            >
                <Icon className={ICON_SIZE_CLASS[size]} aria-hidden />
            </span>
        );
    }

    /** Reached for a monogram, or for a logo whose file failed to load — then the brand name supplies the letter. */
    const letter = resolved.type === "monogram" ? resolved.letter : monogramLetter(resolved.name.en);
    return (
        <span
            data-slot="provider-logo"
            data-provider={code}
            data-fallback=""
            className={cn(base, "bg-muted font-semibold text-muted-foreground leading-none ring-border")}
            {...a11y}
        >
            {letter}
        </span>
    );
}
ProviderLogo.displayName = "ProviderLogo";
