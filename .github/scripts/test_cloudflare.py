"""The live site's Cloudflare set-up: python3 -m unittest discover -s .github/scripts

The site is static files on a Worker (.github/cloudflare/wrangler.jsonc) whose
header and path rules are the build's _headers and _redirects
(apps/fission/public/). What a mistake there costs is silent until a visitor
hits it, so the rules that matter are checked here:
- every file is served at its own name: html_handling "none", or /index.html
  and /privacy.html become redirects, and the offline worker (which keeps
  both) can't answer a page load with a redirected answer, so offline mode
  breaks (seen with wrangler dev on 2026-12-10: ERR_FAILED opening the app
  with no network);
- the root is answered with index.html itself (_redirects "/ /index.html 200"),
  since html_handling "none" leaves "/" a 404;
- a missing file is a real 404 (not_found_handling "none"): never index.html,
  which an old tab asking for last build's chunk would keep for a year;
- only assets/ (named by content) is kept a year; nothing else gets a
  Cache-Control rule, so index.html and the workers keep Cloudflare's
  "max-age=0, must-revalidate";
- every page carries the security headers a <meta> can't give (security hunt
  2026-12-11 E4): no framing by another site (CSP frame-ancestors 'none' and
  X-Frame-Options DENY), a cross-origin opener cut off (so a page that opened
  ours can't steer it), cross-origin isolation (COOP same-origin with COEP
  require-corp, 2026-12-17: shared memory for the kernel's threads), camera,
  microphone and location refused, HTTPS kept;
- the only code of ours there is missing.js, run only for an address with no
  file: it answers 404, kept by nobody, with the same security headers, and
  reads nothing of the request and calls nothing;
- the site has one address: no workers.dev copy, no preview addresses;
- wrangler is pinned exactly by
  its own lock file, which the deploy installs with npm ci --ignore-scripts.
.github/cloudflare/check-site.mjs checks a deployed copy in a real browser."""

import json
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CLOUDFLARE = os.path.join(ROOT, ".github", "cloudflare")
PUBLIC = os.path.join(ROOT, "apps", "fission", "public")
PAGES_YML = os.path.join(ROOT, ".github", "workflows", "pages.yml")


def jsonc(text):
    """JSON with // comments (wrangler.jsonc); no string here holds //."""
    return json.loads(re.sub(r"^\s*//.*$|\s//.*$", "", text, flags=re.M))


def header_rules(text):
    """{path pattern: [(name lower-cased, value)]} from a _headers file."""
    rules, path = {}, None
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            path = line.strip()
            rules[path] = []
        else:
            name, _, value = line.strip().partition(":")
            rules[path].append((name.strip().lower(), value.strip()))
    return rules


# The HTML pages: asked about on every load like the rest, and never rewritten
# by Cloudflare (its automatic Web Analytics injected another site's script
# into index.html on 2026-12-17).
PAGES = ("/", "/index.html", "/privacy.html")
PAGE_CACHE = "public, max-age=0, must-revalidate, no-transform"
PAGE_LINES = "".join(f"{p}\n  Cache-Control: {PAGE_CACHE}\n" for p in PAGES)


def missing_headers(script):
    """{name lower-cased: value} of the headers missing.js writes."""
    return {k.lower(): v for k, v in re.findall(r'^\s+"([A-Za-z-]+)": "([^"]*)",$', script, flags=re.M)}


def script_problems(script):
    """What is wrong with missing.js, as plain lines (none: [])."""
    out = []
    code = re.sub(r"^\s*//.*$", "", script, flags=re.M)
    # With its header lines taken out, the code is exactly this and nothing more.
    bare = re.sub(r"\s+", " ", re.sub(r'^\s+"[A-Za-z-]+": "[^"]*",$', "", code, flags=re.M)).strip()
    if bare != 'export default { fetch() { return new Response("Not found\\n", { status: 404, headers: { }, }); }, };':
        out.append("missing.js does more than answer 404")
    wanted = dict(SECURITY, **{"x-content-type-options": "nosniff", "cache-control": "no-store", "content-type": "text/plain; charset=utf-8"})
    found = missing_headers(script)
    for name in sorted(wanted.keys() | found.keys()):
        if wanted.get(name) != found.get(name):
            out.append(f"missing.js sends {name}: {found.get(name)}, not {wanted.get(name)}")
    return out


