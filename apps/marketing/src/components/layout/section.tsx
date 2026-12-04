import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "#/lib/cn";

import { Container } from "./container";

interface SectionProps extends Omit<ComponentPropsWithoutRef<"section">, "children"> {
    children: ReactNode;
    /**
     * The block padding (PLAN §3.3a). `default` is the chapter rhythm, `--mk-section-y`
     * (128 / 96 / 64); `none` for bands that set their own (the hero, the final CTA's margin).
     */
    spacing?: "default" | "none";
    /** Class for the inner column (`Container`). */
    containerClassName?: string;
}

/**
 * One band of the page: a `<section>` (label it with `aria-labelledby` pointing at its heading) with
 * the chapter rhythm and the page column inside. Sections are separated by space and the keyline,
 * never by a tinted background (craft §4.1).
 */
export function Section({ children, spacing = "default", className, containerClassName, ...props }: SectionProps) {
    return (
        <section className={cn(spacing === "default" && "py-(--mk-section-y)", className)} {...props}>
            <Container className={containerClassName}>{children}</Container>
        </section>
    );
}
