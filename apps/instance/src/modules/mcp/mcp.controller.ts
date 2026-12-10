import { Controller, Get, Post, Query, Body, Headers, Req, Res, Logger } from '@nestjs/common';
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

  /** La clave puede venir en la cabecera (Authorization: Bearer … o X-API-Key) o, como antes, en la dirección. */
  private keyOf(headers: Record<string, any>, queryKey?: string): { key: string | undefined; inHeader: boolean } {
    const auth = String(headers?.authorization ?? '');
    const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim();
    const header = bearer || String(headers?.['x-api-key'] ?? '').trim() || undefined;
    return header ? { key: header, inHeader: true } : { key: queryKey, inHeader: false };
  }

  /**
   * POST /v1/mcp — conexión directa (HTTP), para los programas que no admiten la clave en la dirección:
   * la clave va en la cabecera y la respuesta vuelve en la misma petición.
   */
  @Public()
  @Post()
  async http(@Headers() headers: Record<string, any>, @Query('key') queryKey: string, @Body() body: any, @Res() res: Response) {
    if (!this.isValidKey(this.keyOf(headers, queryKey).key)) {
      res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Clave no válida' } });
      return;
    }
    const one = async (msg: any) => {
      try { return await this.mcpService.handleMessage(msg); }
      catch (err: any) {
        this.logger.error(`MCP error: ${err.message}`);
        return msg?.id === undefined ? undefined : { jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: err.message } };
      }
    };
    const list = Array.isArray(body) ? body.slice(0, 20) : [body];
    const out = (await Promise.all(list.map(one))).filter(r => r !== undefined);
    if (!out.length) { res.status(202).end(); return; }
    res.status(200).json(Array.isArray(body) ? out : out[0]);
  }

  /** GET /v1/mcp sin flujo abierto: se indica al programa que use POST. */
  @Public()
  @Get()
  httpGet(@Res() res: Response) { res.setHeader('Allow', 'POST'); res.status(405).json({ error: 'Usa POST' }); }

  /** GET /v1/mcp/config — devuelve la URL SSE y la API key (solo para admins logueados) */
  @Roles(UserRole.ADMIN)
  @Get('config')
  getConfig(@Res() res: Response) {
    const baseUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
    const key     = this.config.get<string>('MCP_API_KEY') ?? '';
    const sseUrl  = `${baseUrl}/v1/mcp/sse?key=${key}`;
    res.json({ sse_url: sseUrl, api_key: key, http_url: `${baseUrl}/v1/mcp`, sse_plain_url: `${baseUrl}/v1/mcp/sse` });
  }

  /** GET /v1/mcp/sse?key=xxx — establece la conexión SSE */
  @Public()
  @Get('sse')
  async sse(
    @Query('key') queryKey: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { key, inHeader } = this.keyOf(req.headers as any, queryKey);
    if (!this.isValidKey(key)) {
      res.status(401).json({ error: 'API key inválida' });
      return;
    }

    const sessionId = randomUUID();
    const baseUrl   = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
    // Si la clave llegó en la cabecera no se repite en la dirección: el programa la vuelve a mandar en la cabecera.
    const endpoint  = `${baseUrl}/v1/mcp/messages?sessionId=${sessionId}${inHeader ? '' : `&key=${encodeURIComponent(key ?? '')}`}`;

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
    @Query('key') queryKey: string,
    @Headers() headers: Record<string, any>,
    @Body() body: any,
    @Res() res: Response,
  ) {
    if (!this.isValidKey(this.keyOf(headers, queryKey).key)) {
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
