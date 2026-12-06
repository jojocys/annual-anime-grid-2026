import { Injectable, NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { I18nService } from '../i18n.service';

@Injectable()
export class LocaleMiddleware implements NestMiddleware {
  constructor(private readonly i18n: I18nService) {}

  use(req: Request & { locale?: any }, _res: Response, next: NextFunction) {
    const q = (req.query?.lang as string) || '';
    const header = req.headers['accept-language'];
    if (q) req.locale = this.i18n.parseAcceptLanguage(q);
    else req.locale = this.i18n.parseAcceptLanguage(header);
    next();
  }
}
