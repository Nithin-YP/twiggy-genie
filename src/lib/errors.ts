export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class SecondConfirmationRequiredError extends AppError {
  readonly stage2Code: string | null;
  readonly confirmationId: string;
  readonly total: number;
  constructor(confirmationId: string, total: number, stage2Code: string | null, message = "This order is above ₹2,000. Please confirm again to place it.") {
    super("SECOND_CONFIRMATION_REQUIRED", message, 409, { confirmationId, total, stage2Code });
    this.name = "SecondConfirmationRequiredError";
    this.confirmationId = confirmationId;
    this.total = total;
    this.stage2Code = stage2Code;
  }
}

export function notFound(what = "Resource"): AppError {
  return new AppError("NOT_FOUND", what + " not found", 404);
}
export function conflict(code: string, message: string, details?: unknown): AppError {
  return new AppError(code, message, 409, details);
}
export function validationError(message: string, details?: unknown): AppError {
  return new AppError("VALIDATION_ERROR", message, 400, details);
}
export function unauthorized(message = "Authentication required"): AppError {
  return new AppError("UNAUTHORIZED", message, 401);
}
export function forbidden(message = "You do not have permission to do that"): AppError {
  return new AppError("FORBIDDEN", message, 403);
}