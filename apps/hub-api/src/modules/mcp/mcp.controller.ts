import { All, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Response } from 'express';
import { PrismaService } from '@hub/database';
import { ApiController } from '../api/api.controller';
import { ConsoleEndpointsController } from '../console/endpoints.controller';
import { ProjectsController } from '../console/projects.controller';
import { IngestService } from '../ingest/ingest.service';
import { hubError } from '../errors/hub-error';
import { ensureRequestId, RequestWithId } from '../errors/request-id';
import { PublicRoute } from '../service-api/require-scope.decorator';
import { RequestWithPrincipal, TokenPrincipal } from '../service-api/principal';
import { EndpointVerifier } from '../service-api/endpoint-verifier';
import { buildMcpServer, McpDeps } from './mcp-tools';
import { McpTokenGuard } from './mcp-token.guard';

/**
 * MCP Streamable HTTP tại `/mcp` (SPEC-mcp-agent CAP-3, ADR-303). KHÔNG trạng thái: mỗi POST một McpServer + transport,
 * trả JSON (không SSE, không session) — một instance Render ngủ/khởi động lại không làm mất gì.
 */
@Controller('mcp')
@UseGuards(McpTokenGuard)
@PublicRoute('tự xác thực bằng token cá nhân (McpTokenGuard); project + scope kiểm ở từng công cụ')
export class McpController {
  private readonly deps: McpDeps;

  constructor(prisma: PrismaService, modules: ModuleRef) {
    this.deps = {
      prisma,
      api: new ApiController(prisma),
      projects: new ProjectsController(prisma),
      endpoints: new ConsoleEndpointsController(prisma, new EndpointVerifier()),
      // Đúng instance của app (rate limit, bộ đếm trùng, trace) — chỉ lấy khi send_test_event được gọi.
      ingest: () => modules.get(IngestService, { strict: false }),
    };
  }

  @Post()
  async handle(@Req() req: RequestWithPrincipal & RequestWithId, @Res() res: Response): Promise<void> {
    // Một POST = một lời gọi: batch cho phép dồn hàng nghìn truy vấn vào một request (MCP 2025-06-18 đã bỏ batch).
    if (Array.isArray(req.body)) throw hubError('bad_request', {}, 'Không nhận batch JSON-RPC — gửi mỗi message một request');
    const server = buildMcpServer(this.deps, req.principal as TokenPrincipal, ensureRequestId(req, res), req.ip);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  /** Không session nên không có luồng SSE để mở (GET) hay đóng (DELETE). */
  @All()
  methodNotAllowed(@Res() res: Response): void {
    res.status(405).set('Allow', 'POST').end();
  }
}
