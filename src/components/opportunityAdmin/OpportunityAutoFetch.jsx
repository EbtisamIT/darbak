import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";
import OpportunityDetailSections, { OpportunityMajors } from "../OpportunityDetailSections";

const endpoint = `${API_BASE_URL}/api/admin/opportunities`;
const formatDate = (value, withTime = true) => (value
  ? new Date(value).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium", ...(withTime ? { timeStyle: "short" } : {}) })
  : "");
const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function SharedDiscoveryMetrics({ summary, color }) {
  return summary?.finishedAt ? (
        <dl aria-label="أرقام آخر جولة اكتشاف" style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: "13px" }}>
          {[
            ["الاستعلامات", summary.searched], ["نتائج البحث", summary.rawResults], ["نتائج ذات صلة", summary.relevantResults],
            ["صفحات مقروءة", summary.pagesFetched], ["مرشحات جديدة", summary.drafts], ["مرشحات محدّثة", summary.updated],
            ["تكرار المخزون", summary.duplicates], ["تكرار الاكتشاف", summary.repeatedDiscoveries],
            ["قديمة أو مغلقة", (summary.stalePages || 0) + (summary.stale || 0)],
            ["قنوات تقديم", summary.applicationChannels], ["مصادر رسمية", summary.officialSources],
            ["إخفاقات القراءة", summary.fetchFailures], ["إخفاقات البحث والمعالجة", (summary.collectorFailures || 0) + (summary.failures || 0)],
          ].map(([label, count]) => (
            <div key={label} style={{ display: "flex", gap: "5px", color }}>
              <dt>{label}</dt><dd style={{ margin: 0 }}>{count ?? "—"}</dd>
            </div>
          ))}
        </dl>
  ) : null;
}

