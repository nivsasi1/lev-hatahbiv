// קטלוג החנות — לב התחביב
// The product list is real inventory, generated from MongoDB into
// products.json (see scripts/generate-catalog.mjs). Photos are served from
// the store's S3 bucket; products whose photo is missing or fails to load
// fall back to a per-category SVG illustration (ProductArt).
import rawProducts from "./products.json";
import settings from "./settings.json";

export type ArtKind =
  | "tube"
  | "watercolor"
  | "gouache"
  | "spray"
  | "pencil"
  | "charcoal"
  | "marker"
  | "brush"
  | "paper"
  | "sketchbook"
  | "canvas"
  | "easel"
  | "yarn"
  | "macrame"
  | "clay"
  | "glue"
  | "beads"
  | "pendant";

// A selectable option of a product (size/color/quantity). price is the
// variant's own final-full price; salePrice mirrors the product-level sale.
export type ProductVariant = {
  key: string;
  price: number;
  salePrice?: number;
  soldOut?: boolean;
  swatch?: string; // CSS color — renders a dot on color choices
  sku?: string; // this option's barcode — searchable, never displayed
};

export type Product = {
  id: string;
  name: string;
  price: number; // cheapest variant when variants exist ("מ־" pricing)
  salePrice?: number;
  description: string;
  category: string; // category slug
  sub: string;
  third: string; // series/brand level inside the sub-category
  img?: string; // primary photo URL — wins over art unless it fails to load
  imgs?: string[]; // full gallery (primary first), only when more than one
  art?: ArtKind;
  artColor?: string;
  badge?: "חדש" | "מבצע" | "רב מכר";
  pickupOnly?: boolean;
  noCoupon?: boolean; // excluded from coupon discounts ("לא משתתף בהנחות קופון")
  soldOut?: boolean; // shown greyed-out ("אזל מהמלאי"), can't be added to cart
  isActive?: boolean; // hidden items never reach the build; guard anyway
  isNew?: boolean; // created within the last 14 days — drives the "חדש" badge
  variantLabel?: string; // e.g. "גודל" / "צבע" — present iff variants is
  variants?: ProductVariant[];
  sku?: string; // barcode / SKU — searchable, and exposed in the product JSON-LD
  keywords?: string; // hidden search terms set by the manager — never displayed
};

export type Category = {
  slug: string;
  name: string;
  color: string;
  soft: string; // washed-out version of the color, for backgrounds
  blurb: string;
  // a short paragraph for the top of the category page (phone): what's on the
  // shelf, who it's for, the leading brands — written from what the shop stocks
  intro?: string;
  art: ArtKind; // fallback illustration for products without a photo
};

