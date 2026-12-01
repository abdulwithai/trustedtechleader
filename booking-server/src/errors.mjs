/**
 * Error that maps directly onto an HTTP response.
 * `message` is safe to show to visitors; never put secrets or upstream bodies in it.
 */
export class ApiError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} code machine-readable error code
   * @param {string} message human-readable text
   * @param {Record<string, string>} [headers] extra response headers, e.g. retry-after
   */
  constructor(status, code, message, headers = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

/** Invalid request input (HTTP 400, code invalid_input). */
export class ValidationError extends ApiError {
  /** @param {string} message */
  constructor(message) {
    super(400, 'invalid_input', message);
    this.name = 'ValidationError';
  }
}
