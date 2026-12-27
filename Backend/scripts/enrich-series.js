// Product titles and descriptions for whole series at once, written for the
// way people search ("צבע לבדים RIT", "וויליאמסבורג"):
//
//   RIT טבעי    "נוזל לצביעת בדים טבעיים RIT — שחור Black, 236 מ״ל" + full description
//   RIT סינטטי  "צבע לבדים RIT סינתטי (DyeMore) — צהוב, 207 מ״ל" + full description
//   Williamsburg "צבע שמן ארטיסט וויליאמסבורג Williamsburg — Cadmium Lemon, 37 מ״ל"
//                (its description — series, opacity, pigments — is kept) +
//                both Hebrew spellings as hidden search terms
//   Golden Heavy Body "צבע אקריליק גולדן Heavy Body — Titanium White 59 מ״ל" +
//                a description that ends in the spec line + a missing swatch photo
//   Golden Fluid "צבע אקריליק גולדן Fluid — Cerulean Blue Deep 30 מ״ל"
//                (the shade names follow Golden's own spelling)
//
// Only a product whose name still has the OLD shape is renamed, so a second
// run changes nothing, and a name the manager has since edited by hand is left
// alone. Prices, stock and the series (third_level) are never touched, and an
// existing photo is never replaced.
// Bulk writes keep updatedAt as it was (not an edit the manager made).
//
//   node scripts/enrich-series.js           # dry run against Atlas: prints the plan
//   node scripts/enrich-series.js --dump    # dry run against ../products-dump.json (no DB)
//   node scripts/enrich-series.js --apply   # write the changes
//
// Runs in CI as the ops-enrich-series workflow (DB_URL secret). Take an
// ops-snapshot first: ops-restore can bring every product back from it.
const mongoose = require("mongoose");
const path = require("path");
const fs = require("fs");
const Product = require("../models/products/product.model");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

// ---------- RIT All-Purpose (natural fibres), 8 fl oz = 236 ml ----------
// English shade → Hebrew. A shade already named in Hebrew keeps its name.
const RIT_HE = {
  Aquamarine: "אקוומרין",
  Black: "שחור",
  Canyon: "חום קניון",
  "Charcoal Grey": "אפור פחם",
  "Dark Brown": "חום כהה",
  "Dark Green": "ירוק כהה",
  "Denim Blue": "כחול ג׳ינס",
  Eggplant: "סגול חציל",
  Fuchsia: "פוקסיה",
  "Golden Yellow": "צהוב זהוב",
  "Navy Blue": "כחול נייבי",
  "Royal Blue": "כחול רויאל",
  Scarlet: "אדום ארגמן",
  "Sunshine Orange": "כתום",
  Tan: "בז׳",
  "Truly Green": "ירוק",
  Wine: "בורדו",
};

const RIT_NATURAL_OLD = /^נוזל לצביעת בדים טבעיים RIT\s+(.+?)\s*$/;
const ritNaturalShade = (rest) => {
  const he = RIT_HE[rest];
  return he ? `${he} ${rest}` : rest; // "שחור Black" / "ירוק כהה"
};

const RIT_NATURAL_ABOUT = (shade) =>
  [
    `נוזל לצביעת בדים של RIT (All-Purpose) בגוון ${shade}, בקבוק 236 מ״ל.`,
    "מתאים לבדים טבעיים: כותנה, פשתן, צמר ומשי, וגם ויסקוזה וניילון. בבד שיש בו יותר מ־35% סיבים סינתטיים (פוליאסטר, אקריליק) הצבע ייקלט חלש — לבדים כאלה יש את RIT סינתטי (DyeMore).",
    "איך צובעים: בקבוק אחד צובע עד כ־1 ק״ג בד יבש, במים חמים (כ־60 מעלות). אפשר לצבוע בדלי או בכיור, בסיר על הכיריים לגוון עמוק במיוחד, וגם במכונת הכביסה. כף מלח במים מחזקת את הצבע בכותנה ובפשתן, וכוס חומץ — בצמר, במשי ובניילון.",
    "שימושים: טאי־דאי, חידוש ג׳ינס ובגדים דהויים, הסתרת כתמי אקונומיקה, צביעת תלבושות, וילונות ומצעים, וגם עץ, נייר וחבל.",
    "לפני שמתחילים: בודקים על פינה נסתרת. התוצאה תלויה בסוג הבד ובצבע המקורי שלו — הצבע לא מבהיר בד, הוא מתערבב עם הצבע שכבר יש בו. מומלץ לעבוד עם כפפות.",
  ].join("\n\n");

