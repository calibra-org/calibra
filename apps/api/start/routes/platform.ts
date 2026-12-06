import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { authLimiter } from "#start/limiter";

/**
 * Control-plane (platform) routes. Global — `tenant_context_middleware` skips `/api/v1/platform/*`,
 * so these run without a tenant context and read across the whole fleet on the `postgres_admin`
 * (BYPASSRLS) connection (RULE A). Auth uses the dedicated `platform` guard (separate
 * `platform_access_tokens` table); a shopper/shop token can never authenticate here.
 */
const PlatformLoginController = () => import("#controllers/platform/platform_login_controller");
const OverviewController = () => import("#controllers/platform/overview_controller");
const TenantsController = () => import("#controllers/platform/tenants_controller");
const MetricsController = () => import("#controllers/platform/metrics_controller");
const DomainsController = () => import("#controllers/platform/domains_controller");
const PlansController = () => import("#controllers/platform/plans_controller");
const ImpersonationController = () => import("#controllers/platform/impersonation_controller");
const LifecycleController = () => import("#controllers/platform/lifecycle_controller");
const OwnerCredentialsController = () => import("#controllers/platform/owner_credentials_controller");
const ShopOwnersController = () => import("#controllers/platform/shop_owners_controller");
const MembersController = () => import("#controllers/platform/members_controller");
const AccountsController = () => import("#controllers/platform/accounts_controller");
const BillingSettingsController = () => import("#controllers/platform/billing_settings_controller");
const SubscriptionsController = () => import("#controllers/platform/subscriptions_controller");
const InvoicesController = () => import("#controllers/platform/invoices_controller");
const PaymentsController = () => import("#controllers/platform/payments_controller");
const HealthController = () => import("#controllers/platform/health_controller");
const InfrastructureController = () => import("#controllers/platform/infrastructure_controller");
const PlatformVitalsController = () => import("#controllers/platform/vitals_controller");
const TemplatesController = () => import("#controllers/platform/templates_controller");
const LeadsController = () => import("#controllers/platform/leads_controller");
const SignupSettingsController = () => import("#controllers/platform/signup_settings_controller");

