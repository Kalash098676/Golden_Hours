import { RuleError } from '../core/errors.js';

/** An error that is safe to show to the client. */
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function notFound(req, res, next) {
  next(new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// Express recognises error handlers by their four parameters.
export function errorHandler(error, req, res, next) {
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  if (error instanceof RuleError) {
    return res.status(409).json({ error: { code: 'NOT_POSSIBLE_NOW', message: error.message } });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Body is not valid JSON' } });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Body is too large' } });
  }
  console.error(error); // full details stay in the server log
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
