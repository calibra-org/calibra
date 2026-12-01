"use client";

import { ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";

import { ShopLink } from "#/templates/bazaar/ui/link";

import { Accordion } from "../ui/accordion";
import { buttonClasses } from "../ui/styles";

import type { FooterLinkGroup } from "./footer";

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

/** The footer's link groups as accordion rows (phones). */
export function FooterAccordion({ groups }: { groups: FooterLinkGroup[] }) {
    return (
        <Accordion
            headingLevel={2}
            className="border-y border-divider"
            items={groups.map((group) => ({
                value: group.title,
                title: group.title,
                content: (
                    <ul className="flex flex-col gap-3 ps-1">
                        {group.links.map((link) => (
                            <li key={link.href}>
                                <ShopLink href={link.href} className="text-body text-muted-foreground hover:text-accent-ink">
                                    {link.label}
                                </ShopLink>
                            </li>
                        ))}
                    </ul>
                ),
            }))}
        />
    );
}
