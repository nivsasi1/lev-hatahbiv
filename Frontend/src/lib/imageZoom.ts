// Many product photos (colour swatches above all) show the product small in
// the middle of a wide white margin. image-trims.json holds, per photo, where
// the product actually sits — measured once from the photo's pixels — and the
// phone's product cards zoom into that box. Only white margin is ever cut
// away; a photo that isn't in the table (a new upload) simply shows as it is.
import trims from "../data/image-trims.json";

// [left, top, right, bottom] of the product as fractions of the photo, then
// the photo's width / height
type Box = [number, number, number, number, number];
const TRIMS = trims as unknown as Record<string, Box>;

// the phone card's photo box: frame 1 : 0.95, less its small inset
const FRAME = 1.055;
const MARGIN = 0.92; // leave a little white around the product
const MAX_ZOOM = 2.4;

const nameOf = (url: string) => {
  try {
    return decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));
  } catch {
    return url.slice(url.lastIndexOf("/") + 1);
  }
};

// CSS variables for the zoom (used by the phone rule in App.css), or nothing
export const cardZoom = (url: string): Record<string, string> | undefined => {
  const box = TRIMS[nameOf(url)];
  if (!box) return undefined;
  const [x0, y0, x1, y1, aspect] = box;
  // where object-fit: contain draws the photo inside the box, as fractions
  const rw = aspect >= FRAME ? 1 : aspect / FRAME;
  const rh = aspect >= FRAME ? FRAME / aspect : 1;
  const left = (1 - rw) / 2 + x0 * rw;
  const right = (1 - rw) / 2 + x1 * rw;
  const top = (1 - rh) / 2 + y0 * rh;
  const bottom = (1 - rh) / 2 + y1 * rh;
  const scale = Math.min(MARGIN / (right - left), MARGIN / (bottom - top), MAX_ZOOM);
  if (scale < 1.12) return undefined;
  // scale about the box's centre, then slide the product's centre back to it
  const dx = -scale * ((left + right) / 2 - 0.5) * 100;
  const dy = -scale * ((top + bottom) / 2 - 0.5) * 100;
  return {
    "--zs": scale.toFixed(3),
    "--zx": `${dx.toFixed(2)}%`,
    "--zy": `${dy.toFixed(2)}%`,
  };
};
