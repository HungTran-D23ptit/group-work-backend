export const PERMISSION = {
    SUPER_ADMIN: 'super-admin',

    LIST_USER: 'list-user',
    READ_USER: 'read-user',
    CREATE_USER: 'create-user',
    UPDATE_USER: 'update-user',
    DELETE_USER: 'delete-user',

    LIST_ROLE: 'list-role',
    READ_ROLE: 'read-role',
    CREATE_ROLE: 'create-role',
    UPDATE_ROLE: 'update-role',
    DELETE_ROLE: 'delete-role',
    UPDATE_PERMISSION_FOR_ROLE: 'update-permission-for-role',
} as const;

export type PermissionCode = (typeof PERMISSION)[keyof typeof PERMISSION];

export const PERMISSIONS_DECORATOR_KEY = 'PERMISSIONS_DECORATOR_KEY';

