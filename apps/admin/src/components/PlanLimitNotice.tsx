"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { toast } from "#/components/ui/toast";
import { useRouter } from "#/lib/i18n/navigation";
import { listenForPlanRefusals } from "#/lib/queries/query-errors";
import { routes } from "#/lib/routes";

/**
 * Says why the API refused a product or a file once the plan is full, with the way to the plan page.
 * One place for every screen that can meet a limit: the editor, a copy, a restore, any upload.
 */
export function PlanLimitNotice() {
    const t = useTranslations("PlanLimit");
    const router = useRouter();
    useEffect(
        () =>
            listenForPlanRefusals((title) => {
                toast.add({
                    id: "plan-limit",
                    title,
                    timeout: 10_000,
                    data: {
                        tone: "warning",
                        action: { label: t("action"), onAction: () => router.push(routes.settings.plan.generate()) },
                    },
                });
            }),
        [router, t],
    );
    return null;
}
