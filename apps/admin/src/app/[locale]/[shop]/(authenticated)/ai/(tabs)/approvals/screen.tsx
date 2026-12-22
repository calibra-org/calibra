import { ClientMessages } from "#/lib/i18n/client-messages";
import { AiApprovalsView } from "#/views/ai/approvals/ai-approvals-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function AiApprovalsScreen() {
    return (
        <ClientMessages namespaces={["ai.approvals", "ai.common", "ai.policy.budgets.metrics"]}>
            <AiApprovalsView />
        </ClientMessages>
    );
}
