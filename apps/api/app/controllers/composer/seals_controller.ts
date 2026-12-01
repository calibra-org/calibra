import type { HttpContext } from "@adonisjs/core/http";
import { MAX_SEAL_SNIPPET, parseSealSnippet, SEAL_PROVIDERS, sealVerifyUrl } from "@calibra/composer";
import vine from "@vinejs/vine";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import { editorOf } from "#services/composer/editor_context";

const parseValidator = vine.compile(
    vine.object({
        provider: vine.enum(SEAL_PROVIDERS),
        input: vine.string().trim().minLength(1).maxLength(MAX_SEAL_SNIPPET),
    }),
);

/**
 * Trust seals (eNamad, Samandehi, Ecunion) for the footer's seal block. A merchant pastes the
 * provider's official embed snippet (or its verification URL); the server reads only the seal's
 * identifiers out of it (`parseSealSnippet`, `@calibra/composer`) and answers them with the
 * verification URL the storefront will link to. The pasted text is never stored, logged or echoed:
 * the design document only ever holds `{ provider, id, code }`, which the validator checks again.
 */
export default class ComposerSealsController {
    /**
     * `POST /api/v1/composer/seals/parse` — `{ provider, input }` → `{ provider, id, code,
     * verify_url }`, or 422 `E_SEAL_UNRECOGNIZED` when the text holds no valid verification URL of
     * that provider.
     */
    async parse(ctx: HttpContext) {
        editorOf(ctx);
        const { provider, input } = await ctx.request.validateUsing(parseValidator);
        const seal = parseSealSnippet(provider, input);
        if (!seal) {
            throw new ComposerRuleException(
                "E_SEAL_UNRECOGNIZED",
                ctx.i18n.t(
                    "messages.errors.composer.seal_unrecognized",
                    {},
                    "This doesn't look like the seal's official code. Paste the code the provider gave you, or type the identifiers.",
                ),
                422,
                { provider },
            );
        }
        return { data: { ...seal, verify_url: sealVerifyUrl(seal) } };
    }
}
