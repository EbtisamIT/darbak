import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";

export const MODE_LABEL = { AUTO: "تلقائيًا", REVIEW_FIRST: "يراجع أول", UNDECIDED: "لم يحدد" };
export const STATUS_LABEL = { NEW: "جديد", PILOT_APPROVED: "تم قبوله للتجربة", DECLINED: "مرفوض", TRIAL_COMPLETED: "انتهت التجربة" };
const PLACEMENT_LABEL = { navbar: "القائمة", homepage: "الرئيسية", where_to_train: "وين أتدرب", opportunity: "صفحة فرصة",
  my_applications: "تقديماتي", landing: "الصفحة", direct: "مباشر" };
const FILTERS = [["", "الكل"], ["NEW", "جديد"], ["PILOT_APPROVED", "تم قبوله للتجربة"], ["DECLINED", "مرفوض"], ["TRIAL_COMPLETED", "انتهت التجربة"]];
const formatDate = (value) => (value ? new Date(value).toLocaleDateString("ar-SA-u-nu-latn") : "");

function ApprovalReport({ report }) {
  return <div className="oi-early-report" role="status">
    {!report.hasAccount && <p><strong>الطالب ما سجّل من حساب دربك.</strong> اطلب منه يسجّل دخول ويرسل الطلب مرة ثانية عشان نربطه بحسابه.</p>}
    {report.hasAccount && (report.alreadyAllowlisted
      ? <p>الحساب موجود في قائمة الـPilot.</p>
      : <p><strong>خطوة يدوية:</strong> أضف هذا المعرّف إلى <code>AUTO_APPLY_PILOT_USER_IDS</code> في Render
        ({report.allowlistCount}/{report.maxPilotUsers} مستخدمين حاليًا{report.allowlistFull ? " — القائمة ممتلئة" : ""}):
        <code dir="ltr" className="oi-copy">{report.userId}</code></p>)}
    {report.requiresGoogleTestUser && <p><strong>يتطلب إضافة البريد إلى Google Test Users</strong> (أو بريد Gmail اللي بيربطه الطالب):
      <code dir="ltr" className="oi-copy">{report.email}</code></p>}
    <p>الإرسال الحقيقي ما يتفعّل من هنا.</p>
  </div>;
}

export default function AutoApplyEarlyAccessAdmin({ password }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reports, setReports] = useState({});
  const [busyId, setBusyId] = useState("");
  const headers = { "x-admin-password": password };

  const load = useCallback(async () => {
    if (!password) return;
    setError("");
    try {
      const { data: result } = await axios.get(`${API_BASE_URL}/api/admin/auto-apply-early-access`,
        { headers: { "x-admin-password": password }, params: filter ? { status: filter } : {} });
      setData(result);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحميل طلبات الوصول المبكر.");
    }
  }, [password, filter]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const act = async (id, request) => {
    setBusyId(id);
    try {
      const { data: result } = await request();
      if (result.report) setReports((current) => ({ ...current, [id]: result.report }));
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحديث الطلب.");
    } finally { setBusyId(""); }
  };
  const approve = (id) => act(id, () => axios.post(`${API_BASE_URL}/api/admin/auto-apply-early-access/${id}/approve-pilot`, {}, { headers }));
  const setStatus = (id, status) => act(id, () => axios.patch(`${API_BASE_URL}/api/admin/auto-apply-early-access/${id}`, { status }, { headers }));

  const stats = data?.stats;
  return <section className="oi-pilot-monitor oi-early-access">
    <button type="button" onClick={() => setOpen((value) => !value)}>
      {open ? "إخفاء طلبات الوصول المبكر" : "Auto Apply · طلبات الوصول المبكر"}
    </button>
    {open && <div>
      {error && <p className="oi-error">{error}</p>}
      {!data && !error && <p>جارٍ التحميل…</p>}
      {stats && <>
        <div className="oi-early-stats">
          <div><strong>{stats.total}</strong><span>إجمالي المهتمين</span></div>
          <div><strong>{stats.auto}</strong><span>يفضلون التقديم التلقائي</span></div>
          <div><strong>{stats.reviewFirst}</strong><span>يفضلون المراجعة أولًا</span></div>
          <div><strong>{stats.undecided}</strong><span>لم يحددوا</span></div>
        </div>
        {(stats.topMajors.length > 0 || stats.topCities.length > 0) && <p className="oi-early-top">
          {stats.topMajors.length > 0 && <>أكثر التخصصات: {stats.topMajors.map((item) => `${item.label} (${item.count})`).join("، ")}. </>}
          {stats.topCities.length > 0 && <>أكثر المدن: {stats.topCities.map((item) => `${item.label} (${item.count})`).join("، ")}.</>}
        </p>}
        <div className="oi-early-filters" role="group" aria-label="تصفية حسب الحالة">
          {FILTERS.map(([value, label]) => <button key={value || "all"} type="button" aria-pressed={filter === value}
            className={filter === value ? "is-active" : ""} onClick={() => setFilter(value)}>{label}</button>)}
        </div>
        {data.items.length === 0 ? <p>لا توجد طلبات في هذه الحالة.</p> : <div className="oi-run-history"><table><thead><tr>
          <th>الاسم</th><th>البريد</th><th>التخصص</th><th>المدينة</th><th>الطريقة المفضلة</th><th>المصدر</th><th>التاريخ</th><th>الحالة</th><th>إجراء</th>
        </tr></thead><tbody>{data.items.map((item) => <React.Fragment key={item.id}><tr>
          <td>{item.name || "—"}</td><td dir="ltr">{item.email}</td><td>{item.major || "—"}</td><td>{item.city || "—"}</td>
          <td>{MODE_LABEL[item.preferredMode]}</td><td>{PLACEMENT_LABEL[item.sourcePlacement] || item.sourcePlacement}</td>
          <td>{formatDate(item.createdAt)}</td><td>{STATUS_LABEL[item.status]}</td>
          <td className="oi-early-actions">
            {item.status !== "PILOT_APPROVED" && <button type="button" disabled={busyId === item.id} onClick={() => approve(item.id)}>إضافة للمجموعة التجريبية</button>}
            <select aria-label="تغيير الحالة" value={item.status} disabled={busyId === item.id} onChange={(event) => setStatus(item.id, event.target.value)}>
              {(data.statuses || Object.keys(STATUS_LABEL)).map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
            </select>
          </td>
        </tr>
        {reports[item.id] && <tr><td colSpan={9}><ApprovalReport report={reports[item.id]} /></td></tr>}
        </React.Fragment>)}</tbody></table></div>}
      </>}
    </div>}
  </section>;
}
