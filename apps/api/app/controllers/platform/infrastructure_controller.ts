import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import {
    containersDetail,
    databaseDetail,
    overview,
    queuesDetail,
    SERIES_GROUPS,
    type SeriesGroup,
    storageDetail,
    timeseries,
} from "#services/infrastructure/infrastructure_service";
import { RANGES, type InfraRange } from "#services/infrastructure/samples";

const timeseriesValidator = vine.compile(
    vine.object({
        group: vine.enum(Object.keys(SERIES_GROUPS) as SeriesGroup[]),
        range: vine.enum(Object.keys(RANGES) as InfraRange[]).optional(),
    }),
);

/**
 * `GET /api/v1/platform/infrastructure/*` — the console's read-only view of the box: host, stack
 * containers (through the read-only Docker socket proxy), Postgres, Redis, queues, media storage,
 * backups and the running build. Guarded by `platformAuth`; global, so every read uses the
 * `postgres_admin` connection. Responses are memoised process-wide for 5–10s (see
 * `infrastructure_service`), so many open console tabs share one probe per window. Nothing here
 * writes, and no env value other than the media bucket/endpoint host names is ever echoed.
 */
export default class InfrastructureController {
    /** GET /infrastructure/overview — health pills + every Overview tile in one payload. */
    async overview(_ctx: HttpContext) {
        return { data: await overview() };
    }

    /** GET /infrastructure/containers */
    async containers(_ctx: HttpContext) {
        return { data: await containersDetail() };
    }

    /** GET /infrastructure/database */
    async database(_ctx: HttpContext) {
        return { data: await databaseDetail() };
    }

    /** GET /infrastructure/queues — Redis + queues + failed jobs + schedules. */
    async queues(_ctx: HttpContext) {
        return { data: await queuesDetail() };
    }

    /** GET /infrastructure/storage — media footprint + backups. */
    async storage(_ctx: HttpContext) {
        return { data: await storageDetail() };
    }

    /** GET /infrastructure/timeseries?group=&range=1h|24h|7d — one request per tab. */
    async timeseries({ request }: HttpContext) {
        const { group, range } = await timeseriesValidator.validate(request.qs());
        return { data: await timeseries(group, range ?? "1h") };
    }
}
