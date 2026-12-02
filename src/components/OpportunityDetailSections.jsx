import React from "react";
import "./OpportunityDetailSections.css";

const FALLBACK_NOTE =
  "يتم عرض الفرص حسب المعلومات المتاحة وقت الإضافة، ويرجى التحقق من شروط الجهة قبل التقديم.";
const BULLET = /^\s*(?:[-–—•*·▪●○✓✔]+|\d+[.)-])\s*/u;

const cleanList = (value) =>
  (Array.isArray(value) ? value : []).map((item) => String(item || "").trim()).filter(Boolean);

// Older opportunities keep everything in one note. When that note was typed as a
// list, show it as a list; otherwise leave the paragraph exactly as written.
export function splitLegacyNote(note = "") {
  const lines = String(note || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const points = lines.filter((line) => BULLET.test(line));
  if (points.length < 2) return { intro: String(note || "").trim(), points: [] };
  return {
    intro: lines.filter((line) => !BULLET.test(line)).join("\n"),
    points: points.map((line) => line.replace(BULLET, "").trim()).filter(Boolean),
  };
}

function Section({ title, children }) {
  return (
    <section className="opportunity-section">
      <h3 className="opportunity-detail-section-title">{title}</h3>
      {children}
    </section>
  );
}

const PointList = ({ items }) => (
  <ul className="opportunity-points">
    {items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
  </ul>
);

export function OpportunityMajors({ opportunity = {} }) {
  const specialties = cleanList(opportunity.specialties);
  const majors = specialties.length ? specialties : cleanList(opportunity.majorCategories);
  return (
    <Section title="التخصصات المطلوبة">
      {majors.length ? (
        <ul className="opportunity-majors">
          {majors.map((major) => <li key={major}>{major}</li>)}
        </ul>
      ) : (
        <p className="opportunity-section-text">جميع التخصصات</p>
      )}
    </Section>
  );
}

export default function OpportunityDetailSections({ opportunity = {}, blurred = false }) {
  const requirements = cleanList(opportunity.requirements);
  const benefits = cleanList(opportunity.benefits);
  const duration = String(opportunity.duration || "").trim();
  const legacy = requirements.length ? { intro: String(opportunity.note || "").trim(), points: [] } : splitLegacyNote(opportunity.note);
  const conditions = requirements.length ? requirements : legacy.points;
  const structured = conditions.length > 0 || benefits.length > 0 || Boolean(duration);
  const blurClass = blurred ? " is-premium-preview-blurred" : "";

  if (!structured) {
    return (
      <Section title="شروط التقديم ومعلومات الفرصة">
        <p className={`opportunity-detail-note${blurClass}`}>{legacy.intro || FALLBACK_NOTE}</p>
      </Section>
    );
  }

  return (
    <div className={`opportunity-sections${blurClass}`}>
      {legacy.intro && (
        <Section title="عن الفرصة">
          <p className="opportunity-section-text">{legacy.intro}</p>
        </Section>
      )}
      {conditions.length > 0 && (
        <Section title="شروط التقديم">
          <PointList items={conditions} />
        </Section>
      )}
      {duration && (
        <Section title="مدة التدريب">
          <p className="opportunity-section-text">{duration}</p>
        </Section>
      )}
      {benefits.length > 0 && (
        <Section title="مزايا التدريب">
          <PointList items={benefits} />
        </Section>
      )}
    </div>
  );
}
