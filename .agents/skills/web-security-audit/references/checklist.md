# Web Security Review Checklist

Use this only when you need a compact checklist while reviewing a repo. Do not paste it back to the user verbatim unless they ask for a checklist.

## App Boundaries

- What routes, APIs, forms, uploads, admin panels, and authenticated surfaces exist?
- Where does untrusted input enter the system?
- Where is user-controlled content rendered back into HTML or scripts?

## Auth And Session

- Check login, signup, password reset, MFA, and session refresh flows.
- Verify authorization checks on server routes and API handlers, not just in the client.
- Inspect cookie flags, token storage, token lifetime, logout invalidation, and privilege transitions.

## Input, Output, And Client-Side Sinks

- Look for `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, `new Function`, untrusted markdown rendering, and unsanitized rich text.
- Check templating and serialization boundaries for reflected or stored XSS risk.
- Confirm server-side validation for IDs, roles, query params, path params, and JSON bodies.

## CSRF And State Changes

- Review state-changing forms and requests.
- Verify CSRF tokens, same-site cookie settings, origin checks, or another deliberate anti-CSRF strategy.
- Flag POST/PUT/PATCH/DELETE endpoints that appear callable from a browser session without CSRF protection.

## Headers And Browser Policy

- Check Content-Security-Policy, frame protections, Referrer-Policy, Permissions-Policy, and HSTS.
- Inspect CORS rules, allowed origins, credential handling, and debug headers.
- Note production exposure of `Server` or `X-Powered-By`.

## Data Handling

- Review file uploads, content-type checks, file size limits, extension checks, storage ACLs, and path handling.
- Look for secrets in client bundles, environment files, CI config, or example configs.
- Inspect logging for PII, tokens, or stack traces exposed to users.

## Correlating Extension Output

- Match runtime findings to the component, template, middleware, or route that caused them.
- Treat DOM heuristics as leads that need code confirmation.
- Use crawled pages to focus on the highest-value routes first.
