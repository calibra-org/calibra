import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiActivityView } from "#/views/ai/activity/ai-activity-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function AiActivityScreen() {
    return (
        <ClientMessages namespaces={["ai.activity", "ai.common"]}>
            <AiActivityView />
        </ClientMessages>
    );
}
