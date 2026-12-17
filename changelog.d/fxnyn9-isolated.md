none

- The live site (Cloudflare) is now cross-origin isolated: COOP same-origin and COEP require-corp in apps/fission/public/_headers, so a later kernel can share memory between CPU cores (Ben, 17 Dec). Sign-in is a redirect and links open noopener, so nothing else changes; the GitHub Pages mirror can't send headers and stays as it is. test_cloudflare.py and check-site.mjs hold the new values, and check-site.mjs now checks the page, and the page the offline worker gives, really are isolated.

public: none
