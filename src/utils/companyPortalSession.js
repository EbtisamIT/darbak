// Company portal sessions live only in this tab's sessionStorage: they end
// when the tab closes and are never written to localStorage. The server keeps
// the session record (hashed) and can revoke it at any time.
const COMPANY_KEY = "darbak_company_portal_session";
const ADMIN_VIEW_KEY = "darbak_company_portal_admin_view";

const keyFor = (mode) => (mode === "admin_view" ? ADMIN_VIEW_KEY : COMPANY_KEY);

const read = (key) => {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const getPortalSession = (mode = "company") => {
  const session = read(keyFor(mode));
  if (!session?.token) return null;
  if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
    clearPortalSession(mode);
    return null;
  }
  return session;
};

export const setPortalSession = (mode = "company", session = {}) => {
  try {
    window.sessionStorage.setItem(
      keyFor(mode),
      JSON.stringify({
        token: session.token,
        expiresAt: session.expiresAt || null,
        campaignId: session.campaignId || "",
      })
    );
  } catch {
    // Private browsing can block storage; the portal then asks to sign in again.
  }
};

export const clearPortalSession = (mode = "company") => {
  try {
    window.sessionStorage.removeItem(keyFor(mode));
  } catch {
    // Ignore storage errors.
  }
};

export const portalAuthHeaders = (token = "") =>
  token ? { Authorization: `Bearer ${token}` } : {};

export const getAdminPassword = () => {
  try {
    return window.sessionStorage.getItem("darbak_admin_password") || "";
  } catch {
    return "";
  }
};
