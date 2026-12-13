const PRICING_TERMS =
  /\b(?:costs?|priced at|starting at|per user|per seat|monthly price|annual price|plan price|pricing|price)\b/i;

const CURRENCY_AMOUNT =
  /(?:[$₹€£]\s?\d|\b(?:USD|INR|EUR|GBP)\s?\d)/i;

export function isPricingClaim(text: string): boolean {
  return PRICING_TERMS.test(text) || CURRENCY_AMOUNT.test(text);
}
