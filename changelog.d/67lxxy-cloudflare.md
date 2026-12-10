none

- The live site is also deployed to Cloudflare from main (an assets-only Worker: same build as GitHub Pages, header and path rules in _headers and _redirects, every file served at its own name so offline mode keeps working), ready for the domain to move there; GitHub Pages keeps serving until it does.
- A browser check for any deployed copy of the site (.github/cloudflare/check-site.mjs) and tests of the Cloudflare rules and the deploy job.

public: none
