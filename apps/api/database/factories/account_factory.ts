import factory from "@adonisjs/lucid/factories";
import { DateTime } from "luxon";

import Account from "#models/account";

let counter = 0;

/**
 * A global staff account with a verified email (tests that need an unverified contact merge
 * `emailVerifiedAt: null`). The plaintext password is hashed by the model on save.
 */
export const AccountFactory = factory
    .define(Account, () => {
        counter += 1;
        return {
            email: `account_${Date.now()}_${counter}@example.test`,
            passwordHash: "Passw0rd1!",
            locale: "fa",
            emailVerifiedAt: DateTime.utc(),
        };
    })
    .build();
