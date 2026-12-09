import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../config/api";

const colors = {
  brand: "#66d0c3",
  brandStrong: "#8ee7dc",
  text: "#d8e5e2",
  textSoft: "#bfccc9",
  muted: "#8e9f9b",
  inputBg: "#10151a",
  inputBorder: "rgba(102,208,195,0.22)",
  border: "rgba(216,229,226,0.09)",
};

const statusLabels = { invited: "بانتظار تعيين كلمة المرور", active: "مفعّل", disabled: "معطّل" };
const roleLabels = { COMPANY_ADMIN: "مسؤول الجهة (كل البرامج)", PROGRAM_MANAGER: "مسؤول برامج محددة" };
const emailMessages = {
  sent: "تم إرسال البريد.",
  not_configured: "لم يُرسل البريد لأن خدمة البريد غير مفعّلة (RESEND_API_KEY).",
  failed: "تعذر إرسال البريد. حاولي الإرسال مرة أخرى.",
};

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  background: colors.inputBg,
  color: colors.text,
  border: `1px solid ${colors.inputBorder}`,
  borderRadius: 9,
  padding: "9px 11px",
  fontFamily: "inherit",
  fontSize: 14,
};
const buttonStyle = (variant = "ghost") => ({
  background: variant === "primary" ? colors.brand : variant === "danger" ? "rgba(127,29,29,0.18)" : "transparent",
  color: variant === "primary" ? "#07100e" : variant === "danger" ? "#fecaca" : colors.brandStrong,
  border: variant === "primary" ? "none" : `1px solid ${variant === "danger" ? "rgba(248,113,113,0.35)" : colors.inputBorder}`,
  borderRadius: 9,
  padding: "8px 12px",
  cursor: "pointer",
  fontFamily: "inherit",
  fontWeight: 800,
  fontSize: 13,
});

const formatDate = (value) => {
  if (!value) return "لم يدخل بعد";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(date);
};

