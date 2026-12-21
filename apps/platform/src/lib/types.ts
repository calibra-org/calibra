import type { PlatformSchemas } from "@raayti/sdk";

type S = PlatformSchemas["schemas"];

/** Friendly aliases for the generated control-plane response shapes (from `platform.v1.yaml`). */
export type Overview = S["PlatformOverview"];
export type RevenueSeries = S["PlatformRevenueSeries"];
export type TenantListItem = S["PlatformTenantListItem"];
export type TenantDetail = S["PlatformTenantDetail"];
export type SignupDetail = S["PlatformSignupDetail"];
export type SignupSettings = S["PlatformSignupSettings"];
export type OverviewSignup = S["PlatformOverviewSignup"];
export type TenantDomain = S["PlatformTenantDomain"];
export type Plan = S["PlatformPlan"];
export type StorefrontTemplate = S["StorefrontTemplate"];
export type TenantMetrics = S["PlatformTenantMetrics"];
export type OwnerCredentials = S["PlatformOwnerCredentials"];
export type ProvisionedOwner = S["PlatformProvisionedOwner"];
export type OwnerInvite = S["PlatformOwnerInvite"];
export type ShopMember = S["PlatformShopMember"];
export type ShopInvitation = S["PlatformInvitation"];
export type MemberRole = ShopMember["role"];
export type PlatformAccount = S["PlatformAccount"];
export type PlatformAccountDetail = S["PlatformAccountDetail"];
export type PaginationMeta = S["PaginationMeta"];
export type LifecycleEvent = S["PlatformLifecycleEvent"];
export type ImpersonationEvent = S["PlatformImpersonationEvent"];
export type TenantListMeta = S["PlatformTenantListMeta"];
export type BillingSettings = S["PlatformBillingSettings"];
export type Subscription = S["PlatformSubscription"];
export type SubscriptionListItem = S["PlatformSubscriptionListItem"];
export type SubscriptionListMeta = S["PlatformSubscriptionListMeta"];
export type SubscriptionEvent = S["PlatformSubscriptionEvent"];
export type BillingCycle = "monthly" | "yearly";
export type Invoice = S["PlatformInvoice"];
export type InvoiceListItem = S["PlatformInvoiceListItem"];
export type InvoiceListMeta = S["PlatformInvoiceListMeta"];
export type InvoiceLine = S["PlatformInvoiceLine"];
export type Payment = S["PlatformPayment"];
export type PaymentRecorded = S["PlatformPaymentRecorded"];
export type TenantBilling = S["PlatformTenantBilling"];
export type OverviewAttention = S["PlatformOverviewAttention"];
export type AttentionShop = S["PlatformAttentionShop"];
export type AttentionDomain = S["PlatformAttentionDomain"];
export type TenantHealth = S["PlatformTenantHealth"];
export type HealthSignal = S["PlatformHealthSignal"];
export type HealthBand = S["PlatformHealthBand"];
export type OverviewHealth = S["PlatformOverviewHealth"];
/** Console → Leads: one phone from the raayti.com lead form, and the list's per-status counts. */
export type Lead = S["PlatformLead"];
export type LeadListMeta = S["PlatformLeadListMeta"];
export type LeadStatus = Lead["status"];
/** The provisioning 201's setup-invoice summary. */
export interface SetupInvoiceSummary {
    id: number;
    number: string;
    total: number;
}
/**
 * The provisioning 201 body: tenant detail + shop and admin URLs + one-time owner hand-off (`null`
 * when an existing verified account became the owner and keeps its own password).
 */
export type ProvisionedTenant = TenantDetail & {
    shop_url: string;
    /** The shop's admin on the one admin host (`dashboard.<domain>/<slug>`). */
    admin_url: string;
    owner_credentials: ProvisionedOwner | null;
    setup_invoice: SetupInvoiceSummary | null;
};

export type TenantStatus = "active" | "suspended" | "archived";
export type DbTier = "shared" | "dedicated";
export type MetricsRange = "7d" | "30d" | "90d" | "12m";

