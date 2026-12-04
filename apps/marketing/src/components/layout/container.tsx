import type { ComponentPropsWithoutRef, ElementType } from "react";

import { cn } from "#/lib/cn";

type ContainerProps<T extends ElementType> = { as?: T } & Omit<ComponentPropsWithoutRef<T>, "as">;

/**
 * The page column: 1344px of content (`--mk-container`) inside 48 / 28 / 16px gutters, centred.
 * Every band's content sits in one; full-bleed pieces (the keyline, the hero light) sit outside it.
 */
export function Container<T extends ElementType = "div">({ as, className, ...props }: ContainerProps<T>) {
    const Tag: ElementType = as ?? "div";
    return <Tag className={cn("mk-container", className)} {...props} />;
}
