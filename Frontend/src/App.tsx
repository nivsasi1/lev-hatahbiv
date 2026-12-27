import "./App.css";
import { useEffect, useRef } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  Outlet,
  Link,
  useLocation,
} from "react-router-dom";
import { CartProvider } from "./context/cart-context";
import { Header } from "./components/Header";
import { Footer } from "./components/Footer";
import { CartSheet } from "./components/CartSheet";
import { NewsletterDialog } from "./components/NewsletterDialog";
import { ConsentBanner } from "./components/ConsentBanner";
import { HomePage } from "./pages/HomePage";
import { CategoryPage, SubCategoryPage } from "./pages/CategoryPage";
import { BrandPage } from "./pages/BrandPage";
import { ProductPage } from "./pages/ProductPage";
import { CartPage } from "./pages/CartPage";
import { SalePage } from "./pages/SalePage";
import { AdminPage } from "./pages/adminpage";
import { AccessibilityPage } from "./pages/AccessibilityPage";
import { TermsPage } from "./pages/TermsPage";
import { ReturnsPage } from "./pages/ReturnsPage";
import { ShippingPage } from "./pages/ShippingPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { ContactPage } from "./pages/ContactPage";
import { ThankYouPage } from "./pages/ThankYouPage";
import { SearchPage } from "./pages/SearchPage";
import { WorkshopsPage } from "./pages/WorkshopsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import DesignsIndex from "./pages/designs/DesignsIndex";
import DesignStudio from "./pages/designs/DesignStudio";
import DesignPigment from "./pages/designs/DesignPigment";
import DesignGallery from "./pages/designs/DesignGallery";
import DesignCraft from "./pages/designs/DesignCraft";
import DesignKinetic from "./pages/designs/DesignKinetic";
import DesignClay from "./pages/designs/DesignClay";
import DesignMuseum from "./pages/designs/DesignMuseum";
import DesignMagazine from "./pages/designs/DesignMagazine";
import { A11yWidget } from "./components/A11yWidget";
import { initAnalytics, trackPageView } from "./data/analytics";
import { CHECKOUT_WIDE, useMediaQuery } from "./lib/useMediaQuery";

initAnalytics(); // no-op unless VITE_GA_ID is configured

const Layout = () => {
  const { pathname } = useLocation();
  const wideCheckout = useMediaQuery(CHECKOUT_WIDE);
  const mainRef = useRef<HTMLDivElement>(null);
  const firstRun = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    trackPageView(pathname);
    // a11y: on SPA navigation, move focus to the main region so keyboard and
    // screen-reader users land on the new page (not the stale, unmounted link).
    // Skip the initial load so we don't steal focus on arrival.
    if (firstRun.current) {
      firstRun.current = false;
    } else {
      mainRef.current?.focus({ preventScroll: true });
    }
  }, [pathname]);

  const isAdmin =
    typeof window !== "undefined" &&
    !!sessionStorage.getItem("lh-admin-jwt") &&
    !pathname.startsWith("/manage");

  return (
    <div className="page">
      <a href="#main" className="skip-link">
        דלג לתוכן
      </a>
      {/* on a phone the cart/checkout has its own slim header (logo + back) —
          fewer ways to wander off mid-purchase, more room; wide screens keep
          the site header */}
      {(pathname !== "/cart" || wideCheckout) && <Header />}
      <div id="main" ref={mainRef} tabIndex={-1} className="route-region">
        <Outlet />
      </div>
      <Footer />
      <CartSheet />
      <NewsletterDialog />
      <ConsentBanner />
      <A11yWidget />
      {isAdmin && (
        <Link to="/manage" className="admin-return">
          🛠 לניהול
        </Link>
      )}
    </div>
  );
};

const router = createBrowserRouter(
  [
    {
      element: <Layout />,
      children: [
        { path: "/", element: <HomePage /> },
        { path: "/category/:slug", element: <CategoryPage /> },
        { path: "/category/:slug/:sub", element: <SubCategoryPage /> },
        { path: "/brand/:slug", element: <BrandPage /> },
        { path: "/product/:id", element: <ProductPage /> },
        { path: "/cart", element: <CartPage /> },
        { path: "/sale", element: <SalePage /> },
        { path: "/manage", element: <AdminPage /> },
        { path: "/accessibility", element: <AccessibilityPage /> },
        { path: "/terms", element: <TermsPage /> },
        { path: "/returns", element: <ReturnsPage /> },
        { path: "/shipping", element: <ShippingPage /> },
        { path: "/privacy", element: <PrivacyPage /> },
        { path: "/contact", element: <ContactPage /> },
        { path: "/thank-you", element: <ThankYouPage /> },
        { path: "/search", element: <SearchPage /> },
        { path: "/workshops", element: <WorkshopsPage /> },
        { path: "/designs", element: <DesignsIndex /> },
        { path: "/designs/a", element: <DesignStudio /> },
        { path: "/designs/b", element: <DesignPigment /> },
        { path: "/designs/d", element: <DesignGallery /> },
        { path: "/designs/c", element: <DesignCraft /> },
        { path: "/designs/e", element: <DesignKinetic /> },
        { path: "/designs/g", element: <DesignClay /> },
        { path: "/designs/i", element: <DesignMuseum /> },
        { path: "/designs/j", element: <DesignMagazine /> },
        // the Worker already answers unknown paths with HTTP 404 (worker/seo.ts); this is the body
        { path: "*", element: <NotFoundPage /> },
      ],
    },
  ],
  // matches Vite's base, so routing works under the GitHub Pages subfolder
  { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" }
);

const App = () => (
  <CartProvider>
    <RouterProvider router={router} />
  </CartProvider>
);

export default App;
