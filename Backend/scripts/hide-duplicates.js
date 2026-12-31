// Hide the second copy of products listed twice. The pairs (copy → the one that
// stays) live in Frontend/scripts/seo/duplicate-products.json, which
// generate-seo.mjs also reads: a hidden copy's address 301s to its twin.
//
// Hides (isActive: false), never deletes. A pair is skipped unless both products
// exist with the same name, series and price and the one that stays is visible.
// Idempotent: a second run finds nothing to do.
//
//   node scripts/hide-duplicates.js           # dry run against Atlas
//   node scripts/hide-duplicates.js --dump    # dry run against products-dump.json
//   node scripts/hide-duplicates.js --apply   # write
const mongoose = require("mongoose");
const path = require("path");
const fs = require("fs");
const Product = require("../models/products/product.model");
const PAIRS = require("../../Frontend/scripts/seo/duplicate-products.json");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const visible = (p) => p.isActive !== false && p.visible !== false;
const twins = (a, b) => a.name === b.name && a.third_level === b.third_level && a.price === b.price;

const main = async () => {
  const fromDump = process.argv.includes("--dump");
  const apply = process.argv.includes("--apply") && !fromDump;
  const ids = Object.entries(PAIRS).flat();

  let products;
  if (fromDump) {
    products = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "products-dump.json"), "utf8"));
  } else {
    if (!process.env.DB_URL) throw new Error("DB_URL is not set");
    await mongoose.connect(process.env.DB_URL);
    products = await Product.find({ _id: { $in: ids } }).lean();
  }
  const byId = new Map(products.map((p) => [String(p._id), p]));

  const hide = [];
  for (const [copyId, keepId] of Object.entries(PAIRS)) {
    const copy = byId.get(copyId);
    const keep = byId.get(keepId);
    if (!copy || !keep) console.log(`SKIP ${copyId}: ${copy ? "its twin" : "it"} is not in the catalogue`);
    else if (!visible(copy)) console.log(`already hidden: ${copy.name}`);
    else if (!visible(keep) || !twins(copy, keep)) console.log(`SKIP ${copy.name}: the pair no longer matches`);
    else {
      hide.push(copyId);
      console.log(`hide ${copyId}, keep ${keepId}: ${copy.name}`);
    }
  }
  console.log(`\n${hide.length} products to hide`);

  if (apply && hide.length) {
    const res = await Product.updateMany({ _id: { $in: hide } }, { $set: { isActive: false } });
    console.log(`done: ${res.modifiedCount} products hidden`);
  } else if (!apply) {
    console.log("dry run only — re-run with --apply to write");
  }
  if (!fromDump) await mongoose.disconnect();
};

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
