import { ChevronDown, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { chipClasses } from "./styles";

type Trailing = "chevron" | "close" | ReactNode;

function TrailingPart({ trailing }: { trailing?: Trailing }) {
    if (trailing === undefined || trailing === null) return null;
    if (trailing === "chevron") return <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />;
    if (trailing === "close") return <X aria-hidden="true" className="size-3.5" />;
    return <>{trailing}</>;
}

type ChipOwnProps = {
    active?: boolean;
    iconStart?: ReactNode;
    /** `"chevron"` (opens a picker), `"close"` (removes a filter), or any node (a count). */
    trailing?: Trailing;
};

/** A 32px pill for filters, sorts, recent searches and suggestions. Server-safe. */
export function Chip({
    active,
    iconStart,
    trailing,
    className,
    children,
    type = "button",
    ...rest
}: ChipOwnProps & ComponentProps<"button">) {
    return (
        <button type={type} aria-pressed={active} className={chipClasses({ active, className })} {...rest}>
            {iconStart}
            {children}
            <TrailingPart trailing={trailing} />
        </button>
    );
}

/** A {@link Chip} that navigates (locale-aware). */
export function ChipLink({
    active,
    iconStart,
    trailing,
    className,
    children,
    ...rest
}: ChipOwnProps & ComponentProps<typeof Link>) {
    return (
        <Link aria-current={active ? "true" : undefined} className={cn(chipClasses({ active }), className)} {...rest}>
            {iconStart}
            {children}
            <TrailingPart trailing={trailing} />
        </Link>
    );
}
