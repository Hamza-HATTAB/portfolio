import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { WorkspaceRole } from '../generated/prisma/enums';
import { prisma } from '../lib/prisma';
import { AuthRequest, ROLES, SCOPES } from './decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const { principal, workspace } = context.switchToHttp().getRequest<AuthRequest>();
    if (!principal) throw new UnauthorizedException('Valid authentication is required');
    if (!workspace) throw new ForbiddenException('Workspace access denied');
    const targets = [context.getHandler(), context.getClass()];

    if (principal.type === 'USER') {
      const roles = this.reflector.getAllAndOverride<WorkspaceRole[]>(ROLES, targets);
      if (roles && (!workspace.role || !roles.includes(workspace.role))) {
        throw new ForbiddenException('Workspace role is not allowed for this operation');
      }
    } else {
      const scopes = this.reflector.getAllAndOverride<string[]>(SCOPES, targets);
      if (!scopes?.length || !scopes.every((scope) => principal.scopes.includes(scope))) {
        throw new ForbiddenException('API key scope is not allowed for this operation');
      }
      const now = new Date();
      const key = await prisma.apiKey.updateMany({
        where: {
          id: principal.id,
          workspaceId: workspace.id,
          scopes: { hasEvery: scopes },
          active: true,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: { lastUsedAt: now },
      });
      if (!key.count) throw new ForbiddenException('API key access denied');
    }
    return true;
  }
}
