import { textDirection } from "#/lib/text-direction";
import { cn } from "#/lib/utils";

/**
 * A storefront path (`/blog/<slug>`), legible whatever script the slug is in. The prefix up to the
 * last `/` reads left to right; the last segment is its own run in its own direction, so a Persian
 * slug reads right to left from its first word, keeps a trailing number at its end, and truncates
 * from its end (never its start). Inline, so it sits on the start edge of an RTL cell.
 */
export function UrlPath({
    path,
    wrap = false,
    className,
    prefixClassName = "text-muted-foreground",
    testId,
}: {
    path: string;
    /** Break the slug across lines (a dialog line) instead of truncating it (a row). */
    wrap?: boolean;
    className?: string;
    /** The prefix's tone (muted by default, the slug in full colour). */
    prefixClassName?: string;
    testId?: string;
}) {
    const cut = path.lastIndexOf("/") + 1;
    const prefix = path.slice(0, cut);
    const slug = path.slice(cut);
    return (
        <span
            dir="ltr"
            title={path}
            data-testid={testId}
            className={cn("inline-flex min-w-0 max-w-full align-bottom", wrap && "flex-wrap", className)}
        >
            {prefix === "" ? null : <span className={cn("shrink-0", prefixClassName)}>{prefix}</span>}
            <span dir={textDirection(slug)} className={cn("min-w-0", wrap ? "break-all" : "truncate")}>
                {slug}
            </span>
        </span>
    );
}
