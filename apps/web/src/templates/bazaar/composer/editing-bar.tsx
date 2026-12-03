import { PencilRuler } from "lucide-react";

import { composerArea } from "#/lib/i18n/catalogs";
import { routes } from "#/lib/routes";

import { Container } from "../ui/layout";

import { ExitEditingButton } from "./exit-editing";

type Copy = Record<"label" | "editing" | "unpublished" | "resume" | "exit" | "exiting" | "exit_failed", string>;

/** The bar's copy, read straight from its own file so shoppers' message catalogs never carry it. */
function copyFor(locale: string): Copy {
    return composerArea(locale === "en" ? "en" : "fa", "session-bar") as Copy;
}

/**
 * "You are editing" (spec: decision 11 / Builder E): a slim strip at the top of the shop when this
 * browser holds a live editor session but the editor is closed (the merchant browsed back to the
 * shop, or opened it in another tab). It offers "Resume editing" (`/__editor`) and "Exit edit mode"
 * (ends the session). Rendered only for a session the API accepted, never inside the editor's canvas
 * frame and never for shoppers (no editor cookie → no API call, nothing rendered); a response with
 * an editor cookie is `private, no-store` (proxy), so the bar never lands in a shared cache.
 */
export function EditingBar({ locale, shopName }: { locale: string; shopName: string }) {
    const copy = copyFor(locale);
    return (
        <section
            aria-label={copy.label}
            data-testid="composer-editing-bar"
            className="relative z-header border-b border-accent/30 bg-accent-soft px-safe text-accent-ink"
        >
            <Container className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <PencilRuler aria-hidden="true" className="size-4 shrink-0" />
                <p className="min-w-0 flex-1 text-body-sm max-sm:basis-[calc(100%-2rem)]">
                    <span className="font-bold">{copy.editing}</span>
                    <span className="sr-only"> · {shopName}</span>
                    <span className="max-sm:hidden"> · {copy.unpublished}</span>
                </p>
                <div className="flex items-center gap-2">
                    {/* oxlint-disable-next-line nextjs/no-html-link-for-pages -- /__editor is its own root layout outside the shop's locale routing: crossing root layouts is a full document load anyway */}
                    <a
                        href={routes.editor.generate()}
                        className="pressable inline-flex h-8 items-center rounded-control bg-accent px-3 text-body-sm font-bold text-accent-foreground"
                    >
                        {copy.resume}
                    </a>
                    <ExitEditingButton label={copy.exit} busyLabel={copy.exiting} failedLabel={copy.exit_failed} />
                </div>
            </Container>
        </section>
    );
}
