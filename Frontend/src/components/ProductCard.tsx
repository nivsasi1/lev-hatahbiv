import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Product, getCategory, finalPrice, shekel, salePct, variantPricesVary } from "../data/catalog";
import { useCart } from "../context/cart-context";
import { ProductThumb } from "./ProductThumb";

const badgeClass = (badge: string) =>
  badge === "חדש" ? "new" : badge === "רב מכר" ? "hit" : "";

// Multi-photo products slowly crossfade through their gallery while hovered.
const CardGallery = ({ product }: { product: Product }) => {
  const [imgs, setImgs] = useState<string[]>(product.imgs ?? []);
  const [active, setActive] = useState(0);
  const timer = useRef<any>(null);

  useEffect(() => {
    setImgs(product.imgs ?? []);
    setActive(0);
  }, [product.id]);

  useEffect(() => () => clearInterval(timer.current), []);

  if (imgs.length < 2) return <ProductThumb product={product} />;

  const start = () => {
    clearInterval(timer.current);
    timer.current = setInterval(
      () => setActive((a) => (a + 1) % imgs.length),
      1300
    );
  };
  const stop = () => {
    clearInterval(timer.current);
    setActive(0);
  };

  return (
    <div
      className="card-gallery"
      onMouseEnter={start}
      onMouseLeave={stop}
      onTouchStart={start}
      onTouchEnd={stop}
    >
      {imgs.map((src, i) => (
        <img
          key={src}
          src={src}
          alt={i === 0 ? product.name : ""}
          loading="lazy"
          className={i === active ? "on" : ""}
          onError={() => setImgs((prev) => prev.filter((s) => s !== src))}
        />
      ))}
      <span className="gallery-dots" aria-hidden="true">
        {imgs.map((_, i) => (
          <i key={i} className={i === active ? "on" : ""} />
        ))}
      </span>
    </div>
  );
};

export const ProductCard = ({ product }: { product: Product }) => {
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  const cat = getCategory(product.category);

  // hidden products never render, even if one slips into the data
  if (product.isActive === false) return null;

  const pct = salePct(product);
  // products with options need a choice first — the button rides the card's
  // Link to the product page instead of adding blind; price shows "מ־" when
  // the options differ in price
  const needsChoice = !!product.variants?.length;
  const fromPrice = variantPricesVary(product);
  // the brand / series under the name ("דניאל סמית שפופרת" under "Viridian -
  // Series 2"). Shown on phones only (CSS); skipped when it's the catch-all
  // "כללי" or the name already says it.
  const series =
    product.third && product.third !== "כללי" && !product.name.toLowerCase().includes(product.third.toLowerCase())
      ? product.third
      : "";

  const onAdd = (e: any) => {
    if (product.soldOut) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (needsChoice) return; // let the Link navigate to the product page
    e.preventDefault();
    e.stopPropagation();
    add(product);
    setAdded(true);
    setTimeout(() => setAdded(false), 1200);
  };

  return (
    <Link
      to={`/product/${product.id}`}
      className={`p-card ${product.soldOut ? "soldout" : ""}`}
      style={{ "--pc": cat?.color, "--pc-soft": cat?.soft } as any}
    >
      {product.badge && pct === 0 && (
        <span className={`p-badge ${badgeClass(product.badge)}`}>
          {product.badge}
        </span>
      )}
      <div className={`frame ${product.img ? "photo" : ""}`}>
        <CardGallery product={product} />
        {/* bold red discount starburst (same look as the /designs kinetic card) */}
        {pct > 0 && !product.soldOut && (
          <span className="sale-burst" aria-hidden="true">
            {pct}%-
          </span>
        )}
        {product.soldOut && <div className="oos-strip">אזל מהמלאי</div>}
      </div>
      <div className={`body${series ? " has-series" : ""}`}>
        <span className="name">{product.name}</span>
        {series && <span className="p-series">{series}</span>}
        <div className="foot">
          <span className={`price-tag ${product.salePrice ? "on-sale" : ""}`}>
            {product.salePrice && (
              <span className="was">{shekel(product.price)}</span>
            )}
            <span className="now">
              {fromPrice && <small className="from">מ־</small>}
              {shekel(finalPrice(product))}
            </span>
          </span>
          <button
            className={`add-btn ${added ? "added" : ""}`}
            onClick={onAdd}
            disabled={product.soldOut}
            aria-label={
              product.soldOut
                ? "אזל מהמלאי"
                : needsChoice
                  ? `לבחירת ${product.variantLabel || "אפשרות"} — ${product.name}`
                  : `הוספת ${product.name} לעגלה`
            }
          >
            {product.soldOut ? "אזל" : needsChoice ? "לבחירה ←" : added ? "✓ נוסף" : "+ לעגלה"}
          </button>
        </div>
      </div>
    </Link>
  );
};
