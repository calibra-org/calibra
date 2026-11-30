import { UserPermissionSchema } from "#database/schema";

/** A permission granted to a staff admin (`design_storefront`). The shop owner holds every one. */
export default class UserPermission extends UserPermissionSchema {
    static table = "user_permissions";
}