export const categories: Category[] = [
  {
    slug: "paints",
    name: "צבעים לאמנות",
    color: "#e2574c",
    soft: "#fbe9e7",
    blurb: "אקריליק, שמן, אקוורל וגואש — כל הקשת על מדף אחד",
    intro:
      "צבעי אקריליק, שמן, אקוורל, גואש ופסטל לציירים בתחילת הדרך ולאמנים מקצועיים, לצד דיו ומדיומים לציור. על המדף סדרות כמו Old Holland, Williamsburg, Golden, Van Gogh, Rembrandt ו־Amsterdam, צבעי אקוורל של Daniel Smith ו״חלומות לבנים״, ופסטל PanPastel. בחנות ברחובות אפשר לראות את הגוונים מקרוב ולהתייעץ לפני שבוחרים.",
    art: "tube",
  },
  {
    slug: "hobby",
    name: "צבעים להובי",
    color: "#4f9dd0",
    soft: "#e7f1f9",
    blurb: "ספריי, דיו אלכוהולי, פיגמנטים וצבעי בד לכל פרויקט",
    intro:
      "צבעים לפרויקטים בבית ומחוצה לו: ספריי MTN 94 ו־MTN על בסיס מים, צבעי טקסטיל ומשי של Jacquard ו־Javana, צבעי DecoArt Americana לעץ ולקישוט, צבעי RIT לצביעת בדים, אבקות פיגמנטים, חומרי מיקס מדיה וערכות צביעה לפי מספרים. מתאים לחידוש רהיטים, לעיצוב בגדים ולעבודות יצירה.",
    art: "spray",
  },
  {
    slug: "drawing",
    name: "רישום ועפרונות",
    color: "#3f5fbf",
    soft: "#e8edfb",
    blurb: "עפרונות, פחם וטושים לכל יד שמשרבטת",
    intro:
      "עפרונות גרפיט ופחם, עפרונות אקוורל, פסטל ושעווה, טושים לציור ולאיור, רפידוגרפים וחומרי עזר לשרטוט — מהסקיצה הראשונה ועד עבודה מקצועית. בין המותגים: Koh-I-Noor, Faber-Castell, Caran d'Ache, Derwent ו־Lyra, טושי Pigma Micron, POSCA ו־Promarker.",
    art: "pencil",
  },
  {
    slug: "brushes",
    name: "מכחולים ואביזרים",
    color: "#2a9d8f",
    soft: "#e3f4f1",
    blurb: "שיער טבעי, סינתטי וסכיני ציור לכל טכניקה",
    intro:
      "מכחולים לכל טכניקה — סינתטיים ושיער טבעי, לאקריליק, לשמן ולאקוורל — של Princeton (כולל Aqua Elite ו־Neptune), da Vinci, Rosa ו־Panart, ומכחולי קולינסקי לאקוורל. לצדם סכיני ציור של Maimeri, פלטות, מתקנים לסידור מכחולים וסינרים. בחנות אפשר למשש את השיער ולבחור את הגודל המתאים.",
    art: "brush",
  },
  {
    slug: "paper",
    name: "נייר לאמנות",
    color: "#e09f3e",
    soft: "#faf0dd",
    blurb: "בלוקים, גליונות ומחברות סקיצה לכל רעיון",
    intro:
      "בלוקים וגליונות לכל חומר: נייר אקוורל, נייר רישום, נייר לפסטל ולמרקרים, מיקס מדיה, בלוקי קנבס וספרי סקיצות בכריכה קשה, וגם קנבס, פשתן וקאפות. מותגים כמו Canson, Strathmore, Arches ו־Talens Art Creation, בעובי הנייר שמתאים לעבודה שלכם.",
    art: "paper",
  },
  {
    slug: "easels",
    name: "כני ציור",
    color: "#8d5a3b",
    soft: "#f3e9e1",
    blurb: "כן סטודיו, כן שולחני וכנים ניידים בכל גודל",
    intro:
      "כני סטודיו לעבודה על בדים גדולים, כני שולחן למקום קטן, וכנים ניידים ומזוודות ציור ליציאה לשטח. חלק מהכנים מתכווננים ומתקפלים לאחסון. אפשר לראות אותם בחנות ברחובות לפני שבוחרים.",
    art: "easel",
  },
  {
    slug: "craft",
    name: "חומרי יצירה",
    color: "#d94f70",
    soft: "#fbe7ec",
    blurb: "פיסול, דבקים ולבד — לידיים שלא נחות",
    intro:
      "חימר פולימרי של Sculpey, FIMO ו־Cernit לתכשיטים ולמיניאטורות, חימר שמתייבש באוויר וחימר לאובניים, כלי פיסול, דבקים, לבד, פרוסות טריקו, נייר אוריגמי ונייר ליצירה — לחוגים, לגנים ולפרויקטים בבית.",
    art: "clay",
  },
  {
    slug: "fiber",
    name: "מקרמה וטריקו",
    color: "#6a994e",
    soft: "#ecf3e6",
    blurb: "חוטים, צמר וקשרים שמחזיקים בית שלם",
    art: "yarn",
  },
  {
    slug: "jewelry",
    name: "תכשיטנות",
    color: "#7b3fbf",
    soft: "#f0e7fa",
    blurb: "חרוזים, תליונים ושרשראות בעבודת יד",
    intro:
      "חרוזים מאבן טבעית, קריסטל, פנינה, עץ וסיליקון, תליונים, שרשראות ואביזרים להכנת תכשיטים בעבודת יד. בחנות מתקיימים גם חוגי תכשיטנות — הפרטים בעמוד החוגים.",
    art: "beads",
  },
];

