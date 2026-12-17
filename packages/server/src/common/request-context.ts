import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AccessContext, PermissionFlag } from '@realvilla/shared';
import type { Request } from 'express';
import type { Role, Session, User } from '../entities';

export interface AuthState {
  user: User;
  role: Role;
  session: Session;
  access: AccessContext;
}

export interface RequestWithAuth extends Request {
  auth?: AuthState;
}

export const IS_PUBLIC = 'isPublic';
/** Route needs no signed-in user. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const REQUIRED_FLAGS = 'requiredFlags';
/** Route needs every listed role flag. */
export const RequireFlags = (...flags: PermissionFlag[]) => SetMetadata(REQUIRED_FLAGS, flags);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthState => {
  const req = ctx.switchToHttp().getRequest<RequestWithAuth>();
  if (!req.auth) throw new Error('Auth state missing on a protected route');
  return req.auth;
});

export interface RequestMeta {
  ip: string;
  userAgent: string;
}

export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return { ip: req.ip ?? '', userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) };
});
