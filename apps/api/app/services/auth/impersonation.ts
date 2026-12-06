/**
 * The impersonation marker on an account token (`docs/multi-workspace.md` §2.3). A console operator
 * "logging in as" a shop member gets an `act_` token on that member's account whose abilities carry
 * `impersonated_by:<operatorId>` and exactly one `tenant:<id>`. Every reader goes through
 * {@link impersonationOf}, so the rule "a marker without exactly one shop pin fails closed" lives in
 * one place.
 */

/** What {@link impersonationOf} reads off a token. */
export interface AbilityBearer {
    abilities?: readonly string[] | null;
}

/** The operator and the one shop an impersonation token is pinned to. */
export interface Impersonation {
    operatorId: number;
    tenantId: number;
}

const OPERATOR_PREFIX = "impersonated_by:";
const TENANT_PREFIX = "tenant:";

/** The abilities an impersonation token is minted with. */
export function impersonationAbilities(operatorId: number | bigint | string, tenantId: number | bigint | string): string[] {
    return [`${OPERATOR_PREFIX}${String(operatorId)}`, `${TENANT_PREFIX}${String(tenantId)}`];
}

function positiveId(raw: string): number | null {
    if (!/^\d+$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * `null` for a normal session; `{ operatorId, tenantId }` for a well-formed impersonation token;
 * `'malformed'` when the token carries an operator marker but not exactly one valid shop pin, or a
 * marker that is not a valid id, or more than one marker. Callers refuse `'malformed'` with a 401.
 */
export function impersonationOf(token: AbilityBearer | null | undefined): Impersonation | null | "malformed" {
    const abilities = token?.abilities ?? [];
    const markers = abilities.filter((ability) => ability.startsWith(OPERATOR_PREFIX));
    if (markers.length === 0) return null;
    if (markers.length > 1) return "malformed";
    const operatorId = positiveId(markers[0].slice(OPERATOR_PREFIX.length));
    const pins = abilities.filter((ability) => ability.startsWith(TENANT_PREFIX));
    if (operatorId === null || pins.length !== 1) return "malformed";
    const tenantId = positiveId(pins[0].slice(TENANT_PREFIX.length));
    if (tenantId === null) return "malformed";
    return { operatorId, tenantId };
}

/** The operator id of an impersonation token, or `null` for a normal (or malformed) one. */
export function impersonatorOf(token: AbilityBearer | null | undefined): number | null {
    const found = impersonationOf(token);
    return found !== null && found !== "malformed" ? found.operatorId : null;
}