const categoryBySlug = new Map(categories.map((c) => [c.slug, c]));

const S3_IMAGES = "https://levhatahbiv.s3.eu-north-1.amazonaws.com/images/";

type RawProduct = {
  id: string;
  name: string;
  price: number;
  salePrice?: number;
  desc: string;
  cat: string;
  sub: string;
  third: string;
  img: string;
  gallery?: string[];
  pickupOnly?: boolean;
  noCoupon?: boolean;
  soldOut?: boolean;
  isNew?: boolean;
  updated?: string;
  vLabel?: string;
  variants?: ProductVariant[];
  sku?: string;
  keywords?: string;
};

// Prefix a public-folder path (e.g. "/images/logo.png") with the deploy base,
// so it resolves correctly under a GitHub Pages subfolder. No-op when base "/".
export const asset = (p: string) =>
  import.meta.env.BASE_URL + p.replace(/^\//, "");

// img can be an S3 filename, a full URL, or a local "/uploads/..." path
export const resolveImg = (img: string) =>
  !img
    ? undefined
    : img.startsWith("http")
      ? img
      : img.startsWith("/")
        ? asset(img)
        : S3_IMAGES + img;

export const products: Product[] = (rawProducts as RawProduct[]).map((r) => {
  const cat = categoryBySlug.get(r.cat);
  const imgs = r.gallery
    ? [r.img, ...r.gallery].map(resolveImg).filter((u): u is string => !!u)
    : undefined;
  return {
    id: r.id,
    name: r.name,
    price: r.price,
    salePrice: r.salePrice,
    description: r.desc,
    category: r.cat,
    sub: r.sub,
    third: r.third,
    img: resolveImg(r.img),
    imgs,
    art: cat?.art ?? "tube",
    artColor: cat?.color,
    badge:
      r.salePrice && !r.soldOut
        ? "מבצע"
        : r.isNew && !r.soldOut
          ? "חדש"
          : undefined,
    pickupOnly: r.pickupOnly,
    noCoupon: r.noCoupon,
    soldOut: r.soldOut,
    isNew: r.isNew,
    isActive: true,
    variantLabel: r.vLabel,
    variants: r.variants,
    sku: r.sku,
    keywords: r.keywords,
  };
});

// Homepage settings (marquee ribbon + featured ids), baked in at build time
// from the SiteSettings singleton. Falls back to the original marquee strings
// when no ribbon texts have been configured.
// keep in sync with DEFAULT_RIBBONS in pages/AdminPage.tsx (what the manager
// sees pre-filled in the 8 ribbon inputs)
const DEFAULT_RIBBON = [
  "משלוח חינם מעל ₪500",
  "ייעוץ אישי בחנות",
  "חדש: חימר פולימרי ב־24 צבעים",
  "מבצעי סוף עונה על צבעי שמן",
  "פותחים דלת מאז 1985",
  "כל מותגי הצבע במקום אחד",
  "סדנאות ואמנות לכל המשפחה",
  "איסוף מהיר מהחנות ברחובות",
];

// Default "shelf" photos for the homepage category mosaic. Curated stock
// art-supply photos per category slug; the manager can override any of them
// from the dashboard (saved to SiteSettings.shelfImages, merged over these).
const SHELF_Q = "?auto=format&fit=crop&w=900&q=70";
const SHELF_U = "https://images.unsplash.com/";
export const DEFAULT_SHELF_IMAGES: Record<string, string> = {
  drawing: `${SHELF_U}photo-1565359184520-fcff70f99c24${SHELF_Q}`, // graphite pencils
  paints: `${SHELF_U}photo-1535673774336-ef95d2851cf3${SHELF_Q}`, // tubes of colour
  hobby: `${SHELF_U}photo-1456086272160-b28b0645b729${SHELF_Q}`, // pots of paint
  brushes: `${SHELF_U}photo-1633443245758-6a507463c89c${SHELF_Q}`, // jars of brushes
  paper: `${SHELF_U}photo-1513364776144-60967b0f800f${SHELF_Q}`, // paper + brushes
  easels: `${SHELF_U}photo-1514195037031-83d60ed3b448${SHELF_Q}`, // wooden easel
  craft: `${SHELF_U}photo-1609446154807-d56805f0e007${SHELF_Q}`, // craft supplies
  fiber: `${SHELF_U}photo-1584992236310-6edddc08acff${SHELF_Q}`, // balls of yarn
  jewelry: `${SHELF_U}photo-1646070107254-3713cec279c1${SHELF_Q}`, // beads + charms
};

// a { shelfKey: [string, ...] } map from the baked settings, shape-checked so a
// malformed singleton can never break the storefront
const asShelfMap = (raw: unknown): Record<string, string[]> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(list)) {
      const clean = list.map((v) => String(v)).filter(Boolean);
      if (clean.length) out[key] = clean;
    }
  }
  return out;
};

