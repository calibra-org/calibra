import { defineTypeIndicators } from "#/components/ui/data-grid/cells/type-indicators";
import { Mail, MessageSquare } from "#/icons";
import type { AdminMessageDelivery } from "#/lib/queries/messages";

/** The message channels' type indicator (CELLS.md kind 4): neutral only, the glyph names the channel. */
export const MESSAGE_CHANNEL_INDICATOR = defineTypeIndicators<AdminMessageDelivery["channel"]>({
    sms: { icon: MessageSquare, tone: "neutral" },
    email: { icon: Mail, tone: "neutral" },
});
