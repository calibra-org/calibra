import { getTranslations } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { PaymentsView } from "#/views/store-config/payments/payments-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export async function PaymentsScreen() {
    const t = await getTranslations("Payments");
    return (
        <ClientMessages namespaces={["Payments"]}>
            <section className="flex flex-col gap-6">
                <PageHeader title={t("title")} subtitle={t("subtitle")} />
                <PaymentsView />
            </section>
        </ClientMessages>
    );
}
