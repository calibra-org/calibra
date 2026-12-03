"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { routes } from "#/lib/routes";

import { Button, ButtonLink } from "../ui/button";
import { ErrorState } from "../ui/feedback";
import { Container } from "../ui/layout";

/**
 * The bazaar error boundary view: a calm message, retry, and the way home — never a stack trace.
 * Route `error.tsx` files render it with Next's `reset`.
 */
export function ErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    const t = useTranslations("bazaar.common");
    useEffect(() => {
        console.error(error);
    }, [error]);
    return (
        <Container className="py-8">
            <ErrorState
                icon={TriangleAlert}
                title={t("errorTitle")}
                body={t("errorBody")}
                action={
                    <>
                        <Button onClick={reset}>{t("retry")}</Button>
                        <ButtonLink href={routes.home.generate()} variant="outline">
                            {t("home")}
                        </ButtonLink>
                    </>
                }
            />
        </Container>
    );
}
