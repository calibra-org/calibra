"use client";

import { ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";

import { ShopLink } from "#/templates/bazaar/ui/link";

import { cn } from "../lib/cn";
import type { FooterColumn } from "../lib/footer";
import { Accordion } from "../ui/accordion";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

/** "Back to top" — smooth unless the shopper prefers reduced motion. */
export function BackToTop() {
    const t = useTranslations("bazaar.shell.footer");
    return (
        <button
            type="button"
            onClick={() =>
                window.scrollTo({
                    top: 0,
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                })
            }
            className={buttonClasses({ variant: "outline", size: "sm" })}
        >
            {t("backToTop")}
            <ChevronUp aria-hidden="true" className="size-4" />
        </button>
    );
}

/** One footer link: internal ones through `ShopLink` (intent prefetch), external ones in a new tab. */
export function FooterLinkItem({ link, className }: { link: FooterColumn["links"][number]; className?: string }) {
    const classes = cn("rounded-control text-body text-muted-foreground hover:text-accent-ink", FOCUS_RING, className);
    if (link.external) {
        return (
            <a href={link.href} target="_blank" rel="noopener" className={classes}>
                {link.label}
            </a>
        );
    }
    return (
        <ShopLink href={link.href} className={classes}>
            {link.label}
        </ShopLink>
    );
}

/** The footer's link columns as accordion rows (phones): each row a 48px tap target. */
export function FooterAccordion({ columns }: { columns: FooterColumn[] }) {
    return (
        <Accordion
            headingLevel={2}
            className="border-y border-divider"
            triggerClassName="min-h-12"
            items={columns.map((column) => ({
                value: column.key,
                title: column.title,
                content: (
                    <ul className="flex flex-col ps-1 pb-2">
                        {column.links.map((link) => (
                            <li key={link.key}>
                                <FooterLinkItem link={link} className="flex min-h-11 items-center" />
                            </li>
                        ))}
                    </ul>
                ),
            }))}
        />
    );
}
