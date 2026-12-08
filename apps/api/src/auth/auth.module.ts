import { Controller, Get, Header, HttpCode, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RateLimitGuard } from '../lib/rate-limit.guard';
import { AuthGuard } from './auth.guard';
import { AuthService, checkBrowserOrigin } from './auth.service';
import { RolesGuard } from './roles.guard';
import { SESSION_COOKIE, SESSION_SECONDS } from './tokens';
import { WorkspaceGuard } from './workspace.guard';
import type { AuthorizedWorkspaceRequest } from './decorators';

@Controller('v1/workspaces/:wid/me')
@UseGuards(AuthGuard, WorkspaceGuard, RolesGuard)
class WorkspaceIdentityController {
  @Get()
  @Header('Cache-Control', 'no-store')
  identity(@Req() request: AuthorizedWorkspaceRequest) {
    return { workspaceId: request.workspace.id, userId: request.principal.id, role: request.workspace.role };
  }
}

@Controller('v1/auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('dev-session')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  async devSession(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    checkBrowserOrigin(request);
    const { token, ...membership } = await this.auth.issueDemoSession(request.id);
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
