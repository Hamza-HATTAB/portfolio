import { BadRequestException, Body, Controller, Headers, Post, Req, Res, UseGuards } from '@nestjs/common';
import { CreateGeoScanSchema, type CreateGeoScanInput } from '@portfolio/contracts';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { Roles, Scopes, type AuthorizedWorkspaceRequest } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { WorkspaceGuard } from '../auth/workspace.guard';
import { OperationsService } from './operations.service';

@Controller('v1/workspaces/:wid/operations')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Post()
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('operations:write')
  async submit(
    @Req() request: AuthorizedWorkspaceRequest,
    @Res() response: Response,
    @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: CreateGeoScanSchema }) input: CreateGeoScanInput,
  ) {
    if (!key || !/^[!-~]{1,128}$/.test(key) || key.includes(',')) {
      throw new BadRequestException('A valid Idempotency-Key header is required');
    }
    const result = await this.operations.submit(request.workspace!.id, request.principal.id, key, input);
    response.status(result.statusCode).json(result.response);
  }
}
