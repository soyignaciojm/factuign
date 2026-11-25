import { SetMetadata } from '@nestjs/common';

export const SCOPES_KEY = 'api_scope';
export const Scopes = (scope: string) => SetMetadata(SCOPES_KEY, scope);
