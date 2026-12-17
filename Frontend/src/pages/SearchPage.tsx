import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { searchProducts, finalPrice, getCategory } from "../data/catalog";
import { PHONE, useMediaQuery } from "../lib/useMediaQuery";
import { usePageMeta, titleFor } from "../lib/seo";
import { ProductCard } from "../components/ProductCard";
import { ShelvesGrid } from "../components/ShelvesGrid";
import { Splat } from "../components/Splat";
import "./search-phone.css";

const PAGE_SIZE = 24;

// /search?q=… — full results for the header search (Enter) and the 404 form.
export const SearchPage = () => {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  usePageMeta({ title: titleFor(q ? `חיפוש: ${q}` : "חיפוש"), path: "/search", noindex: true });

  const phone = useMediaQuery(PHONE);
  const [draft, setDraft] = useState(q);
  const [limit, setLimit] = useState(PAGE_SIZE);
  // phone only: narrow the results to one shelf, or order them by price
  const [catFilter, setCatFilter] = useState("");
  const [sort, setSort] = useState<"rel" | "low" | "high">("rel");
  // a new query (back/forward, header search) resets the input, page and tools
  useEffect(() => {
    setDraft(q);
    setLimit(PAGE_SIZE);
    setCatFilter("");
    setSort("rel");
  }, [q]);

  const results = useMemo(() => searchProducts(q), [q]);
  // shelves present in the results, most relevant first
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of results) m.set(p.category, (m.get(p.category) ?? 0) + 1);
    return [...m.entries()].map(([slug, count]) => ({ slug, count, name: getCategory(slug)?.name ?? slug }));
  }, [results]);
  const listed = useMemo(() => {
    if (!phone) return results;
    let r = catFilter ? results.filter((p) => p.category === catFilter) : results;
    if (sort !== "rel") {
      const dir = sort === "low" ? 1 : -1;
      // sold-out stays last whichever way the prices run
      r = [...r].sort(
        (a, b) => Number(!!a.soldOut) - Number(!!b.soldOut) || dir * (finalPrice(a) - finalPrice(b))
      );
    }
    return r;
  }, [phone, results, catFilter, sort]);
  const shown = listed.slice(0, limit);
  const remaining = listed.length - shown.length;

  const onSubmit = (e: any) => {
    e.preventDefault();
    const v = draft.trim();
    if (v && v !== q) setParams({ q: v }, { replace: true });
  };

  const countLine = !q
    ? "מה מחפשים היום?"
    : results.length === 0
    ? null
    : results.length === 1
    ? "נמצא מוצר אחד עבור "
    : `נמצאו ${results.length} מוצרים עבור `;

  return (
    <main className="page-main">
      <section className="cat-hero compact srch-hero" style={{ "--ch-soft": "#f0e7fa" } as any}>
        <Splat color="#7b3fbf" size={110} style={{ top: "-18%", left: "6%", opacity: 0.5 }} />
        <div className="shell">
          <div className="crumbs">
            <Link to="/">ראשי</Link> ‹ חיפוש
          </div>
          <h1 className="display">חיפוש</h1>
          {/* a phone already has the search field in its top bar */}
          {!phone && (
          <form className="srch-form" onSubmit={onSubmit} role="search">
            <input
              type="search"
              value={draft}
              onInput={(e: any) => setDraft(e.target.value)}
              placeholder="מה מחפשים? צבע, מכחול, נייר..."
              aria-label="חיפוש מוצרים"
              autoFocus={!q}
            />
            <button type="submit" className="btn">
              חיפוש
            </button>
          </form>
          )}
          {countLine && (
            <p className="srch-count" aria-live="polite">
              {countLine}
              {q && <span className="srch-q">„{q}”</span>}
            </p>
          )}
        </div>
      </section>

      <section className="shell cat-products srch-results">
        {phone && results.length > 1 && (
          <div className="srch-tools">
            {cats.length > 1 && (
              <div className="sub-chips srch-cats" role="group" aria-label="סינון לפי מדף">
                <button
                  type="button"
                  className={`sub-chip${catFilter ? "" : " active"}`}
                  aria-pressed={!catFilter}
                  onClick={() => {
                    setCatFilter("");
                    setLimit(PAGE_SIZE);
                  }}
                >
                  הכל ({results.length})
                </button>
                {cats.map((c) => (
                  <button
                    key={c.slug}
                    type="button"
                    className={`sub-chip${catFilter === c.slug ? " active" : ""}`}
                    aria-pressed={catFilter === c.slug}
                    onClick={() => {
                      setCatFilter(c.slug);
                      setLimit(PAGE_SIZE);
                    }}
                  >
                    {c.name} ({c.count})
                  </button>
                ))}
              </div>
            )}
            <select
              className="sort-select"
              value={sort}
              aria-label="מיון"
              onChange={(e: any) => {
                setSort(e.currentTarget.value);
                setLimit(PAGE_SIZE);
              }}
            >
              <option value="rel">מיון: הכי מתאים</option>
              <option value="low">מחיר: מהזול ליקר</option>
              <option value="high">מחיר: מהיקר לזול</option>
            </select>
          </div>
        )}
        {shown.length > 0 && (
          <div className="product-grid">
            {shown.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
        {remaining > 0 && (
          <div className="load-more-row">
            <button className="btn ghost" onClick={() => setLimit((l) => l + PAGE_SIZE * 2)}>
              להציג עוד ({remaining} נוספים)
            </button>
          </div>
        )}

        {q && results.length === 0 && (
          <p className="empty-note srch-empty">
            לא מצאנו כלום עבור <span className="srch-q">„{q}”</span> — נסו מילה אחרת או קצרה יותר 🎨
          </p>
        )}
        {results.length === 0 && <ShelvesGrid title={q ? "אולי במדפים האלה?" : "בוחרים מדף"} />}
      </section>
    </main>
  );
};
