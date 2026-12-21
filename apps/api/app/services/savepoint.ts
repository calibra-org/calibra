import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

let sequence = 0;

/**
 * Runs `work` inside a SAVEPOINT of `trx`, on `trx` itself: when it throws, everything it wrote is
 * undone and the error is rethrown, while the surrounding transaction stays usable.
 *
 * Prefer it over `trx.transaction()` when the work goes through models or services that outlive it. A
 * nested Lucid client closes with its savepoint, so a model loaded on it falls back to a fresh pooled
 * connection on its next `save()` (and deadlocks on the row the request still holds), and its
 * `after("commit")` hooks fire at the RELEASE, before the data is really committed.
 *
 * Model instances the failed work changed keep their in-memory values: load them again.
 */
export async function withSavepoint<T>(trx: TransactionClientContract, work: () => Promise<T>): Promise<T> {
    sequence = (sequence + 1) % Number.MAX_SAFE_INTEGER;
    const name = `raayti_sp_${sequence}`;
    await trx.rawQuery(`SAVEPOINT ${name}`);
    let result: T;
    try {
        result = await work();
    } catch (error) {
        await trx.rawQuery(`ROLLBACK TO SAVEPOINT ${name}`);
        await trx.rawQuery(`RELEASE SAVEPOINT ${name}`);
        throw error;
    }
    await trx.rawQuery(`RELEASE SAVEPOINT ${name}`);
    return result;
}
