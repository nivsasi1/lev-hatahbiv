// "כדאי להוסיף" — what a shopper buying this usually needs next: mediums,
// brushes, a palette and canvas beside an oil colour; a fixative, a colour
// remover and white shirts beside a RIT dye. Each slot takes the first
// in-stock product with a photo that fits it; a slot with nothing in the
// catalogue yet simply stays out (the RIT slots fill as soon as such
// products are added in /manage).
import { products, Product } from "../data/catalog";

type Rule = { when: (p: Product) => boolean; slots: ((q: Product) => boolean)[] };

const RULES: Rule[] = [
  {
    when: (p) => p.sub === "צבעי שמן",
    slots: [
      (q) => q.third === "עזרים ומדיומים לצבע שמן" && /מדיום|medium|liquin/i.test(q.name),
      (q) => q.category === "brushes" && /לצבעי שמן/.test(q.name),
      (q) => /פלטה עץ/.test(q.name),
      (q) => q.category === "paper" && /קנבס|קנווס/.test(q.name + " " + q.third),
    ],
  },
  {
    when: (p) => /^RIT/i.test(p.third),
    slots: [
      (q) => /fixative|colorstay|color stay|מקבע (צבע )?ל?בד/i.test(q.name),
      (q) => /color remover|מסיר צבע/i.test(q.name),
      (q) => /חולצ|טישרט|t-?shirt/i.test(q.name),
    ],
  },
];

const cache = new Map<string, Product[]>();

export const pairsWith = (p: Product): Product[] => {
  const hit = cache.get(p.id);
  if (hit) return hit;
  const rule = RULES.find((r) => r.when(p));
  const picks: Product[] = [];
  if (rule) {
    for (const slot of rule.slots) {
      const q = products.find(
        (x) => x.id !== p.id && !x.soldOut && x.isActive !== false && !!x.img && slot(x) && !picks.includes(x)
      );
      if (q) picks.push(q);
    }
  }
  cache.set(p.id, picks);
  return picks;
};
