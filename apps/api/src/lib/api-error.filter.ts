import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    if (response.headersSent) {
      response.destroy();
      return;
    }

    const parsed = exception as { type?: string } | null;
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : parsed?.type === 'entity.parse.failed'
        ? HttpStatus.BAD_REQUEST
        : parsed?.type === 'entity.too.large'
          ? HttpStatus.PAYLOAD_TOO_LARGE
          : HttpStatus.INTERNAL_SERVER_ERROR;
    const requestId = http.getRequest<Request>().id;
    const body = exception instanceof HttpException ? exception.getResponse() : undefined;
    const details = typeof body === 'object' ? body as Record<string, unknown> : {};
    if (status >= 500 && !(exception instanceof HttpException)) {
      this.logger.error(`Request ${requestId} failed`, exception instanceof Error ? exception.stack : undefined);
    }

    const message = typeof body === 'string' ? body : details.message;
    const fallback = status === 400 ? 'Invalid request body'
      : status === 413 ? 'Request body is too large' : 'Internal server error';
    const fields = details.fields ?? (Array.isArray(message) ? { body: message } : undefined);
    response.status(status).json({
      code: details.code ?? HttpStatus[status] ?? 'HTTP_ERROR',
      message: typeof message === 'string' ? message : fallback,
      requestId,
      ...(fields !== undefined ? { fields } : {}),
    });
  }
}
