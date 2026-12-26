import "server-only";

/**
 * Phone-number detection for reader comments and names (see commentBrain.ts).
 * Catches the tricks people use: "0 3 0 0", "O3OO", "zero three", Urdu / Arabic digits.
 */

const DIGIT_WORDS: [RegExp, string][] = [
  [/\bzero\b|\bsifr\b/gi, "0"],
  [/\bone\b|\bek\b|\baik\b/gi, "1"],
  [/\btwo\b/gi, "2"],
  [/\bthree\b/gi, "3"],
  [/\bfour\b|\bchaar\b/gi, "4"],
  [/\bfive\b|\bpaanch\b|\bpanch\b/gi, "5"],
  [/\bsix\b|\bchay\b|\bchey\b/gi, "6"],
  [/\bseven\b|\bsaat\b/gi, "7"],
  [/\beight\b|\baath\b/gi, "8"],
  [/\bnine\b|\bnau\b/gi, "9"],
  [/\bdouble\s+(\d)/gi, "$1$1"],
];

const URDU_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function normaliseDigits(text: string) {
  let t = text.replace(/[۰-۹]/g, (d) => String(URDU_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  t = t.replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));
  return t;
}

/** Does the text hide a phone number? */
export function hasPhone(text: string): boolean {
  // ISBNs are long digit runs but not phone numbers
  let t = normaliseDigits(String(text || "")).replace(/\bisbn(?:-1[03])?\s*[:#]?\s*[\d\s-]{10,17}[\dxX]/gi, " ");
  for (const [rx, d] of DIGIT_WORDS) t = t.replace(rx, d);
  // letters that stand in for digits ("O3OO I234567") — only inside chunks that already
  // contain a digit and nothing but digit-like characters, so normal words are untouched
  const deLeet = t
    .split(/(\s+)/)
    .map((tok) => (/\d/.test(tok) && /^[\doOiIlL|.\-_()+/]+$/.test(tok) ? tok.replace(/[oO]/g, "0").replace(/[iIlL|]/g, "1") : tok))
    .join("");
  const compact = deLeet.replace(/[\s.\-_()+/,*#~]/g, "");
  return (
    /(?:\+?92|0092|0)3\d{9}/.test(compact) || // 03xx xxxxxxx / +92 3xx…
    /(?:^|\D)3\d{9}(?:\D|$)/.test(compact) || // 3xx xxxxxxx without the 0
    /(?:\+?92|0)(?:21|22|41|42|51|52|53|55|61|62|68|81|91)\d{7,8}/.test(compact) || // landlines
    /\d{10,}/.test(compact) // any long run of digits (prices, pages and years are never this long)
  );
}