def problems(config, headers, redirects):
    """What is wrong with the three files' contents, as plain lines (none: [])."""
    out = []
    assets = config.get("assets", {})
    if config.get("main") != "missing.js":
        out.append(f"main is {config.get('main')!r}: the only code there is missing.js")
    if config.get("workers_dev") is not False or config.get("preview_urls") is not False:
        out.append("workers_dev and preview_urls must be false: the site has one address")
    for name in sorted(config.keys() - {"name", "compatibility_date", "main", "assets", "workers_dev", "preview_urls"}):
        out.append(f"wrangler.jsonc has {name}, which the site doesn't need")
    if assets.get("directory") != "../../apps/fission/dist":
        out.append(f"assets.directory is {assets.get('directory')!r}, not the built app")
    if assets.get("html_handling") != "none":
        out.append(f"html_handling is {assets.get('html_handling')!r}: /index.html and /privacy.html would redirect")
    if assets.get("not_found_handling", "none") != "none":
        out.append(f"not_found_handling is {assets.get('not_found_handling')!r}: a missing file must be a 404")
    if assets.get("run_worker_first"):
        out.append("run_worker_first: every file would count towards the daily limit, and _headers be skipped")
    lines = [l.split() for l in redirects.splitlines() if l.strip() and not l.lstrip().startswith("#")]
    if ["/", "/index.html", "200"] not in lines:
        out.append("_redirects does not answer / with index.html (200)")
    for rule in lines:
        if rule != ["/", "/index.html", "200"]:
            out.append(f"_redirects has another rule: {' '.join(rule)}")
    rules = header_rules(headers)
    for path, pairs in rules.items():
        for name, value in pairs:
            if name == "cache-control" and path != "/assets/*" and not (path in PAGES and value == PAGE_CACHE):
                out.append(f"_headers sets Cache-Control on {path}; only /assets/* may (the rest must ask on every load)")
            if name.startswith("!"):
                out.append(f"_headers removes {name[1:].strip()} on {path}")
    if ("cache-control", "public, max-age=31536000, immutable") not in rules.get("/assets/*", []):
        out.append("/assets/* is not kept a year (public, max-age=31536000, immutable)")
    for page in PAGES:
        if ("cache-control", PAGE_CACHE) not in rules.get(page, []):
            out.append(f"{page} is not {PAGE_CACHE} (Cloudflare would rewrite the page)")
    if ("x-content-type-options", "nosniff") not in rules.get("/*", []):
        out.append("/* lacks X-Content-Type-Options: nosniff")
    every = dict(rules.get("/*", []))
    for name, value in SECURITY.items():
        if every.get(name) != value:
            out.append(f"/* lacks {name}: {value}")
    return out


# The security headers every answer carries (hunt 2026-12-11 E4), exactly. The page's own CSP stays in index.html's
# <meta>; a header CSP adds to it (both apply), so this one only says who may frame the page.
SECURITY = {
    "content-security-policy": "frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()",
    "strict-transport-security": "max-age=31536000",
    "referrer-policy": "strict-origin-when-cross-origin",
}
SECURITY_LINES = "".join(f"  {k}: {v}\n" for k, v in SECURITY.items())


def read(path):
    with open(path) as f:
        return f.read()


GOOD = dict(
    config={"name": "s", "main": "missing.js", "workers_dev": False, "preview_urls": False, "assets": {"directory": "../../apps/fission/dist", "html_handling": "none", "not_found_handling": "none"}},
    headers="/*\n  X-Content-Type-Options: nosniff\n" + SECURITY_LINES + "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n" + PAGE_LINES,
    redirects="# c\n/ /index.html 200\n",
)


