import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { WorkspaceRole } from '../generated/prisma/enums';

export type Principal =
  | { type: 'USER'; id: string; workspaceId?: string; demo?: true }
  | { type: 'API_KEY'; id: string; workspaceId: string; scopes: string[] };

export interface WorkspaceAccess {
  id: string;
  role?: WorkspaceRole;
}

export type AuthRequest = Request<{ wid: string }> & {
  principal?: Principal;
  workspace?: WorkspaceAccess;
};

export const ROLES = Symbol('roles');
export const SCOPES = Symbol('scopes');
export const Roles = (...roles: WorkspaceRole[]) => SetMetadata(ROLES, roles);
export const Scopes = (...scopes: string[]) => SetMetadata(SCOPES, scopes);
export type AuthorizedWorkspaceRequest = AuthRequest & {
  principal: Principal;
  workspace: WorkspaceAccess;
};
