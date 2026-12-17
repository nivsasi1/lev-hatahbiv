// Shared bits for the 2026-09 homepage concepts (/designs/a "Studio", /designs/b "Pigment").
import { useEffect } from "react";
import {
  products,
  getProduct,
  siteSettings,
  isOnSale,
  asset,
  Product,
} from "../../data/catalog";

export const dzImg = (name: string) => asset(`/images/designs/${name}`);

// Re-skins the shared Layout chrome (header, page background) while a concept is
// mounted: puts a theme class on <html> and lazy-loads the concept's web fonts,
// so neither leaks into the live site.
export const useDesignTheme = (cls: string, fontHref: string) => {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(cls);
    const id = `font-${cls}`;
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = fontHref;
      document.head.appendChild(link);
    }
    return () => root.classList.remove(cls);
  }, [cls, fontHref]);
};

/* ---------- live "open now" — lives in lib/openHours (the phone homepage uses it too) ---------- */
export { openStatus, useOpenStatus } from "../../lib/openHours";
export type { OpenStatus } from "../../lib/openHours";

/* ---------- product picks (same rules as the live homepage) ---------- */
const heuristicFeatured = ["paints", "brushes", "drawing", "paper"]
  .map((slug) =>
    products.find(
      (p) =>
        p.category === slug &&
        p.img &&
        p.description.length > 40 &&
        /[֐-׿]/.test(p.name)
    )
  )
  .filter((p): p is Product => Boolean(p));

export const featuredPicks: Product[] =
  siteSettings.featuredIds.length > 0
    ? siteSettings.featuredIds
        .map((id) => getProduct(id))
        .filter((p): p is Product => Boolean(p))
    : heuristicFeatured;

export const salePicks: Product[] = (
  siteSettings.saleIds.length > 0
    ? siteSettings.saleIds
        .map((id) => getProduct(id))
        .filter((p): p is Product => Boolean(p) && isOnSale(p as Product))
    : products.filter(isOnSale)
).slice(0, 8);

// can be dropped straight into the cart from a card (no option to choose first)
export const quickAddable = (p: Product) => !p.soldOut && !p.variants?.length;

export const yearsOpen = (since: string) =>
  new Date().getFullYear() - Number(since);
