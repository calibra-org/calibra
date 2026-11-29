"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { downloadUrl } from "#/actions/account";
import { Button } from "#/components/ui/button";

/** Fetches a fresh short-lived signed URL and opens it — links are never baked into the page. */
export function DownloadButton({ id }: { id: string }) {
    const t = useTranslations("account");
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    return (
        <div className="flex flex-col items-end gap-1">
            <Button
                size="sm"
                loading={pending}
                onClick={() =>
                    startTransition(async () => {
                        const result = await downloadUrl(id);
                        if (result.ok) window.location.assign(result.data);
                        else setError(result.error);
                    })
                }
            >
                {!pending ? <Download aria-hidden="true" className="size-4" /> : null}
                {t("download")}
            </Button>
            {error ? (
                <span role="alert" className="text-xs text-danger-ink">
                    {error}
                </span>
            ) : null}
        </div>
    );
}
