import app from "@adonisjs/core/services/app";
import { defineConfig, services } from "@adonisjs/drive";

import env from "#start/env";

/**
 * The bucket name the `support` disk carries while `SUPPORT_S3_BUCKET` is unset. Drive needs a
 * bucket at boot; `#services/support/attachment_storage` refuses to touch the disk while the name is
 * this sentinel (503), so nothing is ever written to a guessed bucket.
 */
export const SUPPORT_BUCKET_UNSET = "raayti-support-unconfigured";

/**
 * Four disks:
 *  - `media`    → the S3-compatible object store every product/brand/branding image and uploaded
 *                 file lives in (ArvanCloud Object Storage in production, the per-spin MinIO in
 *                 dev, Drive's fake under Japa). Public-read; browsers fetch objects straight from
 *                 `MEDIA_PUBLIC_URL` (bucket or CDN), never through the api. See
 *                 `#services/media_storage` for the key layout and the image pipeline.
 *  - `support`  → PRIVATE S3 bucket for support-ticket attachments (`SUPPORT_S3_*`, falling back to
 *                 the `MEDIA_S3_*` endpoint and credentials). Never public: objects are streamed
 *                 through the authenticated support controllers (`#services/support/attachment_storage`).
 *  - `imports`  → uploaded CSVs, pre-import snapshots, error-report CSVs
 *  - `exports`  → generated CSV/JSON payloads and their gzipped variants
 *
 * `imports` / `exports` stay `fs`-backed and `visibility: "private"`: they are short-lived
 * operator artefacts (not media), only ever streamed back through authenticated controller
 * endpoints, and the job runners hand their absolute paths to streaming CSV parsers. Moving them
 * to the bucket is possible later but is a separate change with its own retention story.
 *
 * The `default` field is required by Drive's type system; it points at `imports` so a stray
 * `drive.use()` (no disk argument) doesn't silently write into the public media bucket — every
 * site in this codebase passes its disk name explicitly.
 */
const driveConfig = defineConfig({
    default: "imports",
    services: {
        media: services.s3({
            endpoint: env.get("MEDIA_S3_ENDPOINT"),
            region: env.get("MEDIA_S3_REGION"),
            bucket: env.get("MEDIA_S3_BUCKET"),
            credentials: {
                accessKeyId: env.get("MEDIA_S3_ACCESS_KEY_ID"),
                secretAccessKey: env.get("MEDIA_S3_SECRET_ACCESS_KEY"),
            },
            forcePathStyle: env.get("MEDIA_S3_FORCE_PATH_STYLE") ?? false,
            supportsACL: env.get("MEDIA_S3_SUPPORTS_ACL") ?? false,
            cdnUrl: env.get("MEDIA_PUBLIC_URL"),
            visibility: "public",
        }),
        support: services.s3({
            endpoint: env.get("SUPPORT_S3_ENDPOINT") ?? env.get("MEDIA_S3_ENDPOINT"),
            region: env.get("SUPPORT_S3_REGION") ?? env.get("MEDIA_S3_REGION"),
            bucket: env.get("SUPPORT_S3_BUCKET") ?? SUPPORT_BUCKET_UNSET,
            credentials: {
                accessKeyId: env.get("SUPPORT_S3_ACCESS_KEY_ID") ?? env.get("MEDIA_S3_ACCESS_KEY_ID"),
                secretAccessKey: env.get("SUPPORT_S3_SECRET_ACCESS_KEY") ?? env.get("MEDIA_S3_SECRET_ACCESS_KEY"),
            },
            forcePathStyle: env.get("SUPPORT_S3_FORCE_PATH_STYLE") ?? env.get("MEDIA_S3_FORCE_PATH_STYLE") ?? false,
            supportsACL: false,
            visibility: "private",
        }),
        imports: services.fs({
            location: app.makePath("storage", "imports"),
            visibility: "private",
        }),
        exports: services.fs({
            location: app.makePath("storage", "exports"),
            visibility: "private",
        }),
    },
});

export default driveConfig;

declare module "@adonisjs/drive/types" {
    export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
