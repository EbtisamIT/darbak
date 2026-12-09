import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link, useLocation, useNavigate } from "react-router-dom";
import API_BASE_URL from "../config/api";
import CompanyPortalThemeToggle from "../components/CompanyPortalThemeToggle";
import { getPortalSession, setPortalSession } from "../utils/companyPortalSession";
import "./companyPortal.css";

const usePrivatePage = (title) => {
  useEffect(() => {
    document.title = title;
    const meta = document.querySelector('meta[name="robots"]');
    const previous = meta?.getAttribute("content") || "";
    if (meta) meta.setAttribute("content", "noindex, nofollow, noarchive");
    return () => {
      if (meta && previous) meta.setAttribute("content", previous);
    };
  }, [title]);
};

export const CompanyPortalAuthShell = ({ theme, setTheme, children }) => (
  <main className="cp-auth" dir="rtl">
    <header className="cp-auth-top">
      <Link to="/" className="cp-wordmark">دربك</Link>
      <CompanyPortalThemeToggle theme={theme} setTheme={setTheme} />
    </header>
    <section className="cp-auth-card">{children}</section>
    <p className="cp-auth-foot">بوابة خاصة بالجهات التي تستقبل طلبات التدريب عبر دربك.</p>
  </main>
);

const CompanyPortalLoginPage = ({ theme, setTheme }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sessionMessage = location.state?.message || "";
  usePrivatePage("بوابة الجهات | دربك");

  useEffect(() => {
    if (getPortalSession("company")) navigate("/company-portal", { replace: true });
  }, [navigate]);

  const login = async (event) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("أدخل اسم المستخدم وكلمة المرور.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/company-portal-auth/login`, {
        username: username.trim(),
        password,
      });
      setPassword("");
      setPortalSession("company", data);
      navigate("/company-portal", { replace: true });
    } catch (requestError) {
      setPassword("");
      setError(requestError.response?.data?.error || "تعذر تسجيل الدخول الآن. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  };

  const forgot = async (event) => {
    event.preventDefault();
    if (!email.trim()) {
      setError("أدخل بريدك الإلكتروني.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/company-portal-auth/forgot-password`, {
        email: email.trim(),
      });
      setNotice(data?.message || "إذا كان البريد مرتبطًا بحساب فسيصلك رابط إعادة التعيين.");
    } catch {
      setNotice("إذا كان البريد مرتبطًا بحساب فسيصلك رابط إعادة التعيين.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CompanyPortalAuthShell theme={theme} setTheme={setTheme}>
      <p className="cp-eyebrow">دربك</p>
      <h1>بوابة الجهات</h1>
      {mode === "login" ? (
        <form className="cp-form" onSubmit={login} noValidate>
          <p className="cp-muted">ادخل لمتابعة المتقدمين على برامجكم.</p>
          {sessionMessage && !error && <p className="cp-alert" role="status">{sessionMessage}</p>}
          {error && <p className="cp-alert is-error" role="alert">{error}</p>}
          <label>
            اسم المستخدم
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              required
            />
          </label>
          <label>
            كلمة المرور
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              dir="ltr"
              required
            />
          </label>
          <button type="submit" className="cp-button" disabled={busy}>
            {busy ? "جارٍ الدخول..." : "دخول"}
          </button>
          <button
            type="button"
            className="cp-link-button"
            onClick={() => { setMode("forgot"); setError(""); setNotice(""); }}
          >
            نسيت كلمة المرور؟
          </button>
          <p className="cp-muted cp-center">ما عندك حساب؟ اطلب رابط التسجيل من فريق دربك.</p>
        </form>
      ) : (
        <form className="cp-form" onSubmit={forgot} noValidate>
          <p className="cp-muted">أدخل البريد المسجل لحسابك وسنرسل لك رابطًا لتعيين كلمة مرور جديدة.</p>
          {error && <p className="cp-alert is-error" role="alert">{error}</p>}
          {notice ? (
            <p className="cp-alert is-success" role="status">{notice}</p>
          ) : (
            <>
              <label>
                البريد الإلكتروني
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  dir="ltr"
                  required
                />
              </label>
              <button type="submit" className="cp-button" disabled={busy}>
                {busy ? "جارٍ الإرسال..." : "إرسال رابط إعادة التعيين"}
              </button>
            </>
          )}
          <button
            type="button"
            className="cp-link-button"
            onClick={() => { setMode("login"); setError(""); setNotice(""); }}
          >
            العودة لتسجيل الدخول
          </button>
        </form>
      )}
    </CompanyPortalAuthShell>
  );
};

export default CompanyPortalLoginPage;
