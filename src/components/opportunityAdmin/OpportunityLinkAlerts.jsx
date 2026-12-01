import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../../config/api";

const endpoint = `${API_BASE_URL}/api/admin/opportunities`;
const formatDate = (value) => (value ? new Date(value).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" }) : "");

// Result of the daily link check: opportunities that look closed (one-click
// decision) and ones closed automatically because their page was removed.
export default function OpportunityLinkAlerts({ password, onChange = () => {}, adminColors, cardStyle }) {
  const [state, setState] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${endpoint}/link-check`, { headers: { "x-admin-password": password } });
      setState(data); setError("");
    } catch (e) { setError(e.response?.data?.error || "تعذر تحميل نتائج فحص الروابط."); }
  }, [password]);
  useEffect(() => { if (password) load(); }, [password, load]);

  const decide = async (id, action) => {
    setBusyId(id); setError("");
    try {
      await axios.post(`${endpoint}/${id}/link-check/${action}`, {}, { headers: { "x-admin-password": password } });
      await load(); onChange();
    } catch (e) { setError(e.response?.data?.error || "تعذر تنفيذ الإجراء."); }
    finally { setBusyId(""); }
  };

  const button = (primary) => ({ background: primary ? adminColors.brand : "transparent", color: primary ? "#061312" : adminColors.text,
    border: primary ? "none" : `1px solid ${adminColors.inputBorder}`, borderRadius: "10px", padding: "7px 12px", cursor: "pointer",
    fontFamily: "inherit", fontWeight: "bold", fontSize: "13px" });
  const row = { display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "center", flexWrap: "wrap",
    padding: "10px 0", borderTop: `1px solid ${adminColors.cardBorder}` };
  const attention = state?.attention || [], autoClosed = state?.autoClosed || [];
  const summary = state?.lastSummary;

  if (!state && !error) return null;
  return (
    <section style={{ ...cardStyle, display: "grid", gap: "8px" }} aria-label="فحص روابط الفرص">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "baseline", flexWrap: "wrap" }}>
        <h2 style={{ color: adminColors.brand, margin: 0 }}>
          {attention.length > 0 ? `فرص تحتاج قرارك (${attention.length})` : "روابط الفرص"}
        </h2>
        <button type="button" onClick={load} style={{ ...button(false), padding: "5px 10px" }}>تحديث</button>
      </div>
      {error && <p role="alert" style={{ margin: 0, color: "#ffb9b9" }}>{error}</p>}
      {state && (
        <p style={{ color: adminColors.muted, margin: 0, lineHeight: 1.8, fontSize: "13px" }}>
          {state.lastRunAt
            ? `آخر فحص: ${formatDate(state.lastRunAt)} · فُحص ${summary?.checked || 0} رابط · ${summary?.ok || 0} سليم · ${summary?.unreachable || 0} تعذّر فتحه (لا يُغلق)`
            : "لم يكتمل أول فحص بعد."}
          {state.running && " · الفحص يعمل الآن، حدّثي بعد دقائق."}
          {attention.length === 0 && state.lastRunAt && " · لا شيء يحتاج قرارك."}
        </p>
      )}
      {attention.map((item) => (
        <div key={item._id} style={row}>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}>
            <strong style={{ color: adminColors.text }}><bdi>{item.organizationName}</bdi> · <bdi>{item.title}</bdi></strong>
            <p style={{ margin: "4px 0 0", color: adminColors.textSoft, fontSize: "13px", lineHeight: 1.7, overflowWrap: "anywhere" }} dir="auto">
              «{item.linkCheck?.evidence || "الصفحة تذكر أن التقديم مغلق"}»
            </p>
            <a href={item.linkCheck?.url} target="_blank" rel="noreferrer" style={{ color: adminColors.brand, fontSize: "13px" }}>فتح الرابط</a>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" disabled={busyId === item._id} onClick={() => decide(item._id, "close")} style={button(true)}>إغلاق الفرصة</button>
            <button type="button" disabled={busyId === item._id} onClick={() => decide(item._id, "keep")} style={button(false)}>ما زالت مفتوحة</button>
          </div>
        </div>
      ))}
      {autoClosed.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer", color: adminColors.textSoft, fontSize: "13px" }}>
            أُغلقت تلقائيًا لأن صفحتها حُذفت — آخر 14 يومًا ({autoClosed.length})
          </summary>
          {autoClosed.map((item) => (
            <div key={item._id} style={row}>
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <span style={{ color: adminColors.text }}><bdi>{item.organizationName}</bdi> · <bdi>{item.title}</bdi></span>
                <small style={{ display: "block", color: adminColors.muted, marginTop: "4px" }}>{formatDate(item.linkCheck?.autoClosedAt)}</small>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <a href={item.linkCheck?.url} target="_blank" rel="noreferrer" style={{ color: adminColors.brand, fontSize: "13px" }}>فتح الرابط</a>
                <button type="button" disabled={busyId === item._id} onClick={() => decide(item._id, "reopen")} style={button(false)}>تراجع وأعد فتحها</button>
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
