import { plainButtonClasses } from "#/components/cta/button-classes";
import { ChevronEnd } from "#/icons";
import { type ShopLink, type SignupView, adminLoginUrl } from "#/lib/signup/flow";

import { LINK_BUTTON, Submit } from "./parts";
import type { StepProps } from "./signup-types";

interface ExistingStepProps extends StepProps {
    view: Extract<SignupView, { step: "existing" }>;
    shopHost: string;
    adminOrigin: string;
    /** The shop being entered, so its own row says so. */
    entering: string | null;
}

const ROW =
    "flex min-h-16 w-full items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-start mk-focus-ring transition-colors duration-(--mk-hover-out) ease-mk-hover mk-hover:border-border-strong mk-hover:bg-accent motion-reduce:transition-none aria-disabled:opacity-60";

/**
 * The phone already owns shops: enter one (the number was just proven, so one tap opens its dashboard)
 * or make another, unless the cap is reached. Once the verification is spent the rows are sign-in
 * links instead.
 */
export function ExistingStep({ strings, action, onSubmit, busy, view, shopHost, adminOrigin, entering }: ExistingStepProps) {
    const row = (shop: ShopLink) => (
        <>
            <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted font-semibold text-foreground"
            >
                {Array.from(shop.name)[0]}
            </span>
            <span className="min-w-0 flex-1">
                <span className="sr-only">{strings.existing.enter} </span>
                <span className="block truncate text-base font-semibold text-foreground">{shop.name}</span>
                <span className="block truncate text-mk-caption text-muted-foreground">
                    {busy === "enter" && entering === shop.slug ? (
                        strings.existing.entering
                    ) : (
                        <bdi dir="ltr" lang="en">
                            {shop.slug}.{shopHost}
                        </bdi>
                    )}
                </span>
            </span>
            <ChevronEnd aria-hidden className="size-4 shrink-0 text-faint" />
        </>
    );
    return (
        <>
            <form action={action} onSubmit={onSubmit} noValidate aria-busy={busy ? true : undefined}>
                <input type="hidden" name="intent" value="enter" />
                <ul className="flex flex-col gap-2.5">
                    {view.shops.map((shop) => {
                        return (
                            <li key={shop.slug}>
                                {view.direct ? (
                                    <button
                                        type="submit"
                                        name="shop"
                                        value={shop.slug}
                                        aria-disabled={busy ? true : undefined}
                                        className={ROW}
                                    >
                                        {row(shop)}
                                    </button>
                                ) : (
                                    <a href={adminLoginUrl(adminOrigin, shop.slug)} className={ROW}>
                                        {row(shop)}
                                    </a>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </form>
            <form action={action} onSubmit={onSubmit} noValidate className="mt-6">
                {view.capped ? (
                    <a href={`${adminOrigin}/`} className={`${plainButtonClasses({ variant: "secondary", size: "xl" })} w-full`}>
                        {strings.existing.account}
                    </a>
                ) : (
                    <Submit intent="new" busy={busy} label={strings.existing.create} variant="secondary" />
                )}
                <button type="submit" name="intent" value="edit" className={`${LINK_BUTTON} mt-3`}>
                    {strings.existing.other}
                </button>
            </form>
        </>
    );
}
