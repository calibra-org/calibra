import { cn } from "../lib/cn";

/**
 * The reading progress hairline under the sticky header: 3px of accent that fills with the page's
 * scroll position through a CSS scroll timeline (`reading-progress` in styles.css). No script; a
 * browser without scroll timelines never shows it. Decorative, so hidden from assistive tech.
 * `phoneOnly` hides it from `lg`, where the side outline carries its own progress bar.
 */
export function ReadingProgress({ phoneOnly = false }: { phoneOnly?: boolean }) {
    return (
        <div
            aria-hidden="true"
            className={cn(
                "pointer-events-none fixed inset-x-0 top-(--sticky-top) z-sticky-bar h-[3px] bg-accent reading-progress ltr:origin-left rtl:origin-right",
                phoneOnly && "lg:hidden",
            )}
        />
    );
}
