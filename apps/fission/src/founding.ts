/**
 * The founding licence in the account window: paid once and it never runs out. What is for sale, how many are left and
 * the price all come from the account service (founding_offer in the database), so the app never states its own.
 * Kept to testers like the other offers while payments are in test mode (payments-switch.ts).
 */
import type { FoundingOffer, Plan } from "@fission/account";

/** What the licence includes, in one line. */
const GIVES = "Everything in Pro except the hosted AI.";

/** The lines for someone whose plan is the licence. */
export const FOUNDER_WORDS = ["Paid once, yours to keep. There is nothing to renew.", `${GIVES} Pro's features are on their way, so for now this shows a badge.`];

/** For someone whose Pro is still running and who also has the licence. */
export const FOUNDER_AFTER_PRO = "You also have the founding licence. It takes over when your paid Pro time ends.";

/** Added to the question before an account is deleted, for someone who has the licence. */
export const FOUNDER_DELETE_WORDS = "Your founding licence belongs to this account and goes with it. It can't be moved to another account.";

export interface OfferWords {
  readonly lines: readonly string[];
  /** The button's words, or null when there is nothing to buy. */
  readonly buy: string | null;
}

/** The offer as this person should read it, or null when there is none to show them. */
export function foundingWords(o: FoundingOffer, plan: Plan["plan"], cancels: boolean, testMode: boolean): OfferWords | null {
  if (!o.open || o.yours || plan === "founding" || plan === "team") return null;
  if (o.left === 0) return { lines: ["Every place is taken or being paid for right now. If someone doesn't finish, a place opens again within about half an hour."], buy: null };
  const lines = [`${o.price}, paid once, and it never runs out. ${GIVES}`, `${o.left} left. It belongs to this account and can't be moved to another.`];
  if (plan !== "free" && !cancels) lines.push(`Your ${plan === "pro" ? "Pro" : "Supporter"} payments stop: you keep it until the end of the time you've paid for, and you aren't charged for it again.`);
  if (testMode) lines.push("Test mode: no real money is taken. Pay with Stripe's test card 4242 4242 4242 4242, any future date and any CVC.");
  return { lines, buy: `Buy the founding licence: ${o.price}` };
}

/** What to say when Stripe's page couldn't be opened, from the offer as it is now; null: the usual words. */
export function whyNotSold(o: FoundingOffer): string | null {
  if (o.yours) return "You already have the founding licence.";
  if (!o.open) return "The founding licence isn't for sale any more. Nothing was charged.";
  return o.left === 0 ? "Someone else just took the last place. Nothing was charged." : null;
}
