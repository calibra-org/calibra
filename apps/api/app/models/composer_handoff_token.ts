import { ComposerHandoffTokenSchema } from "#database/schema";

/** A one-time, 60-second admin → shop handoff token (only its sha256 is stored). */
export default class ComposerHandoffToken extends ComposerHandoffTokenSchema {
    static table = "composer_handoff_tokens";
}
