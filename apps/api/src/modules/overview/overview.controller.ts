import { BadRequestException, Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { WorkspaceGuard } from '../../auth/workspace.guard';
import { OverviewService } from './overview.service';

@Controller('v1/workspaces/:wid/overview')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get('telemetry')
  @Header('Cache-Control', 'private, no-store')
  telemetry(@Param('wid') workspaceId: string) {
    return this.overview.telemetry(workspaceId);
  }

  @Get('activity')
  @Header('Cache-Control', 'private, no-store')
  activity(@Param('wid') workspaceId: string, @Query('cursor') cursor?: string) {
    if (cursor !== undefined && typeof cursor !== 'string') throw new BadRequestException('Invalid activity cursor');
    return this.overview.activity(workspaceId, cursor);
  }

  @Get('spend')
  @Header('Cache-Control', 'private, no-store')
  spend(@Param('wid') workspaceId: string) {
    return this.overview.spend(workspaceId);
  }
}
