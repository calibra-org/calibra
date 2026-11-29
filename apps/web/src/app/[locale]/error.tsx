"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";

/** Error boundary for every shop page: a calm message and a retry, never a stack trace. */
export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    const t = useTranslations("errors");
    const tc = useTranslations("common");
    useEffect(() => {
        console.error(error);
    }, [error]);
    return (
        <div className="py-10">
            <EmptyState
                icon={<TriangleAlert aria-hidden="true" className="size-8" />}
                title={t("errorTitle")}
                body={t("errorBody")}
                action={<Button onClick={reset}>{tc("retry")}</Button>}
            />
        </div>
    );
}
