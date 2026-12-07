import {
  BadRequestException, CanActivate, ExecutionContext, Injectable, UnauthorizedException,
} from '@nestjs/common';
import { AuthService, checkBrowserOrigin } from './auth.service';
import type { AuthRequest, Principal } from './decorators';
import { SESSION_COOKIE } from './tokens';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const authorization = request.get('authorization');
    const apiKey = request.get('x-api-key');
    if (authorization !== undefined && apiKey !== undefined) {
      throw new BadRequestException('Present one authentication credential');
    }

    let principal: Principal | null = null;
    if (authorization !== undefined) {
      const bearer = /^Bearer (\S+)$/i.exec(authorization);
      if (bearer) principal = await this.auth.bearer(bearer[1]);
    } else if (apiKey !== undefined) {
      principal = await this.auth.apiKey(apiKey);
    } else {
      const cookies = request.headers.cookie?.split(';').map((part) => part.trim()) ?? [];
      const entries = cookies.filter((part) => part.startsWith(`${SESSION_COOKIE}=`));
      if (entries.length === 1) {
        principal = await this.auth.session(entries[0].slice(SESSION_COOKIE.length + 1));
        if (principal && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
          checkBrowserOrigin(request);
        }
      }
    }

    if (!principal) throw new UnauthorizedException('Valid authentication is required');
    request.principal = principal;
    return true;
  }
}
