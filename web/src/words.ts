// What players and organisers may write, by the contract's own rules.

/** The contract's own rule: words::plain() with the marks star.rs allows. */
export const MAX_DEDICATION = 40;
export const allowed = (to: string) => to.length <= MAX_DEDICATION && /^[A-Za-z0-9 \-',!?]+$/.test(to) && /[A-Za-z0-9]/.test(to);
/** An event's name goes on certificates: hunt.rs allows a few more marks in it. */
export const MAX_TITLE = 60;
export const titled = (t: string) => t.length <= MAX_TITLE && /^[A-Za-z0-9 \-',!?:()]+$/.test(t) && /[A-Za-z0-9]/.test(t);
/** hunt.rs allows letters, numbers, spaces, - and _ in a nickname. */
export const MAX_NICKNAME = 20;
export const nicknamed = (n: string) => n.length <= MAX_NICKNAME && /^[A-Za-z0-9 _-]+$/.test(n) && /[A-Za-z0-9]/.test(n);
/** "José 🚀" becomes "Jose". */
export const tidyNickname = (n: string) => tidy(tidy(n).replace(/[^A-Za-z0-9 _-]/g, "")).slice(0, MAX_NICKNAME).trim();

/** Letters that are not a plain one with a mark on it. */
const PLAIN: Record<string, string> = { ß: "ss", æ: "ae", Æ: "Ae", œ: "oe", Œ: "Oe", ø: "o", Ø: "O", đ: "d", Đ: "D", ł: "l", Ł: "L", ı: "i", þ: "th", Þ: "Th", ð: "d", Ð: "D" };
/** What someone typed, in the plain letters the contract can draw: "José & Zoë ❤️" becomes "Jose and Zoe".
 *  Other scripts stay as they are, to be refused in words. */
export const tidy = (typed: string) =>
  typed.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[ßæÆœŒøØđĐłŁıþÞðÐ]/g, (c) => PLAIN[c]).normalize("NFC")
    .replace(/&/g, " and ").replace(/[‘’`´]/g, "'").replace(/[‐-―]/g, "-")
    .replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\ufe0f\u200d."“”]/gu, "")
    .replace(/\s+/g, " ").trim();
