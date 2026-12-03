"use client";

import { ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button, buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/** Checkout could not load (API down / timed out): nothing was ordered or charged; offer a retry and the way back to the cart. */
export default function CheckoutError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    const t = useTranslations("errors");
    const tc = useTranslations("common");
    useEffect(() => {
        console.error(error);
    }, [error]);
    return (
        <EmptyState
            icon={<ShieldAlert aria-hidden="true" />}
            title={t("checkoutLoadTitle")}
            body={t("checkoutLoadBody")}
            action={
                <>
                    <Button onClick={reset}>{tc("retry")}</Button>
                    <Link href={routes.cart.generate()} className={buttonClass("outline")}>
                        {tc("cart")}
                    </Link>
                </>
            }
        />
    );
}
