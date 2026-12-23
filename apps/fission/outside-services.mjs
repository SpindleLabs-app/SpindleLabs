// Every service outside the person's device that SpindleLabs can contact, and
// the plain description the privacy page (public/privacy.html) must give it.
// The page names no companies or people (Ben, 11 Dec 2026): it describes each
// service (`page`) and says which country it is in. e2e/privacy.test.mjs fails
// when the app's source names an address that is in neither list below, when
// the page leaves out a service's description, or when a service's `name` shows
// up on the page, so the policy can't quietly fall behind the code. Add a
// service here and to the page in the same change.

/** Contacted: each `page` description must appear on the privacy page, and no `name`. */
export const CONTACTED = [
  { name: "Cloudflare", page: "our web host", hosts: ["spindlelabs.app"], why: "serves the site; browsers may tell it when a part of the site failed to load" },
  { name: "GitHub", page: "our code-hosting service", hosts: ["github.com", "github.io", "githubusercontent.com"], why: "the in-browser AI's code is downloaded from it; bug reports and feedback are kept there" },
  { name: "Hugging Face", page: "public AI model library", hosts: ["huggingface.co"], why: "the in-browser AI model's files, downloaded once when the person chooses it" },
  { name: "Anthropic", page: "online AI providers", hosts: ["api.anthropic.com"], why: "the AI assistant, only with the person's own key and after showing what is sent" },
  { name: "OpenAI", page: "online AI providers", hosts: ["api.openai.com"], why: "the AI assistant, only with the person's own key and after showing what is sent" },
  { name: "Supabase", page: "our database provider", hosts: ["supabase.co"], why: "Report a bug's and Feedback's service, only when the person presses Send (signed in or not); and the anonymous daily counts (Counting visits), unless turned off" },
  { name: "Ollama", page: "AI program you run on your own computer", hosts: ["localhost", "127.0.0.1"], why: "the AI assistant on the person's own computer, or one they name" },
];

/** Only while optional accounts are on (accounts.config.mjs): then the page must describe these too. */
export const ACCOUNT_SERVICES = [
  { name: "Supabase", page: "our database provider", hosts: ["supabase.co"], why: "keeps the account: sign-in, plan, email choice" },
  { name: "Google", page: "sign-in provider", hosts: ["accounts.google.com"], why: "the sign-in page the person chooses to use" },
  { name: "Stripe", page: "our payment provider", hosts: ["stripe.com"], why: "Pro's checkout and manage pages, only after the person chooses Upgrade or Manage" },
];

/** Addresses in the source that are never contacted, each with why. */
export const NOT_CONTACTED = [
  { host: "www.w3.org", why: "XML namespace names in SVG, never fetched" },
  { host: "schemas.microsoft.com", why: "XML namespace names inside an exported 3MF file (the 3MF format's own), never fetched" },
  { host: "schemas.openxmlformats.org", why: "XML package namespace names inside an exported 3MF file, never fetched" },
  { host: "example.com", why: "an example address shown as a hint" },
  { host: "192.168.1.50", why: "an example address shown as a hint (a computer the person names is asked first, and is Ollama)" },
  { host: "abcdefghijklmnopqrst.supabase.co", why: "an example address in a comment" },
];
