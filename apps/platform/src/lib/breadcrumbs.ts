import { routes } from "./routes";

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
    leads: string;
    accounts: string;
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

/** The shop (`/tenants/:id`) or invoice (`/billing/invoices/:id`) a locale-stripped pathname points at. */
export function crumbEntity(pathname: string): CrumbEntity {
    const tenant = routes.tenants.create.matches(pathname, "startsWith") ? null : routes.tenants.detail.matchPrefix(pathname);
    if (tenant !== null) return { kind: "tenant", id: tenant.id };
    const invoice = routes.billing.invoice.matchPrefix(pathname);
    if (invoice !== null) return { kind: "invoice", id: invoice.id };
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
    const crumbs: Crumb[] = [{ label: labels.overview, href: routes.overview.generate() }];
    const under = (route: { matches(pathname: string, strategy: "startsWith"): boolean }) =>
        route.matches(pathname, "startsWith");
    if (under(routes.tenants.list)) {
        crumbs.push({ label: labels.tenants, href: routes.tenants.list.generate() });
        if (under(routes.tenants.create)) crumbs.push({ label: labels.newShop });
        else {
            const tenant = routes.tenants.detail.matchPrefix(pathname);
            if (tenant !== null) crumbs.push(entityCrumb(tenant.id, entity));
        }
    } else if (under(routes.leads)) {
        crumbs.push({ label: labels.leads, href: routes.leads.generate() });
    } else if (under(routes.accounts)) {
        crumbs.push({ label: labels.accounts, href: routes.accounts.generate() });
    } else if (under(routes.plans)) {
        crumbs.push({ label: labels.plans, href: routes.plans.generate() });
    } else if (under(routes.billing.overview)) {
        crumbs.push({ label: labels.billing, href: routes.billing.overview.generate() });
        const invoice = routes.billing.invoice.matchPrefix(pathname);
        if (invoice !== null) crumbs.push(entityCrumb(invoice.id, entity));
    } else if (under(routes.infrastructure)) {
        crumbs.push({ label: labels.infrastructure, href: routes.infrastructure.generate() });
    } else if (under(routes.settings)) {
        crumbs.push({ label: labels.settings, href: routes.settings.generate() });
    }
    return crumbs;
}