// a { shelfKey: "one line" } map from the baked settings
const asTextMap = (raw: unknown): Record<string, string> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(raw as Record<string, unknown>)) {
    const t = String(text ?? "").trim();
    if (t) out[key] = t;
  }
  return out;
};

export const siteSettings = {
  ribbonTexts:
    settings.ribbonTexts && settings.ribbonTexts.length > 0
      ? settings.ribbonTexts
      : DEFAULT_RIBBON,
  featuredIds: settings.featuredIds ?? [],
  saleIds: settings.saleIds ?? [],
  // manager-set shelf photos (from the dashboard) merge over the defaults, then
  // each value is resolved like a product photo (bare S3 filename → full URL,
  // so a manager upload isn't left as a 404-ing relative path).
  shelfImages: (() => {
    const merged: Record<string, string> = {
      ...DEFAULT_SHELF_IMAGES,
      ...(((settings as any).shelfImages &&
      typeof (settings as any).shelfImages === "object"
        ? (settings as any).shelfImages
        : {}) as Record<string, string>),
    };
    const out: Record<string, string> = {};
    for (const [slug, url] of Object.entries(merged)) {
      const r = resolveImg(String(url));
      if (r) out[slug] = r;
    }
    return out;
  })(),
  // NOTE: coupons + the newsletter welcome offer no longer live here — they're
  // served live by the Cloudflare Worker (D1) via /api. See worker/index.ts.
  // Per-shelf manager choices, keyed by shelfKey(): which products lead the
  // shelf page, and the order its series chips appear in.
  shelfPicks: asShelfMap((settings as any).shelfPicks),
  shelfOrder: asShelfMap((settings as any).shelfOrder),
  // optional heading the manager set above a shelf's picks
  shelfTitles: asTextMap((settings as any).shelfTitles),
};

const productById = new Map(products.map((p) => [p.id, p]));

export const getCategory = (slug: string) => categoryBySlug.get(slug);

export const getProduct = (id: string) => productById.get(id);

export const productsByCategory = (slug: string) =>
  products.filter((p) => p.category === slug);

export const productsBySub = (slug: string, sub: string) =>
  products.filter((p) => p.category === slug && p.sub === sub);

// URL slug for sub/third names: lowercase, any run of non-letter/digit → "-", Hebrew kept.
// Same rule as scripts/seo/slug.mjs and worker/seo.ts (keep the three identical) — the
// sitemap and the old-Wix redirects are generated with it. Sub names like "צבעי בד/טקסטיל"
// used to break direct loads because the raw "/" split the route into three segments.
export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9֐-׿]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const subPath = (catSlug: string, sub: string) =>
  `/category/${catSlug}/${slugOf(sub)}`;

// resolve a :sub route param — new slugged form first, the old raw-name form still works
export const subFromParam = (catSlug: string, param: string): string | undefined => {
  const subs = new Set(productsByCategory(catSlug).map((p) => p.sub));
  if (subs.has(param)) return param;
  return [...subs].find((s) => slugOf(s) === param || slugOf(s) === slugOf(param));
};

