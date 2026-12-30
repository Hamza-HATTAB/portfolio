import { Controller, Get, Header, HttpCode, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RateLimitGuard } from '../lib/rate-limit.guard';
import { AuthGuard } from './auth.guard';
import { AuthService, checkBrowserOrigin } from './auth.service';
import { RolesGuard } from './roles.guard';
import { SESSION_COOKIE, SESSION_SECONDS } from './tokens';
import { WorkspaceGuard } from './workspace.guard';
import { demoReplayEnabled, localDemoEnabled } from '../demo/demo-config';
import { prisma } from '../lib/prisma';
import type { AuthorizedWorkspaceRequest } from './decorators';

@Controller('v1/workspaces/:wid/me')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
class WorkspaceIdentityController {
  @Get()
  @Header('Cache-Control', 'no-store')
  async identity(@Req() request: AuthorizedWorkspaceRequest) {
    const { id: workspaceId, role } = request.workspace;
    const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } });
    const demo = request.principal.type === 'USER' && request.principal.demo === true;
    const manage = role === 'OWNER' || role === 'MANAGER';
    const operate = manage || role === 'OPERATOR';
    const sign = manage || role === 'REVIEWER';
    return {
      workspaceId, workspaceName: workspace.name, userId: request.principal.id, role, demo,
      capabilities: { manage, operate, review: operate || sign, sign, replay: demo && demoReplayEnabled() && operate },
    };
  }
}

@Controller('v1/auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('dev-session')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  devSession(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.setDemoSession(request, response, false);
  }

  @Post('dev-session/operator')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  operatorSession(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.setDemoSession(request, response, true);
  }

  private async setDemoSession(request: Request, response: Response, operator: boolean) {
    checkBrowserOrigin(request);
    const { token, ...membership } = await this.auth.issueDemoSession(request.id, operator);
    response.setHeader('Cache-Control', 'no-store');
    response.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production' || request.secure,
      sameSite: 'strict',
      path: '/v1/workspaces',
      maxAge: SESSION_SECONDS * 1000,
    });
    return membership;
  }
}

@Module({
  controllers: [AuthController, WorkspaceIdentityController],
  providers: [AuthService, AuthGuard, WorkspaceGuard, RolesGuard],
  exports: [AuthService, AuthGuard, WorkspaceGuard, RolesGuard],
})
export class AuthModule {}
