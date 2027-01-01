export type LegacyScript = {
  src: string | null;
  content: string;
  attributes: Array<[string, string]>;
};

/**
 * Load legacy page scripts without suppressing scripts belonging to later
 * client-side routes. External files are cached by their resolved URL;
 * inline page scripts run on each page mount because they commonly bind to
 * route-specific DOM elements.
 */
export async function loadLegacyScripts(
  specifications: LegacyScript[],
  documentRef: Document,
  routeBase: string,
  loadedScripts: Map<string, Promise<void>>,
): Promise<void> {
  const loadOne = (specification: LegacyScript): Promise<void> => {
    const script = documentRef.createElement("script");

    for (const [name, value] of specification.attributes) {
      if (name === "src" || name === "async" || name === "defer") continue;
      script.setAttribute(name, value);
    }

    if (!specification.src) {
      script.textContent = specification.content;
      documentRef.body.appendChild(script);
      return Promise.resolve();
    }

    const sourceUrl = new URL(specification.src, routeBase).href;
    const existing = loadedScripts.get(sourceUrl);
    if (existing) return existing;

    script.async = false;
    const pending = new Promise<void>((resolve) => {
      script.onload = () => resolve();
      script.onerror = () => {
        console.error("A Venus page script could not be loaded:", sourceUrl);
        loadedScripts.delete(sourceUrl);
        resolve();
      };
      script.src = sourceUrl;
      documentRef.body.appendChild(script);
    });
    loadedScripts.set(sourceUrl, pending);
    return pending;
  };

  let index = 0;
  while (index < specifications.length) {
    if (!specifications[index].src) {
      await loadOne(specifications[index]);
      index += 1;
      continue;
    }

    const batch: Promise<void>[] = [];
    while (index < specifications.length && specifications[index].src) {
      batch.push(loadOne(specifications[index]));
      index += 1;
    }
    await Promise.all(batch);
  }
}
