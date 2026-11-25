import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface ApiKeyContext {
  tenantId: string;
  keyId: string;
  scopes: string[];
}

export const CurrentApiKey = createParamDecorator((_: unknown, ctx: ExecutionContext): ApiKeyContext => {
  return ctx.switchToHttp().getRequest().apiKey;
});
