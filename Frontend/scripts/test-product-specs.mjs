// Run from the repository root with Node 22.18+:
// node --test Frontend/scripts/test-product-specs.mjs
// The real Golden description generator and catalog fixtures are entirely offline.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { productSpecs } from "../src/lib/productFacts.ts";

const require = createRequire(import.meta.url);
const { heavyBodyAbout } = require("../../Backend/scripts/golden-colors.js");
const { colors } = require("../../Backend/data/golden-heavy-body.json");

const facts = (description) => productSpecs({ description });

for (const [name, color] of Object.entries(colors)) {
  test(`Golden Heavy Body: ${name}`, () => {
    const description = heavyBodyAbout({ name, ...color });
    const expected = [
      ["נפח", "59 מ״ל"],
      ["סדרה", color.series],
      ["פיגמנטים", color.pigments],
      ["אטימות", color.opacity],
      ["עמידות לאור", color.lightfastness],
      ["גימור", color.sheen],
    ]
      .filter(([, value]) => value)
      .map(([label, value]) => ({ label, value: String(value) }));

    assert.deepEqual(facts(description), expected);
  });
}

test("legacy plain-text specification parsing is unchanged", () => {
  assert.deepEqual(facts("סדרה: 4 | אטימות: שקוף | פיגמנט: PY35 | גימור: חצי מבריק"), [
    { label: "סדרה", value: "4" },
    { label: "אטימות", value: "שקוף" },
    { label: "פיגמנטים", value: "PY35" },
    { label: "גימור", value: "חצי מבריק" },
  ]);
});

test("paragraphs and inline markup don't contaminate facts", () => {
  assert.deepEqual(facts('<p dir="rtl">סדרה: <strong>4</strong></p><p>גימור: <b>מבריק</b></p>'), [
    { label: "סדרה", value: "4" },
    { label: "גימור", value: "מבריק" },
  ]);
});

test("a long prose description is not mistaken for a finish or volume", () => {
  assert.deepEqual(facts("<p>נפח: 400 מ״ל. כל בקבוקון מכיל צבע איכותי.</p>"), []);
});

test("empty and missing descriptions have no facts", () => {
  assert.deepEqual(facts(""), []);
  assert.deepEqual(facts(undefined), []);
});