class RulesTest(unittest.TestCase):
    def test_the_real_files_have_no_problems(self):
        found = problems(jsonc(read(os.path.join(CLOUDFLARE, "wrangler.jsonc"))), read(os.path.join(PUBLIC, "_headers")), read(os.path.join(PUBLIC, "_redirects")))
        self.assertEqual(found, [])

    def test_a_good_set_passes(self):
        self.assertEqual(problems(**GOOD), [])

    def test_each_break_is_named(self):
        def broken(**change):
            parts = dict(GOOD, config=json.loads(json.dumps(GOOD["config"])))
            for key, value in change.items():
                if key in ("headers", "redirects"):
                    parts[key] = value
                else:
                    parts["config"]["assets"][key] = value
            return problems(**parts)

        self.assertEqual(broken(html_handling="auto-trailing-slash"), ["html_handling is 'auto-trailing-slash': /index.html and /privacy.html would redirect"])
        self.assertEqual(broken(not_found_handling="single-page-application"), ["not_found_handling is 'single-page-application': a missing file must be a 404"])
        self.assertEqual(broken(directory="dist"), ["assets.directory is 'dist', not the built app"])
        self.assertEqual(broken(run_worker_first=True), ["run_worker_first: every file would count towards the daily limit, and _headers be skipped"])
        self.assertEqual(broken(redirects="/ /index.html 301\n"), ["_redirects does not answer / with index.html (200)", "_redirects has another rule: / /index.html 301"])
        self.assertEqual(broken(redirects="/ /index.html 200\n/* /index.html 200\n"), ["_redirects has another rule: /* /index.html 200"])
        self.assertEqual(
            broken(headers=GOOD["headers"] + "/offline-sw.js\n  Cache-Control: max-age=3600\n"),
            ["_headers sets Cache-Control on /offline-sw.js; only /assets/* may (the rest must ask on every load)"],
        )
        self.assertEqual(broken(headers="/*\n  X-Content-Type-Options: nosniff\n" + SECURITY_LINES + "/assets/*\n  Cache-Control: public, max-age=3600\n" + PAGE_LINES), ["/assets/* is not kept a year (public, max-age=31536000, immutable)"])
        self.assertEqual(broken(headers="/*\n" + SECURITY_LINES + "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n" + PAGE_LINES), ["/* lacks X-Content-Type-Options: nosniff"])
        # Each security header missing, or loosened, is named.
        for name, value in SECURITY.items():
            without = "".join(f"  {k}: {v}\n" for k, v in SECURITY.items() if k != name)
            self.assertEqual(broken(headers="/*\n  X-Content-Type-Options: nosniff\n" + without + "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n" + PAGE_LINES), [f"/* lacks {name}: {value}"])
        loose = GOOD["headers"].replace("frame-ancestors 'none'", "frame-ancestors *").replace("x-frame-options: DENY", "x-frame-options: SAMEORIGIN")
        self.assertEqual(broken(headers=loose), ["/* lacks content-security-policy: frame-ancestors 'none'", "/* lacks x-frame-options: DENY"])
        # The old popup-friendly COOP, or credentialless COEP (Safari has none), leave the page not isolated.
        old = GOOD["headers"].replace("cross-origin-opener-policy: same-origin\n", "cross-origin-opener-policy: same-origin-allow-popups\n").replace("require-corp", "credentialless")
        self.assertEqual(broken(headers=old), ["/* lacks cross-origin-opener-policy: same-origin", "/* lacks cross-origin-embedder-policy: require-corp"])
        config = dict(GOOD["config"], main="src/index.js")
        self.assertEqual(problems(config, GOOD["headers"], GOOD["redirects"]), ["main is 'src/index.js': the only code there is missing.js"])
        without = {k: v for k, v in GOOD["config"].items() if k != "main"}
        self.assertEqual(problems(without, GOOD["headers"], GOOD["redirects"]), ["main is None: the only code there is missing.js"])
        for name in ("workers_dev", "preview_urls"):
            self.assertEqual(problems(dict(GOOD["config"], **{name: True}), GOOD["headers"], GOOD["redirects"]), ["workers_dev and preview_urls must be false: the site has one address"])
        # Left out, workers_dev is on by default when there is no route: it must be said.
        unsaid = {k: v for k, v in GOOD["config"].items() if k != "workers_dev"}
        self.assertEqual(problems(unsaid, GOOD["headers"], GOOD["redirects"]), ["workers_dev and preview_urls must be false: the site has one address"])
        self.assertEqual(problems(dict(GOOD["config"], vars={"A": "b"}), GOOD["headers"], GOOD["redirects"]), ["wrangler.jsonc has vars, which the site doesn't need"])

    def test_the_missing_file_answer(self):
        script = read(os.path.join(CLOUDFLARE, "missing.js"))
        self.assertEqual(script_problems(script), [])
        self.assertEqual(script_problems(script.replace('"no-store"', '"public, max-age=31536000"')), ["missing.js sends cache-control: public, max-age=31536000, not no-store"])
        self.assertEqual(script_problems(script.replace('        "X-Frame-Options": "DENY",\n', "")), ["missing.js sends x-frame-options: None, not DENY"])
        self.assertEqual(script_problems(script.replace("fetch() {", "fetch(request) {")), ["missing.js does more than answer 404"])
        self.assertEqual(script_problems(script + 'import "./more.js";\n'), ["missing.js does more than answer 404"])

    def test_pages_must_forbid_rewriting(self):
        no_index = GOOD["headers"].replace(f"/index.html\n  Cache-Control: {PAGE_CACHE}\n", "")
        self.assertEqual(problems(GOOD["config"], no_index, GOOD["redirects"]), [f"/index.html is not {PAGE_CACHE} (Cloudflare would rewrite the page)"])
        rewritable = GOOD["headers"].replace(f"/\n  Cache-Control: {PAGE_CACHE}\n", "/\n  Cache-Control: public, max-age=0, must-revalidate\n", 1)
        self.assertEqual(
            problems(GOOD["config"], rewritable, GOOD["redirects"]),
            ["_headers sets Cache-Control on /; only /assets/* may (the rest must ask on every load)", f"/ is not {PAGE_CACHE} (Cloudflare would rewrite the page)"],
        )

    def test_jsonc_comments_are_dropped(self):
        self.assertEqual(jsonc('// top\n{\n  // inside\n  "a": 1 // after\n}\n'), {"a": 1})