const emptyForm = (campaignId) => ({ name: "", username: "", email: "", role: "PROGRAM_MANAGER", campaignIds: campaignId ? [campaignId] : [] });

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const CompanyPortalUsersAdmin = ({ password, campaignId }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  // "" | "link" (the responsible signs up) | "account" (admin fills it in).
  const [formMode, setFormMode] = useState("");
  const [createdLink, setCreatedLink] = useState(null);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState(() => emptyForm(campaignId));
  const headers = { "x-admin-password": password };

  const load = useCallback(async () => {
    try {
      const { data: response } = await axios.get(`${API_BASE_URL}/api/admin/company-portal-users`, {
        headers: { "x-admin-password": password },
        params: { campaignId },
      });
      setData(response);
      setError("");
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحميل مسؤولي الجهة.");
    }
  }, [campaignId, password]);

  useEffect(() => { load(); }, [load]);

  const run = async (key, request, successText) => {
    setBusy(key);
    setMessage("");
    setError("");
    try {
      const { data: response } = await request();
      const emailText = response?.emailStatus ? ` ${emailMessages[response.emailStatus] || ""}` : "";
      setMessage(`${successText}${emailText}`);
      await load();
      return response;
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تنفيذ الإجراء.");
      return null;
    } finally {
      setBusy("");
    }
  };

  const createAccount = async (event) => {
    event.preventDefault();
    const response = await run(
      "create",
      () => axios.post(`${API_BASE_URL}/api/admin/company-portal-users`, { ...form, campaignId }, { headers }),
      `تم إنشاء حساب ${form.username} وإرسال دعوة تعيين كلمة المرور إلى ${form.email}.`
    );
    if (response) {
      setForm(emptyForm(campaignId));
      setFormMode("");
    }
  };

  const createSignupLink = async (event) => {
    event.preventDefault();
    setCopied(false);
    const response = await run(
      "link",
      () => axios.post(`${API_BASE_URL}/api/admin/company-portal-signup-links`, {
        campaignId,
        role: form.role,
        campaignIds: form.campaignIds,
      }, { headers }),
      "تم إنشاء رابط التسجيل. انسخه وأرسله للمسؤول."
    );
    if (response?.url) {
      setCreatedLink(response);
      setFormMode("");
      setCopied(await copyText(response.url));
    }
  };

  const toggleMode = (mode) => {
    setFormMode((current) => (current === mode ? "" : mode));
    setCreatedLink(null);
    setMessage("");
    setError("");
  };

  const programTitle = (id) => data?.programs?.find((item) => item.id === id)?.title || "برنامج";
  const users = data?.users || [];
  const signupLinks = data?.signupLinks || [];
  const scopeText = (item) => (item.role === "COMPANY_ADMIN"
    ? "كل برامج الجهة"
    : (item.campaignIds || []).map(programTitle).join("، "));

  const roleAndPrograms = (
    <>
      <select style={inputStyle} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} aria-label="صلاحية الحساب">
        <option value="PROGRAM_MANAGER">{roleLabels.PROGRAM_MANAGER}</option>
        <option value="COMPANY_ADMIN">{roleLabels.COMPANY_ADMIN}</option>
      </select>
      {form.role === "PROGRAM_MANAGER" && (
        <fieldset style={{ gridColumn: "1 / -1", border: `1px solid ${colors.border}`, borderRadius: 9, padding: "8px 12px", margin: 0 }}>
          <legend style={{ color: colors.muted, fontSize: 12.5, padding: "0 4px" }}>البرامج المسموح بها</legend>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
            {(data?.programs || []).map((program) => (
              <label key={program.id} style={{ display: "flex", alignItems: "center", gap: 6, color: colors.textSoft, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={form.campaignIds.includes(program.id)}
                  onChange={(event) => setForm({
                    ...form,
                    campaignIds: event.target.checked
                      ? [...form.campaignIds, program.id]
                      : form.campaignIds.filter((id) => id !== program.id),
                  })}
                />
                {program.title}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );

  return (
    <section
      aria-label="مسؤولو الجهة"
      style={{ marginTop: 12, padding: 14, borderRadius: 12, border: `1px solid ${colors.border}`, background: "rgba(255,255,255,0.02)", display: "grid", gap: 10 }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <h4 style={{ margin: 0, color: colors.brandStrong, fontSize: 15 }}>مسؤولو الجهة{data?.company?.name ? ` · ${data.company.name}` : ""}</h4>
          <small style={{ color: colors.muted }}>أرسل للمسؤول رابط تسجيل، فينشئ حسابه بنفسه ثم يدخل من darbak.space/company-portal/login.</small>
        </div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          <button type="button" style={buttonStyle(formMode === "link" ? "ghost" : "primary")} onClick={() => toggleMode("link")}>
            {formMode === "link" ? "إلغاء" : "رابط تسجيل للمسؤول"}
          </button>
          <button type="button" style={buttonStyle()} onClick={() => toggleMode("account")}>
            {formMode === "account" ? "إلغاء" : "إنشاء الحساب بنفسي"}
          </button>
        </div>
      </div>

      {message && <p style={{ margin: 0, color: colors.brand, fontSize: 13, lineHeight: 1.7 }}>{message}</p>}
      {error && <p style={{ margin: 0, color: "#fecaca", fontSize: 13, lineHeight: 1.7 }}>{error}</p>}

      {createdLink && (
        <div style={{ display: "grid", gap: 8, padding: 11, borderRadius: 10, border: `1px solid ${colors.inputBorder}`, background: "rgba(102,208,195,0.06)" }}>
          <strong style={{ color: colors.text, fontSize: 13.5 }}>رابط التسجيل {copied ? "(تم نسخه)" : ""}</strong>
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            <input readOnly value={createdLink.url} onFocus={(event) => event.target.select()} style={{ ...inputStyle, direction: "ltr", flex: "1 1 260px", width: "auto" }} aria-label="رابط التسجيل" />
            <button type="button" style={buttonStyle("primary")} onClick={async () => setCopied(await copyText(createdLink.url))}>
              {copied ? "تم النسخ" : "نسخ الرابط"}
            </button>
          </div>
          <small style={{ color: colors.muted, lineHeight: 1.7 }}>
            صالح لمدة 7 أيام ولشخص واحد ({scopeText(createdLink.link)}). لن يظهر الرابط مرة ثانية بعد إغلاق هذه الصفحة، ويمكنك إنشاء رابط جديد في أي وقت.
          </small>
        </div>
      )}

      {formMode === "link" && (
        <form onSubmit={createSignupLink} style={{ display: "grid", gap: 9, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <small style={{ gridColumn: "1 / -1", color: colors.textSoft, lineHeight: 1.7 }}>
            المسؤول يختار اسمه واسم المستخدم وكلمة المرور بنفسه. أنت تحدد هنا البرامج التي سيراها فقط.
          </small>
          {roleAndPrograms}
          <button type="submit" disabled={busy === "link"} style={{ ...buttonStyle("primary"), gridColumn: "1 / -1", padding: "10px 12px" }}>
            {busy === "link" ? "جارٍ الإنشاء..." : "إنشاء رابط التسجيل ونسخه"}
          </button>
        </form>
      )}

      {formMode === "account" && (
        <form onSubmit={createAccount} style={{ display: "grid", gap: 9, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <input style={inputStyle} placeholder="اسم المسؤول" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
          <input style={{ ...inputStyle, direction: "ltr" }} placeholder="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase() })} autoCapitalize="none" required />
          <input style={{ ...inputStyle, direction: "ltr" }} type="email" placeholder="email@company.com" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required />
          {roleAndPrograms}
          <button type="submit" disabled={busy === "create"} style={{ ...buttonStyle("primary"), gridColumn: "1 / -1", padding: "10px 12px" }}>
            {busy === "create" ? "جارٍ الإنشاء..." : "إنشاء الحساب وإرسال دعوة تعيين كلمة المرور"}
          </button>
        </form>
      )}

      {signupLinks.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          <small style={{ color: colors.muted, fontWeight: 800 }}>روابط تسجيل لم تُستخدم بعد</small>
          {signupLinks.map((link) => (
            <div key={link.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 11px", borderRadius: 10, border: `1px dashed ${colors.inputBorder}` }}>
              <small style={{ color: colors.textSoft }}>
                {scopeText(link)} · ينتهي {formatDate(link.expiresAt)}
              </small>
              <button
                type="button"
                disabled={Boolean(busy)}
                style={buttonStyle("danger")}
                onClick={() => {
                  if (!window.confirm("إلغاء رابط التسجيل؟ لن يتمكن أحد من استخدامه بعد ذلك.")) return;
                  run(`revoke-${link.id}`, () => axios.delete(`${API_BASE_URL}/api/admin/company-portal-signup-links/${link.id}`, { headers }), "تم إلغاء الرابط.");
                }}
              >
                إلغاء الرابط
              </button>
            </div>
          ))}
        </div>
      )}

      {!data && !error ? (
        <small style={{ color: colors.muted }}>جارٍ التحميل...</small>
      ) : users.length === 0 ? (
        <small style={{ color: colors.muted }}>لا يوجد مسؤولون لهذه الجهة بعد. أنشئ رابط تسجيل وأرسله للمسؤول.</small>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {users.map((user) => (
            <article key={user.id} style={{ display: "grid", gap: 6, padding: 11, borderRadius: 10, border: `1px solid ${colors.border}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ color: colors.text }}>{user.name} <span style={{ color: colors.muted, fontWeight: 600, direction: "ltr", unicodeBidi: "isolate" }}>@{user.username}</span></strong>
                <small style={{ color: user.status === "active" ? colors.brand : user.status === "disabled" ? "#fca5a5" : "#fbbf24", fontWeight: 800 }}>{statusLabels[user.status] || user.status}</small>
              </div>
              <small style={{ color: colors.textSoft, direction: "ltr", textAlign: "right" }}>{user.email}</small>
              <small style={{ color: colors.muted }}>
                آخر دخول: {formatDate(user.lastLoginAt)} · {user.role === "COMPANY_ADMIN" ? "كل برامج الجهة" : (user.campaignIds || []).map(programTitle).join("، ")}
              </small>
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                {user.status === "invited" && (
                  <button type="button" disabled={Boolean(busy)} style={buttonStyle()} onClick={() => run(`invite-${user.id}`, () => axios.post(`${API_BASE_URL}/api/admin/company-portal-users/${user.id}/invitation`, {}, { headers }), "تمت إعادة إرسال الدعوة.")}>
                    إعادة إرسال الدعوة
                  </button>
                )}
                {user.status === "active" && (
                  <button type="button" disabled={Boolean(busy)} style={buttonStyle()} onClick={() => run(`reset-${user.id}`, () => axios.post(`${API_BASE_URL}/api/admin/company-portal-users/${user.id}/reset-link`, {}, { headers }), "تم إرسال رابط إعادة التعيين.")}>
                    إرسال رابط إعادة تعيين
                  </button>
                )}
                {user.status === "disabled" ? (
                  <button type="button" disabled={Boolean(busy)} style={buttonStyle()} onClick={() => run(`status-${user.id}`, () => axios.patch(`${API_BASE_URL}/api/admin/company-portal-users/${user.id}`, { status: "active" }, { headers }), "تمت إعادة تفعيل الحساب.")}>
                    إعادة تفعيل الحساب
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    style={buttonStyle("danger")}
                    onClick={() => {
                      if (!window.confirm(`تعطيل حساب ${user.username}؟ سيتم إنهاء جلساته فورًا.`)) return;
                      run(`status-${user.id}`, () => axios.patch(`${API_BASE_URL}/api/admin/company-portal-users/${user.id}`, { status: "disabled" }, { headers }), "تم تعطيل الحساب.");
                    }}
                  >
                    تعطيل الحساب
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default CompanyPortalUsersAdmin;
