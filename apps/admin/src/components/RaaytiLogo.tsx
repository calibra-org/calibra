/// <reference types="next/image-types/global" />
import logoOnDark from "#/brand/logo-on-dark.svg";
import logo from "#/brand/logo.svg";
import { cn } from "#/lib/utils";

/**
 * Raayti's full logo (the mark, then the Persian name to its left) for the current theme. Set the height with
 * `className`, never under 24px. The files come from `apps/marketing/scripts/render-brand.mjs`.
 */
export function RaaytiLogo({ className }: { className?: string }) {
    return (
        <span role="img" aria-label="رایتی" className={cn("inline-flex h-8 shrink-0", className)}>
            {[logo, logoOnDark].map((file, index) => (
                // oxlint-disable-next-line nextjs/no-img-element -- a small static SVG; next/image has nothing to resize
                <img
                    key={file.src}
                    src={file.src}
                    width={file.width}
                    height={file.height}
                    alt=""
                    className={cn("h-full w-auto", index === 0 ? "dark:hidden" : "hidden dark:block")}
                />
            ))}
        </span>
    );
}
