import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Link, useNavigate, useParams } from "react-router-dom";
import API_BASE_URL from "../config/api";
import CompanyPortalThemeToggle from "../components/CompanyPortalThemeToggle";
import {
  clearPortalSession,
  getAdminPassword,
  getPortalSession,
  portalAuthHeaders,
  setPortalSession,
} from "../utils/companyPortalSession";
import "./companyPortal.css";

// Shown when a preview link made for Darbak's team is opened by anyone else,
// usually a company responsible the link was forwarded to.
const COMPANY_VISITOR_MESSAGE =
  "هذا الرابط مخصص لفريق دربك للمعاينة. إذا كنت مسؤول الجهة فادخل بحسابك من صفحة دخول الجهات، وإذا ما عند جهتك حساب فاضغط «إنشاء حساب للجهة» في نفس الصفحة.";

// Same path as App.js ADMIN_REVIEW_PATH.
const ADMIN_REVIEW_PATH = "/darbak-owner-review-2026";

const APPLICATION_STATUSES = [
  ["submitted", "جديد"],
  ["under_review", "قيد المراجعة"],
  ["shortlisted", "مرشح"],
  ["interview", "مقابلة"],
  ["accepted", "مقبول"],
  ["rejected", "مرفوض"],
];
const STATUS_LABEL = Object.fromEntries(APPLICATION_STATUSES);
const PROGRAM_STATUS_LABEL = {
  draft: "مسودة",
  pending_review: "بانتظار مراجعة دربك",
  changes_requested: "مطلوب تعديل",
  open: "مفتوح للتقديم",
  closed: "مغلق",
  rejected: "مرفوض",
};
// The "" key is the total: choosing it clears the status filter.
const SUMMARY_ITEMS = [
  ["", "إجمالي المتقدمين"],
  ...APPLICATION_STATUSES,
];
const ROLE_LABEL = { COMPANY_ADMIN: "مسؤول الجهة", PROGRAM_MANAGER: "مسؤول البرنامج" };
const PAGE_SIZES = [10, 25, 50];
const EMPTY_FILTERS = { search: "", status: "", major: "", university: "", city: "" };

const formatTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-SA", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(date);
};

const formatDate = (value, withTime = false) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Riyadh",
  }).format(date);
};

const programStatusLabel = (program = {}) => {
  if (program.isOpen) return "مفتوح للتقديم";
  if (program.isEnded) return "انتهى التقديم";
  return PROGRAM_STATUS_LABEL[program.status] || "غير منشور";
};

const Logo = ({ src, name, className = "cp-logo" }) => {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`${className}${src && !failed ? "" : " is-fallback"}`}>
      {src && !failed ? (
        <img src={src} alt={`شعار ${name || "الجهة"}`} onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{(name || "د").trim().charAt(0)}</span>
      )}
    </span>
  );
};

const StatusPill = ({ status }) => (
  <span className={`cp-status cp-status-${status || "submitted"}`}>{STATUS_LABEL[status] || "جديد"}</span>
);

const initialsOf = (name = "") => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "؟";
  const first = parts[0].charAt(0);
  if (parts.length < 2) return first;
  // "العتيبي" should give "ع", not the "ا" of the article.
  const last = parts[parts.length - 1].replace(/^ال(?=.{2,})/, "");
  return `${first} ${last.charAt(0)}`;
};

