import type { ReactNode } from "react";

import { anchors } from "#/lib/anchors";

import { Container } from "./container";

interface SubPageProps {
    /** A quiet line over the title (`--faint` label), e.g. «خطای ۴۰۴». */
    eyebrow?: ReactNode;
    title: ReactNode;
    /** The lede under the title. */
    lead?: ReactNode;
    /** Above the eyebrow: the legal pages' draft banner. */
    banner?: ReactNode;
    children?: ReactNode;
}

/**
 * The shell of every page that is not the landing (`/start`, the legal pages, the 404 and the error
 * page): the page's `main#main` under the fixed header (the hero's 96 / 72 / 40px of air), one
 * reading column of 40rem at the inline start, an optional banner and eyebrow, the H1 at display-2,
 * the lede, then the page's own content. The header and footer come from the layout, so these pages
 * keep the site's navigation and the «شروع رایگان» dialog.
 */
export function SubPage({ eyebrow, title, lead, banner, children }: SubPageProps) {
    return (
        <main
            id={anchors.main}
            className="min-h-[70dvh] pt-[calc(var(--mk-header-h)+96px)] pb-32 max-lg:pt-[calc(var(--mk-header-h)+72px)] max-lg:pb-24 max-md:pt-[calc(var(--mk-header-h)+40px)] max-md:pb-16"
        >
            <Container>
                <div className="max-w-[40rem]">
                    {banner}
                    {eyebrow ? <p className="text-mk-label text-faint">{eyebrow}</p> : null}
                    <h1 className={`${eyebrow ? "mt-3 " : ""}font-display text-mk-display-2 text-foreground-heading`}>{title}</h1>
                    {lead ? <p className="mt-5 text-mk-lede text-muted-foreground">{lead}</p> : null}
                    {children}
                </div>
            </Container>
        </main>
    );
}
