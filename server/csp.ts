/**
 * The Content Security Policy: sent as a header by the server (app.ts) and, without
 * frame-ancestors, which a <meta> cannot carry, written into the website's page (vite.config.ts).
 */
export const CSP_RULES = [
  "default-src 'self'",
  "script-src 'self'",
  // React writes style attributes (column widths, positions); no inline <style> or scripts.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
]

export const CSP = CSP_RULES.join('; ')
