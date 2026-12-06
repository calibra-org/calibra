import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter, authLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const ProfileController = () => import("#controllers/account/profile_controller");
const AccountReturnsController = () => import("#controllers/account/returns_controller");
const AccountReviewsController = () => import("#controllers/account/reviews_controller");
const ReorderController = () => import("#controllers/cart/reorder_controller");
const AdminReturnsController = () => import("#controllers/admin/returns_controller");

/**
 * The shopper account area: personal info + email verification, returns, my reviews, and "buy
 * again". Order tabs / invoice / cancel live with the other order routes in `account_orders.ts`.
 */
router
    .group(() => {
        router.get("/profile", [ProfileController, "show"]).as("account.profile.show");
        router.patch("/profile", [ProfileController, "update"]).as("account.profile.update");
        router.post("/profile/email", [ProfileController, "requestEmail"]).as("account.profile.email").use(authLimiter);

        router.get("/returns", [AccountReturnsController, "index"]).as("account.returns.index");
        router.post("/returns/photos", [AccountReturnsController, "uploadPhoto"]).as("account.returns.photos");
        router.get("/returns/:id", [AccountReturnsController, "show"]).as("account.returns.show");
        router.post("/returns/:id/cancel", [AccountReturnsController, "cancel"]).as("account.returns.cancel");
        router.post("/orders/:id/returns", [AccountReturnsController, "store"]).as("account.orders.returns.store");

        router.get("/reviews", [AccountReviewsController, "index"]).as("account.reviews.index");
        router.get("/reviews/awaiting", [AccountReviewsController, "awaiting"]).as("account.reviews.awaiting");
        router.post("/reviews", [AccountReviewsController, "store"]).as("account.reviews.store");
        router.patch("/reviews/:id", [AccountReviewsController, "update"]).as("account.reviews.update");
        router.delete("/reviews/:id", [AccountReviewsController, "destroy"]).as("account.reviews.destroy");
    })
    .prefix("/api/v1/account")
    .use(middleware.auth({ guards: ["api"] }));

/** The emailed link may be opened signed-out (another device): the token alone proves ownership. */
router.post("/api/v1/account/email/verify", [ProfileController, "verifyEmail"]).as("account.email.verify").use(authLimiter);

router
    .post("/api/v1/cart/reorder", [ReorderController, "store"])
    .as("cart.reorder")
    .use([middleware.auth({ guards: ["api"] }), middleware.cart()]);

router
    .group(() => {
        router.get("/", [AdminReturnsController, "index"]).as("admin.returns.index");
        router.get("/counts", [AdminReturnsController, "counts"]).as("admin.returns.counts");
        router.get("/:id", [AdminReturnsController, "show"]).as("admin.returns.show");
        router.post("/:id/approve", [AdminReturnsController, "approve"]).as("admin.returns.approve").use(adminWriteLimiter);
        router.post("/:id/reject", [AdminReturnsController, "reject"]).as("admin.returns.reject").use(adminWriteLimiter);
        router.post("/:id/receive", [AdminReturnsController, "receive"]).as("admin.returns.receive").use(adminWriteLimiter);
        router.post("/:id/refund", [AdminReturnsController, "refund"]).as("admin.returns.refund").use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/returns")
    .use(staffGate({ can: "orders.manage" }));
