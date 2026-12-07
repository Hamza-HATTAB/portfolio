import {
  BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { prisma } from '../lib/prisma';
import type { AuthRequest } from './decorators';

@Injectable()
export class WorkspaceGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { principal } = request;
    const workspaceId = request.params.wid;
    if (!principal) throw new UnauthorizedException('Valid authentication is required');
    if (!workspaceId || workspaceId.length > 128) throw new BadRequestException('Invalid workspace ID');

    if (principal.workspaceId !== undefined && principal.workspaceId !== workspaceId) {
      throw new ForbiddenException('Workspace access denied');
    }

    if (principal.type === 'API_KEY') {
      request.workspace = { id: workspaceId };
    } else {
      const membership = await prisma.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: principal.id } },
        select: { role: true, revokedAt: true },
      });
      if (!membership || membership.revokedAt !== null) {
        throw new ForbiddenException('Workspace access denied');
      }
      request.workspace = { id: workspaceId, role: membership.role };
    }
    return true;
  }
}
