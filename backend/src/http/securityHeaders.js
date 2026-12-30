// This server sends only data, never a page. So a browser may run nothing from
// it, show it in no frame, and keep no copy of it.

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

/** @param {boolean} https  only then may the browser be told to never use http again */
export function securityHeaders({ https }) {
  const headers = { ...HEADERS, ...(https && { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }) };
  return (req, res, next) => {
    res.set(headers);
    next();
  };
}