// Opportunities Darbak found by itself on the web: drafts waiting for one
// decision, and the ones it published on its own (with an undo).
export default function OpportunityAutoFetch({ password, onChange = () => {}, onEdit = () => {}, adminColors, cardStyle }) {
  const [state, setState] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const headers = { "x-admin-password": password };

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${endpoint}/auto-fetch`, { headers: { "x-admin-password": password } });
      setState(data); setError("");
    } catch (e) { setError(e.response?.data?.error || "تعذر تحميل نتائج الجلب التلقائي."); }
  }, [password]);
  useEffect(() => { if (password) load(); }, [password, load]);

  const review = async (id, action) => {
    setBusyId(id); setError("");
    try {
      await axios.post(`${endpoint}/${id}/auto-fetch/${action}`, {}, { headers });
      await load(); onChange();
    } catch (e) { setError(e.response?.data?.error || "تعذر تنفيذ الإجراء."); }
    finally { setBusyId(""); }
  };
  const runNow = async () => {
    setBusyId("run"); setError("");
    try { await axios.post(`${endpoint}/auto-fetch/run`, {}, { headers }); setState((current) => ({ ...current, running: true })); }
    catch (e) { setError(e.response?.data?.error || "تعذر بدء البحث."); }
    finally { setBusyId(""); }
  };

  const button = (primary) => ({ background: primary ? adminColors.brand : "transparent", color: primary ? "#061312" : adminColors.text,
    border: primary ? "none" : `1px solid ${adminColors.inputBorder}`, borderRadius: "10px", padding: "7px 12px", cursor: "pointer",
    fontFamily: "inherit", fontWeight: "bold", fontSize: "13px" });
  const row = { display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "center", flexWrap: "wrap",
    padding: "10px 0", borderTop: `1px solid ${adminColors.cardBorder}` };
  const small = { margin: "4px 0 0", color: adminColors.textSoft, fontSize: "13px", lineHeight: 1.7, overflowWrap: "anywhere" };
  const drafts = state?.drafts || [], published = state?.published || [], summary = state?.lastSummary;
  const searchProblem = { SEARCH_PROVIDER_NOT_CONFIGURED: "مفتاح البحث غير مضاف في الخادم.", SEARCH_AUTH_FAILED: "مفتاح البحث مرفوض.", SEARCH_RATE_LIMITED: "تجاوزنا حد البحث اليومي." }[summary?.error]
    || (summary?.error ? "تعذر البحث في آخر محاولة." : "");

  if (!state && !error) return null;
  return (
    <section style={{ ...cardStyle, display: "grid", gap: "8px" }} aria-label="الجلب التلقائي للفرص">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "baseline", flexWrap: "wrap" }}>
        <h2 style={{ color: adminColors.brand, margin: 0 }}>
          {drafts.length > 0 ? `فرص جلبها دربك وتنتظر قرارك (${drafts.length})` : "الجلب التلقائي للفرص"}
        </h2>
        <div style={{ display: "flex", gap: "8px" }}>
          <button type="button" onClick={runNow} disabled={busyId === "run" || state?.running} style={{ ...button(false), padding: "5px 10px" }}>ابحث الآن</button>
          <button type="button" onClick={load} style={{ ...button(false), padding: "5px 10px" }}>تحديث</button>
        </div>
      </div>
      {error && <p role="alert" style={{ margin: 0, color: "#ffb9b9" }}>{error}</p>}
      {state && (
        <p style={{ color: adminColors.muted, margin: 0, lineHeight: 1.8, fontSize: "13px" }}>
          {state.lastRunAt
            ? `آخر بحث: ${formatDate(state.lastRunAt)} · قرأ ${summary?.pages || 0} صفحة جديدة · ${state.autoPublish ? `نشر ${summary?.published || 0} · ` : ""}للمراجعة ${summary?.drafts || 0} · موجودة عندك مسبقًا ${summary?.alreadyListed || 0}`
            : "لم يكتمل أول بحث بعد."}
          {state.running && " · البحث يعمل الآن، حدّثي بعد دقائق."}
          {state.shared ? " · النتائج الجديدة تروح لصندوق مراجعة الفرص." : !state.autoPublish && " · لا يُنشر شيء بدون موافقتك."}
        </p>
      )}
      {state?.shared && <SharedDiscoveryMetrics summary={summary} color={adminColors.textSoft} />}
      {searchProblem && <p role="alert" style={{ margin: 0, color: "#ffb9b9", fontSize: "13px" }}>{searchProblem}</p>}
      {drafts.map((item) => {
        const official = item.autoFetch?.official;
        return (
          <div key={item._id} style={row}>
            <div style={{ flex: "1 1 280px", minWidth: 0 }}>
              <strong style={{ color: adminColors.text }}><bdi>{item.organizationName}</bdi> · <bdi>{item.title}</bdi></strong>
              <p style={small}>
                {[item.cities?.join("، "), item.deadline ? `آخر موعد ${formatDate(item.deadline, false)}` : "بدون موعد نهائي",
                  `${item.requirements?.length || 0} شروط`].filter(Boolean).join(" · ")}
              </p>
              <p style={{ ...small, color: official ? adminColors.textSoft : "#ffd58a" }}>
                {item.autoFetch?.repeatOrganization && "جهة سبق نشرها عندك، تأكدي أنها ليست مكررة. "}
                {!item.logoUrl && "بدون شعار، أضيفيه من «عدّلي ثم انشري». "}
                {official ? "رابط التقديم من موقع الجهة." : "لم نجد رابط الجهة الرسمي: الرابط الحالي لموقع ناقل، عدّليه قبل النشر."}
              </p>
              <details style={{ margin: "6px 0" }}>
                <summary style={{ cursor: "pointer", color: adminColors.brand, fontSize: "13px" }}>معاينة كما يراها الطالب</summary>
                <div style={{ display: "grid", gap: "12px", marginTop: "8px", padding: "12px", border: `1px solid ${adminColors.cardBorder}`, borderRadius: "12px" }}>
                  <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                    {item.logoUrl && <img src={item.logoUrl} alt="" style={{ width: "40px", height: "40px", objectFit: "contain", borderRadius: "10px", background: "#fff" }} />}
                    <div>
                      <strong style={{ display: "block", color: adminColors.text, fontSize: "16px" }}>{item.organizationName}</strong>
                      <span style={{ color: adminColors.brand, fontSize: "13px" }}>{item.title}</span>
                    </div>
                  </div>
                  <OpportunityMajors opportunity={item} />
                  <OpportunityDetailSections opportunity={item} />
                </div>
              </details>
              <span style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "13px" }}>
                {item.applicationUrl && <a href={item.applicationUrl} target="_blank" rel="noreferrer" style={{ color: adminColors.brand }}>رابط التقديم</a>}
                {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{ color: adminColors.brand }}>المصدر ({siteOf(item.sourceUrl)})</a>}
              </span>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button type="button" disabled={busyId === item._id} onClick={() => review(item._id, "publish")} style={button(true)}>انشريها</button>
              <button type="button" disabled={busyId === item._id} onClick={() => onEdit(item)} style={button(false)}>عدّلي ثم انشري</button>
              <button type="button" disabled={busyId === item._id} onClick={() => review(item._id, "dismiss")} style={button(false)}>تجاهل</button>
            </div>
          </div>
        );
      })}
      {published.length > 0 && (
        <details open={drafts.length === 0}>
          <summary style={{ cursor: "pointer", color: adminColors.textSoft, fontSize: "13px" }}>
            نُشرت تلقائيًا — آخر 14 يومًا ({published.length})
          </summary>
          {published.map((item) => (
            <div key={item._id} style={row}>
              <div style={{ flex: "1 1 280px", minWidth: 0 }}>
                <strong style={{ color: adminColors.text }}><bdi>{item.organizationName}</bdi> · <bdi>{item.title}</bdi></strong>
                <p style={small}>نُشرت {formatDate(item.autoFetch?.publishedAt)}{item.deadline ? ` · آخر موعد ${formatDate(item.deadline, false)}` : ""}</p>
                {item.applicationUrl && <a href={item.applicationUrl} target="_blank" rel="noreferrer" style={{ color: adminColors.brand, fontSize: "13px" }}>رابط التقديم</a>}
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button type="button" disabled={busyId === item._id} onClick={() => review(item._id, "keep")} style={button(false)}>تمام</button>
                <button type="button" disabled={busyId === item._id} onClick={() => review(item._id, "unpublish")} style={button(false)}>اسحبيها من الموقع</button>
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