// One shelf = one sub-category page. Keyed by slug (not raw name) because sub
// names may contain "/" — the same key the dashboard writes.
export const shelfKey = (catSlug: string, sub: string) => `${catSlug}/${slugOf(sub)}`;

// Product ids the manager put first on this shelf (empty = no preference).
export const shelfPicksOf = (catSlug: string, sub: string): string[] =>
  siteSettings.shelfPicks[shelfKey(catSlug, sub)] ?? [];

// The series chips of one shelf. The base order is biggest series first — the
// dashboard derives it the same way, so what the manager reorders is exactly
// what a shopper sees. (Before this rule the two disagreed: the storefront used
// the catalog's natural order and the dashboard got Mongo's byte-order name
// sort, which puts English product names ahead of Hebrew ones.)
// The manager's ranking then applies on top; anything they didn't rank keeps its
// place after the ranked ones, since Array#sort is stable.
// The ordering rule itself, shared with the dashboard (which ranks the same
// names against a draft it hasn't saved yet) so the two can never drift apart.
// Heading for this shelf's picks ("" = show them without one).
export const shelfTitleOf = (catSlug: string, sub: string): string =>
  siteSettings.shelfTitles[shelfKey(catSlug, sub)] ?? "";

export const rankSeries = (
  counts: Map<string, number>,
  wanted?: string[] | null
): string[] => {
  const base = [...counts.keys()].sort(
    (a, b) => (counts.get(b) as number) - (counts.get(a) as number) || a.localeCompare(b, "he")
  );
  if (!wanted || wanted.length === 0) return base;
  const rank = new Map(wanted.map((name, i) => [name, i]));
  return base.sort(
    (a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER)
  );
};

export const seriesOfShelf = (
  shelfProducts: Product[],
  catSlug: string,
  sub: string
): string[] => {
  const counts = new Map<string, number>();
  for (const p of shelfProducts) counts.set(p.third, (counts.get(p.third) ?? 0) + 1);
  return rankSeries(counts, siteSettings.shelfOrder[shelfKey(catSlug, sub)]);
};

// ---- brand pages ----
// One page per brand (/brand/<slug>), gathering its products from every shelf.
export type BrandSection = {
  title: string;
  blurb: string;
  match: (p: Product) => boolean;
};
export type Brand = {
  slug: string; // keep in sync with BRANDS in scripts/generate-seo.mjs
  name: string; // as the manufacturer writes it, for the product structured data
  title: string;
  color: string;
  soft: string;
  description: string; // for search engines
  intro: string[];
  aliases: RegExp; // a search word that means this brand
  sections: BrandSection[];
};

export const brands: Brand[] = [
  {
    slug: "golden",
    name: "Golden",
    title: "צבעי גולדן",
    color: "#c98a1b",
    soft: "#faf0dd",
    description:
      "צבעי גולדן (Golden) בחנות לב התחביב ברחובות: צבע אקריליק Heavy Body ו־Fluid, ג׳לים ומשחות עיצוב. דף לכל גוון עם סדרה, פיגמנטים ואטימות. משלוח לכל הארץ ואיסוף חינם.",
    intro: [
      "Golden היא יצרנית אמריקאית של צבעי אקריליק מקצועיים. הצבעים שלה מצטיינים בריכוז פיגמנט גבוה וללא חומרי מילוי, ולכן הגוון נשאר עז גם כשמדללים אותו או מערבבים אותו עם מדיום.",
      "Heavy Body הוא צבע סמיך וחמאתי ששומר על סימני המכחול והשפכטל. Fluid הוא צבע נוזלי באותה עוצמת פיגמנט, לשכבות דקות, להכתמה ולפרטים. הג׳לים והמשחות משנים את המרקם, השקיפות והברק של שניהם.",
      "מתאים לאמנים, לסטודנטים לאמנות ולכל מי שרוצה צבע מקצועי. בכל דף גוון מופיעים הסדרה, הפיגמנטים, האטימות והעמידות לאור, ובחנות ברחובות אפשר להתייעץ ולבחור מקרוב.",
    ],
    aliases: /^(golden|גולדן)$/i,
    sections: [
      {
        title: "Heavy Body",
        blurb: "אקריליק סמיך בשפופרת 59 מ״ל",
        match: (p) => p.third === "GOLDEN HEAVY BODY",
      },
      {
        title: "Fluid",
        blurb: "אקריליק נוזלי בבקבוק 30 מ״ל",
        match: (p) => p.third === "Golden Fluid 30ml",
      },
      {
        title: "ג׳לים, משחות ומדיומים",
        blurb: "לשינוי המרקם, השקיפות והברק",
        match: (p) => p.sub === "מדיומים לציור" && /\bgolden\b/i.test(p.name),
      },
    ],
  },
];

