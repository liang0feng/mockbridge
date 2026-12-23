export class AppError extends Error {
  constructor(message, { status = 400, code = 'APP_ERROR', detail } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function badRequest(message, code = 'BAD_REQUEST', detail) {
  return new AppError(message, { status: 400, code, detail });
}

export function notFound(message, code = 'NOT_FOUND') {
  return new AppError(message, { status: 404, code });
}

export function forbidden(message, code = 'FORBIDDEN') {
  return new AppError(message, { status: 403, code });
}

export function conflict(message, code = 'CONFLICT') {
  return new AppError(message, { status: 409, code });
}

export function unprocessable(message, code = 'UNPROCESSABLE', detail) {
  return new AppError(message, { status: 422, code, detail });
}
