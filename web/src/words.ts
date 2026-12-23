// What a dedication may say.

/** The contract's own rule: words::plain() with the marks star.rs allows. */
export const MAX_DEDICATION = 40;
export const allowed = (to: string) => to.length <= MAX_DEDICATION && /^[A-Za-z0-9 \-',!?]+$/.test(to) && /[A-Za-z0-9]/.test(to);
/** Phones type curly quotes and long dashes. */
export const tidy = (to: string) => to.trim().replace(/\s+/g, " ").replace(/[‘’]/g, "'").replace(/[–—]/g, "-");
