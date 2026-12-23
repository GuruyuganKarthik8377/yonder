// What a dedication may say.

/** The contract's own rule: words::plain() with the marks star.rs allows. */
export const MAX_DEDICATION = 40;
export const allowed = (to: string) => to.length <= MAX_DEDICATION && /^[A-Za-z0-9 \-',!?]+$/.test(to) && /[A-Za-z0-9]/.test(to);
/** An event's name goes on certificates: hunt.rs allows a few more marks in it. */
export const MAX_TITLE = 60;
export const titled = (t: string) => t.length <= MAX_TITLE && /^[A-Za-z0-9 \-',!?:()]+$/.test(t) && /[A-Za-z0-9]/.test(t);
/** "Café & Código" becomes "Cafe and Codigo": the contract draws plain letters only. */
export const tidyTitle = (t: string) => tidy(t.replaceAll("&", " and ")).normalize("NFD").replace(/\p{M}/gu, "");
/** Phones type curly quotes and long dashes. */
export const tidy = (to: string) => to.trim().replace(/\s+/g, " ").replace(/[‘’]/g, "'").replace(/[–—]/g, "-");
