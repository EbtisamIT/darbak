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
const SUMMARY_ITEMS = [
  ["total", "إجمالي الطلبات"],
  ["submitted", "جديد"],
  ["under_review", "قيد المراجعة"],
  ["shortlisted", "مرشح"],
  ["interview", "مقابلة"],
  ["accepted", "مقبول"],
  ["rejected", "مرفوض"],
];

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

const ApplicantDrawer = ({ application, onClose, onStatus, saving }) => {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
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
              {application.cvUrl && <a href={application.cvUrl} target="_blank" rel="noreferrer" className="cp-button is-small">السيرة الذاتية</a>}
              {application.trainingLetterUrl && <a href={application.trainingLetterUrl} target="_blank" rel="noreferrer" className="cp-button is-small is-ghost">خطاب التدريب</a>}
              {application.linkedinUrl && <a href={application.linkedinUrl} target="_blank" rel="noreferrer" className="cp-button is-small is-ghost">LinkedIn</a>}
            </div>
          </section>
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
  const [filters, setFilters] = useState({ search: "", status: "", major: "", city: "" });
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState("under_review");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [openApplicantId, setOpenApplicantId] = useState("");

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
      setBootError("هذه الصفحة تفتح من لوحة إدارة دربك فقط. سجّل الدخول للإدارة ثم اضغط «فتح بوابة المتقدمين».");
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
        { headers, params: { ...filters, page, limit: 50 } }
      );
      setData(response);
      setError("");
    } catch (requestError) {
      handleAuthError(requestError, "تعذر تحميل الطلبات الآن.");
    } finally {
      setLoading(false);
    }
  }, [filters, handleAuthError, headers, page, selectedId, session]);

  useEffect(() => {
    const timer = window.setTimeout(loadApplications, 200);
    return () => window.clearTimeout(timer);
  }, [loadApplications]);

  useEffect(() => { setSelectedIds([]); }, [selectedId, filters, page]);

  const programs = me?.programs || [];
  const program = programs.find((item) => item.id === selectedId) || data?.campaign || null;
  const applications = data?.applications || [];
  const summary = data?.statusSummary || program?.statusSummary || {};
  const pagination = data?.pagination || { page: 1, limit: 50, total: applications.length };
  const pageCount = Math.max(1, Math.ceil((pagination.total || 0) / (pagination.limit || 50)));
  const openApplicant = applications.find((item) => item.id === openApplicantId) || null;
  const company = me?.company || {};
  const companyName = company.nameAr || company.name || program?.organizationName || "";
  const companyLogo = company.logoUrl || program?.organizationLogoUrl || "";

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  };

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
          <h1>تعذر فتح البوابة</h1>
          <p>{bootError}</p>
          <Link className="cp-button" to={isAdminRoute ? ADMIN_REVIEW_PATH : "/company-portal/login"}>
            {isAdminRoute ? "لوحة الإدارة" : "صفحة الدخول"}
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="cp-portal" dir="rtl">
      {me?.mode === "admin_view" && (
        <div className="cp-admin-banner" role="status">
          <strong>أنت الآن تستعرض البوابة بصلاحية إدارة دربك</strong>
          <span>العرض مؤقت{me.expiresAt ? ` حتى ${formatDate(me.expiresAt, true)}` : ""} وكل تعديل يُسجَّل باسم الإدارة.</span>
        </div>
      )}
      <header className="cp-header">
        <div className="cp-header-inner">
          <div className="cp-identity">
            <Logo src={companyLogo} name={companyName} />
            <div>
              <strong>{companyName || " "}</strong>
              <span>{me?.user?.name ? `${me.user.name} · بوابة الجهات` : me?.mode === "admin_view" ? "إدارة دربك" : "بوابة الجهات"}</span>
            </div>
          </div>
          <div className="cp-header-actions">
            {programs.length > 1 && (
              <label className="cp-program-select">
                <span className="cp-sr-only">البرنامج</span>
                <select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setPage(1); setOpenApplicantId(""); }}>
                  {programs.map((item) => <option key={item.id} value={item.id}>{item.opportunityTitle}</option>)}
                </select>
              </label>
            )}
            <CompanyPortalThemeToggle theme={theme} setTheme={setTheme} />
            <button type="button" className="cp-button is-ghost is-small" onClick={logout}>
              {me?.mode === "admin_view" ? "إنهاء العرض" : "تسجيل الخروج"}
            </button>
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
            {programs.length > 1 && (
              <section className="cp-programs" aria-label="برامجكم">
                {programs.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`cp-program-card${item.id === selectedId ? " is-active" : ""}`}
                    onClick={() => { setSelectedId(item.id); setPage(1); setOpenApplicantId(""); }}
                    aria-pressed={item.id === selectedId}
                  >
                    <strong>{item.opportunityTitle}</strong>
                    <span>{programStatusLabel(item)}</span>
                    <small>
                      {Number(item.statusSummary?.total || 0)} طلب · {Number(item.statusSummary?.submitted || 0)} جديد
                    </small>
                  </button>
                ))}
              </section>
            )}

            {program && (
              <section className="cp-program-summary">
                <div className="cp-program-head">
                  <div>
                    <h1>{program.opportunityTitle}</h1>
                    <p>
                      <span className={`cp-dot ${program.isOpen ? "is-open" : "is-closed"}`} />
                      {programStatusLabel(program)}
                      {program.applicationDeadline ? ` · آخر موعد ${formatDate(program.applicationDeadline)}` : ""}
                    </p>
                  </div>
                  {program.applyUrl && program.isOpen && (
                    <a href={program.applyUrl} target="_blank" rel="noreferrer" className="cp-button is-ghost is-small">صفحة التقديم</a>
                  )}
                </div>
                <dl className="cp-metrics">
                  {SUMMARY_ITEMS.map(([key, label]) => (
                    <div key={key} className={key === "total" ? "is-total" : ""}>
                      <dt>{label}</dt>
                      <dd>{Number(summary[key] || 0)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            <section className="cp-applicants" aria-label="المتقدمون">
              <div className="cp-toolbar">
                <input
                  type="search"
                  value={filters.search}
                  onChange={(event) => updateFilter("search", event.target.value)}
                  placeholder="ابحث بالاسم أو البريد أو الجامعة"
                  aria-label="بحث في المتقدمين"
                />
                <select value={filters.status} onChange={(event) => updateFilter("status", event.target.value)} aria-label="الحالة">
                  <option value="">كل الحالات</option>
                  {APPLICATION_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {(data?.filters?.majors || []).length > 0 && (
                  <select value={filters.major} onChange={(event) => updateFilter("major", event.target.value)} aria-label="التخصص">
                    <option value="">كل التخصصات</option>
                    {data.filters.majors.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                )}
                {(data?.filters?.cities || []).length > 0 && (
                  <select value={filters.city} onChange={(event) => updateFilter("city", event.target.value)} aria-label="المدينة">
                    <option value="">كل المدن</option>
                    {data.filters.cities.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                )}
                <button type="button" className="cp-button is-ghost" onClick={exportCsv} disabled={exporting || !applications.length}>
                  {exporting ? "جارٍ التجهيز..." : "تصدير CSV"}
                </button>
              </div>

              {notice && <p className="cp-alert is-success" role="status">{notice}</p>}
              {error && <p className="cp-alert is-error" role="alert">{error}</p>}

              {selectedIds.length > 0 && (
                <div className="cp-bulk">
                  <strong>تم تحديد {selectedIds.length}</strong>
                  <select value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value)} aria-label="الحالة الجديدة">
                    {APPLICATION_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button type="button" className="cp-button is-small" disabled={saving} onClick={() => updateStatus(selectedIds, bulkStatus)}>
                    {saving ? "جارٍ الحفظ..." : "تغيير الحالة"}
                  </button>
                  <button type="button" className="cp-link-button" onClick={() => setSelectedIds([])}>إلغاء التحديد</button>
                </div>
              )}

              <div className={`cp-list${loading ? " is-loading" : ""}`}>
                {applications.length > 0 && (
                  <div className="cp-list-head" aria-hidden="true">
                    <span />
                    <span>الاسم</span><span>التخصص</span><span>المدينة</span><span>تاريخ التقديم</span><span>الحالة</span>
                  </div>
                )}
                {applications.map((application) => {
                  const checked = selectedIds.includes(application.id);
                  return (
                    <div className={`cp-row${checked ? " is-selected" : ""}`} key={application.id}>
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`تحديد ${application.fullName}`}
                        onChange={(event) => setSelectedIds((current) => event.target.checked
                          ? [...current, application.id]
                          : current.filter((id) => id !== application.id))}
                      />
                      <button type="button" className="cp-row-main" onClick={() => setOpenApplicantId(application.id)}>
                        <strong>{application.fullName}</strong>
                        <span className="cp-cell">{application.major || "—"}</span>
                        <span className="cp-cell">{application.city || "—"}</span>
                        <span className="cp-cell">{formatDate(application.submittedAt)}</span>
                        <StatusPill status={application.status} />
                        <span className="cp-row-meta">
                          {[application.major, application.city, formatDate(application.submittedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    </div>
                  );
                })}
                {!applications.length && !loading && (
                  <p className="cp-empty">
                    {Object.values(filters).some(Boolean) ? "لا توجد طلبات مطابقة لهذا البحث." : "لم تصل طلبات على هذا البرنامج بعد."}
                  </p>
                )}
                {loading && !applications.length && <p className="cp-empty">جارٍ تحميل الطلبات...</p>}
              </div>

              {pageCount > 1 && (
                <nav className="cp-pagination" aria-label="صفحات المتقدمين">
                  <button type="button" className="cp-button is-ghost is-small" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>السابق</button>
                  <span>صفحة {page} من {pageCount}</span>
                  <button type="button" className="cp-button is-ghost is-small" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>التالي</button>
                </nav>
              )}
            </section>

            {program?.isEnded && Number(summary.total || 0) > 0 && (
              <section className="cp-outcome">
                <h2>انتهى استقبال الطلبات</h2>
                <p>هل تم اختيار متدربين من المتقدمين عبر دربك؟ حدد المقبولين من القائمة ثم اختر النتيجة.</p>
                <div>
                  <button type="button" className="cp-button is-small" disabled={saving} onClick={() => saveOutcome("selected")}>تم اختيار المحددين</button>
                  <button type="button" className="cp-button is-small is-ghost" disabled={saving} onClick={() => saveOutcome("reviewing")}>ما زلنا نراجع</button>
                  <button type="button" className="cp-button is-small is-ghost" disabled={saving} onClick={() => saveOutcome("none_selected")}>لم يتم اختيار أحد</button>
                </div>
              </section>
            )}
            <p className="cp-privacy">بيانات المتقدمين مخصصة لغرض التدريب أو التوظيف في هذا البرنامج فقط.</p>
          </>
        )}
      </div>

      {openApplicant && (
        <ApplicantDrawer
          application={openApplicant}
          saving={saving}
          onStatus={updateStatus}
          onClose={() => setOpenApplicantId("")}
        />
      )}
    </main>
  );
};

export default CompanyAccountPortalPage;
