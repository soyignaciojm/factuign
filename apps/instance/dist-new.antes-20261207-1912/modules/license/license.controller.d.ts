import { LicenseService } from './license.service';
export declare class LicenseController {
    private svc;
    constructor(svc: LicenseService);
    status(): {
        status: import("./license.service").LicenseStatus;
        plan: string | null;
        valid_until: string | null;
        tenant: string | null;
    };
}
