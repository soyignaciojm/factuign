import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, VERSION_NEUTRAL } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { ApiKeyGuard } from './api-key.guard';
import { Scopes } from './scopes.decorator';
import { CurrentApiKey } from './api-key-context.decorator';
import type { ApiKeyContext } from './api-key-context.decorator';
import { ClientsService } from '../clients/clients.service';
import { CreateClientDto, UpdateClientDto } from '../clients/dto/client.dto';
import { WhatsappInboxService } from '../whatsapp/whatsapp-inbox.service';

@Controller({ path: 'api/v1', version: VERSION_NEUTRAL })
@Public()
@UseGuards(ApiKeyGuard)
export class PublicApiController {
  constructor(
    private clients: ClientsService,
    private whatsapp: WhatsappInboxService,
  ) {}

  @Get('me')
  me(@CurrentApiKey() ctx: ApiKeyContext) {
    return { data: { tenant_id: ctx.tenantId, key_id: ctx.keyId, scopes: ctx.scopes } };
  }

  @Get('contacts')
  @Scopes('contacts:read')
  async listContacts(@CurrentApiKey() ctx: ApiKeyContext, @Query() q: any) {
    return { data: await this.clients.list(ctx.tenantId, q) };
  }

  @Post('contacts')
  @Scopes('contacts:write')
  async createContact(@CurrentApiKey() ctx: ApiKeyContext, @Body() body: CreateClientDto) {
    return { data: await this.clients.create(ctx.tenantId, body) };
  }

  @Get('contacts/:id')
  @Scopes('contacts:read')
  async getContact(@CurrentApiKey() ctx: ApiKeyContext, @Param('id') id: string) {
    return { data: await this.clients.get(ctx.tenantId, id) };
  }

  @Patch('contacts/:id')
  @Scopes('contacts:write')
  async updateContact(@CurrentApiKey() ctx: ApiKeyContext, @Param('id') id: string, @Body() body: UpdateClientDto) {
    return { data: await this.clients.update(ctx.tenantId, id, body) };
  }

  @Get('conversations')
  @Scopes('conversations:read')
  async listConversations(@CurrentApiKey() ctx: ApiKeyContext) {
    return { data: await this.whatsapp.listConversations(ctx.tenantId) };
  }

  @Get('conversations/:id/messages')
  @Scopes('messages:read')
  async getMessages(@CurrentApiKey() ctx: ApiKeyContext, @Param('id') id: string) {
    return { data: await this.whatsapp.getMessages(ctx.tenantId, id) };
  }

  @Post('messages')
  @Scopes('messages:send')
  async sendMessage(@CurrentApiKey() ctx: ApiKeyContext, @Body() body: { to: string; text: string }) {
    const conv = await this.whatsapp.getOrCreateConversation(ctx.tenantId, body.to);
    return { data: await this.whatsapp.sendText(ctx.tenantId, conv.id, body.text) };
  }
}
