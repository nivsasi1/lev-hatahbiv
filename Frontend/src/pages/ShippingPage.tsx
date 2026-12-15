import { Link } from "react-router-dom";
import {
  store,
  shekel,
  COURIER_PRICE,
  REDUCED_SHIPPING_PRICE,
  REDUCED_SHIPPING_FROM,
  FREE_SHIPPING_FROM,
} from "../data/catalog";
import { usePageMeta, titleFor } from "../lib/seo";

// "₪35" keeps its order inside Hebrew text, as on the rest of the site
const Price = ({ n }: { n: number }) => <bdi dir="ltr">{shekel(n)}</bdi>;

// Shipping terms in one place: prices, how a parcel travels (packed here, then
// delivered by the distribution company on its own schedule — the company is
// deliberately not named) and when delivery can take longer.
export const ShippingPage = () => {
  usePageMeta({
    title: titleFor("משלוחים ואיסוף עצמי"),
    description: `משלוח עד הבית מלב התחביב: ${shekel(COURIER_PRICE)}, ${shekel(
      REDUCED_SHIPPING_PRICE
    )} בהזמנה מעל ${shekel(REDUCED_SHIPPING_FROM)} וחינם מעל ${shekel(
      FREE_SHIPPING_FROM
    )}. איסוף עצמי מהחנות ברחובות ללא עלות.`,
    path: "/shipping",
  });
  return (
    <main className="page-main shell a11y-page legal-page">
      <h1 className="display">משלוחים ואיסוף עצמי</h1>
      <p>אנחנו עושים כל מה שאפשר כדי שההזמנה תגיע אליכם כמה שיותר מהר.</p>

      <h2 className="display">מחירים וזמני הגעה</h2>
      <ul>
        <li>
          <strong>
            משלוח עד הבית: <Price n={COURIER_PRICE} />
          </strong>
          . בהזמנה מעל <Price n={REDUCED_SHIPPING_FROM} /> המשלוח <Price n={REDUCED_SHIPPING_PRICE} />,
          ומעל <Price n={FREE_SHIPPING_FROM} /> הוא חינם. בדרך כלל ההזמנה מגיעה {store.courierEta}.
        </li>
        <li>
          <strong>איסוף עצמי מהחנות: חינם</strong>. ב{store.address}. נעדכן אתכם בוואטסאפ
          כשההזמנה מוכנה לאיסוף.
        </li>
      </ul>

      <h2 className="display">איך המשלוח עובד</h2>
      <p>
        אחרי שההזמנה מתקבלת אנחנו אורזים אותה, מעבירים אותה לחברת ההפצה ומעדכנים אתכם בוואטסאפ
        כשהיא יוצאת. מרגע שהיא אצל חברת ההפצה, היא מגיעה לפי זמני ואזורי החלוקה של החברה.
      </p>

      <h2 className="display">מתי זה יכול לקחת יותר זמן</h2>
      <ul>
        <li>בחודשים נובמבר ודצמבר, בימי מבצעים (SALE) ובחגים ייתכנו עיכובים בזמני האספקה.</li>
        <li>
          ביישובים מרוחקים, כמו אילת, יישובי הערבה ורמת הגולן, זמני האספקה עשויים להיות ארוכים
          יותר.
        </li>
        <li>
          מוצרים גדולים מסוימים, כמו ארגזי חימר, קאפה וגיליונות קרטון גדולים, נמכרים באיסוף עצמי
          בלבד. זה מצוין בעמוד המוצר.
        </li>
      </ul>

      <h2 className="display">שאלות על משלוח</h2>
      <p>
        רוצים לדעת איפה ההזמנה? כתבו לנו ב
        <a href={`https://wa.me/${store.phoneIntl}`} target="_blank" rel="noreferrer">
          וואטסאפ
        </a>{" "}
        או התקשרו: <a href={`tel:${store.phone}`}>{store.phone}</a>. החזרות וביטולים מפורטים
        בעמוד <Link to="/returns">ביטולים והחזרות</Link>.
      </p>

      <p className="a11y-updated">עודכן לאחרונה: דצמבר 2026</p>
    </main>
  );
};
