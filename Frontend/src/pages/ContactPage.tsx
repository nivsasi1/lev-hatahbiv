import { Link } from "react-router-dom";
import { store } from "../data/catalog";
import { usePageMeta, titleFor, localBusinessLd } from "../lib/seo";

export const ContactPage = () => {
  usePageMeta({
    title: titleFor("צור קשר"),
    description: `צור קשר עם לב התחביב — חנות ציוד אמנות ויצירה ברחוב ${store.address}. טלפון ${store.phone}, פתוחים א'–ו' בבוקר ובימים א', ב', ד', ה' גם אחה"צ.`,
    path: "/contact",
    jsonLd: localBusinessLd(),
  });
  return (
  <main className="page-main shell a11y-page legal-page">
    <h1 className="display">צור קשר</h1>
    <p>
      נשמח לעזור בכל שאלה על מוצרים, הזמנות או ייעוץ אישי — בטלפון, במייל, בוואטסאפ,
      או פשוט בביקור בחנות ב{store.address}.
    </p>

    <h2 className="display">פרטי התקשרות</h2>
    <ul>
      <li>
        טלפון: <a href={`tel:${store.phone}`}>{store.phone}</a>
      </li>
      <li>
        וואטסאפ:{" "}
        <a href={`https://wa.me/${store.phoneIntl}`} target="_blank" rel="noreferrer">
          שליחת הודעה
        </a>
      </li>
      <li>
        אימייל: <a href={`mailto:${store.email}`}>{store.email}</a>
      </li>
      <li>
        כתובת:{" "}
        <a href={store.maps} target="_blank" rel="noreferrer">
          {store.address}
        </a>{" "}
        (
        <a href={store.waze} target="_blank" rel="noreferrer">
          ניווט ב-Waze
        </a>
        )
      </li>
    </ul>

    <h2 className="display">שעות פעילות</h2>
    <ul>
      {store.hours.map((h) => (
        <li key={h.days}>
          {h.days}: {h.time}
        </li>
      ))}
    </ul>

    <h2 className="display">משלוחים ואיסוף</h2>
    <p>
      מחירי המשלוח, זמני ההגעה ומתי ייתכנו עיכובים מפורטים בעמוד{" "}
      <Link to="/shipping">משלוחים ואיסוף עצמי</Link>.
    </p>

    <h2 className="display">עקבו אחרינו</h2>
    <p>
      <a href={store.facebook} target="_blank" rel="noreferrer">
        פייסבוק
      </a>{" "}
      ·{" "}
      <a href={store.instagram} target="_blank" rel="noreferrer">
        אינסטגרם
      </a>
    </p>

    <h2 className="display">פרטי העסק</h2>
    <p>
      {store.legalName} · ח.פ {store.companyId} · {store.address}
    </p>

    <p className="a11y-updated">פותחים דלת מאז {store.since}</p>
  </main>
  );
};
