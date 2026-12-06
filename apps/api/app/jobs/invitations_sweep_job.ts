import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled hourly (`invitations-sweep`, :35, see `start/schedules.ts`): revokes every pending team
 * invitation past its expiry with `revoke_reason = 'expired'` (`InvitationService.sweep`), so the
 * live-slot index frees up and the team screens stop listing it. Accept checks the expiry anyway.
 */
export default class InvitationsSweepJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "2m" };

    async execute() {
        const { InvitationService } = await import("#services/members/invitation_service");
        const swept = await InvitationService.sweep();
        if (swept > 0) logger.info({ swept }, "invitations-sweep: expired invitations revoked");
    }
}
