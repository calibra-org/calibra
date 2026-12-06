import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import {
    contactChangeLimiter,
    contactConfirmLimiter,
    signupHandoffLimiter,
    staffLoginEmailLimiter,
    staffLoginIpLimiter,
    staffOtpLimiter,
} from "#start/limiter";

const SessionController = () => import("#controllers/staff/session_controller");
const PasswordController = () => import("#controllers/staff/password_controller");
const HandoffController = () => import("#controllers/staff/handoff_controller");
const ImpersonationController = () => import("#controllers/staff/impersonation_controller");
const MeController = () => import("#controllers/staff/me_controller");

/**
 * Account-level staff routes (`docs/multi-workspace.md` §2.2, §5.1). Tenant-less: the tenant
 * middleware skips `/api/v1/staff/`, so nothing here opens a tenant transaction and cross-shop reads
 * run on `postgres_admin`. Shop-scoped admin routes stay under `/api/v1/admin/*` with the `staff`
 * guard. `accountAuth` refuses a console impersonation token except on `GET /me`, logout and
 * impersonation stop.
 */
router
    .group(() => {
        router
            .post("/auth/login", [SessionController, "login"])
            .as("staff.auth.login")
            .use([staffLoginIpLimiter, staffLoginEmailLimiter]);
        router.post("/auth/otp/request", [SessionController, "requestCode"]).as("staff.auth.otp.request").use(staffOtpLimiter);
        router.post("/auth/otp/verify", [SessionController, "verifyCode"]).as("staff.auth.otp.verify").use(staffOtpLimiter);
        router
            .post("/auth/password/forgot", [PasswordController, "forgot"])
            .as("staff.auth.password.forgot")
            .use(staffLoginIpLimiter);
        router
            .post("/auth/password/reset", [PasswordController, "reset"])
            .as("staff.auth.password.reset")
            .use(staffLoginIpLimiter);
        router.post("/auth/handoff/exchange", [HandoffController, "exchange"]).as("staff.auth.handoff").use(signupHandoffLimiter);

        router
            .group(() => {
                router.post("/auth/logout", [SessionController, "logout"]).as("staff.auth.logout");
                router.post("/auth/impersonation/stop", [ImpersonationController, "stop"]).as("staff.auth.impersonation.stop");
                router.get("/me", [MeController, "show"]).as("staff.me.show");
            })
            .use(middleware.accountAuth({ impersonation: "allow" }));

        router
            .group(() => {
                router.patch("/me", [MeController, "update"]).as("staff.me.update");
                router.post("/me/password", [MeController, "password"]).as("staff.me.password").use(staffLoginIpLimiter);
                router.put("/me/avatar", [MeController, "putAvatar"]).as("staff.me.avatar.put");
                router.delete("/me/avatar", [MeController, "deleteAvatar"]).as("staff.me.avatar.delete");
                router.post("/me/email", [MeController, "requestEmail"]).as("staff.me.email").use(contactChangeLimiter);
                router
                    .post("/me/email/confirm", [MeController, "confirmEmail"])
                    .as("staff.me.email.confirm")
                    .use(contactConfirmLimiter);
                router.post("/me/phone", [MeController, "requestPhone"]).as("staff.me.phone").use(contactChangeLimiter);
                router
                    .post("/me/phone/confirm", [MeController, "confirmPhone"])
                    .as("staff.me.phone.confirm")
                    .use(contactConfirmLimiter);
            })
            .use(middleware.accountAuth({ impersonation: "refuse" }));
    })
    .prefix("/api/v1/staff");
