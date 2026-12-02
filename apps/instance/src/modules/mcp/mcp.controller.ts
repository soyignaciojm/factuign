import { Controller, Get, Post, Query, Body, Req, Res, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { randomUUID, timingSafeEqual } from 'crypto';
import { McpService } from './mcp.service';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';

@Controller('mcp')
export class McpController {
  private readonly logger = new Logger(McpController.name);
  // sessionId → active SSE Response
  private readonly sessions = new Map<string, Response>();

  constructor(
    private readonly mcpService: McpService,
    private readonly config: ConfigService,
  ) {}

  private isValidKey(key: string | undefined): boolean {
    // Sin clave configurada no se abre el acceso: el servidor MCP queda cerrado.
    const expected = process.env.MCP_API_KEY || this.config.get<string>('MCP_API_KEY');
    if (!expected || !key) return false;
    const a = Buffer.from(String(key));
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** GET /v1/mcp/config — devuelve la URL SSE y la API key (solo para admins logueados) */
  @Roles(UserRole.ADMIN)
  @Get('config')
  getConfig(@Res() res: Response) {
    const baseUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
    const key     = this.config.get<string>('MCP_API_KEY') ?? '';
    const sseUrl  = `${baseUrl}/v1/mcp/sse?key=${key}`;
    res.json({ sse_url: sseUrl, api_key: key });
  }

  /** GET /v1/mcp/sse?key=xxx — establece la conexión SSE */
  @Public()
  @Get('sse')
  async sse(
    @Query('key') key: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.isValidKey(key)) {
      res.status(401).json({ error: 'API key inválida' });
      return;
    }

    const sessionId = randomUUID();
    const baseUrl   = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
    const endpoint  = `${baseUrl}/v1/mcp/messages?sessionId=${sessionId}&key=${key ?? ''}`;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('X-Accel-Buffering', 'no'); // nginx: desactivar buffering
    res.flushHeaders();

    this.sessions.set(sessionId, res);
    this.logger.log(`MCP session opened: ${sessionId}`);

    // El primer evento informa a Claude dónde enviar los mensajes
    res.write(`event: endpoint\ndata: ${endpoint}\n\n`);

    // Heartbeat cada 25s para mantener la conexión abierta
    const heartbeat = setInterval(() => {
      if (res.writableEnded) { clearInterval(heartbeat); return; }
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      this.sessions.delete(sessionId);
      this.logger.log(`MCP session closed: ${sessionId}`);
    });
  }

  /** POST /v1/mcp/messages?sessionId=xxx&key=xxx — recibe mensajes JSON-RPC */
  @Public()
  @Post('messages')
  async messages(
    @Query('sessionId') sessionId: string,
    @Query('key') key: string,
    @Body() body: any,
    @Res() res: Response,
  ) {
    if (!this.isValidKey(key)) {
      res.status(401).json({ error: 'API key inválida' });
      return;
    }

    const sseRes = this.sessions.get(sessionId);
    if (!sseRes || sseRes.writableEnded) {
      res.status(404).json({ error: 'Sesión no encontrada o cerrada' });
      return;
    }

    // Responder 202 inmediatamente — la respuesta real va por SSE
    res.status(202).json({ ok: true });

    try {
      const result = await this.mcpService.handleMessage(body);
      if (result !== undefined) {
        sseRes.write(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
      }
    } catch (err: any) {
      this.logger.error(`MCP error: ${err.message}`);
      const errMsg = {
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: { code: -32603, message: err.message },
      };
      sseRes.write(`event: message\ndata: ${JSON.stringify(errMsg)}\n\n`);
    }
  }
}
