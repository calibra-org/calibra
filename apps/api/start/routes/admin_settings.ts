import router from "@adonisjs/core/services/router";

import { SETTINGS_GROUP_KEYS } from "#services/settings_groups";
import { middleware } from "#start/kernel";
import { smsTestLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminSettingsGeneralController = () => import("#controllers/admin/settings_general_controller");
const AdminSettingsDatetimeController = () => import("#controllers/admin/settings_datetime_controller");
const AdminSettingsMediaController = () => import("#controllers/admin/settings_media_controller");
const AdminSettingsBrandingController = () => import("#controllers/admin/settings_branding_controller");
const AdminSettingsGroupsController = () => import("#controllers/admin/settings_groups_controller");
const AdminSettingsSmsController = () => import("#controllers/admin/settings_sms_controller");

/** Every registry group, so a group added to `SETTINGS_GROUPS` is routable without touching this file. */
const SETTINGS_GROUP_MATCHER = new RegExp(`^(${SETTINGS_GROUP_KEYS.join("|")})$`);

router
    .group(() => {
        router.get("/general", [AdminSettingsGeneralController, "show"]).as("admin.settings.general.show");
        router.patch("/general", [AdminSettingsGeneralController, "update"]).as("admin.settings.general.update");
        router.get("/datetime", [AdminSettingsDatetimeController, "show"]).as("admin.settings.datetime.show");
        router.patch("/datetime", [AdminSettingsDatetimeController, "update"]).as("admin.settings.datetime.update");
        router
            .get("/media", [AdminSettingsMediaController, "show"])
            .as("admin.settings.media.show")
            .use(middleware.member({ can: "settings.manage" }));
        router.patch("/media", [AdminSettingsMediaController, "update"]).as("admin.settings.media.update");
        router.get("/branding", [AdminSettingsBrandingController, "show"]).as("admin.settings.branding.show");
        router.patch("/branding", [AdminSettingsBrandingController, "update"]).as("admin.settings.branding.update");
        /** Carries the shop's SMS provider configuration. */
        router
            .get("/sms", [AdminSettingsSmsController, "show"])
            .as("admin.settings.sms.show")
            .use(middleware.member({ can: "settings.manage" }));
        router.patch("/sms", [AdminSettingsSmsController, "update"]).as("admin.settings.sms.update");
        router.post("/sms/test", [AdminSettingsSmsController, "test"]).as("admin.settings.sms.test").use(smsTestLimiter);

        /** Registry-driven groups (`#services/settings_groups`); the matcher keeps them off the bespoke routes above. */
        router
            .get("/:group", [AdminSettingsGroupsController, "show"])
            .where("group", SETTINGS_GROUP_MATCHER)
            .as("admin.settings.groups.show")
            .use(middleware.member({ can: "settings.manage" }));
        router
            .patch("/:group", [AdminSettingsGroupsController, "update"])
            .where("group", SETTINGS_GROUP_MATCHER)
            .as("admin.settings.groups.update");
    })
    .prefix("/api/v1/admin/settings")
    .use(staffGate({ can: "settings.view", write: "settings.manage" }));
