"use client";

import { useEffect } from "react";

import { plainButtonClasses } from "#/components/cta/button-classes";
import { TEXT_LINK_CLASSES } from "#/components/link/text-link-classes";
import { ERROR_COPY, ERROR_HOME_HREF } from "#/lib/error-copy";
import { reloadOnceIfStaleAction } from "#/lib/stale-action";

/**
 * The page-level error boundary (PLAN P5.11): a render failure under the layout keeps the header and
 * footer and shows «مشکلی پیش آمد.» with «دوباره امتحان کنید» (`retry`: fetch and render the segment
 * again) and a way home. It names no error detail: production messages are generic anyway, and the
 * digest belongs in the server log, not on the page.
 *
 * A sign-up step posted from a page of an older image (Next's "Server Action not found") reloads once
 * instead (`reloadOnceIfStaleAction`): «دوباره امتحان کنید» would post the same unknown action id.
 *
 * The markup repeats `SubPage`'s shell with plain class strings instead of importing it: this chunk
 * loads on every page, and `SubPage`'s `Container` would bring `cn` (`tailwind-merge`) with it.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
    useEffect(() => {
        reloadOnceIfStaleAction(error);
    }, [error]);
    return (
        <main
            id="main"
            className="min-h-[70dvh] pt-[calc(var(--mk-header-h)+96px)] pb-32 max-lg:pt-[calc(var(--mk-header-h)+72px)] max-lg:pb-24 max-md:pt-[calc(var(--mk-header-h)+40px)] max-md:pb-16"
        >
            <div className="mk-container">
                <div className="max-w-[40rem]">
                    <h1 className="font-display text-mk-display-2 text-foreground-heading">{ERROR_COPY.title}</h1>
                    <p className="mt-5 text-mk-lede text-muted-foreground">{ERROR_COPY.body}</p>
                    <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                        <button type="button" onClick={() => retry()} className={plainButtonClasses()}>
                            {ERROR_COPY.retry}
                        </button>
                        <a href={ERROR_HOME_HREF} className={TEXT_LINK_CLASSES}>
                            {ERROR_COPY.home}
                        </a>
                    </div>
                </div>
            </div>
        </main>
    );
}