/** SDK pagination envelope, mirrored locally for the list hooks. */
export interface Paginated<T> {
    data: T[];
    meta: { page: number; limit: number; total: number; lastPage: number };
}

/** Console → Infrastructure payloads (`/api/v1/platform/infrastructure/*`). */
export type InfraOverview = S["PlatformInfraOverview"];
export type InfraContainers = S["PlatformInfraContainers"];
export type InfraContainer = S["PlatformInfraContainer"];
export type InfraDatabase = S["PlatformInfraDatabase"];
export type InfraQueuesDetail = S["PlatformInfraQueuesDetail"];
export type InfraStorage = S["PlatformInfraStorage"];
export type InfraTimeseries = S["PlatformInfraTimeseries"];
export type InfraSeries = S["PlatformInfraSeries"];
export type InfraLevel = S["PlatformInfraLevel"];
export type InfraCheck = S["PlatformInfraCheck"];
export type InfraRange = InfraTimeseries["range"];
export type InfraSeriesGroup = InfraTimeseries["group"];
export type InfraThreshold = S["PlatformInfraThreshold"];
/** Real-user Web Vitals (shop detail → Speed, Infrastructure → Shops speed column). */
export type TenantVitals = S["PlatformTenantVitals"];
export type FleetVitals = S["PlatformFleetVitals"];
export type FleetVitalsRow = S["PlatformFleetVitalsRow"];
export type VitalCell = S["VitalCell"];
export type VitalSummary = S["VitalSummary"];
export type VitalGroupRow = S["VitalGroupRow"];
export type VitalPageRow = S["VitalPageRow"];
export type VitalThreshold = S["VitalThreshold"];
export type VitalsRange = TenantVitals["range"];
export type InfraTenants = S["PlatformInfraTenants"];
export type InfraTenantUsage = S["PlatformInfraTenantUsage"];
export type TenantUsage = S["PlatformTenantUsage"];
export type InfraEvents = S["PlatformInfraEvents"];
export type InfraIncident = S["PlatformInfraIncident"];
/** Console → Support payloads (`/api/v1/platform/support/*`, `docs/support.md` §3). */
export type SupportTicketRow = S["PlatformSupportTicketRow"];
export type SupportTicket = S["PlatformSupportTicket"];
export type SupportTicketContext = S["PlatformSupportTicketContext"];
export type SupportMessage = S["PlatformSupportMessage"];
export type SupportEvent = S["PlatformSupportEvent"];
export type SupportAttachment = S["PlatformSupportAttachment"];
export type SupportPresence = S["PlatformSupportPresence"];
export type SupportSla = S["PlatformSupportSla"];
export type SupportCounts = S["PlatformSupportCounts"];
export type SupportViewKey = keyof SupportCounts["views"];
export type SupportBulkResult = S["PlatformSupportBulkResult"];
export type SupportMacro = S["PlatformSupportMacro"];
export type SupportMacroActions = S["PlatformSupportMacroActions"];
export type SupportMacroPreview = S["PlatformSupportMacroPreview"];
export type SupportOperator = S["PlatformSupportOperator"];
export type OperatorProfile = S["PlatformOperatorProfile"];
export type SupportSavedView = S["PlatformSupportSavedView"];
export type SupportFilters = S["PlatformSupportFilters"];
export type SupportCategory = S["PlatformSupportCategory"];
export type SupportTeam = S["PlatformSupportTeam"];
export type SupportSlaPolicy = S["PlatformSupportSlaPolicy"];
export type SupportCalendar = S["PlatformSupportCalendar"];
export type SupportHoliday = S["PlatformSupportHoliday"];
export type SupportSnippet = S["PlatformSupportSnippet"];
export type SupportIncident = S["PlatformSupportIncident"];
export type SupportFeatureRequest = S["PlatformSupportFeatureRequest"];
export type SupportReport = S["PlatformSupportReport"];
export type SupportAttention = S["PlatformSupportAttention"];
export type SupportStatus = SupportTicket["status"];
export type SupportPriority = SupportTicket["priority"];