const isPdfUrl = (url = "") => /\.pdf($|[?#])/i.test(url);

const ApplicantDrawer = ({ application, focusCv, onClose, onStatus, saving }) => {
  const closeRef = useRef(null);
  const cvRef = useRef(null);
  useEffect(() => {
    if (focusCv && cvRef.current) cvRef.current.scrollIntoView({ block: "start" });
    closeRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusCv, onClose]);
  if (!application) return null;
  const details = [
    ["البريد الإلكتروني", application.email, "ltr"],
    ["الجوال", application.phone, "ltr"],
    ["الجامعة", application.university],
    ["التخصص", application.major],
    ["المدينة", application.city],
    ["المعدل", application.gpa, "ltr"],
    ["معلومات التدريب / التخرج", application.trainingInfo],
    ["تاريخ التقديم", formatDate(application.submittedAt, true)],
  ].filter(([, value]) => value);
  const answers = (application.customAnswers || []).filter((item) => item?.question);
  const history = [...(application.statusHistory || [])].reverse();
  return (
    <div className="cp-drawer-layer" role="presentation" onClick={onClose}>
      <aside
        className="cp-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cp-drawer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="cp-drawer-head">
          <div>
            <h2 id="cp-drawer-title">{application.fullName}</h2>
            <p>{[application.major, application.university].filter(Boolean).join(" · ")}</p>
          </div>
          <button ref={closeRef} type="button" className="cp-icon-button" onClick={onClose} aria-label="إغلاق">✕</button>
        </header>
        <div className="cp-drawer-body">
          <section className="cp-drawer-section">
            <label className="cp-field">
              حالة الطلب
              <select
                value={application.status || "submitted"}
                disabled={saving}
                onChange={(event) => onStatus([application.id], event.target.value)}
              >
                {APPLICATION_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <div className="cp-drawer-links">
              {application.trainingLetterUrl && <a href={application.trainingLetterUrl} target="_blank" rel="noreferrer" className="cp-button is-small is-ghost">خطاب التدريب</a>}
              {application.linkedinUrl && <a href={application.linkedinUrl} target="_blank" rel="noreferrer" className="cp-button is-small is-ghost">LinkedIn</a>}
              {application.email && <a href={`mailto:${application.email}`} className="cp-button is-small is-ghost">إرسال بريد</a>}
            </div>
          </section>
          {application.cvUrl && (
            <section className="cp-drawer-section" ref={cvRef}>
              <div className="cp-drawer-section-head">
                <h3>السيرة الذاتية</h3>
                <a href={application.cvUrl} target="_blank" rel="noreferrer" className="cp-link-button">فتح في تبويب جديد</a>
              </div>
              {isPdfUrl(application.cvUrl) ? (
                <iframe className="cp-cv-frame" src={application.cvUrl} title={`السيرة الذاتية - ${application.fullName}`} />
              ) : (
                <a href={application.cvUrl} target="_blank" rel="noreferrer" className="cp-button is-small">عرض السيرة الذاتية</a>
              )}
            </section>
          )}
          <section className="cp-drawer-section">
            <h3>بيانات المتقدم</h3>
            <dl className="cp-details">
              {details.map(([label, value, dir]) => (
                <div key={label}><dt>{label}</dt><dd dir={dir}>{value}</dd></div>
              ))}
            </dl>
          </section>
          {answers.length > 0 && (
            <section className="cp-drawer-section">
              <h3>إجابات أسئلة الجهة</h3>
              {answers.map((item, index) => (
                <div className="cp-answer" key={`${item.question}-${index}`}>
                  <strong>{item.question}</strong>
                  <p>{item.answer || "—"}</p>
                </div>
              ))}
            </section>
          )}
          {history.length > 0 && (
            <section className="cp-drawer-section">
              <h3>سجل الحالة</h3>
              <ol className="cp-timeline">
                {history.map((item, index) => (
                  <li key={`${item.changedAt}-${index}`}>
                    <StatusPill status={item.status} />
                    <span>{formatDate(item.changedAt, true)}</span>
                    {item.studentVisibleMessage && <p>{item.studentVisibleMessage}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
};

// Closes when the visitor clicks anywhere outside it or presses Escape.
const useDismiss = (open, onDismiss) => {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => { if (ref.current && !ref.current.contains(event.target)) onDismiss(); };
    const onKey = (event) => { if (event.key === "Escape") onDismiss(); };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onDismiss]);
  return ref;
};

const RowActions = ({ application, onOpen }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(application.email);
      setCopied(true);
      window.setTimeout(() => { setCopied(false); setOpen(false); }, 1000);
    } catch {
      setOpen(false);
    }
  };
  return (
    <div className="cp-menu" ref={ref}>
      <button
        type="button"
        className="cp-icon-button is-plain"
        aria-label={`خيارات ${application.fullName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        ⋯
      </button>
      {open && (
        <div className="cp-menu-list" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onOpen(); }}>عرض الملف الكامل</button>
          {application.email && <a role="menuitem" href={`mailto:${application.email}`} onClick={close}>إرسال بريد</a>}
          {application.email && (
            <button type="button" role="menuitem" onClick={copyEmail}>{copied ? "تم النسخ" : "نسخ البريد"}</button>
          )}
          {application.phone && <a role="menuitem" href={`tel:${application.phone}`} onClick={close}>اتصال</a>}
        </div>
      )}
    </div>
  );
};

const ProfileMenu = ({ me, onLogout }) => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const isAdmin = me?.mode === "admin_view";
  const name = isAdmin ? "إدارة دربك" : me?.user?.name || "";
  const role = isAdmin ? "عرض إداري مؤقت" : ROLE_LABEL[me?.user?.role] || "مسؤول الجهة";
  return (
    <div className="cp-menu" ref={ref}>
      <button
        type="button"
        className="cp-profile-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="الحساب"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="cp-avatar is-small" aria-hidden="true">{isAdmin ? "د" : initialsOf(name)}</span>
        <span className="cp-profile-name">{name}</span>
        <span aria-hidden="true" className="cp-caret">▾</span>
      </button>
      {open && (
        <div className="cp-menu-list is-wide" role="menu">
          <div className="cp-menu-identity">
            <strong>{name}</strong>
            {!isAdmin && me?.user?.username && <span dir="ltr">@{me.user.username}</span>}
            <small>{role}</small>
          </div>
          <button type="button" role="menuitem" className="is-danger" onClick={() => { setOpen(false); onLogout(); }}>
            {isAdmin ? "إنهاء العرض" : "تسجيل الخروج"}
          </button>
        </div>
      )}
    </div>
  );
};

const CompanyAccountPortalPage = ({ theme, setTheme }) => {
  const { campaignId: adminCampaignId = "" } = useParams();
  const navigate = useNavigate();
  const isAdminRoute = Boolean(adminCampaignId);
  const mode = isAdminRoute ? "admin_view" : "company";
  const [session, setSession] = useState(() => getPortalSession(mode));
  const [bootError, setBootError] = useState("");
  const [me, setMe] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState("under_review");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [openApplicantId, setOpenApplicantId] = useState("");
  const [openAtCv, setOpenAtCv] = useState(false);

  useEffect(() => {
    document.title = "بوابة الجهات | دربك";
    const meta = document.querySelector('meta[name="robots"]');
    const previous = meta?.getAttribute("content") || "";
    if (meta) meta.setAttribute("content", "noindex, nofollow, noarchive");
    return () => { if (meta && previous) meta.setAttribute("content", previous); };
  }, []);

  const endSession = useCallback((message = "") => {
    clearPortalSession(mode);
    setSession(null);
    if (!isAdminRoute) {
      navigate("/company-portal/login", { replace: true, state: message ? { message } : undefined });
    } else {
      setBootError(message || "انتهت جلسة العرض الإداري. افتح البوابة من لوحة الإدارة مرة أخرى.");
    }
  }, [isAdminRoute, mode, navigate]);

  // Admin view: create a short-lived, campaign-scoped session using the admin
  // password already held by this tab. A copied URL has no admin password and
  // cannot open anything.
  useEffect(() => {
    if (!isAdminRoute) {
      if (!session) navigate("/company-portal/login", { replace: true });
      return;
    }
    if (session && session.campaignId === adminCampaignId) return;
    const adminPassword = getAdminPassword();
    if (!adminPassword) {
      setBootError(COMPANY_VISITOR_MESSAGE);
      return;
    }
    let cancelled = false;
    axios.post(
      `${API_BASE_URL}/api/admin/company-portal/view-sessions`,
      { campaignId: adminCampaignId },
      { headers: { "x-admin-password": adminPassword } }
    ).then(({ data: created }) => {
      if (cancelled) return;
      setPortalSession("admin_view", created);
      setSession({ token: created.token, expiresAt: created.expiresAt, campaignId: created.campaignId });
    }).catch((requestError) => {
      if (!cancelled) setBootError(requestError.response?.data?.error || "تعذر فتح بوابة المتقدمين.");
    });
    return () => { cancelled = true; };
  }, [adminCampaignId, isAdminRoute, navigate, session]);

  const headers = useMemo(() => portalAuthHeaders(session?.token), [session]);

  const handleAuthError = useCallback((requestError, fallback) => {
    if (requestError.response?.status === 401) {
      endSession("انتهت الجلسة. سجّل الدخول مرة أخرى.");
      return true;
    }
    setError(requestError.response?.data?.error || fallback);
    return false;
  }, [endSession]);

  const loadMe = useCallback(async () => {
    if (!session?.token) return;
    try {
      const { data: response } = await axios.get(`${API_BASE_URL}/api/company-portal-account/me`, { headers });
      setMe(response);
      setSelectedId((current) => {
        const ids = (response.programs || []).map((item) => item.id);
        if (current && ids.includes(current)) return current;
        return (isAdminRoute && ids.includes(adminCampaignId)) ? adminCampaignId : ids[0] || "";
      });
    } catch (requestError) {
      handleAuthError(requestError, "تعذر تحميل البوابة.");
    }
  }, [adminCampaignId, handleAuthError, headers, isAdminRoute, session]);

  useEffect(() => { loadMe(); }, [loadMe]);

  const loadApplications = useCallback(async () => {
    if (!session?.token || !selectedId) return;
    setLoading(true);
    try {
      const { data: response } = await axios.get(
        `${API_BASE_URL}/api/company-portal-account/programs/${encodeURIComponent(selectedId)}/applications`,
        { headers, params: { ...filters, page, limit: pageSize } }
      );
      setData(response);
      setError("");
    } catch (requestError) {
      handleAuthError(requestError, "تعذر تحميل الطلبات الآن.");
    } finally {
      setLoading(false);
    }
  }, [filters, handleAuthError, headers, page, pageSize, selectedId, session]);

  useEffect(() => {
    const timer = window.setTimeout(loadApplications, 200);
    return () => window.clearTimeout(timer);
  }, [loadApplications]);

  useEffect(() => { setSelectedIds([]); }, [selectedId, filters, page, pageSize]);

  const programs = me?.programs || [];
  const program = programs.find((item) => item.id === selectedId) || data?.campaign || null;
  const applications = data?.applications || [];
  const summary = data?.statusSummary || program?.statusSummary || {};
  const pagination = data?.pagination || { page: 1, limit: pageSize, total: applications.length };
  const pageCount = Math.max(1, Math.ceil((pagination.total || 0) / (pagination.limit || pageSize)));
  const rangeStart = pagination.total ? (page - 1) * (pagination.limit || pageSize) + 1 : 0;
  const rangeEnd = Math.min(pagination.total || 0, rangeStart + applications.length - 1);
  const hasActiveFilters = Boolean(filters.search || filters.major || filters.university || filters.city);
  const allOnPageSelected = applications.length > 0 && applications.every((item) => selectedIds.includes(item.id));
  const openApplicant = applications.find((item) => item.id === openApplicantId) || null;
  const company = me?.company || {};
  const companyName = company.nameAr || company.name || program?.organizationName || "";
  const companyLogo = company.logoUrl || program?.organizationLogoUrl || "";

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

  const resetFilters = () => {
    setFilters((current) => ({ ...EMPTY_FILTERS, status: current.status }));
    setPage(1);
  };

  const switchProgram = (id) => {
    setSelectedId(id);
    setFilters(EMPTY_FILTERS);
    setPage(1);
    setOpenApplicantId("");
  };

  const closeDrawer = useCallback(() => setOpenApplicantId(""), []);

  const openApplicantDrawer = (id, atCv = false) => {
    setOpenAtCv(atCv);
    setOpenApplicantId(id);
  };

  const toggleRow = (id, checked) => setSelectedIds((current) => (
    checked ? [...current, id] : current.filter((item) => item !== id)
  ));

  const updateStatus = async (applicationIds, status) => {
    const ids = Array.from(new Set(applicationIds)).filter(Boolean);
    if (!ids.length) return;
    setSaving(true);
    setNotice("");
    try {
      const { data: response } = await axios.patch(
        `${API_BASE_URL}/api/company-portal-account/programs/${encodeURIComponent(selectedId)}/applications/status`,
        { applicationIds: ids, status },
        { headers }
      );
      setNotice(response.changedCount ? `تم تحديث ${response.changedCount} من الطلبات.` : "الطلبات تحمل هذه الحالة بالفعل.");
      setSelectedIds([]);
      await Promise.all([loadApplications(), loadMe()]);
    } catch (requestError) {
      handleAuthError(requestError, "تعذر تحديث حالة الطلب.");
    } finally {
      setSaving(false);
    }
  };

  const saveOutcome = async (outcomeStatus) => {
    if (outcomeStatus === "selected" && !selectedIds.length) {
      setNotice("حدد المقبولين من القائمة أولًا.");
      return;
    }
    setSaving(true);
    try {
      await axios.patch(
        `${API_BASE_URL}/api/company-portal-account/programs/${encodeURIComponent(selectedId)}/outcome`,
        { outcomeStatus, selectedApplicationIds: outcomeStatus === "selected" ? selectedIds : [] },
        { headers }
      );
      setNotice("تم حفظ نتيجة البرنامج.");
      await Promise.all([loadApplications(), loadMe()]);
    } catch (requestError) {
      handleAuthError(requestError, "تعذر حفظ نتيجة البرنامج.");
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const response = await axios.get(
        `${API_BASE_URL}/api/company-portal-account/programs/${encodeURIComponent(selectedId)}/export`,
        { headers, responseType: "blob" }
      );
      const url = window.URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "darbak-applications.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch (requestError) {
      handleAuthError(requestError, "تعذر إنشاء ملف CSV الآن.");
    } finally {
      setExporting(false);
    }
  };

  const logout = async () => {
    try {
      await axios.post(`${API_BASE_URL}/api/company-portal-auth/logout`, {}, { headers });
    } catch {
      // The local session is cleared either way.
    }
    clearPortalSession(mode);
    if (isAdminRoute) navigate(ADMIN_REVIEW_PATH);
    else navigate("/company-portal/login", { replace: true });
  };

  if (bootError) {
    return (
      <main className="cp-portal" dir="rtl">
        <section className="cp-empty-state">
          <h1>{bootError === COMPANY_VISITOR_MESSAGE ? "ادخل بحسابك في بوابة الجهات" : "تعذر فتح البوابة"}</h1>
          <p>{bootError}</p>
          {/* Someone without this tab's admin password must never be pointed at the admin page. */}
          <Link
            className="cp-button"
            to={isAdminRoute && getAdminPassword() ? ADMIN_REVIEW_PATH : "/company-portal/login"}
          >
            {isAdminRoute && getAdminPassword() ? "لوحة الإدارة" : "صفحة دخول الجهات"}
          </Link>
        </section>
      </main>
    );
  }
  const isAdminView = me?.mode === "admin_view";

  return (
    <main className="cp-portal" dir="rtl">
      {isAdminView && (
        <div className="cp-admin-banner" role="status">
          <strong>أنت الآن تستعرض البوابة بصلاحية إدارة دربك</strong>
          <span>العرض مؤقت{me.expiresAt ? ` حتى ${formatDate(me.expiresAt, true)}` : ""} وكل تعديل يُسجَّل باسم الإدارة.</span>
        </div>
      )}

      {/* 1. Top navigation bar */}
      <header className="cp-topbar">
        <div className="cp-topbar-inner">
          <div className="cp-topbar-start">
            <span className="cp-wordmark">دربك</span>
            <nav className="cp-breadcrumbs" aria-label="مسار التنقل">
              <ol>
                <li>بوابة الجهات</li>
                {companyName && <li>{companyName}</li>}
                {program?.opportunityTitle && <li aria-current="page">{program.opportunityTitle}</li>}
              </ol>
            </nav>
          </div>
          <div className="cp-topbar-end">
            <CompanyPortalThemeToggle theme={theme} setTheme={setTheme} />
            <ProfileMenu me={me} onLogout={logout} />
          </div>
        </div>
      </header>

      <div className="cp-container">
        {!me ? (
          <p className="cp-loading">جارٍ تحميل البوابة...</p>
        ) : !programs.length ? (
          <section className="cp-empty-state">
            <h1>لا توجد برامج مرتبطة بحسابك بعد</h1>
            <p>تواصل مع فريق دربك لربط برامجكم بالحساب.</p>
          </section>
        ) : (
          <>
            {/* 2. Company and program header */}
            {program && (
              <section className="cp-program-card-head" aria-label="البرنامج">
                <div className="cp-program-identity">
                  <Logo src={companyLogo} name={companyName} className="cp-logo is-large" />
                  <div>
                    <p className="cp-company-name">{companyName}</p>
                    <h1>{program.opportunityTitle}</h1>
                    <p className="cp-program-meta">
                      <span className={`cp-program-badge${program.isOpen ? " is-open" : ""}`}>{programStatusLabel(program)}</span>
                      {program.applicationDeadline && <span>آخر موعد للتقديم {formatDate(program.applicationDeadline)}</span>}
                    </p>
                  </div>
                </div>
                <div className="cp-program-actions">
                  {programs.length > 1 && (
                    <label className="cp-program-select">
                      <span className="cp-sr-only">تبديل البرنامج</span>
                      <select value={selectedId} onChange={(event) => switchProgram(event.target.value)}>
                        {programs.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.opportunityTitle} ({Number(item.statusSummary?.total || 0)})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {program.applyUrl && program.isOpen && (
                    <a href={program.applyUrl} target="_blank" rel="noreferrer" className="cp-button is-ghost is-small">صفحة التقديم</a>
                  )}
                  <button type="button" className="cp-button is-ghost is-small" onClick={exportCsv} disabled={exporting || !Number(summary.total || 0)}>
                    {exporting ? "جارٍ التجهيز..." : "تصدير CSV"}
                  </button>
                </div>
              </section>
            )}

            {/* 3. Pipeline summary: each card filters the table */}
            <section className="cp-kpis" aria-label="ملخص الطلبات حسب الحالة">
              {SUMMARY_ITEMS.map(([key, label]) => {
                const active = filters.status === key;
                return (
                  <button
                    type="button"
                    key={key || "total"}
                    className={`cp-kpi cp-kpi-${key || "total"}${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => updateFilter("status", key)}
                  >
                    <span className="cp-kpi-label"><i aria-hidden="true" />{label}</span>
                    <strong>{Number((key ? summary[key] : summary.total) || 0)}</strong>
                  </button>
                );
              })}
            </section>

            <section className="cp-table-card" aria-label="المتقدمون">
              {/* 4. Search and filters */}
              <div className="cp-toolbar">
                <input
                  type="search"
                  className="cp-toolbar-search"
                  value={filters.search}
                  onChange={(event) => updateFilter("search", event.target.value)}
                  placeholder="ابحث بالاسم، البريد الإلكتروني، أو التخصص..."
                  aria-label="بحث في المتقدمين"
                />
                <div className="cp-toolbar-filters">
                  {(data?.filters?.majors || []).length > 0 && (
                    <select value={filters.major} onChange={(event) => updateFilter("major", event.target.value)} aria-label="التخصص">
                      <option value="">كل التخصصات</option>
                      {data.filters.majors.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  )}
                  {(data?.filters?.universities || []).length > 0 && (
                    <select value={filters.university} onChange={(event) => updateFilter("university", event.target.value)} aria-label="الجامعة">
                      <option value="">كل الجامعات</option>
                      {data.filters.universities.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  )}
                  {(data?.filters?.cities || []).length > 0 && (
                    <select value={filters.city} onChange={(event) => updateFilter("city", event.target.value)} aria-label="المدينة">
                      <option value="">كل المدن</option>
                      {data.filters.cities.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  )}
                </div>
                {hasActiveFilters && (
                  <button type="button" className="cp-link-button cp-toolbar-reset" onClick={resetFilters}>إعادة تعيين الفلاتر</button>
                )}
              </div>

              {selectedIds.length > 0 && (
                <div className="cp-bulk" role="region" aria-label="إجراء جماعي">
                  <strong>تم تحديد {selectedIds.length}</strong>
                  <select value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value)} aria-label="الحالة الجديدة">
                    {APPLICATION_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button type="button" className="cp-button is-small" disabled={saving} onClick={() => updateStatus(selectedIds, bulkStatus)}>
                    {saving ? "جارٍ الحفظ..." : "تحديث الحالة"}
                  </button>
                  <button type="button" className="cp-link-button" onClick={() => setSelectedIds([])}>إلغاء التحديد</button>
                </div>
              )}

              {notice && <p className="cp-alert is-success" role="status">{notice}</p>}
              {error && <p className="cp-alert is-error" role="alert">{error}</p>}

              {/* 5. Applicants table */}
              <div className={`cp-table-wrap${loading ? " is-loading" : ""}`}>
                {applications.length > 0 && (
                  <table className="cp-table">
                    <thead>
                      <tr>
                        <th className="cp-col-check">
                          <input
                            type="checkbox"
                            checked={allOnPageSelected}
                            aria-label="تحديد كل المتقدمين في هذه الصفحة"
                            onChange={(event) => setSelectedIds(event.target.checked ? applications.map((item) => item.id) : [])}
                          />
                        </th>
                        <th>المتقدم</th>
                        <th>المؤهل الأكاديمي</th>
                        <th>المدينة</th>
                        <th>تاريخ التقديم</th>
                        <th>السيرة الذاتية</th>
                        <th>الحالة</th>
                        <th className="cp-col-actions"><span className="cp-sr-only">إجراءات</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {applications.map((application) => {
                        const checked = selectedIds.includes(application.id);
                        const status = application.status || "submitted";
                        return (
                          <tr key={application.id} className={checked ? "is-selected" : ""}>
                            <td className="cp-col-check">
                              <input
                                type="checkbox"
                                checked={checked}
                                aria-label={`تحديد ${application.fullName}`}
                                onChange={(event) => toggleRow(application.id, event.target.checked)}
                              />
                            </td>
                            <td className="cp-col-person">
                              <button type="button" className="cp-person" onClick={() => openApplicantDrawer(application.id)}>
                                <span className="cp-avatar" aria-hidden="true">{initialsOf(application.fullName)}</span>
                                <span className="cp-person-text">
                                  <strong>{application.fullName}</strong>
                                  {application.email && <small dir="ltr">{application.email}</small>}
                                  {application.phone && <small dir="ltr">{application.phone}</small>}
                                </span>
                              </button>
                            </td>
                            <td className="cp-col-edu" data-label="المؤهل">
                              <span>{application.major || "—"}</span>
                              {application.university && <small>{application.university}</small>}
                            </td>
                            <td className="cp-col-city" data-label="المدينة">{application.city || "—"}</td>
                            <td className="cp-col-date" data-label="التقديم">
                              <span>{formatDate(application.submittedAt)}</span>
                              <small>{formatTime(application.submittedAt)}</small>
                            </td>
                            <td className="cp-col-cv">
                              {application.cvUrl ? (
                                <button type="button" className="cp-cv-button" onClick={() => openApplicantDrawer(application.id, true)}>
                                  <span aria-hidden="true" className="cp-cv-icon">PDF</span>
                                  عرض السيرة
                                </button>
                              ) : (
                                <span className="cp-muted-cell">لا توجد</span>
                              )}
                            </td>
                            <td className="cp-col-status">
                              <select
                                className={`cp-status-select cp-status-${status}`}
                                value={status}
                                disabled={saving}
                                aria-label={`حالة ${application.fullName}`}
                                onChange={(event) => updateStatus([application.id], event.target.value)}
                              >
                                {APPLICATION_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                              </select>
                            </td>
                            <td className="cp-col-actions">
                              <RowActions application={application} onOpen={() => openApplicantDrawer(application.id)} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {!applications.length && !loading && (
                  <p className="cp-empty">
                    {Object.values(filters).some(Boolean) ? "لا توجد طلبات مطابقة لهذا البحث." : "لم تصل طلبات على هذا البرنامج بعد."}
                  </p>
                )}
                {loading && !applications.length && <p className="cp-empty">جارٍ تحميل الطلبات...</p>}
              </div>

              {/* 6. Table footer */}
              <footer className="cp-table-foot">
                <div className="cp-table-count">
                  <span>
                    {pagination.total
                      ? `عرض ${rangeStart}-${rangeEnd} من أصل ${pagination.total} متقدمين`
                      : "لا يوجد متقدمون للعرض"}
                  </span>
                  <label>
                    <span className="cp-sr-only">عدد الصفوف في الصفحة</span>
                    <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                      {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} صف</option>)}
                    </select>
                  </label>
                </div>
                <p className="cp-privacy">البيانات تُستخدم لغرض التوظيف أو التدريب فقط.</p>
                <nav className="cp-pagination" aria-label="صفحات المتقدمين">
                  <button type="button" className="cp-button is-ghost is-small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>السابق</button>
                  <span>{page} / {pageCount}</span>
                  <button type="button" className="cp-button is-ghost is-small" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>التالي</button>
                </nav>
              </footer>
            </section>

            {program?.isEnded && Number(summary.total || 0) > 0 && (
              <section className="cp-outcome">
                <h2>انتهى استقبال الطلبات</h2>
                <p>هل تم اختيار متدربين من المتقدمين عبر دربك؟ حدد المقبولين من الجدول ثم اختر النتيجة.</p>
                <div>
                  <button type="button" className="cp-button is-small" disabled={saving} onClick={() => saveOutcome("selected")}>تم اختيار المحددين</button>
                  <button type="button" className="cp-button is-small is-ghost" disabled={saving} onClick={() => saveOutcome("reviewing")}>ما زلنا نراجع</button>
                  <button type="button" className="cp-button is-small is-ghost" disabled={saving} onClick={() => saveOutcome("none_selected")}>لم يتم اختيار أحد</button>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {openApplicant && (
        <ApplicantDrawer
          application={openApplicant}
          focusCv={openAtCv}
          saving={saving}
          onStatus={updateStatus}
          onClose={closeDrawer}
        />
      )}
    </main>
  );
};

export default CompanyAccountPortalPage;
