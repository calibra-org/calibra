/// <reference types="next/image-types/global" />
import type { ReactNode } from "react";

import logo from "#/brand/logo.svg";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

type StateKey = "notFound" | "unavailable" | "misrouted" | "paused";

/**
 * One bilingual platform state card (shop not found / closed / misrouted / paused). `heading` sits
 * above the title (a paused shop's own name), and `body` replaces the Persian body (the shop's own
 * maintenance message). Raayti's logo sits below the card, except on a paused shop, which is still the
 * shop's own page.
 */
export function PlatformState({
    state,
    icon,
    heading,
    body,
}: {
    state: StateKey;
    icon: ReactNode;
    heading?: string;
    body?: string;
}) {
    const faTitle = fa.platform[`${state}Title`];
    const faBody = body ?? fa.platform[`${state}Body`];
    const enTitle = en.platform[`${state}Title`];
    const enBody = en.platform[`${state}Body`];
    return (
        <div className="flex w-full max-w-lg flex-col items-center gap-8">
            <main className="w-full rounded-2xl border border-border bg-surface p-8 text-center shadow-lift sm:p-12">
                <div className="mx-auto mb-6 grid size-20 place-items-center rounded-full bg-accent-soft text-accent-ink">
                    {icon}
                </div>
                {heading ? <p className="mb-2 text-base font-bold text-muted-foreground">{heading}</p> : null}
                <h1 className="text-2xl font-extrabold text-foreground">{faTitle}</h1>
                <p className="mt-3 text-sm leading-7 text-muted-foreground">{faBody}</p>
                <div lang="en" dir="ltr" className="mt-8 border-t border-border pt-6">
                    <h2 className="text-lg font-bold text-foreground">{enTitle}</h2>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">{enBody}</p>
                </div>
            </main>
            {state === "paused" ? null : (
                // oxlint-disable-next-line nextjs/no-img-element -- a small static SVG; next/image has nothing to resize
                <img src={logo.src} width={logo.width} height={logo.height} alt="رایتی" className="h-8 w-auto" />
            )}
        </div>
    );
}
