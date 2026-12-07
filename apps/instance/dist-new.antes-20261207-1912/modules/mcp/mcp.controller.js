"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var McpController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.McpController = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const crypto_1 = require("crypto");
const mcp_service_1 = require("./mcp.service");
const public_decorator_1 = require("../auth/decorators/public.decorator");
let McpController = McpController_1 = class McpController {
    mcpService;
    config;
    logger = new common_1.Logger(McpController_1.name);
    sessions = new Map();
    constructor(mcpService, config) {
        this.mcpService = mcpService;
        this.config = config;
    }
    isValidKey(key) {
        const expected = this.config.get('MCP_API_KEY');
        if (!expected)
            return true;
        return key === expected;
    }
    getConfig(res) {
        const baseUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        const key = this.config.get('MCP_API_KEY') ?? '';
        const sseUrl = `${baseUrl}/v1/mcp/sse?key=${key}`;
        res.json({ sse_url: sseUrl, api_key: key });
    }
    async sse(key, req, res) {
        if (!this.isValidKey(key)) {
            res.status(401).json({ error: 'API key inválida' });
            return;
        }
        const sessionId = (0, crypto_1.randomUUID)();
        const baseUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        const endpoint = `${baseUrl}/v1/mcp/messages?sessionId=${sessionId}&key=${key ?? ''}`;
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        this.sessions.set(sessionId, res);
        this.logger.log(`MCP session opened: ${sessionId}`);
        res.write(`event: endpoint\ndata: ${endpoint}\n\n`);
        const heartbeat = setInterval(() => {
            if (res.writableEnded) {
                clearInterval(heartbeat);
                return;
            }
            res.write(': ping\n\n');
        }, 25_000);
        req.on('close', () => {
            clearInterval(heartbeat);
            this.sessions.delete(sessionId);
            this.logger.log(`MCP session closed: ${sessionId}`);
        });
    }
    async messages(sessionId, key, body, res) {
        if (!this.isValidKey(key)) {
            res.status(401).json({ error: 'API key inválida' });
            return;
        }
        const sseRes = this.sessions.get(sessionId);
        if (!sseRes || sseRes.writableEnded) {
            res.status(404).json({ error: 'Sesión no encontrada o cerrada' });
            return;
        }
        res.status(202).json({ ok: true });
        try {
            const result = await this.mcpService.handleMessage(body);
            if (result !== undefined) {
                sseRes.write(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
            }
        }
        catch (err) {
            this.logger.error(`MCP error: ${err.message}`);
            const errMsg = {
                jsonrpc: '2.0',
                id: body?.id ?? null,
                error: { code: -32603, message: err.message },
            };
            sseRes.write(`event: message\ndata: ${JSON.stringify(errMsg)}\n\n`);
        }
    }
};
exports.McpController = McpController;
__decorate([
    (0, common_1.Get)('config'),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], McpController.prototype, "getConfig", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Get)('sse'),
    __param(0, (0, common_1.Query)('key')),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], McpController.prototype, "sse", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('messages'),
    __param(0, (0, common_1.Query)('sessionId')),
    __param(1, (0, common_1.Query)('key')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, Object]),
    __metadata("design:returntype", Promise)
], McpController.prototype, "messages", null);
exports.McpController = McpController = McpController_1 = __decorate([
    (0, common_1.Controller)('mcp'),
    __metadata("design:paramtypes", [mcp_service_1.McpService,
        config_1.ConfigService])
], McpController);
//# sourceMappingURL=mcp.controller.js.map