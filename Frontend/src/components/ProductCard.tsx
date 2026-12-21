import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Product, getCategory, finalPrice, shekel, salePct, variantPricesVary } from "../data/catalog";
import { useCart } from "../context/cart-context";
import { ProductThumb } from "./ProductThumb";
import { cardName, cardSpec } from "../lib/productFacts";
import { cardZoom } from "../lib/imageZoom";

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
      {imgs.map((src, i) => {
        // phone only (App.css): zoom past a photo's white margin
        const zoom = cardZoom(src);
        return (
        <img
          key={src}
          src={src}
          alt={i === 0 ? product.name : ""}
          loading="lazy"
          className={`${i === active ? "on" : ""}${zoom ? " zoom" : ""}`}
          style={zoom as any}
          onError={() => setImgs((prev) => prev.filter((s) => s !== src))}
        />
        );
      })}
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
  // the brand / series and size under the name ("MTN94 · 400 מ"ל"). Shown on
  // phones only (CSS); leaves out the catch-all "כללי" and what the name says.
  const spec = cardSpec(product);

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
      <div className={`body${spec.length ? " has-series" : ""}`}>
        <span className="name">{cardName(product)}</span>
        {spec.length > 0 && (
          <span className="p-series">
            {spec.map((t, i) => (
              <span key={t}>
                {i > 0 && " · "}
                <bdi>{t}</bdi>
              </span>
            ))}
          </span>
        )}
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
