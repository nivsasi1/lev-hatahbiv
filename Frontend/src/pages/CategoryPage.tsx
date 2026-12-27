import { useState, useEffect } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  getCategory,
  productsByCategory,
  subsOfCategory,
  shekel,
  finalPrice,
  slugOf,
  subPath,
  subFromParam,
  seriesOfShelf,
  shelfPicksOf,
  shelfTitleOf,
  shelfIntroOf,
  brands,
} from "../data/catalog";
import { ProductCard } from "../components/ProductCard";
import { ProductThumb } from "../components/ProductThumb";
import { ProductArt } from "../components/ProductArt";
import { Splat } from "../components/Splat";
import { usePageMeta, categoryTitle, titleFor, breadcrumbLd } from "../lib/seo";
import { PHONE, useMediaQuery } from "../lib/useMediaQuery";
import "./price-range.css";
import "./category-phone.css";
import "./brand.css";

// The short paragraph under a phone page's title: its first sentence always;
// the rest stays in the page (for search engines) but folded until opened.
const IntroFold = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  const cut = text.indexOf(". ") + 1;
  const lead = cut > 0 ? text.slice(0, cut) : text;
  const more = cut > 0 ? text.slice(cut).trim() : "";
  return (
    <div className={`cat-intro${open ? " open" : ""}`}>
      <p>
        {lead}
        {more && (
          <>
            {" "}
            <span className="cat-intro-more">{more}</span>
          </>
        )}
      </p>
      {more && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "פחות" : "עוד על המדף"}
        </button>
      )}
    </div>
  );
};

