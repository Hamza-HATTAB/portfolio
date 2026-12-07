import {
  Controller, Headers, Param, Sse, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Scopes } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { WorkspaceGuard } from '../auth/workspace.guard';
import { isTerminalOperation, OperationEventsService, parseOperationCursor } from './operation-events.service';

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
    const after = parseOperationCursor(lastEventId);
    const status = await this.events.status(workspaceId, operationId);
    return this.events.stream(workspaceId, operationId, after, isTerminalOperation(status));
  }
}
