/** Kesalahan aplikasi lokal dengan bentuk yang sama seperti respons error API lama. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown, fallback = 'Terjadi kesalahan. Silakan coba lagi.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function validationError(fields: Record<string, string>): ApiError {
  return new ApiError(
    422,
    'validation_error',
    'Data yang dikirim tidak valid. Periksa kembali isian Anda.',
    fields,
  );
}
