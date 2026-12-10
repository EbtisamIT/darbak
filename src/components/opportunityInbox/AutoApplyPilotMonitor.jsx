import React, { useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";

export default function AutoApplyPilotMonitor({ password }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [recommendations, setRecommendations] = useState(null);
  const [loadingRecommendations, setLoadingRecommendations] = useState(false);
  const inspectRecommendations = async (userId) => {
    setLoadingRecommendations(true); setError(""); setRecommendations(null);
    try {
      const { data: report } = await axios.get(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor/${userId}/recommendations`,
        { headers: { "x-admin-password": password } });
      setRecommendations(report);
    } catch (requestError) {
      setError(requestError.response?.data?.error || "تعذر تحميل معاينة التوصيات.");
    } finally {
      setLoadingRecommendations(false);
    }
  };

  useEffect(() => {
    if (!open || !password) return;
    const controller = new AbortController();
    axios.get(`${API_BASE_URL}/api/admin/auto-apply/pilot-monitor`, {
      headers: { "x-admin-password": password },
      signal: controller.signal,
    }).then(({ data: result }) => setData(result))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.response?.data?.error || "تعذر تحميل المتابعة.");
      });
    return () => controller.abort();
  }, [open, password]);

  return <section className="oi-pilot-monitor">
    <button type="button" onClick={() => setOpen((value) => !value)}>
      {open ? "إخفاء متابعة Auto Apply Pilot" : "متابعة Auto Apply Pilot"}
    </button>
    {open && <div>
      {error && <p className="oi-error">{error}</p>}
      {!data && !error && <p>جارٍ تحميل المتابعة…</p>}
      {data && <>
        <p><strong>{data.allowlisted}/5</strong> مستخدمين · الإرسال الحقيقي: {data.enabled ? "مفعّل" : "متوقف"}</p>
        <p>الحد: {data.limits.total} إجماليًا · {data.limits.daily} يوميًا لكل مستخدم</p>
        <div className="oi-run-history"><table><thead><tr>
          <th>المستخدم</th><th>مطابق</th><th>راجع</th><th>أرسل</th><th>تخطى</th><th>مناسب/غير مناسب</th><th>ردود</th><th>مقابلات</th><th>قبول</th><th>فشل</th>
        </tr></thead><tbody>{data.rows.map((row) => <tr key={row.userId}>
          <td><bdi>{row.userId}</bdi><br /><button type="button" disabled={loadingRecommendations}
            onClick={() => inspectRecommendations(row.userId)}>معاينة التوصيات</button></td><td>{row.matched}</td><td>{row.reviewed}</td><td>{row.sent}</td>
          <td>{row.skipped}</td><td>{row.feedback.suitable}/{row.feedback.unsuitable}</td>
          <td>{row.outcomes.replies}</td><td>{row.outcomes.interviews}</td><td>{row.outcomes.acceptances}</td><td>{row.failures}</td>
        </tr>)}</tbody></table></div>
        {recommendations && <section aria-label="معاينة توصيات المستخدم التجريبي">
          <p>المخزون المؤهل: {recommendations.eligibleSupply} · التوصيات: {recommendations.total} · الأفضل: {recommendations.top}
            {" · "}تحتاج مراجعة: {recommendations.needsReview} · إضافية: {recommendations.additional}</p>
          <p>استُبعدت قنوات مكررة: {recommendations.hiddenDuplicates} · سبق التقديم: {recommendations.alreadyApplied}</p>
          <p>{recommendations.hasPreferences ? "تفضيلات التقديم محفوظة." : "لم يحفظ المستخدم تفضيلات التقديم بعد."}
            {" · "}Gmail: <bdi>{recommendations.gmail || "غير متصل"}</bdi></p>
          {recommendations.sample.map((item, index) => <div key={index}>
            <strong>{item.company} · {item.title}</strong>
            <p>{item.cities.join("، ") || (item.remote ? "عن بُعد" : "المدينة غير محددة")} · <bdi>{item.channelType}</bdi></p>
            <p>{item.reasons.join(" · ")} · {item.matchedFields.join("، ")}</p>
          </div>)}
        </section>}
        <div className="oi-run-history"><table><thead><tr>
          <th>الجهة</th><th>الوجهة</th><th>توثيق القناة</th><th>حالة المزود</th>
        </tr></thead><tbody>{data.recent.map((row) => <tr key={`${row.userId}-${row.packageId}`}>
          <td>{row.company}</td><td dir="ltr">{row.destination}</td><td>{row.verificationStatus} · {row.channelType}</td><td>{row.providerStatus}</td>
        </tr>)}</tbody></table></div>
      </>}
    </div>}
  </section>;
}
