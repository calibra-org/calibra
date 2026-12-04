import { importScanner } from "../lib/match.js";

/**
 * Only the operator panels import `@raayti/panel-kit`. The package holds token-driven base
 * primitives shared by the two shadcn operator panels (`apps/admin`, `apps/platform`); the
 * storefront (`apps/web`) and the marketing site (`apps/marketing`) are deliberately hand-written
 * Tailwind with no shadcn, no Radix, and no class-variance-authority.
 *
 * One such import drags that whole dependency chain into a public bundle and starts eroding the
 * design-language split that AGENTS.md calls "the rule, not a temporary state". Scoped to
 * `apps/web/**` and `apps/marketing/**` through `.oxlintrc.json` overrides; the rule keeps its
 * original name so existing suppressions and config stay valid.
 */
export default {
    meta: {
        type: "problem",
        docs: { description: "`@raayti/panel-kit` is for the operator panels only." },
        messages: {
            forbidden:
                "panel-kit is for operator panels only (`apps/admin`, `apps/platform`). This app is hand-written Tailwind (no shadcn/Radix); write the component by hand.",
        },
    },
    create(context) {
        return importScanner(
            (source) => source === "@raayti/panel-kit" || source.startsWith("@raayti/panel-kit/"),
            (node) => context.report({ node, messageId: "forbidden" }),
        );
    },
};
