import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ErrorMessages,
  ErrorCodes,
} from '../constants/error-messages.constants';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string = ErrorMessages.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCodes.INTERNAL_SERVER_ERROR;
    let details: Record<string, unknown> = {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object') {
        const responseObj = exceptionResponse as Record<string, unknown>;
        message = (responseObj.message as string) || message;
        details = (responseObj.details as Record<string, unknown>) || details;

        // Handle validation errors
        if (Array.isArray(responseObj.message)) {
          message = ErrorMessages.VALIDATION_FAILED;
          details = { errors: responseObj.message };
        }
      }

      code = this.getErrorCode(status, message);
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    // Validation messages name the field and the rule ("items.0.otherName must
    // be shorter than…"), never the submitted value, so they're safe to log and
    // they're the only way to tell which field a host tripped over.
    const validationErrors = Array.isArray(details.errors)
      ? ` - Fields: ${(details.errors as unknown[]).map(String).join('; ')}`
      : '';

    // Log the error
    this.logger.error(
      `${request.method} ${request.url} - Status: ${status} - Code: ${code} - Message: ${message}${validationErrors}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    response.status(status).json({
      success: false,
      error: {
        code,
        message,
        details,
      },
      timestamp: new Date().toISOString(),
    });
  }

  private getErrorCode(status: number, message: string): string {
    // Convert status code to snake_case error code
    const statusToCode: Record<number, string> = {
      400: ErrorCodes.BAD_REQUEST,
      401: ErrorCodes.UNAUTHORIZED,
      403: ErrorCodes.FORBIDDEN,
      404: ErrorCodes.NOT_FOUND,
      409: ErrorCodes.CONFLICT,
      422: ErrorCodes.UNPROCESSABLE_ENTITY,
      429: ErrorCodes.TOO_MANY_REQUESTS,
      500: ErrorCodes.INTERNAL_SERVER_ERROR,
    };

    let code = statusToCode[status] || ErrorCodes.INTERNAL_SERVER_ERROR;

    // Map specific error messages to error codes
    const messageToCode: Record<string, string> = {
      [ErrorMessages.AUTH_INVALID_CREDENTIALS]:
        ErrorCodes.AUTH_INVALID_CREDENTIALS,
      [ErrorMessages.AUTH_INVALID_TOKEN]: ErrorCodes.AUTH_INVALID_TOKEN,
      [ErrorMessages.AUTH_TOKEN_EXPIRED]: ErrorCodes.AUTH_TOKEN_EXPIRED,
      [ErrorMessages.AUTH_TOKEN_REUSE_DETECTED]:
        ErrorCodes.AUTH_TOKEN_REUSE_DETECTED,
      [ErrorMessages.AUTH_USER_NOT_FOUND]: ErrorCodes.AUTH_USER_NOT_FOUND,
      [ErrorMessages.AUTH_EMAIL_ALREADY_EXISTS]:
        ErrorCodes.AUTH_EMAIL_ALREADY_EXISTS,
      [ErrorMessages.AUTH_PHONE_ALREADY_EXISTS]:
        ErrorCodes.AUTH_PHONE_ALREADY_EXISTS,
      [ErrorMessages.AUTH_WEAK_PASSWORD]: ErrorCodes.AUTH_WEAK_PASSWORD,
      [ErrorMessages.AUTH_INVALID_OTP]: ErrorCodes.AUTH_INVALID_OTP,
      [ErrorMessages.AUTH_OTP_EXPIRED]: ErrorCodes.AUTH_OTP_EXPIRED,
      [ErrorMessages.AUTH_OTP_TOO_MANY_ATTEMPTS]:
        ErrorCodes.AUTH_OTP_TOO_MANY_ATTEMPTS,
      [ErrorMessages.AUTH_EMAIL_NOT_VERIFIED]:
        ErrorCodes.AUTH_EMAIL_NOT_VERIFIED,
      [ErrorMessages.AUTH_PHONE_NOT_VERIFIED]:
        ErrorCodes.AUTH_PHONE_NOT_VERIFIED,
      [ErrorMessages.AUTH_ACCOUNT_SUSPENDED]: ErrorCodes.AUTH_ACCOUNT_SUSPENDED,
      [ErrorMessages.AUTH_NOT_VERIFIED]: ErrorCodes.AUTH_NOT_VERIFIED,
      [ErrorMessages.HOST_PROFILE_AGE_RESTRICTION]:
        ErrorCodes.HOST_PROFILE_AGE_RESTRICTION,
      [ErrorMessages.HOST_PROFILE_BACKGROUND_CHECK_CONSENT_REQUIRED]:
        ErrorCodes.HOST_PROFILE_BACKGROUND_CHECK_CONSENT_REQUIRED,
      [ErrorMessages.HOST_PROFILE_INVALID_FILE_TYPE]:
        ErrorCodes.HOST_PROFILE_INVALID_FILE_TYPE,
      [ErrorMessages.HOST_PROFILE_FILE_TOO_LARGE]:
        ErrorCodes.HOST_PROFILE_FILE_TOO_LARGE,
      [ErrorMessages.HOST_PROFILE_CHECKR_ALREADY_ACTIVE]:
        ErrorCodes.HOST_PROFILE_CHECKR_ALREADY_ACTIVE,
      [ErrorMessages.HOST_PROFILE_CHECKR_NOT_STARTED]:
        ErrorCodes.HOST_PROFILE_CHECKR_NOT_STARTED,
      [ErrorMessages.CANCELLATION_POLICY_PENDING_REVIEW]:
        ErrorCodes.CANCELLATION_POLICY_PENDING_REVIEW,
    };

    // Check if message matches any known error message
    for (const [msg, errorCod] of Object.entries(messageToCode)) {
      if (message === msg || message.includes(msg)) {
        code = errorCod;
        break;
      }
    }

    // Legacy fallback for string-based error codes
    if (
      message.includes('Invalid credentials') ||
      message.includes('INVALID_CREDENTIALS')
    ) {
      code = ErrorCodes.AUTH_INVALID_CREDENTIALS;
    } else if (
      message.includes('Token reuse') ||
      message.includes('TOKEN_REUSE')
    ) {
      code = ErrorCodes.AUTH_TOKEN_REUSE_DETECTED;
    } else if (message.includes('Password') && message.includes('weak')) {
      code = ErrorCodes.AUTH_WEAK_PASSWORD;
    } else if (message.includes('already exists')) {
      code = ErrorCodes.CONFLICT;
    } else if (message.includes('not found')) {
      code = ErrorCodes.NOT_FOUND;
    } else if (message.includes('expired')) {
      code = ErrorCodes.AUTH_TOKEN_EXPIRED;
    }

    return code;
  }
}
