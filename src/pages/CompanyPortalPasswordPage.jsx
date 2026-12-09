import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import API_BASE_URL from "../config/api";
import { CompanyPortalAuthShell } from "./CompanyPortalLoginPage";
import "./companyPortal.css";

// Reads the one-time token from the URL fragment (never sent to servers or
// logs) and removes it from the address bar straight away.
const readFragmentToken = () => {
  const match = /(?:^|[#&])token=([A-Za-z0-9_-]{43})(?:&|$)/.exec(window.location.hash || "");
  return match ? match[1] : "";
};

const CompanyPortalPasswordPage = ({ kind = "reset", theme, setTheme }) => {
  const [token] = useState(readFragmentToken);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const isSetup = kind === "setup";

  useEffect(() => {
    document.title = `${isSetup ? "تفعيل الحساب" : "إعادة تعيين كلمة المرور"} | بوابة الجهات`;
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [isSetup]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 10) {
      setError("كلمة المرور يجب ألا تقل عن 10 أحرف.");
      return;
    }
    if (password !== confirm) {
      setError("كلمتا المرور غير متطابقتين.");
      return;
    }
    setBusy(true);
    try {
      const { data } = await axios.post(`${API_BASE_URL}/api/company-portal-auth/set-password`, {
        kind: isSetup ? "setup" : "reset",
        token,
        password,
      });
      setPassword("");
      setConfirm("");
      setDone(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر حفظ كلمة المرور الآن.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CompanyPortalAuthShell theme={theme} setTheme={setTheme}>
      <p className="cp-eyebrow">بوابة الجهات</p>
      <h1>{isSetup ? "تفعيل حسابك" : "كلمة مرور جديدة"}</h1>
      {done ? (
        <div className="cp-form">
          <p className="cp-alert is-success" role="status">
            {isSetup ? "تم تفعيل حسابك." : "تم تغيير كلمة المرور."} يمكنك الآن الدخول باسم المستخدم
            {done.username ? <strong dir="ltr"> {done.username}</strong> : null}.
          </p>
          <Link to="/company-portal/login" className="cp-button">الدخول إلى البوابة</Link>
        </div>
      ) : !token ? (
        <div className="cp-form">
          <p className="cp-alert is-error" role="alert">
            الرابط غير مكتمل أو انتهت صلاحيته. اطلب رابطًا جديدًا من صفحة الدخول أو من فريق دربك.
          </p>
          <Link to="/company-portal/login" className="cp-button is-ghost">صفحة الدخول</Link>
        </div>
      ) : (
        <form className="cp-form" onSubmit={submit} noValidate>
          <p className="cp-muted">10 أحرف على الأقل، وتحتوي على حروف وأرقام.</p>
          {error && <p className="cp-alert is-error" role="alert">{error}</p>}
          <label>
            كلمة المرور الجديدة
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" dir="ltr" required />
          </label>
          <label>
            تأكيد كلمة المرور
            <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" dir="ltr" required />
          </label>
          <button type="submit" className="cp-button" disabled={busy}>
            {busy ? "جارٍ الحفظ..." : isSetup ? "تفعيل الحساب" : "حفظ كلمة المرور"}
          </button>
        </form>
      )}
    </CompanyPortalAuthShell>
  );
};

export default CompanyPortalPasswordPage;
