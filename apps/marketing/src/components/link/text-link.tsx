import type { ComponentPropsWithoutRef } from "react";

import { ArrowEnd } from "#/icons";
import { cn } from "#/lib/cn";

import { TEXT_LINK_CLASSES } from "./text-link-classes";

interface TextLinkProps extends ComponentPropsWithoutRef<"a"> {
    /** A trailing `ArrowEnd` (it points to the inline-end, left in RTL). It never moves on hover (Linear). */
    arrow?: boolean;
}

/**
 * An inline text link in `--link` (violet-11). Hover deepens it to violet-12 and draws a 1.5px
 * underline 4px below the baseline (§3.3c); the arrow, if any, stays put. Violet here means "you can
 * act", the only meaning violet has on the page.
 */
export function TextLink({ arrow = false, className, children, ...props }: TextLinkProps) {
    return (
        <a className={cn("group inline-flex items-center gap-1.5", TEXT_LINK_CLASSES, className)} {...props}>
            {children}
            {arrow ? <ArrowEnd aria-hidden className="size-4 shrink-0" /> : null}
        </a>
    );
}
