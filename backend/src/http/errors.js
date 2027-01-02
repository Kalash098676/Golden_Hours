import { RuleError } from '../core/errors.js';
import { describeError, logLine, routeOf } from './requestLog.js';

/** An error that is safe to show to the client. */
export class HttpError extends Error {
  /** @param {object} [details]  more fields for the page */
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFound(req, res, next) {
  next(new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

// Express recognises error handlers by their four parameters.
export const errorHandler = (onServerError = () => {}, write = console.error) => (error, req, res, next) => {
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: { ...error.details, code: error.code, message: error.message } });
  }
  if (error instanceof RuleError) {
    return res.status(409).json({ error: { code: error.code, message: error.message } });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Body is not valid JSON' } });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Body is too large' } });
  }
  if (error.type === 'encoding.unsupported') {
    return res.status(415).json({ error: { code: 'BAD_ENCODING', message: 'Body has an encoding that is not accepted' } });
  }
  if (error.type === 'request.aborted') return res.end(); // the visitor has left, and that is no error of the server
  // Full details stay in the server log. The number of the request leads from a complaint to the right lines there.
  logLine('error', 'REQUEST FAILED', { id: req.id, method: req.method, route: routeOf(req), error: describeError(error) }, write);
  onServerError();
  res.status(500).json({ error: { code: 'INTERNAL', message: `Something went wrong. Error code: ${req.id}` } });
};
