import { Controller, Get, Post, Query, HttpCode } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import { MeetTranscriptsService } from './meet-transcripts.service';

/** Transcripciones de Google Meet → informes de reunión. Solo administrador. */
@Controller('meet-transcripts')
@Roles(UserRole.ADMIN)
export class MeetTranscriptsController {
  constructor(private readonly svc: MeetTranscriptsService) {}

  @Get('status')
  status() { return this.svc.status(); }

  /** `?dry=1`: solo dice qué haría, sin crear informes ni enviar correos. */
  @Post('sync') @HttpCode(200)
  async sync(@Query('dry') dry?: string) {
    const result = await this.svc.sync(dry === '1' || dry === 'true');
    return { ...result, status: await this.svc.status() };
  }
}
