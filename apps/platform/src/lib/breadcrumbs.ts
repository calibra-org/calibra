/** One step of the top-bar trail. `pending` marks an entity crumb whose name is still loading. */
export interface Crumb {
    label: string;
    href?: string;
    pending?: boolean;
}

/** The record a detail route is about, so the top bar can name it instead of showing its id. */
export type CrumbEntity = { kind: "tenant"; id: string } | { kind: "invoice"; id: string } | null;

/** The labels the trail needs, already translated by the caller. */
export interface CrumbLabels {
    overview: string;
    tenants: string;
    newShop: string;
    plans: string;
    billing: string;
    settings: string;
    infrastructure: string;
}

/** What the caller knows about the route's entity: its display name once loaded, or that it is loading. */
export interface CrumbEntityName {
    name?: string | null;
    pending?: boolean;
}

function segmentsOf(pathname: string): string[] {
    return pathname.split("/").filter(Boolean);
}

/** The shop (`/tenants/:id`) or invoice (`/billing/invoices/:id`) a locale-stripped pathname points at. */
export function crumbEntity(pathname: string): CrumbEntity {
    const segments = segmentsOf(pathname);
    if (segments[0] === "tenants" && segments[1] && segments[1] !== "new") return { kind: "tenant", id: segments[1] };
    if (segments[0] === "billing" && segments[1] === "invoices" && segments[2]) return { kind: "invoice", id: segments[2] };
    return null;
}

/** The entity crumb: its name once known, `#id` when it never arrives (error / missing name). */
function entityCrumb(id: string, entity: CrumbEntityName | undefined): Crumb {
    const name = entity?.name?.trim();
    if (name) return { label: name };
    return { label: `#${id}`, pending: entity?.pending === true };
}

/** Breadcrumb trail for a locale-stripped pathname. */
export function buildCrumbs(pathname: string, labels: CrumbLabels, entity?: CrumbEntityName): Crumb[] {
    const segments = segmentsOf(pathname);
    const crumbs: Crumb[] = [{ label: labels.overview, href: "/" }];
    if (segments[0] === "tenants") {
        crumbs.push({ label: labels.tenants, href: "/tenants" });
        if (segments[1] === "new") crumbs.push({ label: labels.newShop });
        else if (segments[1]) crumbs.push(entityCrumb(segments[1], entity));
    } else if (segments[0] === "plans") {
        crumbs.push({ label: labels.plans, href: "/plans" });
    } else if (segments[0] === "billing") {
        crumbs.push({ label: labels.billing, href: "/billing" });
        if (segments[1] === "invoices" && segments[2]) crumbs.push(entityCrumb(segments[2], entity));
    } else if (segments[0] === "infrastructure") {
        crumbs.push({ label: labels.infrastructure, href: "/infrastructure" });
    } else if (segments[0] === "settings") {
        crumbs.push({ label: labels.settings, href: "/settings" });
    }
    return crumbs;
}
