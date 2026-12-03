"use client";

import { ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button, buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/** The cart could not be loaded (API down / timed out): say so, keep the shopper's cart safe, offer a retry. */
export default function CartError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    const t = useTranslations("errors");
    const tc = useTranslations("common");
    useEffect(() => {
        console.error(error);
    }, [error]);
    return (
        <EmptyState
            icon={<ShoppingBag aria-hidden="true" />}
            title={t("cartLoadTitle")}
            body={t("cartLoadBody")}
            action={
                <>
                    <Button onClick={reset}>{tc("retry")}</Button>
                    <Link href={routes.home.generate()} className={buttonClass("outline")}>
                        {tc("home")}
                    </Link>
                </>
            }
        />
    );
}
