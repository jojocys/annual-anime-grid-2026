import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: any = { error: 'internal_error', message: 'Internal Server Error' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body = typeof r === 'object' ? { error: 'http_error', ...(r as object) } : { error: 'http_error', message: r };
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        body = { error: 'unique_violation', meta: exception.meta };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = { error: 'not_found' };
      } else {
        status = HttpStatus.BAD_REQUEST;
        body = { error: 'db_error', code: exception.code };
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.stack);
      body = process.env.NODE_ENV === 'production'
        ? { error: 'unhandled', message: 'Internal Server Error' }
        : { error: 'unhandled', message: exception.message };
    }

    res.status(status).json(body);
  }
}