// ---------- RIT DyeMore (synthetic fibres), 7 fl oz = 207 ml ----------
const RIT_SYNTH_OLD = /^(.+?)\s+ריט סינטטי RIT\s*$/;

const RIT_SYNTH_ABOUT = (shade) =>
  [
    `צבע לבדים סינתטיים של RIT (DyeMore) בגוון ${shade}, בקבוק 207 מ״ל.`,
    "מתאים לבדים סינתטיים: פוליאסטר, ניילון, אקריליק ואצטט, וגם לתערובות כותנה־פוליאסטר.",
    "איך צובעים: בקבוק אחד צובע עד כ־1 ק״ג בד יבש. צובעים בסיר נירוסטה על הכיריים, במים כמעט רותחים, ומערבבים כל הזמן — בד סינתטי קולט צבע רק בחום גבוה לאורך זמן. כפית סבון כלים במים עוזרת לצבע להיקלט באחידות. לא מתאים למכונת כביסה ולא לצביעה בדלי, ועדיף סיר שלא ישמש אחר כך לבישול.",
    "שימושים: חידוש בגדי ספורט, מעילים ובגדים דהויים מפוליאסטר, טאי־דאי על חולצות סינתטיות, תלבושות, וגם פריטי פלסטיק כמו הדפסות תלת־ממד.",
    "לפני שמתחילים: בודקים על פינה נסתרת. התוצאה תלויה בסוג הבד ובצבע המקורי שלו — הצבע לא מבהיר בד, הוא מתערבב עם הצבע שכבר יש בו. מומלץ לעבוד עם כפפות.",
  ].join("\n\n");

// ---------- Williamsburg Handmade Oil Colors, 37 ml ----------
const WB_OLD = /^Williamsburg צבע שמן (.+?) - 37 מ״ל\s*$/;
const WB_TERMS = ["וויליאמסבורג", "ויליאמסבורג", "Golden Artist Colors"];

// ---------- Golden acrylics: Heavy Body 2 fl oz = 59 ml, Fluid 1 fl oz = 30 ml ----------
const golden = require("./golden-colors");

// what each series becomes; null = leave the field as it is
const RULES = [
  {
    series: "RIT טבעי",
    name: (p) => {
      const m = RIT_NATURAL_OLD.exec(p.name);
      return m && !m[1].includes("—") ? `נוזל לצביעת בדים טבעיים RIT — ${ritNaturalShade(m[1])}, 236 מ״ל` : null;
    },
    description: (p, name) => {
      const shade = /— (.+), 236 מ״ל$/.exec(name)?.[1];
      return shade ? RIT_NATURAL_ABOUT(shade) : null;
    },
  },
  {
    series: "RIT סינטטי",
    name: (p) => {
      const m = RIT_SYNTH_OLD.exec(p.name);
      return m ? `צבע לבדים RIT סינתטי (DyeMore) — ${m[1]}, 207 מ״ל` : null;
    },
    description: (p, name) => {
      const shade = /— (.+), 207 מ״ל$/.exec(name)?.[1];
      return shade ? RIT_SYNTH_ABOUT(shade) : null;
    },
  },
  {
    series: "Williamsburg",
    name: (p) => {
      const m = WB_OLD.exec(p.name);
      return m ? `צבע שמן ארטיסט וויליאמסבורג Williamsburg — ${m[1]}, 37 מ״ל` : null;
    },
    description: () => null,
    keywords: WB_TERMS,
  },
  {
    series: golden.HEAVY_BODY,
    name: (p) => {
      const c = golden.heavyBody(p.name);
      return c ? `צבע אקריליק גולדן Heavy Body — ${c.name} 59 מ״ל` : null;
    },
    description: (p) => golden.heavyBodyAbout(golden.heavyBody(p.name)),
    swatch: (p) => golden.heavyBody(p.name)?.swatch,
  },
  {
    series: golden.FLUID,
    name: (p) => {
      const shade = golden.fluidShade(p.name);
      return shade ? `צבע אקריליק גולדן Fluid — ${shade} 30 מ״ל` : null;
    },
    // its own text stays, with the shade spelled as in the new title
    description: (p) => p.description?.replace(/(בגוון )[^.<]+/, `$1${golden.fluidShade(p.name)}`) ?? null,
  },
];

