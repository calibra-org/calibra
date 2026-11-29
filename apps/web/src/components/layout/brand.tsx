import { cn } from "@calibra/shared";

import { brandMonogram } from "#/lib/tenant/branding";

/**
 * The shop's logo, or a monogram tile in the shop accent when it has none. A plain `<img>` on
 * purpose: logos are often SVG, and an arbitrary logo host can't be listed in `remotePatterns`.
 */
export function BrandMark({ name, logoUrl, className }: { name: string; logoUrl: string | null; className?: string }) {
    if (logoUrl) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- shop logos are often SVG on an arbitrary host; next/image would need every host in remotePatterns
            <img src={logoUrl} alt={name} className={cn("h-9 w-auto max-w-40 object-contain", className)} />
        );
    }
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-lg font-black text-accent-foreground shadow-xs",
                className,
            )}
        >
            {brandMonogram(name)}
        </span>
    );
}
