// When the website and this server have different addresses, a browser asks
// whether the website may read our answers. Only listed websites get a yes.
// Logins travel in a header and not in a cookie, so no credentials are allowed.

export function allowOrigins(allowedOrigins) {
  return (req, res, next) => {
    res.vary('Origin');
    const origin = req.get('origin');
    if (!allowedOrigins.includes(origin)) return next();
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'X-Request-Id' });
    if (req.method !== 'OPTIONS') return next();
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Area',
      'Access-Control-Max-Age': '3600',
    });
    return res.sendStatus(204);
  };
}