const addTerms = (existing, terms) => {
  const base = String(existing || "").trim();
  const lc = base.toLowerCase();
  const fresh = terms.filter((t) => !lc.includes(t.toLowerCase()));
  if (!fresh.length) return null;
  return base ? `${base}, ${fresh.join(", ")}` : fresh.join(", ");
};

const planFor = (p) => {
  const rule = RULES.find((r) => r.series === p.third_level);
  if (!rule) return null;
  const set = {};
  const name = rule.name(p);
  if (name && name !== p.name) set.name = name;
  // a description is (re)written only together with the rename, so text the
  // manager writes later is never overwritten by a second run
  if (set.name) {
    const description = rule.description(p, set.name);
    if (description && description !== p.description) set.description = description;
    // a second photo, only for a product that has just the one
    const swatch = rule.swatch?.(p);
    if (swatch && p.img && !p.img.includes(";")) set.img = `${p.img};${swatch}`;
  }
  if (rule.keywords) {
    const kw = addTerms(p.searchKeywords, rule.keywords);
    if (kw) set.searchKeywords = kw;
  }
  return Object.keys(set).length ? set : null;
};

const main = async () => {
  const apply = process.argv.includes("--apply");
  const fromDump = process.argv.includes("--dump");

  let products;
  if (fromDump) {
    products = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "products-dump.json"), "utf8"));
    console.log(`source: products-dump.json (${products.length} products) — dry run only`);
  } else {
    if (!process.env.DB_URL) throw new Error("DB_URL is not set");
    await mongoose.connect(process.env.DB_URL);
    products = await Product.find({ third_level: { $in: RULES.map((r) => r.series) } })
      .select("name description third_level searchKeywords img")
      .lean();
    console.log(`source: MongoDB (${products.length} products in ${RULES.map((r) => r.series).join(", ")})`);
  }

  const plan = [];
  const untouched = [];
  for (const p of products) {
    if (!RULES.some((r) => r.series === p.third_level)) continue;
    const set = planFor(p);
    if (set) plan.push({ p, set });
    else untouched.push(p);
  }

  // ---- report ----
  for (const r of RULES) {
    const rows = plan.filter(({ p }) => p.third_level === r.series);
    console.log(`\n== ${r.series}: ${rows.length} to change`);
    for (const { p, set } of rows) {
      console.log(`  ${p.name}`);
      if (set.name) console.log(`    → ${set.name}`);
      if (set.description) console.log(`    + description (${set.description.length} chars)`);
      if (set.img) console.log("    + swatch photo");
      if (set.searchKeywords) console.log(`    + keywords: ${set.searchKeywords}`);
    }
  }
  for (const r of RULES) {
    const sample = plan.find(({ p, set }) => p.third_level === r.series && set.description);
    if (sample) console.log(`\nsample description (${sample.set.name}):\n${sample.set.description}`);
  }
  if (untouched.length) {
    console.log(`\n${untouched.length} left as they are (already done, or a name that doesn't follow the old pattern):`);
    for (const p of untouched.slice(0, 40)) console.log(`  - ${p.name}`);
  }

  // ---- write ----
  if (apply && !fromDump) {
    if (!plan.length) {
      console.log("\nnothing to write — already up to date");
    } else {
      const ops = plan.map(({ p, set }) => ({ updateOne: { filter: { _id: p._id }, update: { $set: set } } }));
      const res = await Product.bulkWrite(ops, { ordered: false, timestamps: false });
      console.log(`\nWROTE ${res.modifiedCount} products`);
    }
  } else if (apply && fromDump) {
    console.log("\n--apply is ignored with --dump (no database)");
  } else {
    console.log("\ndry run only — re-run with --apply to write");
  }

  if (!fromDump) await mongoose.disconnect();
};

module.exports = { RULES, planFor };

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
