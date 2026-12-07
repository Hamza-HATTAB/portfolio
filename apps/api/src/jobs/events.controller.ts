import {
  BadRequestException, Controller, Headers, NotFoundException, Param, Sse, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Scopes } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { WorkspaceGuard } from '../auth/workspace.guard';
import { prisma } from '../lib/prisma';
import { OperationEventsService } from './operation-events.service';

@Controller('v1/workspaces/:wid/operations')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
export class EventsController {
  constructor(private readonly events: OperationEventsService) {}

  @Sse(':operationId/events')
  @Scopes('operations:read')
  async streamEvents(
    @Param('wid') workspaceId: string,
    @Param('operationId') operationId: string,
    @Headers('last-event-id') lastEventId?: string,
  ) {
    const cursor = lastEventId || '0';
    if (!/^\d{1,10}$/.test(cursor) || Number(cursor) > 2_147_483_647) {
      throw new BadRequestException('Invalid Last-Event-ID');
    }

    const operation = await prisma.scanRun.findUnique({
      where: { id: operationId, workspaceId, operationEvents: { some: {} } },
      select: { status: true },
    });
    if (!operation) throw new NotFoundException('Operation was not found');
    return this.events.stream(
      workspaceId, operationId, Number(cursor), ['COMPLETED', 'FAILED'].includes(operation.status),
    );
  }
}
