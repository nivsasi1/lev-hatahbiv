import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Brand, BrandSection, getBrand, products } from "../data/catalog";
import { ProductCard } from "../components/ProductCard";
import { Splat } from "../components/Splat";
import { breadcrumbLd, titleFor, usePageMeta } from "../lib/seo";
import { NotFoundPage } from "./NotFoundPage";
import "./brand.css";

const FIRST = 12;

const Section = ({ section, index }: { section: BrandSection; index: number }) => {
  const [open, setOpen] = useState(false);
  const items = products.filter(section.match);
  if (items.length === 0) return null;
  const shown = open ? items : items.slice(0, FIRST);
  return (
    <section id={`series-${index}`} className="brand-series">
      <div className="section-head">
        <h2 className="display">{section.title}</h2>
        <div className="scribble" />
      </div>
      <p className="brand-blurb">
        {section.blurb} · {items.length} מוצרים
      </p>
      <div className="product-grid">
        {shown.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
      {shown.length < items.length && (
        <div className="load-more-row">
          <button type="button" className="btn ghost" onClick={() => setOpen(true)}>
            לכל {items.length} המוצרים
          </button>
        </div>
      )}
    </section>
  );
};

const BrandView = ({ brand }: { brand: Brand }) => {
  const path = `/brand/${brand.slug}`;
  usePageMeta({
    title: titleFor(`${brand.title} ${brand.name}`),
    description: brand.description,
    path,
    jsonLd: breadcrumbLd([
      { name: "ראשי", path: "/" },
      { name: brand.title, path },
    ]),
  });

  return (
    <main className="page-main">
      <section className="cat-hero compact" style={{ "--ch-soft": brand.soft }}>
        <Splat color={brand.color} size={130} style={{ top: "-14%", left: "5%", opacity: 0.5 }} />
        <div className="shell">
          <div className="crumbs">
            <Link to="/">ראשי</Link> ‹ {brand.title}
          </div>
          <h1 className="display">{brand.title}</h1>
          <div className="brand-intro">
            {brand.intro.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
          <nav className="sub-chips" aria-label={`הסדרות של ${brand.name}`}>
            {brand.sections.map((s, i) => (
              <a key={s.title} className="sub-chip" href={`#series-${i}`} style={{ "--sc": brand.color }}>
                {s.title}
              </a>
            ))}
          </nav>
        </div>
      </section>
      <div className="shell cat-products">
        {brand.sections.map((s, i) => (
          <Section key={s.title} section={s} index={i} />
        ))}
      </div>
    </main>
  );
};

// /brand/:slug — everything the shop carries from one brand, across shelves.
export const BrandPage = () => {
  const { slug } = useParams();
  const brand = getBrand(slug ?? "");
  return brand ? <BrandView brand={brand} /> : <NotFoundPage />;
};
