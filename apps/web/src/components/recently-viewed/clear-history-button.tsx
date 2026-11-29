"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { clearRecentlyViewed } from "#/actions/recently-viewed";
import { Button } from "#/components/ui/button";
import { useToast } from "#/components/ui/toast";
import { useActionRunner } from "#/lib/use-action";

/** "پاک کردن همه" for the viewing history. */
export function ClearHistoryButton() {
    const t = useTranslations("recent");
    const run = useActionRunner();
    const toast = useToast();
    const [pending, startTransition] = useTransition();
    return (
        <Button
            variant="outline"
            size="sm"
            loading={pending}
            onClick={() =>
                startTransition(async () => {
                    const result = await run(() => clearRecentlyViewed());
                    toast(result.ok ? { tone: "info", title: t("cleared") } : { tone: "error", title: result.error });
                })
            }
        >
            <Trash2 aria-hidden="true" className="size-4" />
            {t("clearAll")}
        </Button>
    );
}
