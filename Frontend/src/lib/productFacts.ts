// Facts a shopper wants at a glance that the catalogue only holds as free text:
// the size (volume / weight) and a short description. Read from what the
// manager already typed — the name, the series, the description — never
// guessed. Anything typed in /manage wins over the fallbacks here.
import type { Product } from "../data/catalog";

// a number that isn't glued to a model code ("H3G", "P4850L", "12X12"), then a
// unit that doesn't run on into a word ("12 גרמושקה"). The leading character
// is captured rather than looked behind, for older Safari.
const SIZE_RX =
  /(^|[^A-Za-z0-9.,/])(\d+(?:[.,]\d+)?)\s*(מ["״'׳]?ל|מיליליטר|ml|ליטר|ל["״'׳]|ltr|L|גרם|גר["״'׳]?|gr|g|ק["״]ג|kg)(?![A-Za-zא-ת])/gi;

// In a description a number is the product's own size only right after a
// word that says so ("שפופרת 37 מ"ל", "נפח: 400 מ"ל", "2 fl oz (59ml)") —
// not "לצביעת 1.3 ק"ג בד" or "עומס מרבי: 20 ק"ג".
const DESC_CUE =
  /(?:ב?ש(?:פופרת|פורפרת)|ב?נפח:?|ב?בקבוק|ב?אריזת|ב?אריזה של|ב?משקל:?|משקל הנייר:|כמות:|תכולה:?|צנצנת|פחית|מיכל|jar|bottle|tube|(?:בלוק|חבילה|קופסה|גליל) של|oz\s*\(\s*(?:כ-?)?)\s*$/i;

const unitOf = (u: string) => {
  const s = u.toLowerCase();
  if (/^(מ|ml|מיליליטר)/.test(s)) return 'מ"ל';
  if (/^(ליטר|ל["״'׳]|ltr|l)$/.test(s)) return "ליטר";
  if (/^(ק|kg)/.test(s)) return 'ק"ג';
  return "גרם";
};

const sizesIn = (text?: string, cued = false) => {
  const out: string[] = [];
  if (!text) return out;
  // a fresh copy per call (a /g regex carries lastIndex); exec, not matchAll,
  // for older browsers
  const rx = new RegExp(SIZE_RX.source, "gi");
  for (let m = rx.exec(text); m; m = rx.exec(text)) {
    const at = (m.index ?? 0) + m[1].length;
    if (cued && at > 0 && !DESC_CUE.test(text.slice(Math.max(0, at - 24), at))) continue;
    const v = `${m[2].replace(",", ".")} ${unitOf(m[3])}`;
    if (!out.includes(v)) out.push(v);
  }
  return out;
};

// series whose name carries the size without a unit
const SERIES_SIZE: Record<string, string> = {
  "צבע אקריליק אמסטרדם 120": '120 מ"ל',
};

export type ProductSize = {
  text: string; // '400 מ"ל'
  // where it came from — a card doesn't repeat what the name already says
  from: "name" | "series" | "desc";
};

// The product's one size, or null when there is none or it's ambiguous (a
// description that names two sizes, or a product whose sizes are options).
export const productSize = (p: Product): ProductSize | null => {
  if (p.variants?.length && /גודל|נפח|משקל|מידה/.test(p.variantLabel || "")) return null;
  const inName = sizesIn(p.name);
  if (inName.length === 1) return { text: inName[0], from: "name" };
  if (inName.length > 1) return null;
  const series = p.third && p.third !== "כללי" ? p.third : "";
  const inSeries = SERIES_SIZE[series] ? [SERIES_SIZE[series]] : sizesIn(series);
  if (inSeries.length === 1) return { text: inSeries[0], from: "series" };
  if (inSeries.length > 1) return null;
  const inDesc = sizesIn(p.description, true);
  if (inDesc.length === 1) return { text: inDesc[0], from: "desc" };
  return null;
};

// what the number measures, for the product page's label
export const sizeLabel = (p: Product, size: ProductSize) => {
  if (/מ"ל|ליטר/.test(size.text)) return "נפח";
  if (p.category === "paper") return "משקל הנייר";
  return "משקל";
};

// The brand / series line on a card: ["MTN94", "400 מ"ל"]. Leaves out what
// the name already says, and the catch-all "כללי". Parts, not one string, so
// each can be direction-isolated (a Latin name next to "400 מ"ל" otherwise
// reorders into "400 · MTN94 מ"ל").
export const cardSpec = (p: Product): string[] => {
  const series =
    p.third && p.third !== "כללי" && !p.name.toLowerCase().includes(p.third.toLowerCase())
      ? p.third
      : "";
  const size = productSize(p);
  const sizeText = size && size.from === "desc" ? size.text : size?.from === "series" && !series ? size.text : "";
  return [series, sizeText].filter(Boolean);
};

// "בגוון burnt sienna" from "צבע שמן וינטון burnt sienna"; nothing when the
// name doesn't follow the series pattern (then the sentence simply skips it)
const shade = (name: string, prefix: RegExp) => {
  const rest = name.replace(prefix, "").trim();
  return rest && rest !== name.trim() ? `, בגוון ${rest}` : "";
};

// Short descriptions for whole series the catalogue has none for yet, so a
// colour page isn't blank. Only what is true of every colour in the line.
const SERIES_ABOUT: Record<string, (name: string) => string> = {
  "GOLDEN HEAVY BODY": (n) =>
    `צבע אקריליק מקצועי של Golden מסדרת Heavy Body, בגוון ${n}. מרקם סמיך וחמאתי ששומר על משיכות המכחול וסימני השפכטל, עם ריכוז פיגמנט גבוה וללא חומרי מילוי. מתייבש לשכבה גמישה ועמידה, ומתאים לבד, לנייר ולעץ.`,
  "צבע אקריליק אמסטרדם 120": (n) =>
    `צבע אקריליק Amsterdam של Royal Talens בשפופרת 120 מ"ל, בגוון ${n}. צבע איכותי במחיר נוח, במרקם משחתי ששומר על משיכות המכחול. מתאים לסטודנטים, לציירים בתחילת הדרך ולעבודות בפורמט גדול.`,
  "צבע אקריליק רמברנדט": (n) =>
    `צבע אקריליק Rembrandt של Royal Talens, בגוון ${n}. סדרת האיכות המקצועית של החברה, עם פיגמנטים בריכוז גבוה ועמידות גבוהה לאור. מרקם משחתי שמתאים לעבודה במכחול ובשפכטל, על בד, נייר ועץ.`,
  "צבעי מים נוזליים - ECOLINE": (n) =>
    `צבע מים נוזלי Ecoline של Royal Talens, בגוון ${n}. צבע עז על בסיס גומי ערבי, שמתערבב ומתדלל במים. מתאים לאקוורל, לאיור ולקליגרפיה, בעבודה עם מכחול, עט או מברשת.`,
  "ספריי 2X": (n) =>
    `ספריי צבע 2X בגוון ${n}, בכיסוי מוגבר שחוסך שכבות. מתאים לעץ, מתכת, פלסטיק, טיח וקרמיקה לא מזוגגת, לחידוש רהיטים ולעבודות יצירה.`,
  'צבע שמן וינטון 37מ"ל': (n) =>
    `צבע שמן Winton של Winsor & Newton בשפופרת 37 מ"ל${shade(n, /^צבע שמן וינטון/)}. צבע שמן איכותי במחיר נוח, במרקם אחיד ובכיסוי טוב. מתאים לסטודנטים ולציירים בתחילת הדרך, ומתערבב עם מדיומים וממסים לציור שמן.`,
  "דיו אלכוהולי פיניאטה": (n) =>
    `דיו אלכוהולי Piñata של Jacquard${shade(n, /^דיו אלכוהולי פיניאטה/)}. דיו עז שמתייבש מהר, לעבודה על משטחים שלא סופגים: נייר יופו, זכוכית, מתכת וקרמיקה.`,
};

// The description to show: the manager's own, or the series fallback, or "".
export const productAbout = (p: Product) => {
  const own = (p.description || "").trim();
  if (own) return own;
  const about = SERIES_ABOUT[p.third];
  return about ? about(p.name.trim()) : "";
};
