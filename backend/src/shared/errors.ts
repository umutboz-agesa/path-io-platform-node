export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
    Object.setPrototypeOf(this, AppError.prototype)
  }

  static notFound(message = 'Resource not found', details?: unknown) {
    return new AppError('NOT_FOUND', message, 404, details)
  }

  static badRequest(message = 'Bad request', details?: unknown) {
    return new AppError('BAD_REQUEST', message, 400, details)
  }

  static unauthorized(message = 'Unauthorized', details?: unknown) {
    return new AppError('UNAUTHORIZED', message, 401, details)
  }

  static forbidden(message = 'Forbidden', details?: unknown) {
    return new AppError('FORBIDDEN', message, 403, details)
  }

  static conflict(message = 'Conflict', details?: unknown) {
    return new AppError('CONFLICT', message, 409, details)
  }

  static internal(message = 'Internal server error', details?: unknown) {
    return new AppError('INTERNAL_ERROR', message, 500, details)
  }
}
