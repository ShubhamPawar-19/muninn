import assert from "node:assert/strict";
import test from "node:test";

import { isPricingClaim } from "./pricing";

test("detects pricing terminology", () => {
  assert.equal(isPricingClaim("The plan costs $20."), true);
  assert.equal(isPricingClaim("Pricing starts at $10."), true);
  assert.equal(isPricingClaim("The annual price is negotiable."), true);
});

test("detects supported currency symbols", () => {
  assert.equal(isPricingClaim("₹1999 per month"), true);
  assert.equal(isPricingClaim("€25 per user"), true);
  assert.equal(isPricingClaim("£15 monthly"), true);
  assert.equal(isPricingClaim("$20 monthly"), true);
});

test("detects currency codes", () => {
  assert.equal(isPricingClaim("USD 20 per month"), true);
  assert.equal(isPricingClaim("INR 1999 monthly"), true);
  assert.equal(isPricingClaim("EUR 25 annually"), true);
  assert.equal(isPricingClaim("GBP 15 per seat"), true);
});

test("does not classify ordinary feature claims as pricing", () => {
  assert.equal(isPricingClaim("The CRM supports automation."), false);
  assert.equal(isPricingClaim("The product supports 20 users."), false);
});
