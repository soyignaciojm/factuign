import { BadRequestException, Body, Controller, Get, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';
import { AgentLabService } from './agent-lab.service';
import { MAX_AGENT_NOTES, MAX_NOTE_LENGTH } from '../../common/business-profile';

/** «Probar al agente»: ensayo de conversaciones e indicaciones del administrador. Todo solo administrador. */
@Controller('agent-lab')
@Roles(UserRole.ADMIN)
export class AgentLabController {
  constructor(private readonly lab: AgentLabService) {}

  @Post('try')
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 40, ttl: 60000 } })
  try(@CurrentUser() u: AuthUser, @Body() body: any) { return this.lab.tryAsClient(u.tenantId, body ?? {}); }

  @Post('instruct')
  @Throttle({ short: { limit: 2, ttl: 1000 }, medium: { limit: 20, ttl: 60000 } })
  instruct(@CurrentUser() u: AuthUser, @Body() body: any) { return this.lab.instruct(u.tenantId, body ?? {}); }

  @Post('apply')
  apply(@CurrentUser() u: AuthUser, @Body() body: any) {
    return this.lab.apply(u.tenantId, body?.id, (u as any)?.email ?? (u as any)?.id ?? 'administrador');
  }

  @Post('undo')
  undo(@CurrentUser() u: AuthUser, @Body() body: any) { return this.lab.undo(u.tenantId, body?.id); }

  @Get('changes')
  changes() { return { changes: this.lab.changes() }; }

  @Get('notes')
  async notes(@CurrentUser() u: AuthUser) { return { notes: await this.lab.notes(u.tenantId), max: MAX_AGENT_NOTES, max_length: MAX_NOTE_LENGTH }; }

  @Put('notes')
  async saveNotes(@CurrentUser() u: AuthUser, @Body() body: any) {
    if (!Array.isArray(body?.notes)) throw new BadRequestException('La lista de indicaciones no es válida.');
    return { notes: (await this.lab.saveBusiness(u.tenantId, { agent_notes: body.notes })).agent_notes };
  }
}
