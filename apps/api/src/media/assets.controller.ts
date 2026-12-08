import {
  Body, Controller, Get, Header, Param, Post, Put, Req, Res, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { Roles, Scopes } from '../auth/decorators';
import type { AuthorizedWorkspaceRequest } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { WorkspaceGuard } from '../auth/workspace.guard';
import { RateLimitGuard } from '../lib/rate-limit.guard';
import { AssetsService, createAssetSchema } from './assets.service';

@Controller('v1/workspaces/:wid/assets')
@UseGuards(AuthGuard, WorkspaceGuard, RateLimitGuard, RolesGuard)
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Post()
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('assets:write')
  create(@Body() body: unknown, @Req() request: AuthorizedWorkspaceRequest) {
    const input = createAssetSchema.safeParse(body);
    if (!input.success) {
      const { fieldErrors, formErrors } = input.error.flatten();
      throw new UnprocessableEntityException({
        code: 'INVALID_ASSET_INPUT',
        message: 'Invalid evidence upload reservation',
        fields: { ...fieldErrors, ...(formErrors.length ? { body: formErrors } : {}) },
      });
    }
    return this.assets.create(input.data, {
      workspaceId: request.workspace.id,
      principal: request.principal,
      requestId: request.id,
    });
  }

  @Put(':id/content')
  @Roles('OWNER', 'MANAGER', 'OPERATOR')
  @Scopes('assets:write')
  upload(@Param('id') id: string, @Req() request: AuthorizedWorkspaceRequest) {
    return this.assets.upload(id, request, {
      workspaceId: request.workspace.id,
      principal: request.principal,
      requestId: request.id,
    });
  }

  @Get(':id/view')
  @Roles('OWNER', 'MANAGER', 'OPERATOR', 'REVIEWER', 'VIEWER')
  @Scopes('assets:read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async view(@Param('id') id: string, @Req() request: AuthorizedWorkspaceRequest, @Res({ passthrough: true }) res: Response) {
    const { stream, sha256 } = await this.assets.openVerified(id, request.workspace.id);
    if (sha256) res.setHeader('X-Evidence-Sha256', sha256);
    return stream;
  }
}
