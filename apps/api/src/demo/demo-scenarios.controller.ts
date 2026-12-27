import { Controller, Get, Header, Headers, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { Roles, type AuthorizedWorkspaceRequest } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { WorkspaceGuard } from '../auth/workspace.guard';
import { DemoScenariosService } from './demo-scenarios.service';

@Controller('v1/workspaces/:wid/demo/scenarios')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
export class DemoScenariosController {
  constructor(private readonly scenarios: DemoScenariosService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Param('wid') workspaceId: string) {
    return this.scenarios.list(workspaceId);
  }

  @Post(':scenario')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  async start(@Req() request: AuthorizedWorkspaceRequest, @Res() response: Response,
    @Param('scenario') scenario: string, @Headers('idempotency-key') key?: string) {
    const result = await this.scenarios.start(request, scenario, key);
    response.status(result.statusCode).json(result.response);
  }
}
