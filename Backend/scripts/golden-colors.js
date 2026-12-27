// Golden's acrylic shades: how a catalogue name maps to the manufacturer's own
// spelling, and the spec line of every Heavy Body colour. The table is
// Backend/data/golden-heavy-body.json, taken from the tube labels and the
// colour pages on goldenartistcolors.com.
const colors = require("../data/golden-heavy-body.json").colors;

const HEAVY_BODY = "GOLDEN HEAVY BODY";
const FLUID = "Golden Fluid 30ml";

// spelling slips in the catalogue's shade names
const SLIPS = [
  [/\bpyrole\b/gi, "Pyrrole"],
  [/\bbismoth\b/gi, "Bismuth"],
  [/\bprimorse\b/gi, "Primrose"],
  [/\bturquois\b/gi, "Turquoise"],
  [/\bgrey\b/gi, "Gray"],
  [/^titan yellow$/i, "Titanate Yellow"],
  [/^light ultramarine$/i, "Light Ultramarine Blue"],
  [/^red fine interference$/i, "Interference Red (Fine)"],
];
const fixSlips = (s) => SLIPS.reduce((out, [rx, to]) => out.replace(rx, to), s.trim());

const byName = new Map(Object.entries(colors).map(([name, c]) => [name.toLowerCase(), { name, ...c }]));

// the colour behind a bare shade name; null for a name already rewritten
const heavyBody = (name) => byName.get(fixSlips(name).toLowerCase()) ?? null;

// "AZO GOLD IV S4" → "Azo Gold": the suffix is the series, twice
const FLUID_OLD = /^(.+?)(?:\s+(?:I|II|III|IV|V))?\s+S\d$/;
const fluidShade = (name) => {
  const m = FLUID_OLD.exec(name.trim());
  if (!m) return null;
  const title = m[1].toLowerCase().replace(/(^|[\s(])([a-z])/g, (_, gap, c) => gap + c.toUpperCase());
  return fixSlips(title);
};

const heavyBodyAbout = (c) => {
  const specs = [
    ["נפח", "59 מ״ל"],
    ["סדרה", c.series],
    ["פיגמנטים", c.pigments],
    ["אטימות", c.opacity],
    ["עמידות לאור", c.lightfastness],
    ["גימור", c.sheen],
  ];
  return [
    `צבע אקריליק מקצועי של Golden מסדרת Heavy Body, בגוון ${c.name}, בשפופרת 59 מ״ל. מרקם סמיך וחמאתי ששומר על משיכות המכחול וסימני השפכטל, עם ריכוז פיגמנט גבוה וללא חומרי מילוי. מתייבש לשכבה גמישה ועמידה, ומתאים לבד, לנייר ולעץ.`,
    specs
      .filter(([, value]) => value)
      .map(([label, value]) => `${label}: ${value}`)
      .join(" | "),
  ]
    .map((text) => `<p dir="rtl">${text}</p>`)
    .join("");
};

module.exports = { HEAVY_BODY, FLUID, heavyBody, heavyBodyAbout, fluidShade };
