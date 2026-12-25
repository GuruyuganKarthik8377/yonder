/** Whether the page as it is online now starts with another script than this one did. */
export const moved = (script: string, page: string) => /<script[^>]+type="module"/.test(page) && !page.includes(script.split("/").pop()!);

/** A new version of the site replaces the files of the last one. A page that was
 *  already open then can't load the parts it had not needed yet, so it starts
 *  again as the new version. What a player has done is on Stellar or in this
 *  browser, so nothing is lost. When there is no new version, `failed` hears of it. */
export function keepCurrent(failed: () => void) {
  addEventListener("vite:preloadError", () => {
    const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
    void fetch(location.pathname, { cache: "no-store" }).then(async (r) => !!script && r.ok && moved(script, await r.text())).catch(() => false).then((updated) => (updated ? location.reload() : failed()));
  });
}
