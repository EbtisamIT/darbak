import { getSavedTheme, resolveInitialTheme } from "./themePreference";

const storageWith = (value) => ({ getItem: () => value });
const systemLight = (matches) => () => ({ matches });

test("a saved theme always wins", () => {
  expect(resolveInitialTheme({ pathname: "/apply/x", storage: storageWith("dark"), matchMedia: systemLight(true) })).toBe("dark");
  expect(resolveInitialTheme({ pathname: "/", storage: storageWith("light"), matchMedia: systemLight(false) })).toBe("light");
});

test("company pages follow the system theme when nothing is saved", () => {
  expect(resolveInitialTheme({ pathname: "/apply/rakeez", storage: storageWith(null), matchMedia: systemLight(true) })).toBe("light");
  expect(resolveInitialTheme({ pathname: "/company-portal/login", storage: storageWith(null), matchMedia: systemLight(true) })).toBe("light");
  expect(resolveInitialTheme({ pathname: "/company-portal", storage: storageWith(null), matchMedia: systemLight(false) })).toBe("dark");
});

test("the rest of Darbak keeps its dark default", () => {
  expect(resolveInitialTheme({ pathname: "/where-to-train", storage: storageWith(null), matchMedia: systemLight(true) })).toBe("dark");
});

test("invalid stored values are ignored", () => {
  expect(getSavedTheme(storageWith("blue"))).toBe("");
  expect(getSavedTheme({ getItem: () => { throw new Error("blocked"); } })).toBe("");
});
