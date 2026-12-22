// The one answer the site gives by code: a file that isn't there. Cloudflare
// runs this only for an address no file of the build answers, so every real
// file stays free and unlimited, with _headers' rules. It is here because
// those rules go by address, not by whether the file exists, and a missing
// file's answer must be kept by nobody. _headers doesn't apply to what code
// answers, so the security headers are written out again;
// .github/scripts/test_cloudflare.py holds the two lists equal, and this file
// to exactly this: it reads nothing of the request and calls nothing.
export default {
  fetch() {
    return new Response("Not found\n", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()",
        "Strict-Transport-Security": "max-age=31536000",
      },
    });
  },
};
