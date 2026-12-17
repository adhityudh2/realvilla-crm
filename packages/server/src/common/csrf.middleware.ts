import { ForbiddenException, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * The session lives in a cookie, so state-changing requests must carry a custom header.
 * Browsers do not let other sites send custom headers without passing CORS, which only allows our front end.
 * Webhooks from outside (e.g. Sanity) use their own signed routes under /api/webhooks and skip this check.
 */
@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (safe || req.path.startsWith('/api/webhooks') || req.originalUrl.startsWith('/api/webhooks') || req.originalUrl.startsWith('/api/public')) return next();
    if (req.headers['x-requested-with'] !== 'realvilla-crm') {
      throw new ForbiddenException({ code: 'CSRF', message: 'Missing request header.' });
    }
    next();
  }
}
