"use client";

import { type SubTab, SubTabs } from "#/components/SubTabs";
import { routes } from "#/lib/routes";

/** The AI section's pages (`docs/mcp.md` §2.4): connected apps, activity, approvals and the owner's policy. */
export const AI_TABS: SubTab[] = [
    { href: routes.ai.connections.generate(), labelKey: "connections", exact: true },
    { href: routes.ai.activity.generate(), labelKey: "activity" },
    { href: routes.ai.approvals.generate(), labelKey: "approvals" },
    { href: routes.ai.policy.generate(), labelKey: "policy" },
];

/** The link tabs under every AI page's header; each tab is its own route. */
export function AiSectionTabs() {
    return <SubTabs namespace="ai.common.sections" tabs={AI_TABS} />;
}
