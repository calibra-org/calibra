import type { MemberGateOptions } from "#middleware/member_middleware";
import { middleware } from "#start/kernel";

/**
 * The middleware every shop-admin route group mounts (`docs/multi-workspace.md` §2.3, §4): the
 * `staff` guard (a global account token, the caller's live membership in the request's shop, the
 * shared 404 for a non-member) then the `member` role gate for the capability the group needs
 * (`#authz/capabilities`). A route inside the group that needs more adds its own
 * `middleware.member({ … })`; both gates must pass.
 */
export function staffGate(gate: MemberGateOptions) {
    return [middleware.auth({ guards: ["staff"] }), middleware.member(gate)];
}