// Category hub: sub-category tiles instead of an 800-item wall.
export const CategoryPage = () => {
  const { slug } = useParams();
  const category = getCategory(slug ?? "");
  const all = productsByCategory(slug ?? "");
  const phone = useMediaQuery(PHONE);

  usePageMeta({
    title: category ? categoryTitle(category.name) : titleFor("מדף לא נמצא"),
    description: category ? `${category.blurb} · ${all.length} מוצרים בלב התחביב, חנות ציוד אמנות ברחובות.` : undefined,
    path: `/category/${slug ?? ""}`,
    noindex: !category,
    jsonLd: category
      ? breadcrumbLd([
          { name: "ראשי", path: "/" },
          { name: category.name, path: `/category/${category.slug}` },
        ])
      : undefined,
  });

  if (!category) {
    return (
      <main className="page-main shell">
        <p className="empty-note">המדף הזה לא קיים... אולי הוא עוד מתייבש 🖌️</p>
      </main>
    );
  }

  const subs = subsOfCategory(slug!);
  const onSale = all
    .filter((p) => p.salePrice && !p.soldOut && p.img)
    .slice(0, 4);

  return (
    <main className="page-main">
      <section
        className="cat-hero"
        style={{ "--ch-soft": category.soft } as any}
      >
        <Splat color={category.color} size={150} style={{ top: "-12%", left: "4%", opacity: 0.6 }} />
        <Splat color={category.color} size={90} style={{ bottom: "-18%", right: "10%", opacity: 0.4 }} />
        <div className="shell">
          <div className="crumbs">
            <Link to="/">ראשי</Link> ‹ {category.name}
          </div>
          <h1 className="display">{category.name}</h1>
          <p>
            {category.blurb} · {all.length} מוצרים
          </p>
          {/* phone: what's on the shelf in a few lines (three, until opened) */}
          {phone && category.intro && <IntroFold text={category.intro} />}
        </div>
      </section>

      <section className="shell cat-products">
        <div className="section-head">
          <h2 className="display">בחרו מדף</h2>
          <div className="scribble" />
        </div>
        <div className="sub-grid">
          {subs.map(({ sub, count, cover }) => (
            <Link
              key={sub}
              to={subPath(slug!, sub)}
              className="sub-card"
              style={{ "--pc": category.color, "--pc-soft": category.soft } as any}
            >
              <div className={`frame ${cover ? "photo" : ""}`}>
                {cover ? (
                  <ProductThumb product={cover} />
                ) : (
                  <ProductArt kind={category.art} color={category.color} />
                )}
              </div>
              <div className="body">
                <span className="sub-name display">{sub}</span>
                <span className="sub-count">{count} מוצרים ←</span>
              </div>
            </Link>
          ))}
        </div>

        {onSale.length > 0 && (
          <>
            <div className="section-head">
              <h2 className="display">במבצע במדף הזה</h2>
              <div className="scribble" />
            </div>
            <div className="product-grid">
              {onSale.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
};

const PAGE_SIZE = 24;

type SortKey = "default" | "priceAsc" | "priceDesc";

const sorters: Record<SortKey, (a: any, b: any) => number> = {
  // "default" is the shelf's own order — the manager's picks, then the series in
  // the order set in /manage — and is built in the page, not by a comparator.
  default: () => 0,
  priceAsc: (a, b) => finalPrice(a) - finalPrice(b),
  priceDesc: (a, b) => finalPrice(b) - finalPrice(a),
};

// One sub-category: third-level (series/brand) chips + sort + pagination.
export const SubCategoryPage = () => {
  const { slug, sub: subParam } = useParams();
  // :sub is a slug ("צבעי-בד-טקסטיל"); the old raw-name links still resolve
  const sub = subFromParam(slug ?? "", subParam ?? "") ?? subParam ?? "";
  const [searchParams] = useSearchParams();
  const [sort, setSort] = useState<SortKey>("default");
  const [limit, setLimit] = useState(PAGE_SIZE);
  // subtle price-range filter (₪). null upper bound = "up to the max".
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState<number | null>(null);
  // the handle used last sits on top, so two handles that meet can always be
  // pulled apart again
  const [topThumb, setTopThumb] = useState<"min" | "max">("max");
  // phone: series chips, sort and price fold away under one "סינון ומיון"
  // button so the products start near the top of the screen
  const phone = useMediaQuery(PHONE);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    setSort("default");
    setLimit(PAGE_SIZE);
    setPriceMin(0);
    setPriceMax(null);
    setTopThumb("max");
    setFiltersOpen(false);
  }, [slug, sub]);

  // Infinite scroll. The sentinel node is kept in state, not a ref, so the
  // observer is rebuilt both when the node remounts (a filter changed) and after
  // every batch — a target that stays continuously intersecting never fires a
  // second time, which is what stalls the naive version half-way down a shelf.
  const [sentinel, setSentinel] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((l) => l + PAGE_SIZE * 2);
      },
      { rootMargin: "600px 0px" } // start fetching a screenful early
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [sentinel, limit]);

  const category = getCategory(slug ?? "");
  const all = productsByCategory(slug ?? "").filter((p) => p.sub === sub);
  // biggest series first, then the order the manager set in /manage
  const thirds = seriesOfShelf(all, slug ?? "", sub);
  // the series/brand chip lives in the URL (?third=<slug>) so shelves are linkable
  const thirdParam = searchParams.get("third");
  const third = thirdParam ? thirds.find((t) => slugOf(t) === thirdParam) ?? null : null;

  // a series shelf (?third=) is its own indexable page: own title/description/breadcrumb,
  // listed in the sitemap, and the target of the old Wix collection redirects
  const thirdCount = third ? all.filter((p) => p.third === third).length : 0;
  const intro = shelfIntroOf(slug ?? "", sub, third, third ? thirdCount : all.length);
  usePageMeta({
    title: category ? titleFor(`${third ?? sub} — ${category.name}`) : titleFor("מדף לא נמצא"),
    description: category
      ? intro
        ? intro
        : third
        ? `${third} — ${sub} במדף ${category.name}: ${thirdCount} מוצרים בלב התחביב, חנות ציוד אמנות ברחובות מאז 1985.`
        : `${sub} במדף ${category.name} — ${all.length} מוצרים בלב התחביב, חנות ציוד אמנות ברחובות מאז 1985.`
      : undefined,
    path: subPath(slug ?? "", sub) + (third ? `?third=${slugOf(third)}` : ""),
    noindex: !category || all.length === 0,
    jsonLd: category
      ? breadcrumbLd([
          { name: "ראשי", path: "/" },
          { name: category.name, path: `/category/${category.slug}` },
          { name: sub, path: subPath(category.slug, sub) },
          ...(third ? [{ name: third, path: `${subPath(category.slug, sub)}?third=${slugOf(third)}` }] : []),
        ])
      : undefined,
  });

  if (!category || all.length === 0) {
    return (
      <main className="page-main shell">
        <p className="empty-note">
          המדף הזה ריק כרגע... <Link to={`/category/${slug}`}>חזרה לקטגוריה ←</Link>
        </p>
      </main>
    );
  }

  const inView = third ? all.filter((p) => p.third === third) : all;
  const shelfBrands = brands.filter((b) => b.sections.some((s) => inView.some(s.match)));
  const showThirds = thirds.length > 1 || (thirds.length === 1 && thirds[0] !== "כללי");
  // price slider bounds: max product price in this sub, rounded up to ₪10
  const maxPrice = Math.max(10, Math.ceil(Math.max(...all.map(finalPrice)) / 10) * 10);
  const priceHi = priceMax ?? maxPrice;
  const priceActive = priceMin > 0 || priceMax !== null;
  // where the handles meet at an end only one of them can move: at the top the
  // low one (down), at ₪0 the high one (up) — that one must be the one grabbed
  const minOnTop =
    priceMin >= priceHi
      ? priceHi >= maxPrice || (priceMin > 0 && topThumb === "min")
      : topThumb === "min";
  const filtered = priceActive
    ? inView.filter((p) => {
        const v = finalPrice(p);
        return v >= priceMin && v <= priceHi;
      })
    : inView;
  // Shelf order = the series in the order the chips show them (the manager's
  // ranking from /manage), catalog order within a series. Without this the grid
  // followed the catalog's own order and putting a brand first in /manage only
  // moved its chip, not its products. Sort is stable, so within a series nothing
  // moves; a chosen series or a price sort replaces this order altogether.
  const seriesRank = new Map(thirds.map((t, i) => [t, i]));
  const sorted =
    sort !== "default"
      ? [...filtered].sort(sorters[sort])
      : third === null
        ? [...filtered].sort(
            (a, b) =>
              (seriesRank.get(a.third) ?? thirds.length) - (seriesRank.get(b.third) ?? thirds.length)
          )
        : filtered;
  // The manager's picks lead the shelf, but only in its default view: choosing a
  // series or a sort means the shopper asked for a different order.
  const leadIds = third === null && sort === "default" ? shelfPicksOf(slug ?? "", sub) : [];
  const rank = new Map(leadIds.map((id, i) => [id, i]));
  const lead = leadIds.length
    ? sorted
        .filter((p) => rank.has(p.id))
        .sort((a, b) => (rank.get(a.id) as number) - (rank.get(b.id) as number))
    : [];
  const rest = lead.length ? sorted.filter((p) => !rank.has(p.id)) : sorted;
  // With a heading the picks become their own labelled row and only the rest
  // paginates; without one they simply lead the single grid, as before.
  const leadTitle = lead.length ? shelfTitleOf(slug ?? "", sub) : "";
  const paged = leadTitle ? rest : [...lead, ...rest];
  const shown = paged.slice(0, limit);
  const remaining = paged.length - shown.length;
  const cheapest = Math.min(...all.map(finalPrice));
  const activeFilters = (third ? 1 : 0) + (priceActive ? 1 : 0) + (sort !== "default" ? 1 : 0);

  return (
    <main className="page-main">
      <section
        className="cat-hero compact"
        style={{ "--ch-soft": category.soft } as any}
      >
        <Splat color={category.color} size={110} style={{ top: "-18%", left: "6%", opacity: 0.5 }} />
        <div className="shell">
          <div className="crumbs">
            <Link to="/">ראשי</Link> ‹{" "}
            <Link to={`/category/${slug}`}>{category.name}</Link> ‹ {sub}
          </div>
          <h1 className="display">{sub}</h1>
          <p>
            {all.length} מוצרים · החל מ־{shekel(cheapest)}
          </p>
          {intro && (phone ? <IntroFold key={intro} text={intro} /> : <p className="shelf-intro">{intro}</p>)}
          {shelfBrands.map((b) => (
            <Link key={b.slug} to={`/brand/${b.slug}`} className="brand-link">
              לכל {b.title} ←
            </Link>
          ))}
        </div>
      </section>

      <section className="shell cat-products">
        {phone && (
          <div className="filter-fold">
            <button
              type="button"
              className={`filter-fold-btn${filtersOpen ? " open" : ""}`}
              aria-expanded={filtersOpen}
              aria-controls="shelf-filters"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              >
                <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
                <circle cx="16" cy="6" r="2" />
                <circle cx="10" cy="12" r="2" />
                <circle cx="18" cy="18" r="2" />
              </svg>
              סינון ומיון
              {activeFilters > 0 && <span className="filter-fold-n">{activeFilters}</span>}
            </button>
            {third && (
              <Link
                to={{ search: "" }}
                replace
                className="filter-fold-chip"
                aria-label={`הסרת הסינון ${third}`}
                onClick={() => setLimit(PAGE_SIZE)}
              >
                {third} ✕
              </Link>
            )}
            <span className="filter-fold-count">{filtered.length} מוצרים</span>
          </div>
        )}
        {/* folded on a phone until opened — still in the page, so the series
            links stay crawlable */}
        <div id="shelf-filters" className={`filter-bar${phone && !filtersOpen ? " is-folded" : ""}`}>
          {showThirds && (
            <div className="sub-chips">
              {/* real links (not buttons) so crawlers can discover every series shelf */}
              <Link
                to={{ search: "" }}
                replace
                className={`sub-chip ${third === null ? "active" : ""}`}
                style={{ "--sc": category.color } as any}
                onClick={() => setLimit(PAGE_SIZE)}
              >
                הכל ({all.length})
              </Link>
              {thirds.map((t) => (
                <Link
                  key={t}
                  to={{ search: `?third=${slugOf(t)}` }}
                  replace
                  className={`sub-chip ${third === t ? "active" : ""}`}
                  style={{ "--sc": category.color } as any}
                  onClick={() => setLimit(PAGE_SIZE)}
                >
                  {t}
                </Link>
              ))}
            </div>
          )}
          <div className="filter-tools">
          <select
            className="sort-select"
            value={sort}
            onChange={(e: any) => setSort(e.target.value as SortKey)}
            aria-label="מיון"
          >
            <option value="default">מיון: סדר המדף</option>
            <option value="priceAsc">מחיר: מהזול ליקר</option>
            <option value="priceDesc">מחיר: מהיקר לזול</option>
          </select>

          <div className="pr-filter" style={{ "--sc": category.color } as any}>
            <span className="pr-cap">מחיר</span>
            <div className="pr-slider">
              <div className="pr-track" />
              <div
                className="pr-range"
                style={{
                  left: `${(priceMin / maxPrice) * 100}%`,
                  width: `${((priceHi - priceMin) / maxPrice) * 100}%`,
                }}
              />
              <input
                type="range"
                min={0}
                max={maxPrice}
                step={1}
                value={priceMin}
                aria-label="מחיר מינימלי"
                className={minOnTop ? "is-top" : undefined}
                onPointerDown={() => setTopThumb("min")}
                onFocus={() => setTopThumb("min")}
                onInput={(e: any) => {
                  const raw = Number(e.target.value);
                  const v = Math.min(raw, priceHi);
                  // stopped at the high handle: once the stored value stops
                  // changing nothing re-renders, so put the handle back by hand
                  // or it slides on past the other one
                  if (v !== raw) e.target.value = String(v);
                  setPriceMin(v);
                  setLimit(PAGE_SIZE);
                }}
              />
              <input
                type="range"
                min={0}
                max={maxPrice}
                step={1}
                value={priceHi}
                aria-label="מחיר מקסימלי"
                className={minOnTop ? undefined : "is-top"}
                onPointerDown={() => setTopThumb("max")}
                onFocus={() => setTopThumb("max")}
                onInput={(e: any) => {
                  const raw = Number(e.target.value);
                  const v = Math.max(raw, priceMin);
                  if (v !== raw) e.target.value = String(v); // same as above
                  setPriceMax(v >= maxPrice ? null : v);
                  setLimit(PAGE_SIZE);
                }}
              />
            </div>
            <span className="pr-vals">
              {shekel(priceMin)}–{priceMax === null ? `${shekel(maxPrice)}` : shekel(priceMax)}
            </span>
            {/* always rendered (visibility toggled) so the row never shifts */}
            <button
              className={`pr-clear ${priceActive ? "" : "is-hidden"}`}
              onClick={() => {
                setPriceMin(0);
                setPriceMax(null);
                setLimit(PAGE_SIZE);
              }}
              aria-hidden={!priceActive}
              tabIndex={priceActive ? 0 : -1}
            >
              נקה
            </button>
          </div>
          </div>
        </div>

        {leadTitle && (
          <>
            <div className="section-head shelf-lead-head">
              <h2 className="display">{leadTitle}</h2>
              <div className="scribble" />
            </div>
            <div className="product-grid">
              {lead.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
            <div className="section-head">
              <h2 className="display">כל המוצרים במדף</h2>
              <div className="scribble" />
            </div>
          </>
        )}
        <div className="product-grid">
          {shown.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
        {remaining > 0 && (
          <>
            {/* the shopper never asks for the next page — reaching the end does.
                The sentinel sits a screenful early so the grid stays filled. */}
            <div ref={setSentinel} aria-hidden="true" />
            <p className="load-more-row" role="status">
              טוען עוד מוצרים… ({remaining} נותרו)
            </p>
          </>
        )}
        {shown.length === 0 && (
          <p className="empty-note">
            אין מוצרים בטווח המחיר הזה — נסו להרחיב את הטווח 🎨
          </p>
        )}
      </section>
    </main>
  );
};
