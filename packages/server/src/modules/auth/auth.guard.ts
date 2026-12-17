import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionFlag } from '@realvilla/shared';
import { IS_PUBLIC, REQUIRED_FLAGS, RequestWithAuth } from '../../common/request-context';
import { AuthService, SESSION_COOKIE } from './auth.service';

/**
 * Global guard: every route needs a valid session unless marked @Public().
 * Routes marked @RequireFlags(...) also need those role flags.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<RequestWithAuth>();
    const state = await this.auth.resolveSession(req.cookies?.[SESSION_COOKIE]);
    if (!state) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in.' });
    req.auth = state;

    const flags = this.reflector.getAllAndOverride<PermissionFlag[]>(REQUIRED_FLAGS, targets) ?? [];
    const missing = flags.filter((f) => !state.role.flags.includes(f));
    if (missing.length) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Your role does not allow this.', missing });
    }
    return true;
  }
}
