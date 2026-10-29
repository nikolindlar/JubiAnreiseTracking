/** Stored in user_roles.role; never renamed without a migration. */
export enum Role {
  Admin = "admin",
  Housekeeping = "housekeeping",
  Kiosk = "kiosk",
}

export enum Permission {
  ArrivalBook = "arrival:book",
  EmployeesManage = "employees:manage",
  ModesManage = "modes:manage",
  SettingsManage = "settings:manage",
  NoticeManage = "notice:manage",
  PvManage = "pv:manage",
  ExportRead = "export:read",
  MealPlanManage = "mealPlan:manage",
  UsersManage = "users:manage",
}

const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  [Role.Admin]: Object.values(Permission),
  [Role.Housekeeping]: [Permission.MealPlanManage],
  [Role.Kiosk]: [Permission.ArrivalBook],
};

/** The home page a user is sent to right after login. */
export function landingPage(roles: readonly Role[]): string {
  return roles.length === 1 && roles[0] === Role.Kiosk ? "/kiosk" : "/admin";
}

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  const permissions = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) {
      permissions.add(permission);
    }
  }
  return permissions;
}

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return permissionsFor(roles).has(permission);
}

/** Every permission except arrival:book: used to gate /admin itself ("any admin permission"). */
export const ADMIN_PERMISSIONS: readonly Permission[] = Object.values(Permission).filter(
  (permission) => permission !== Permission.ArrivalBook,
);

export function hasAnyPermission(
  roles: readonly Role[],
  permissions: readonly Permission[],
): boolean {
  const granted = permissionsFor(roles);
  return permissions.some((permission) => granted.has(permission));
}

export function isRole(value: string): value is Role {
  return (Object.values(Role) as string[]).includes(value);
}
