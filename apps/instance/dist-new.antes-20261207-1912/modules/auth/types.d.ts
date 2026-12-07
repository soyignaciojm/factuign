export declare enum UserRole {
    ADMIN = "admin",
    USER = "user",
    VIEWER = "viewer"
}
export interface AuthUser {
    id: string;
    email: string;
    role: UserRole;
    tenantId: string;
}
