import React, { useState } from "react";
import axios from "axios";
import { FiZap } from "react-icons/fi";
import API_BASE_URL from "../../config/api";

const endpoint = `${API_BASE_URL}/api/admin/opportunities/quick-add/extract`;

// Paste an advert (link or text) → the existing opportunity form is filled for review.
export default function OpportunityQuickAdd({ password, cityOptions, majorOptions, onDraft, adminColors, cardStyle, adminSelectStyle }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const read = async () => {
    const input = value.trim();
    if (!input || busy) return;
    setBusy(true); setError("");
    try {
      const { data } = await axios.post(endpoint, { text: input, cityOptions, majorOptions }, { headers: { "x-admin-password": password } });
      onDraft(data.draft, data.warnings || []);
      setValue("");
    } catch (e) {
      setError(e.response?.data?.error || "تعذر قراءة الإعلان. تأكدي من الاتصال وأعيدي المحاولة.");
    } finally { setBusy(false); }
  };

  return (
    <section style={{ ...cardStyle, display: "grid", gap: "10px", borderColor: adminColors.inputBorder }} aria-label="إضافة سريعة">
      <div>
        <h2 style={{ color: adminColors.brand, margin: "0 0 6px" }}>إضافة سريعة</h2>
        <p style={{ color: adminColors.muted, margin: 0, lineHeight: 1.8 }}>
          الصقي رابط الإعلان أو نصه (من لينكدإن، إيميل، تويتر…) وسأعبّي النموذج لكِ. راجعيه ثم اضغطي «إضافة الفرصة».
        </p>
      </div>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") read(); }}
        placeholder="الصقي هنا رابط الإعلان أو نصه كاملًا"
        aria-label="رابط الإعلان أو نصه"
        rows={4}
        dir="auto"
        style={{ ...adminSelectStyle, width: "100%", boxSizing: "border-box", resize: "vertical", minHeight: "96px", lineHeight: 1.7 }}
      />
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={read}
          disabled={busy || !value.trim()}
          style={{ background: adminColors.brand, color: "#061312", border: "none", borderRadius: "10px", padding: "9px 14px",
            cursor: busy || !value.trim() ? "not-allowed" : "pointer", opacity: busy || !value.trim() ? 0.6 : 1,
            fontFamily: "inherit", fontWeight: "bold", display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <FiZap aria-hidden="true" />{busy ? "أقرأ الإعلان…" : "عبّي النموذج"}
        </button>
        <span role="status" style={{ color: adminColors.muted, fontSize: "13px" }}>
          {busy ? "قد يستغرق بضع ثوانٍ." : ""}
        </span>
      </div>
      {error && <p role="alert" style={{ margin: 0, color: "#ffb9b9", borderInlineStart: "3px solid #d77182", padding: "8px 10px", lineHeight: 1.7 }}>{error}</p>}
    </section>
  );
}
