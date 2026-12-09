export const THEME_STORAGE_KEY = "darbak_theme";

const COMPANY_FACING_PATH = /^\/(apply|company-portal|company|company-applications)(\/|$)/;

export const getSavedTheme = (storage) => {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : "";
  } catch {
    return "";
  }
};

// A saved choice always wins. Without one, company-facing pages follow the
// system theme; the rest of Darbak keeps its dark default.
export const resolveInitialTheme = ({ pathname = "/", storage, matchMedia } = {}) => {
  const saved = getSavedTheme(storage);
  if (saved) return saved;
  if (COMPANY_FACING_PATH.test(pathname) && matchMedia?.("(prefers-color-scheme: light)")?.matches) {
    return "light";
  }
  return "dark";
};