export const getBrand = (slug: string) => brands.find((b) => b.slug === slug);

export const brandOf = (p: Product) => brands.find((b) => b.sections.some((s) => s.match(p)));

export type SubSummary = {
  sub: string;
  count: number;
  cover?: Product; // representative product (first with a photo)
};

// sub-categories of a category, ordered by size — used for the hub tiles.
// Cover = the sub's product with the richest description (usually a flagship
// set with a proper photo) rather than whatever sorts first alphabetically.
export const subsOfCategory = (slug: string): SubSummary[] => {
  const map = new Map<string, SubSummary>();
  for (const p of productsByCategory(slug)) {
    let s = map.get(p.sub);
    if (!s) {
      s = { sub: p.sub, count: 0 };
      map.set(p.sub, s);
    }
    s.count++;
    if (
      p.img &&
      (!s.cover || p.description.length > s.cover.description.length)
    ) {
      s.cover = p;
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
};

// case-insensitive AND over words, matching name / sub / third / category name,
// plus the barcode and the manager's hidden keywords (neither is displayed).
// Results are ranked, not left in catalogue order: a word that stands on its own
// in the product's shelf or name ("צבע אקריליק") counts far more than the same
// word behind a Hebrew prefix ("מכחול לאקריליק" is a brush for acrylic, not
// acrylic paint); sold-out products go to the end.
const HEB_PREFIX = /^[להבומשכ]{1,2}/;
const tokensOf = (s: string) => s.toLowerCase().split(/[\s,.()/\-–"״׳']+/).filter(Boolean);
// 3 = the word itself or the start of a word, 1 = only behind a prefix, 0 = absent
const hitIn = (tokens: string[], w: string) => {
  let best = 0;
  for (const t of tokens) {
    if (t.startsWith(w)) return 3;
    if (best < 1 && t.replace(HEB_PREFIX, "").startsWith(w)) best = 1;
  }
  return best;
};

export const searchProducts = (query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  // "גולדן" is a brand, but also a word in brush and pastel names: the brand's
  // own products lead. A longer phrase found whole in a name ("golden yellow")
  // is that product's name, and weighs the same.
  const brand = brands.find((b) => words.some((w) => b.aliases.test(w)));
  const phrase = words.length > 1 ? words.join(" ") : "";
  const brandScore = (p: Product) => {
    if (!brand) return 0;
    if (phrase && p.name.toLowerCase().includes(phrase)) return 200;
    const at = brand.sections.findIndex((s) => s.match(p));
    return at < 0 ? 0 : 200 - at * 50; // in the order of the brand page
  };
  const scored: { p: Product; score: number; i: number }[] = [];
  products.forEach((p, i) => {
    const catName = categoryBySlug.get(p.category)?.name;
    const hay = [p.name, p.sub, p.third, catName, p.sku, ...(p.variants ?? []).map((v) => v.sku), p.keywords]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!words.every((w) => hay.includes(w))) return;
    const name = tokensOf(p.name);
    const sub = tokensOf(p.sub || "");
    const third = tokensOf(p.third || "");
    const cat = tokensOf(catName || "");
    let score = 0;
    for (const w of words) {
      const inSub = hitIn(sub, w);
      const inName = hitIn(name, w);
      score += inSub === 3 ? 50 : inSub ? 8 : 0;
      score += inName === 3 ? 40 : inName ? 10 : p.name.toLowerCase().includes(w) ? 12 : 0;
      score += hitIn(third, w) === 3 ? 25 : 0;
      score += hitIn(cat, w) === 3 ? 10 : 0;
    }
    score += brandScore(p);
    if (p.img) score += 3;
    if (p.soldOut) score -= 60;
    scored.push({ p, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.p);
};

export const finalPrice = (p: Product) => p.salePrice ?? p.price;

// ---- variants ----
export const getVariant = (p: Product, key?: string) =>
  key ? p.variants?.find((v) => v.key === key) : undefined;

// unit price of a cart line / selected option; no variant → the base price
export const linePrice = (p: Product, variantKey?: string) => {
  const v = getVariant(p, variantKey);
  return v ? (v.salePrice ?? v.price) : finalPrice(p);
};

// do the options actually differ in price? (uniform-price choices show no
// per-chip price and no "מ־" prefix)
export const variantPricesVary = (p: Product) =>
  !!p.variants?.some((v) => (v.salePrice ?? v.price) !== finalPrice(p));

// A product is "on sale" (listed in sale sections) when it has a discounted
// price, is in stock, and has a photo — the one rule the sale page + homepage share.
export const isOnSale = (p: Product): boolean =>
  Boolean(p.salePrice && !p.soldOut && p.img);

// Discount percentage for the sale badge (0 when there's no real discount).
export const salePct = (p: Product): number =>
  p.salePrice && p.price > 0 ? Math.round((1 - p.salePrice / p.price) * 100) : 0;

// all prices display rounded to one decimal (4.333 -> ₪4.3, 4.0 -> ₪4)
// whole shekels as they are (₪50), anything with agorot always with two
// decimals (₪119.90) — the same everywhere a price shows
export const shekel = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return `₪${Number.isInteger(r) ? r : r.toFixed(2)}`;
};

export const FREE_SHIPPING_FROM = 500;
// between the two thresholds every delivery method costs the reduced flat
// price; below REDUCED_SHIPPING_FROM each method charges its full price
export const REDUCED_SHIPPING_FROM = 300;
export const REDUCED_SHIPPING_PRICE = 20;
// home delivery below the reduced threshold (the Worker charges the same: checkout-pricing.json)
export const COURIER_PRICE = 35;

// how far the cart is from the NEXT shipping threshold — the same words in the
// cart drawer and on the cart page
export const shipProgress = (subtotal: number): string =>
  subtotal >= FREE_SHIPPING_FROM
    ? "🎉 יש לכם משלוח חינם"
    : subtotal >= REDUCED_SHIPPING_FROM
    ? `המשלוח ב־${shekel(REDUCED_SHIPPING_PRICE)} כבר שלכם · עוד ${shekel(FREE_SHIPPING_FROM - subtotal)} למשלוח חינם`
    : `עוד ${shekel(REDUCED_SHIPPING_FROM - subtotal)} למשלוח ב־${shekel(REDUCED_SHIPPING_PRICE)} בלבד`;

export const store = {
  name: "לב התחביב",
  legalName: 'לב התחביב בע"מ',
  companyId: "511183279", // ח.פ — shown in footer + legal pages (required for סליקה)
  since: "1985",
  address: "המנוף 6, רחובות",
  phone: "08-9315213",
  phoneIntl: "97289315213",
  email: "levhatahbiv@gmail.com",
  waze: "https://waze.com/ul?ll=31.8977,34.7984889&navigate=yes",
  maps: "https://maps.google.com/?q=31.8977,34.7984889",
  facebook:
    "https://www.facebook.com/%D7%9C%D7%91-%D7%94%D7%AA%D7%97%D7%91%D7%99%D7%91-971570949543339/",
  instagram: "https://www.instagram.com/levhatahbiv/",
  hours: [
    { days: "ראשון – שישי", time: "9:00 – 13:30" },
    { days: "א', ב', ד', ה'", time: "16:00 – 19:00" },
  ],
  courierEta: "בפחות משבוע", // home delivery, as promised at checkout ("… מגיעה בפחות משבוע")
};

// A short paragraph for the top of a shelf page (key "<category>/<shelf>") or a
// series view on it (key: the series name, as in ?third=), in the words people
// search with. "{n}" becomes the number of products.
export const shelfIntros: Record<string, string> = {
  "paints/צבע אקריליק":
    "צבע אקריליק מתייבש מהר, מתדלל במים ומתאים לבד, לנייר ולעץ. צבע סמיך (Heavy Body) שומר על סימני המכחול, וצבע נוזלי (Fluid) או דיו אקרילי מתאימים לשכבות דקות ולפרטים. על המדף סדרות מקצועיות של Golden ו־Rembrandt, צבעי Amsterdam במחיר נוח לסטודנטים ולעבודות גדולות, וגם XTC, Trip Professional ודיו FW. משלוח לכל הארץ ואיסוף חינם מרחובות.",
  "GOLDEN HEAVY BODY":
    "צבע אקריליק גולדן Heavy Body, צבע מקצועי וסמיך ששומר על סימני המכחול והשפכטל, בשפופרות 59 מ״ל. {n} מוצרים, ובכל דף גוון הסדרה, הפיגמנטים, האטימות והעמידות לאור. משלוח לכל הארץ ואיסוף חינם מרחובות.",
  "Golden Fluid 30ml":
    "צבע אקריליק גולדן Fluid, צבע נוזלי בריכוז פיגמנט גבוה לשכבות דקות, להכתמה ולפרטים, בבקבוקי 30 מ״ל. {n} גוונים, ובכל דף גוון הסדרה, הפיגמנטים והאטימות. משלוח לכל הארץ ואיסוף חינם מרחובות.",
  "hobby/צבעי בד/טקסטיל":
    "צבעים לבדים לטאי־דאי, לחידוש בגדים ולציור על בד: צבעי RIT לצביעת בדים טבעיים וסינתטיים, צבעי טקסטיל ומשי של Jacquard ו־Javana, Marabu ו־SoSoft. משלוח לכל הארץ ואיסוף חינם מהחנות ברחובות.",
  "RIT טבעי":
    "צבע לבדים RIT לטאי־דאי, לחידוש בגדים ולצביעת בדים טבעיים — כותנה, פשתן, צמר ומשי. בקבוק אחד צובע עד כ־1 ק״ג בד יבש, בדלי, בסיר או במכונת הכביסה. משלוח לכל הארץ ואיסוף חינם מרחובות.",
  "RIT סינטטי":
    "צבע לבדים RIT סינתטי (DyeMore) לפוליאסטר, ניילון ואקריליק — לחידוש בגדים, לטאי־דאי ולתלבושות. צובעים בסיר נירוסטה על הכיריים, בקבוק אחד לכ־1 ק״ג בד. משלוח לכל הארץ ואיסוף חינם מרחובות.",
  Williamsburg:
    "צבעי שמן ארטיסט וויליאמסבורג Williamsburg — צבעים מקצועיים בעבודת יד, בריכוז פיגמנט גבוה, בשפופרות 37 מ״ל. {n} גוונים, ובכל דף מוצר הסדרה, האטימות והפיגמנטים. משלוח לכל הארץ ואיסוף חינם מרחובות.",
};

export const shelfIntroOf = (cat: string, sub: string, series: string | null, count: number) => {
  const text = (series && shelfIntros[series]) || (!series && shelfIntros[`${cat}/${sub}`]) || "";
  return text.replace("{n}", String(count));
};

// חוגים וסדנאות — מתקיימים בחנות (מתוך האתר הישן)
export const workshops = {
  intro:
    "בואו להעשיר את יכולות האמנות שלכם — החנות מקיימת חוגים וסדנאות בחנות, למתחילים ולמתקדמים.",
  schedule: "ימים א', ב', ג' · 10:00–13:00",
  contact: "בתיה שפר · 050-735-3606",
  contactTel: "0507353606",
  topics: ["תכשיטנות", "סריגת בובות", "סריגה כללי"],
};
