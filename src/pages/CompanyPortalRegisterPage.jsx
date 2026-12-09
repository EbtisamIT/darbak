import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link, useNavigate } from "react-router-dom";
import API_BASE_URL from "../config/api";
import { CompanyPortalAuthShell } from "./CompanyPortalLoginPage";
import { setPortalSession } from "../utils/companyPortalSession";
import "./companyPortal.css";

// The token stays in this tab only, so a refresh does not lose the form.
const TOKEN_KEY = "darbak_company_signup_token";

const readToken = () => {
  const match = /(?:^|[#&])token=([A-Za-z0-9_-]{43})(?:&|$)/.exec(window.location.hash || "");
  if (match) {
    try { window.sessionStorage.setItem(TOKEN_KEY, match[1]); } catch { /* storage blocked */ }
    return match[1];
  }
  try { return window.sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
};

const clearToken = () => {
  try { window.sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
};

const ROLE_TEXT = {
  COMPANY_ADMIN: "ستدير طلبات كل برامج الجهة.",
  PROGRAM_MANAGER: "ستدير طلبات البرامج التالية:",
};

const CompanyPortalRegisterPage = ({ theme, setTheme }) => {
  const navigate = useNavigate();
  const [token] = useState(readToken);
  const [info, setInfo] = useState(null);
  const [linkError, setLinkError] = useState(token ? "" : "missing");
  const [form, setForm] = useState({ name: "", username: "", email: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "إنشاء حساب | بوابة الجهات";
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    axios.post(`${API_BASE_URL}/api/company-portal-auth/signup-link`, { token })
      .then(({ data }) => { if (!cancelled) setInfo(data); })
      .catch((requestError) => {
        if (cancelled) return;
        if (requestError.response?.status === 400) clearToken();
        setLinkError(requestError.response?.data?.error || "تعذر التحقق من الرابط الآن. حاول مرة أخرى.");
      });
    return () => { cancelled = true; };
  }, [token]);

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!form.name.trim() || !form.username.trim() || (!info?.email && !form.email.trim())) {
      setError("أكمل الاسم واسم المستخدم والبريد الإلكتروني.");
      return;
    }
    if (form.password.length < 10) {
      setError("كلمة المرور يجب ألا تقل عن 10 أحرف.");
      return;
    }
    if (form.password !== form.confirm) {
      setError("كلمتا المرور غير متطابقتين.");
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/company-portal-auth/register`, {
        token,
        name: form.name,
        username: form.username.trim().toLowerCase(),
        email: info?.email || form.email,
        password: form.password,
      });
      clearToken();
      setPortalSession("company", { token: data.token, expiresAt: data.expiresAt });
      navigate("/company-portal", { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر إنشاء الحساب الآن.");
      setBusy(false);
    }
  };

  if (linkError) {
    return (
      <CompanyPortalAuthShell theme={theme} setTheme={setTheme}>
        <p className="cp-eyebrow">بوابة الجهات</p>
        <h1>إنشاء حساب</h1>
        <div className="cp-form">
          <p className="cp-alert is-error" role="alert">
            {linkError === "missing"
              ? "افتح رابط إنشاء الحساب كما وصلك بالبريد. لطلب رابط جديد اضغط «إنشاء حساب للجهة» في صفحة الدخول."
              : linkError}
          </p>
          <Link to="/company-portal/login" className="cp-button is-ghost">صفحة الدخول</Link>
        </div>
      </CompanyPortalAuthShell>
    );
  }

  return (
    <CompanyPortalAuthShell theme={theme} setTheme={setTheme}>
      <p className="cp-eyebrow">بوابة الجهات</p>
      <h1>إنشاء حساب{info?.companyName ? ` ${info.companyName}` : ""}</h1>
      {!info ? (
        <p className="cp-muted">جارٍ التحقق من الرابط...</p>
      ) : (
        <form className="cp-form" onSubmit={submit} noValidate>
          <div className="cp-register-scope">
            <p className="cp-muted">{ROLE_TEXT[info.role] || ROLE_TEXT.PROGRAM_MANAGER}</p>
            {info.role !== "COMPANY_ADMIN" && info.programTitles?.length > 0 && (
              <ul>{info.programTitles.map((title) => <li key={title}>{title}</li>)}</ul>
            )}
          </div>
          {error && <p className="cp-alert is-error" role="alert">{error}</p>}
          <label>
            الاسم
            <input value={form.name} onChange={update("name")} autoComplete="name" maxLength={120} required />
          </label>
          {info.email ? (
            <div className="cp-field-static">
              <span>البريد الإلكتروني</span>
              <div className="cp-readonly-value" dir="ltr">{info.email}</div>
            </div>
          ) : (
            <label>
              البريد الإلكتروني للعمل
              <input type="email" value={form.email} onChange={update("email")} autoComplete="email" dir="ltr" required />
            </label>
          )}
          <label>
            اسم المستخدم
            <input
              value={form.username}
              onChange={update("username")}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck="false"
              dir="ltr"
              placeholder="hr.company"
              required
            />
            <small className="cp-hint">حروف إنجليزية صغيرة وأرقام، ويمكن استخدام . _ -</small>
          </label>
          <label>
            كلمة المرور
            <input type="password" value={form.password} onChange={update("password")} autoComplete="new-password" dir="ltr" required />
            <small className="cp-hint">10 أحرف على الأقل، وتحتوي على حروف وأرقام.</small>
          </label>
          <label>
            تأكيد كلمة المرور
            <input type="password" value={form.confirm} onChange={update("confirm")} autoComplete="new-password" dir="ltr" required />
          </label>
          <button type="submit" className="cp-button" disabled={busy}>
            {busy ? "جارٍ إنشاء الحساب..." : "إنشاء الحساب والدخول"}
          </button>
          <p className="cp-muted cp-center">الرابط يُستخدم مرة واحدة فقط.</p>
        </form>
      )}
    </CompanyPortalAuthShell>
  );
};

export default CompanyPortalRegisterPage;