class DeployTest(unittest.TestCase):
    def test_wrangler_is_pinned_exactly_by_its_lock_file(self):
        wanted = json.loads(read(os.path.join(CLOUDFLARE, "package.json")))["devDependencies"]["wrangler"]
        self.assertRegex(wanted, r"^\d+\.\d+\.\d+$", "an exact version, never a range")
        locked = json.loads(read(os.path.join(CLOUDFLARE, "package-lock.json")))["packages"]
        self.assertEqual(locked["node_modules/wrangler"]["version"], wanted)
        for name, entry in locked.items():
            if name and not entry.get("link"):
                self.assertTrue(entry.get("integrity", "").startswith("sha512-"), f"{name} has no sha512 in the lock file")

    def test_the_deploy_installs_from_the_lock_and_sends_the_pages_build(self):
        text = read(PAGES_YML)
        job = text.split("\n  cloudflare:\n", 1)[1]
        self.assertIn("    needs: build\n", job)
        self.assertIn("          name: github-pages\n", job, "the same artifact GitHub Pages publishes")
        self.assertIn("npm ci --ignore-scripts", job)
        self.assertIn("npx --no-install wrangler deploy", job)
        self.assertNotIn("npm install", job)
        # The environment holding the keys is named "cloudfare" in the settings (Ben 2026-12-11).
        self.assertIn("      name: cloudfare\n", job)


if __name__ == "__main__":
    unittest.main()
