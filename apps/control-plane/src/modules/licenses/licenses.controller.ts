import { Controller, Post, Get, Body, Param, Req } from '@nestjs/common';
import { LicensesService } from './licenses.service';

@Controller()
export class LicensesController {
  constructor(private svc: LicensesService) {}

  /** Endpoint llamado por las instancias al arrancar y periódicamente */
  @Post('api/licenses/verify')
  verify(@Body() body: { license_key: string }, @Req() req: any) {
    const instanceId = req.headers['x-instance-id'] ?? '';
    return this.svc.verify(body.license_key, instanceId, req.ip);
  }

  /** Clave pública para verificación local en instancias */
  @Get('api/licenses/public-key')
  publicKey() { return { public_key: this.svc.getPublicKey() }; }
}
