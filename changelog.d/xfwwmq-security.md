fix

- Security hunt 2026-12-11 (private bug-reports#8): a live design link now asks "Join or Not now" before joining (the address alone never joins anyone); names and another kernel release are taken from the server and the pen holder's steps, never from presence a member could fake; the Cloudflare host's _headers add frame-ancestors, X-Frame-Options, COOP, Permissions-Policy and HSTS, kept in step by test_cloudflare.py and check-site.mjs.

public:
- Security improvements.
