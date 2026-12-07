import { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LicenseService } from './license.service';
export declare class LicenseGuard implements CanActivate {
    private license;
    private reflector;
    constructor(license: LicenseService, reflector: Reflector);
    canActivate(context: ExecutionContext): boolean;
}