router
    .group(() => {
        router.post("/auth/login", [PlatformLoginController, "handle"]).as("platform.auth.login").use(authLimiter);

        router
            .group(() => {
                router.get("/overview", [OverviewController, "show"]).as("platform.overview");
                router.get("/overview/attention", [OverviewController, "attention"]).as("platform.overview.attention");

                router.get("/tenants", [TenantsController, "index"]).as("platform.tenants.index");
                router.post("/tenants", [TenantsController, "store"]).as("platform.tenants.store");
                router.get("/tenants/:id", [TenantsController, "show"]).as("platform.tenants.show");
                router.patch("/tenants/:id", [TenantsController, "update"]).as("platform.tenants.update");
                router.post("/tenants/:id/impersonate", [ImpersonationController, "start"]).as("platform.tenants.impersonate");
                router.get("/tenants/:id/metrics", [MetricsController, "show"]).as("platform.tenants.metrics");
                router.post("/tenants/:id/suspend", [LifecycleController, "suspend"]).as("platform.tenants.suspend");
                router.post("/tenants/:id/restore", [LifecycleController, "restore"]).as("platform.tenants.restore");
                router.post("/tenants/:id/archive", [LifecycleController, "archive"]).as("platform.tenants.archive");
                router.post("/tenants/:id/unarchive", [LifecycleController, "unarchive"]).as("platform.tenants.unarchive");
                router.post("/tenants/:id/maintenance", [LifecycleController, "maintenance"]).as("platform.tenants.maintenance");
                router
                    .get("/tenants/:id/lifecycle-events", [LifecycleController, "events"])
                    .as("platform.tenants.lifecycle_events");
                router
                    .get("/tenants/:id/impersonations", [LifecycleController, "impersonations"])
                    .as("platform.tenants.impersonations");
                router
                    .post("/tenants/:id/owner/invite", [OwnerCredentialsController, "invite"])
                    .as("platform.tenants.owner.invite");
                router
                    .post("/tenants/:id/owner/reset-credentials", [OwnerCredentialsController, "resetCredentials"])
                    .as("platform.tenants.owner.reset_credentials");
                router.get("/tenants/:id/owners", [ShopOwnersController, "index"]).as("platform.tenants.owners.index");
                router.post("/tenants/:id/owners", [ShopOwnersController, "store"]).as("platform.tenants.owners.store");
                router
                    .delete("/tenants/:id/owners/:userId", [ShopOwnersController, "destroy"])
                    .as("platform.tenants.owners.destroy");
                router.get("/tenants/:id/members", [MembersController, "index"]).as("platform.tenants.members.index");
                router.post("/tenants/:id/members", [MembersController, "store"]).as("platform.tenants.members.store");
                router.patch("/tenants/:id/members/:userId", [MembersController, "update"]).as("platform.tenants.members.update");
                router
                    .delete("/tenants/:id/members/:userId", [MembersController, "destroy"])
                    .as("platform.tenants.members.destroy");
                router
                    .post("/tenants/:id/invitations/:invitationId/resend", [MembersController, "resendInvitation"])
                    .as("platform.tenants.invitations.resend");
                router
                    .delete("/tenants/:id/invitations/:invitationId", [MembersController, "revokeInvitation"])
                    .as("platform.tenants.invitations.destroy");
                router.get("/accounts", [AccountsController, "index"]).as("platform.accounts.index");
                router.get("/accounts/:id", [AccountsController, "show"]).as("platform.accounts.show");
                router.patch("/accounts/:id", [AccountsController, "update"]).as("platform.accounts.update");
                router
                    .post("/accounts/:id/reset-credentials", [AccountsController, "resetCredentials"])
                    .as("platform.accounts.reset_credentials");

                router.post("/tenants/:id/domains", [DomainsController, "store"]).as("platform.tenants.domains.store");
                router
                    .delete("/tenants/:id/domains/:domainId", [DomainsController, "destroy"])
                    .as("platform.tenants.domains.destroy");
                router
                    .post("/tenants/:id/domains/:domainId/recheck", [DomainsController, "recheck"])
                    .as("platform.tenants.domains.recheck");

                router.get("/tenants/:id/usage", [InfrastructureController, "tenantUsage"]).as("platform.tenants.usage");
                router.get("/tenants/:id/vitals", [PlatformVitalsController, "tenant"]).as("platform.tenants.vitals");
                router.get("/tenants/:id/health", [HealthController, "show"]).as("platform.tenants.health.show");
                router.get("/tenants/:id/signup", [TenantsController, "signup"]).as("platform.tenants.signup");
                router.get("/signup/settings", [SignupSettingsController, "show"]).as("platform.signup.settings");
                router
                    .post("/tenants/:id/health/recompute", [HealthController, "recompute"])
                    .as("platform.tenants.health.recompute");

                router
                    .get("/tenants/:id/subscription", [SubscriptionsController, "show"])
                    .as("platform.tenants.subscription.show");
                router
                    .patch("/tenants/:id/subscription", [SubscriptionsController, "update"])
                    .as("platform.tenants.subscription.update");
                router
                    .post("/tenants/:id/subscription/cancel", [SubscriptionsController, "cancel"])
                    .as("platform.tenants.subscription.cancel");
                router
                    .post("/tenants/:id/subscription/reactivate", [SubscriptionsController, "reactivate"])
                    .as("platform.tenants.subscription.reactivate");
                router
                    .post("/tenants/:id/subscription/extend-trial", [SubscriptionsController, "extendTrial"])
                    .as("platform.tenants.subscription.extend_trial");
                router.get("/subscriptions", [SubscriptionsController, "index"]).as("platform.subscriptions.index");

                router.get("/tenants/:id/invoices", [InvoicesController, "tenantIndex"]).as("platform.tenants.invoices");
                router.get("/invoices", [InvoicesController, "index"]).as("platform.invoices.index");
                router.post("/invoices", [InvoicesController, "store"]).as("platform.invoices.store");
                router.get("/invoices/:id", [InvoicesController, "show"]).as("platform.invoices.show");
                router.patch("/invoices/:id", [InvoicesController, "update"]).as("platform.invoices.update");
                router.delete("/invoices/:id", [InvoicesController, "destroy"]).as("platform.invoices.destroy");
                router.post("/invoices/:id/issue", [InvoicesController, "issue"]).as("platform.invoices.issue");
                router.post("/invoices/:id/void", [InvoicesController, "void"]).as("platform.invoices.void");
                router
                    .post("/invoices/:id/mark-uncollectible", [InvoicesController, "markUncollectible"])
                    .as("platform.invoices.mark_uncollectible");
                router.post("/invoices/:id/reopen", [InvoicesController, "reopen"]).as("platform.invoices.reopen");
                router
                    .post("/invoices/:id/send-reminder", [InvoicesController, "sendReminder"])
                    .as("platform.invoices.send_reminder");
                router.post("/invoices/:id/payments", [PaymentsController, "store"]).as("platform.invoices.payments.store");
                router.get("/payments", [PaymentsController, "index"]).as("platform.payments.index");
                router.post("/payments/:id/reverse", [PaymentsController, "reverse"]).as("platform.payments.reverse");

                router.get("/billing/settings", [BillingSettingsController, "show"]).as("platform.billing.settings.show");
                router.patch("/billing/settings", [BillingSettingsController, "update"]).as("platform.billing.settings.update");

                router
                    .group(() => {
                        router.get("/overview", [InfrastructureController, "overview"]).as("platform.infrastructure.overview");
                        router
                            .get("/containers", [InfrastructureController, "containers"])
                            .as("platform.infrastructure.containers");
                        router.get("/database", [InfrastructureController, "database"]).as("platform.infrastructure.database");
                        router.get("/queues", [InfrastructureController, "queues"]).as("platform.infrastructure.queues");
                        router.get("/storage", [InfrastructureController, "storage"]).as("platform.infrastructure.storage");
                        router
                            .get("/timeseries", [InfrastructureController, "timeseries"])
                            .as("platform.infrastructure.timeseries");
                        router.get("/tenants", [InfrastructureController, "tenants"]).as("platform.infrastructure.tenants");
                        router.get("/events", [InfrastructureController, "events"]).as("platform.infrastructure.events");
                        router.get("/vitals", [PlatformVitalsController, "fleet"]).as("platform.infrastructure.vitals");
                    })
                    .prefix("/infrastructure");

                router.get("/templates", [TemplatesController, "index"]).as("platform.templates.index");

                router.get("/leads", [LeadsController, "index"]).as("platform.leads.index");
                router.patch("/leads/:id", [LeadsController, "update"]).as("platform.leads.update");

                router.get("/plans", [PlansController, "index"]).as("platform.plans.index");
                router.post("/plans", [PlansController, "store"]).as("platform.plans.store");
                router.post("/plans/reorder", [PlansController, "reorder"]).as("platform.plans.reorder");
                router.patch("/plans/:id", [PlansController, "update"]).as("platform.plans.update");
                router.delete("/plans/:id", [PlansController, "destroy"]).as("platform.plans.destroy");
                router.post("/plans/:id/archive", [PlansController, "archive"]).as("platform.plans.archive");
                router.post("/plans/:id/unarchive", [PlansController, "unarchive"]).as("platform.plans.unarchive");
            })
            .use(middleware.platformAuth());
    })
    .prefix("/api/v1/platform");
