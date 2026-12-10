import OpportunityAdvertisingImpression from "../components/OpportunityAdvertisingImpression";
import { advertisementLabel } from "../utils/companyAdvertising";
import OpportunityDetailSections, { OpportunityMajors } from "../components/OpportunityDetailSections";
import AutoApplyPromo from "../components/autoApplyMarketing/AutoApplyPromo";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import axios from "axios";
import majors from "../majors";
import API_BASE_URL from "../config/api";
import AnimatedCount from "../components/AnimatedCount";
import ShareButton from "../components/ShareButton";
import PremiumInlineNotice from "../components/PremiumInlineNotice";
import EmailApplicationSheet from "../components/EmailApplicationSheet";
import {
  cityOptions,
  specializationOptions,
} from "../data/trainingOptions";
import {
  darbakGuideMeta,
  darbakGuideOrganizations,
} from "../data/darbakGuideSuggestions";
import { darbakContactDirectoryOrganizations } from "../data/darbakContactDirectory";
import { healthHospitalSuggestions } from "../data/healthHospitalSuggestions";
import { trainingInteractiveOrganizations } from "../data/trainingInteractiveDirectory";
import { getOrganizationLogoCandidates } from "../data/organizationLogos";
import { trackEvent } from "../utils/analytics";
import {
  getStudentContactEmails,
  getStudentContactLabel,
  getStudentContactNote,
  getStudentContactUrl,
  isStudentContactNameSafe,
} from "../utils/studentContactDisplay";
import {
  getResumeDiscoveryUserState,
  getResumeLandingPath,
  setResumeDiscoveryAttribution,
  trackResumeDiscovery,
} from "../utils/resumeDiscovery";
import useResumeDiscoveryAccess from "../utils/useResumeDiscoveryAccess";
import { getOpportunityErrorMessage, requestOpportunityAccess } from "../utils/opportunityAccess";
import {
  PREMIUM_STATUS_EVENT,
  getAccessHeaders,
  getStoredAccessIdentity,
  hasCoreAccess,
  isPremiumGateEnabled,
  requestPremiumAccess,
  startSubscriptionFlow,
} from "../utils/premiumAccess";
import {
  getSavedItemIds,
  markSavedItemSeen,
  toggleSavedItem,
} from "../utils/savedItems";
import {
  formatRelativeArabicTime,
  hasMeaningfulUpdate,
} from "../utils/dateDisplay";
import {
  buildTrainingFinderSeoPath,
  getSeoCityBySlug,
  getSeoSpecialtyBySlug,
} from "../utils/seoRoutes";
import { buildTrainingFinderSeoMeta, setPageSeo } from "../utils/seoMetadata";
import { isEmailApplication } from "../utils/emailApplication";
import {
  getSearchSummaryKey,
  hasSeenSearchSummary,
  markSearchSummarySeen,
} from "../utils/searchSummarySession";
import {
  clearTrainingFinderSessionFilters,
  getTrainingFinderInitialFilters,
  getTrainingFinderSessionFilters,
  saveTrainingFinderSessionFilters,
} from "../utils/trainingFinderPreferences";
import {
  getOpportunityPersonalization,
  getOpportunityPersonalizationTier,
  rankOpportunitiesForPersonalization,
} from "../utils/trainingFinderRanking";
import {
  getStoredJourneyPreferences,
  saveStoredJourneyPreferences,
} from "../utils/studentJourneyPreferences";

const pageFont = "'IBM Plex Sans Arabic', 'Aniq', 'Cairo', sans-serif";
const SHOW_TRAINING_FINDER_FAQ = false;
const TELEGRAM_CHANNEL_URL = "https://t.me/darbak_1";
const OPPORTUNITY_PROMO_DISMISSED_KEY = "darbak_where_to_train_promo_dismissed";
const OPPORTUNITY_TIER_SECTIONS = {
  1: ["الأقرب لك", "أقرب الفرص لتخصصك وموقعك"],
  2: ["فرص قريبة من تخصصك", "فرص قريبة من اختيارك وتستحق الاطلاع"],
  3: ["فرص أخرى", "استكشف باقي الفرص المتاحة"],
};
const TIER_TWO_PAGE_SIZE = 6;
const PENDING_EMAIL_APPLICATION_KEY = "darbak_pending_email_application_v1";
const LOCKED_OPPORTUNITY_PREVIEW =
  "هذه معاينة مختصرة للفرصة. فعّل دربك+ للوصول إلى تفاصيل الفرصة وروابط التقديم المباشرة.";
const WHERE_TO_TRAIN_PREMIUM_TITLE = "باقي تفاصيل الفرص والجهات 👀";
const WHERE_TO_TRAIN_PREMIUM_DESCRIPTION =
  "افتح دربك+ لرؤية روابط التقديم المباشرة، إيميلات الجهات، وتفاصيل الفرص المناسبة لتخصصك ومدينتك.";
const WHERE_TO_TRAIN_GATE_MESSAGE =
  "وقفت هنا... وباقي أهم تفاصيل الفرص والجهات. فعّل دربك+ للوصول لروابط التقديم ومعلومات التواصل المناسبة لك.";

const emptyOpportunityRequest = {
  organizationName: "",
  title: "",
  city: "",
  specialty: "",
  targetAudience: "",
  applicationUrl: "",
  sourceUrl: "",
  deadline: "",
  applicationMethod: "",
  note: "",
  submitterContact: "",
};

const trainingFinderFaqItems = [
  {
    question: "هل ظهور الجهة يعني توفر تدريب حاليًا؟",
    answer:
      "لا، ظهور الجهة يعني أن طلابًا سبق وشاركوا تجربة تدريب فيها أو أنها جهة مناسبة كبداية بحث. التوفر الحالي يعتمد على إعلان الجهة أو تواصلها الرسمي.",
  },
  {
    question: "إذا ما ظهرت تجارب لتخصصي، هل يعني ما له جهات؟",
    answer:
      "أبدًا. قاعدة دربك تتوسع مع مشاركات الطلاب، وقد تكون الفرص موجودة لكن ما وصلتنا تجارب كافية عنها بعد.",
  },
  {
    question: "أبدأ بالتقديم من الموقع أو الإيميل؟",
    answer:
      "ابدأ بالموقع الرسمي إذا كان فيه برنامج تدريب واضح، وإذا ما لقيت رابطًا مباشرًا جرّب الإيميل المهني أو تواصل لينكدإن باختصار واحترام.",
  },
  {
    question: "ليش بعض النتائج اقتراحات وليست من تجارب دربك؟",
    answer:
      "نضيف الاقتراحات عشان تعطيك نقطة بداية أوسع، لكنها منفصلة عن تجارب دربك ولا تعني توفر فرصة حالية.",
  },
  {
    question: "كيف أساعد طلاب تخصصي؟",
    answer:
      "إذا تدربت في جهة، مشاركة تجربتك تضيف مسارًا جديدًا لطلاب بعدك وتخلي نتائج الصفحة أذكى وأقرب للواقع.",
  },
];

const normalizeName = (value = "") =>
  value
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[أإآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ـ/g, "")
    .replace(/[\u064B-\u065F]/g, "")
    .replace(/\s+/g, " ");

const organizationSearchAliasGroups = [
  ["stc", "اس تي سي", "الاتصالات السعودية", "شركة الاتصالات السعودية"],
  ["أرامكو", "ارامكو", "aramco", "saudi aramco"],
  ["سابك", "sabic"],
  ["علم", "elm", "شركة علم"],
  ["هيئة السوق المالية", "cma", "capital market authority"],
  ["التأمينات", "التامينات", "gosi"],
  ["البنك الأهلي", "الاهلي", "alahli", "snb"],
];

const getOrganizationSearchTerms = (value = "") => {
  const normalizedValue = normalizeName(value);
  if (!normalizedValue) return [];

  const matchedGroup = organizationSearchAliasGroups.find((group) =>
    group.some((term) => {
      const normalizedTerm = normalizeName(term);
      return (
        normalizedTerm === normalizedValue ||
        normalizedTerm.includes(normalizedValue) ||
        normalizedValue.includes(normalizedTerm)
      );
    })
  );

  return Array.from(
    new Set(
      [normalizedValue, ...(matchedGroup || []).map(normalizeName)].filter(Boolean)
    )
  );
};

const uniqueValues = (values = []) =>
  Array.from(
    new Map(
      values
        .filter(Boolean)
        .map((value) => [normalizeName(value), value])
    ).values()
  );

const uniqueEmails = (emails = []) =>
  Array.from(
    new Map(
      emails
        .filter(Boolean)
        .map((email) => [email.toString().trim().toLowerCase(), email.toString().trim()])
    ).values()
  );

const getFirstPresent = (...values) =>
  values.find((value) => value !== undefined && value !== null && value !== "") || "";

const mergeGuideDirectoryOrganizations = (organizations = []) => {
  const organizationMap = new Map();

  organizations.forEach((organization) => {
    const key = normalizeName(organization.name);
    if (!key) return;

    const current = organizationMap.get(key);
    if (!current) {
      const emails = uniqueEmails(organization.emails || [organization.email]);
      organizationMap.set(key, {
        ...organization,
        emails,
        email: organization.email || emails[0] || "",
        majorCategories: uniqueValues(organization.majorCategories || []),
      });
      return;
    }

    const emails = uniqueEmails([
      ...(current.emails || []),
      current.email,
      ...(organization.emails || []),
      organization.email,
    ]);

    organizationMap.set(key, {
      ...current,
      emails,
      email: current.email || emails[0] || "",
      regions: uniqueValues([
        ...(current.regions || []),
        current.region,
        ...(organization.regions || []),
        organization.region,
      ]),
      cities: uniqueValues([
        ...(current.cities || []),
        current.city,
        ...(organization.cities || []),
        organization.city,
      ]),
      specialties: uniqueValues([
        ...(current.specialties || []),
        ...(organization.specialties || []),
      ]),
      majorCategories: uniqueValues([
        ...(current.majorCategories || []),
        ...(organization.majorCategories || []),
      ]),
      contactType: current.contactType || organization.contactType || "",
      sourceLabel: current.sourceLabel || organization.sourceLabel || "",
      url: getFirstPresent(current.url, organization.url),
      sourceUrl: getFirstPresent(current.sourceUrl, organization.sourceUrl),
      applicationUrl: getFirstPresent(
        current.applicationUrl,
        organization.applicationUrl
      ),
      applicationWindow: getFirstPresent(
        current.applicationWindow,
        organization.applicationWindow
      ),
      confidence: getFirstPresent(current.confidence, organization.confidence),
      premiumReady:
        current.premiumReady !== undefined
          ? current.premiumReady
          : organization.premiumReady,
      lastVerified: getFirstPresent(
        current.lastVerified,
        organization.lastVerified
      ),
      note: current.note || organization.note || "",
      usage: current.usage || organization.usage || "",
      guideSummary: current.guideSummary || organization.guideSummary || "",
    });
  });

  return Array.from(organizationMap.values());
};

const guideDirectoryOrganizations = mergeGuideDirectoryOrganizations([
  ...darbakGuideOrganizations,
  ...darbakContactDirectoryOrganizations,
  ...healthHospitalSuggestions,
  ...trainingInteractiveOrganizations,
]);

const createReadableSlug = (value = "") => {
  const slug = normalizeName(value)
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return slug || "training-opportunity";
};

const buildOpportunityDetailPath = (opportunity = {}) => {
  const opportunityId = opportunity._id || opportunity.id || "";
  const slug = createReadableSlug(
    [opportunity.organizationName, opportunity.title].filter(Boolean).join(" ")
  );

  return opportunityId
    ? `/where-to-train/opportunity/${encodeURIComponent(slug)}/${opportunityId}`
    : "/where-to-train";
};

const regionCities = {
  "منطقة الرياض": [
    "الرياض",
    "الدرعية",
    "الخرج",
    "المجمعة",
    "الزلفي",
    "شقراء",
    "الدوادمي",
    "القويعية",
    "وادي الدواسر",
    "الأفلاج",
    "حوطة بني تميم",
    "السليل",
    "رماح",
    "ثادق",
    "ضرما",
    "المزاحمية",
    "مرات",
    "عفيف",
  ],
  "منطقة مكة المكرمة": [
    "جدة",
    "مكة المكرمة",
    "مكة",
    "الطائف",
    "رابغ",
    "القنفذة",
    "الليث",
    "خليص",
    "الجموم",
    "أضم",
    "الخرمة",
    "رنية",
    "تربة",
    "المويه",
    "الكامل",
    "بحرة",
    "مدينة الملك عبدالله الاقتصادية",
  ],
  "منطقة المدينة المنورة": [
    "المدينة المنورة",
    "المدينة",
    "ينبع",
    "العلا",
    "خيبر",
    "بدر",
    "مهد الذهب",
    "الحناكية",
    "وادي الفرع",
    "العيص",
  ],
  "المنطقة الشرقية": [
    "الدمام",
    "الخبر",
    "الظهران",
    "الأحساء",
    "الهفوف",
    "المبرز",
    "الجبيل",
    "القطيف",
    "رأس تنورة",
    "حفر الباطن",
    "الخفجي",
    "بقيق",
    "النعيرية",
    "قرية العليا",
    "صفوى",
    "سيهات",
  ],
  "منطقة القصيم": [
    "بريدة",
    "عنيزة",
    "الرس",
    "المذنب",
    "البكيرية",
    "البدائع",
    "الأسياح",
    "رياض الخبراء",
    "عيون الجواء",
    "الشماسية",
    "النبهانية",
    "ضرية",
    "عقلة الصقور",
  ],
  "منطقة عسير": [
    "أبها",
    "خميس مشيط",
    "بيشة",
    "محايل عسير",
    "النماص",
    "تنومة",
    "رجال ألمع",
    "سراة عبيدة",
    "ظهران الجنوب",
    "أحد رفيدة",
    "بلقرن",
    "المجاردة",
    "تثليث",
    "طريب",
    "البرك",
  ],
  "منطقة تبوك": ["تبوك", "الوجه", "ضباء", "أملج", "تيماء", "حقل", "البدع"],
  "منطقة حائل": [
    "حائل",
    "بقعاء",
    "الغزالة",
    "الشنان",
    "موقق",
    "سميراء",
    "الحائط",
    "الشملي",
    "السليمي",
  ],
  "منطقة الحدود الشمالية": ["عرعر", "رفحاء", "طريف", "العويقيلة"],
  "منطقة جازان": [
    "جازان",
    "صبيا",
    "أبو عريش",
    "أحد المسارحة",
    "صامطة",
    "بيش",
    "الدرب",
    "فرسان",
    "ضمد",
    "العارضة",
    "الداير",
    "الريث",
    "الطوال",
    "هروب",
  ],
  "منطقة نجران": ["نجران", "شرورة", "حبونا", "بدر الجنوب", "يدمة", "خباش", "ثار"],
  "منطقة الباحة": [
    "الباحة",
    "بلجرشي",
    "المخواة",
    "المندق",
    "قلوة",
    "العقيق",
    "بني حسن",
    "الحجرة",
    "غامد الزناد",
  ],
  "منطقة الجوف": ["سكاكا", "القريات", "دومة الجندل", "طبرجل"],
};

const regionDisplayNames = {
  "منطقة مكة المكرمة": "منطقة مكة",
  "منطقة المدينة المنورة": "منطقة المدينة",
  "المنطقة الشرقية": "الشرقية",
  "منطقة القصيم": "القصيم",
  "منطقة الرياض": "منطقة الرياض",
  "منطقة عسير": "عسير",
  "منطقة تبوك": "تبوك",
  "منطقة حائل": "حائل",
  "منطقة الحدود الشمالية": "الحدود الشمالية",
  "منطقة جازان": "جازان",
  "منطقة نجران": "نجران",
  "منطقة الباحة": "الباحة",
  "منطقة الجوف": "الجوف",
};

const regionAliases = {
  الرياض: "منطقة الرياض",
  "منطقة الرياض": "منطقة الرياض",
  الشرقية: "المنطقة الشرقية",
  شرقية: "المنطقة الشرقية",
  "الشرقيه": "المنطقة الشرقية",
  "منطقة الشرقية": "المنطقة الشرقية",
  "منطقة الشرقيه": "المنطقة الشرقية",
  القصيم: "منطقة القصيم",
  قصيم: "منطقة القصيم",
  "منطقة قصيم": "منطقة القصيم",
  عسير: "منطقة عسير",
  تبوك: "منطقة تبوك",
  حائل: "منطقة حائل",
  "الحدود الشمالية": "منطقة الحدود الشمالية",
  "الحدود الشماليه": "منطقة الحدود الشمالية",
  الشمالية: "منطقة الحدود الشمالية",
  الشماليه: "منطقة الحدود الشمالية",
  جازان: "منطقة جازان",
  جيزان: "منطقة جازان",
  نجران: "منطقة نجران",
  الباحة: "منطقة الباحة",
  الباحه: "منطقة الباحة",
  الجوف: "منطقة الجوف",
  "منطقة مكة": "منطقة مكة المكرمة",
  مكة: "منطقة مكة المكرمة",
  مكه: "منطقة مكة المكرمة",
  "منطقة المدينة": "منطقة المدينة المنورة",
  المدينة: "منطقة المدينة المنورة",
  المدينه: "منطقة المدينة المنورة",
};

const getRegionDisplayName = (regionName = "") =>
  regionDisplayNames[regionName] || regionName;

const getCanonicalRegionName = (cityName = "") => {
  if (!cityName) return "";
  if (regionCities[cityName]) return cityName;

  const normalizedCityName = normalizeName(cityName);
  const matchedAlias = Object.entries(regionAliases).find(
    ([alias]) => normalizeName(alias) === normalizedCityName
  );

  return matchedAlias?.[1] || "";
};

const regionOptions = Object.keys(regionCities).map((regionName) => ({
  label: getRegionDisplayName(regionName),
  value: getRegionDisplayName(regionName),
}));

const cityToSuggestionRegion = new Map(
  Object.entries(regionCities).flatMap(([region, cities]) =>
    cities.map((cityName) => [cityName, region])
  )
);

const resolveSuggestionRegion = (cityName) => {
  if (!cityName) return "";
  const regionName = getCanonicalRegionName(cityName);
  if (regionName) return regionName;
  return cityToSuggestionRegion.get(cityName) || "";
};

const getSelectedCityScope = (cityName) => {
  if (!cityName) return [];
  const regionName = getCanonicalRegionName(cityName);
  if (regionName) {
    return [
      regionName,
      getRegionDisplayName(regionName),
      ...regionCities[regionName],
    ];
  }

  const containingRegion = cityToSuggestionRegion.get(cityName);
  if (!containingRegion) return [cityName];

  return [
    cityName,
    containingRegion,
    getRegionDisplayName(containingRegion),
    ...(regionCities[containingRegion] || []),
  ];
};

const isNationalGuideOrganization = (organization = {}) =>
  [organization.region, organization.city, ...(organization.regions || [])].some(
    (value) => normalizeName(value) === normalizeName("كل المناطق")
  );

const guideOrganizationMatchesLocation = (
  organization = {},
  selectedCityScope = [],
  suggestionRegion = "",
  cityName = ""
) => {
  if (!cityName) return true;
  if (isNationalGuideOrganization(organization)) return true;

  const allowedLocations = new Set(
    [
      cityName,
      suggestionRegion,
      getRegionDisplayName(suggestionRegion),
      ...selectedCityScope,
    ]
      .filter(Boolean)
      .map(normalizeName)
  );
  const organizationLocations = [
    organization.city,
    organization.region,
    ...(organization.cities || []),
    ...(organization.regions || []),
  ]
    .filter(Boolean)
    .map(normalizeName);

  return organizationLocations.some((locationName) =>
    allowedLocations.has(locationName)
  );
};

const getGuideOrganizationLocationText = (organization = {}) => {
  const cities = (organization.cities || []).filter(
    (cityName) => normalizeName(cityName) !== normalizeName("كل المناطق")
  );
  if (cities.length > 0) return cities.slice(0, 3).join("، ");

  const regions = (organization.regions || [])
    .filter((regionName) => normalizeName(regionName) !== normalizeName("كل المناطق"))
    .map(getRegionDisplayName);
  if (regions.length > 0) return regions.slice(0, 3).join("، ");

  return "كل المناطق";
};

const getGuideSpecialtyPreview = (organization = {}, fallback = "") => {
  const specialties = organization.specialties || [];
  if (specialties.length === 0) return fallback || "تخصصات متعددة";
  const preview = specialties.slice(0, 3).join("، ");
  return specialties.length > 3 ? `${preview} +${specialties.length - 3}` : preview;
};

const entityIncludesAny = (entity = {}, keywords = []) => {
  const text = [
    entity.name,
    entity.organizationName,
    entity.title,
    entity.sector,
    entity.note,
    entity.contactType,
    entity.applicationMethod,
    entity.applicationWindow,
    entity.usage,
    ...(entity.specialties || []),
    ...(entity.majorCategories || []),
    ...(entity.majors || []),
    ...(entity.methods || []),
  ]
    .filter(Boolean)
    .join(" ");
  const normalizedText = normalizeName(text);

  return keywords.some((keyword) =>
    normalizedText.includes(normalizeName(keyword))
  );
};

const isGovernmentEntity = (entity) =>
  entityIncludesAny(entity, [
    "حكومي",
    "وزارة",
    "هيئة",
    "امانة",
    "أمانة",
    "جامعة",
    "ديوان",
    "صندوق",
    "مركز وطني",
    "المركز الوطني",
    "بلدية",
    "الهيئة الملكية",
  ]);

const isTechEntity = (entity) =>
  !isGovernmentEntity(entity) &&
  entityIncludesAny(entity, [
    "تقنية",
    "تقني",
    "حلول رقمية",
    "برمجيات",
    "بيانات",
    "ذكاء اصطناعي",
    "امن سيبراني",
    "أمن سيبراني",
    "اتصالات",
    "نظم معلومات",
    "حاسب",
    "it",
    "software",
    "digital",
  ]);

const isConsultingEntity = (entity) =>
  entityIncludesAny(entity, [
    "استشارات",
    "استشارية",
    "مراجعة",
    "محاسبة ومراجعة",
    "ey",
    "ernst",
    "kpmg",
    "pwc",
    "deloitte",
    "accenture",
    "bcg",
    "mckinsey",
    "bain",
  ]);

const acceptsWithoutAnnouncement = (entity) =>
  entityIncludesAny(entity, [
    "ايميل",
    "إيميل",
    "بريد",
    "ارسال",
    "إرسال",
    "تواصل مباشر",
    "تدريب مباشر",
    "يدوي",
    "manual",
    "email",
  ]);

const formatInteractionCount = (count = 0) => {
  const numericCount = Number(count) || 0;
  if (numericCount >= 1000) return `${(numericCount / 1000).toFixed(1)}k`;
  return numericCount.toString();
};

const getInteractionStat = (item = {}, key) =>
  Number(item.interactionStats?.[key]) || 0;

const getOpportunityCardStats = (opportunity = {}) => {
  const engagement =
    getInteractionStat(opportunity, "engagement") ||
    Number(opportunity.interactionCount) ||
    0;
  const applies = getInteractionStat(opportunity, "applies");
  const saves = getInteractionStat(opportunity, "saves");

  return [
    { key: "engagement", icon: "👁", label: "تفاعل", value: engagement },
    ...(applies > 0
      ? [{ key: "applies", icon: "↗", label: "تقديم", value: applies }]
      : []),
    ...(saves > 0
      ? [{ key: "saves", icon: "♥", label: "حفظ", value: saves }]
      : []),
  ].filter((stat) => Number(stat.value) > 0);
};

const dedupeOrganizations = (organizations = []) =>
  Array.from(
    new Map(
      organizations.map((organization) => [
        `${normalizeName(organization.name)}-${organization.url}`,
        organization,
      ])
    ).values()
  );

const getOrganizationInitial = (name = "") => {
  const firstLetter = name.trim().replace(/[^\u0600-\u06FFA-Za-z0-9]/g, "")[0];
  return firstLetter || "د";
};

const getDirectLogoCandidateUrl = (value = "") => {
  const url = String(value || "").trim();
  if (!url) return "";
  if (url.startsWith("data:image/")) return url;
  if (url.startsWith("//")) return `https:${url}`;
  if (/^https?:\/\//i.test(url)) return url;
  return "";
};

const getDirectLogoCandidates = (values = []) =>
  Array.from(new Set(values.map(getDirectLogoCandidateUrl).filter(Boolean)));

const OrganizationLogo = ({
  name,
  url,
  imageUrl,
  imageUrls = [],
  entity = {},
  allowGeneratedLogo = true,
}) => {
  const directLogoCandidates = getDirectLogoCandidates([
    imageUrl,
    entity.logoUrl,
    entity.logoURL,
    entity.imageUrl,
    entity.logo,
    entity.companyLogo,
    entity.companyLogoUrl,
    entity.organizationLogo,
    entity.organizationLogoUrl,
    ...(Array.isArray(entity.logoCandidates) ? entity.logoCandidates : []),
    ...imageUrls,
  ]);
  const logoCandidates = allowGeneratedLogo
    ? getOrganizationLogoCandidates(
        {
          name,
          url,
          logoUrl: imageUrl,
          logoCandidates: imageUrls,
          ...entity,
        },
        imageUrls
      )
    : directLogoCandidates;
  const [failedLogoUrls, setFailedLogoUrls] = useState(() => new Set());
  const logoKey = logoCandidates.join("|");
  const logoUrl = logoCandidates.find((candidate) => !failedLogoUrls.has(candidate));
  const initial = getOrganizationInitial(name);

  useEffect(() => {
    setFailedLogoUrls(new Set());
  }, [logoKey]);

  return (
    <span
      className="suggested-organization-logo"
      aria-hidden="true"
    >
      {logoUrl ? (
        <span className="organization-logo-image-frame">
          <img
            src={logoUrl}
            alt=""
            width="28"
            height="28"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() =>
              setFailedLogoUrls((current) => {
                const next = new Set(current);
                next.add(logoUrl);
                return next;
              })
            }
          />
        </span>
      ) : (
        <span className="organization-logo-initial">{initial}</span>
      )}
    </span>
  );
};

const opportunityLabels = {
  targetAudience: {
    all: "للجميع",
    women: "للبنات",
    men: "للرجال",
    "": "غير محدد",
  },
  trainingEnvironment: {
    mixed: "مختلطة",
    women: "نساء",
    men: "رجال",
    "": "غير محدد",
  },
  trainingMode: {
    onsite: "حضوري",
    remote: "عن بعد",
    hybrid: "مختلط",
    "": "غير محدد",
  },
  hasReward: {
    yes: "مكافأة",
    no: "بدون مكافأة",
    "": "غير محدد",
  },
  applicationMethod: {
    website: "موقع",
    email: "إيميل",
    linkedin: "لينكدإن",
    manual: "يدوي",
    other: "أخرى",
    "": "غير محدد",
  },
};

const getOpportunityLabel = (field, value) =>
  opportunityLabels[field]?.[value || ""] || "غير محدد";

const hiddenOpportunityLabels = new Set([
  "",
  "غير محدد",
  "غير واضح",
  "غير مذكور",
  "not specified",
  "unknown",
]);

const getOpportunityDisplayLabel = (field, value) => {
  const label = getOpportunityLabel(field, value);
  return hiddenOpportunityLabels.has(String(label).trim().toLowerCase())
    ? ""
    : label;
};

const getOpportunityAudienceBadge = (opportunity = {}) => {
  if (opportunity.targetAudience === "women") {
    return { label: "للبنات", tone: "women" };
  }

  if (opportunity.targetAudience === "men") {
    return { label: "للرجال", tone: "men" };
  }

  return null;
};

// A title that only says "coop" tells the student nothing; show the Arabic term instead.
const getOpportunityCardTitle = (title = "") => {
  const text = String(title || "").trim();
  return !text || /^co[\s-]?op(?:\s+(?:training|program|programme))?$/i.test(text) ? "تدريب تعاوني" : text;
};

const formatOpportunityDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("ar-SA", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const getOpportunityUpdateTimestamp = (opportunity = {}) =>
  opportunity.updatedAt || opportunity.createdAt;

const getOpportunityFreshnessLabel = (opportunity = {}) => {
  if (hasMeaningfulUpdate(opportunity.createdAt, opportunity.updatedAt)) {
    const relativeUpdate = formatRelativeArabicTime(opportunity.updatedAt);
    return relativeUpdate ? `تم التحديث ${relativeUpdate}` : "";
  }

  const relativeCreate = formatRelativeArabicTime(opportunity.createdAt);
  return relativeCreate ? `أضيفت ${relativeCreate}` : "";
};

const getOpportunityApplicationState = (deadline, status = "") => {
  if (status === "expired") return { label: "مغلق", tone: "closed" };
  if (!deadline) return { label: "مفتوح", tone: "open" };

  const deadlineDate = new Date(deadline);
  if (Number.isNaN(deadlineDate.getTime())) {
    return { label: "مفتوح", tone: "open" };
  }

  deadlineDate.setHours(23, 59, 59, 999);
  return deadlineDate < new Date()
    ? { label: "مغلق", tone: "closed" }
    : { label: "مفتوح", tone: "open" };
};

const getOpportunityCreatedAtTimestamp = (opportunity = {}) => {
  const date = new Date(opportunity.createdAt || opportunity.updatedAt || "");
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
};

const isOpportunityRecentlyAdded = (opportunity = {}, days = 14) => {
  const createdAt = getOpportunityCreatedAtTimestamp(opportunity);
  if (!createdAt) return false;

  return Date.now() - createdAt <= days * 24 * 60 * 60 * 1000;
};

const opportunityQuickFilters = [
  { key: "reward", value: "yes", label: "بمكافأة" },
  { key: "freshness", value: "recent", label: "فرص جديدة" },
  { key: "mode", value: "onsite", label: "حضوري" },
  { key: "status", value: "open", label: "مفتوح" },
  { key: "status", value: "closed", label: "مغلق" },
];

const getOpportunityCities = (opportunity = {}) => {
  const cities = Array.isArray(opportunity.cities)
    ? opportunity.cities.filter(Boolean)
    : [];

  return cities.length > 0 ? cities : opportunity.city ? [opportunity.city] : [];
};

const getOpportunityCityText = (opportunity = {}) => {
  const cities = getOpportunityCities(opportunity);
  if (cities.length === 0) return "";
  if (cities.length <= 2) return cities.join("، ");
  return `${cities.slice(0, 2).join("، ")} +${cities.length - 2}`;
};

const entityMatchesOrganizationQuery = (entity = {}, normalizedQueries = "") => {
  const queryTerms = Array.isArray(normalizedQueries)
    ? normalizedQueries.filter(Boolean)
    : [normalizedQueries].filter(Boolean);
  if (queryTerms.length === 0) return true;

  const organizationName = entity.organizationName || entity.name || "";
  const searchableText = normalizeName(
    [
      organizationName,
      entity.title,
      entity.sector,
      entity.note,
      entity.usage,
      entity.guideSummary,
      entity.sourceLabel,
      ...(entity.specialties || []),
      ...(entity.majorCategories || []),
      ...(entity.majors || []),
    ]
      .filter(Boolean)
      .join(" ")
  );
  const normalizedOrganizationName = normalizeName(organizationName);

  return queryTerms.some(
    (normalizedQuery) =>
      searchableText.includes(normalizedQuery) ||
      (normalizedOrganizationName &&
        (normalizedOrganizationName.includes(normalizedQuery) ||
          normalizedQuery.includes(normalizedOrganizationName)))
  );
};

const findSpecializationOptionByInput = (value = "") => {
  const normalizedValue = normalizeName(value);
  if (!normalizedValue) return null;
  const looseValue = normalizedValue.replace(/\bال/g, "");

  return (
    specializationOptions.find(
      (option) => normalizeName(option.value) === normalizedValue
    ) ||
    specializationOptions.find((option) => {
      const normalizedOption = normalizeName(option.value);
      const looseOption = normalizedOption.replace(/\bال/g, "");
      return (
        normalizedOption.includes(normalizedValue) ||
        normalizedValue.includes(normalizedOption) ||
        looseOption.includes(looseValue) ||
        looseValue.includes(looseOption)
      );
    }) ||
    null
  );
};

const getSpecialtiesForCategories = (categoryNames = []) => {
  const normalizedCategories = new Set(categoryNames.map(normalizeName));

  return uniqueValues(
    majors
      .filter((majorGroup) => normalizedCategories.has(normalizeName(majorGroup.name)))
      .flatMap((majorGroup) => [majorGroup.name, ...(majorGroup.subMajors || [])])
  );
};

const getGuideOrganizationSpecialtyScore = (
  organization = {},
  selectedSpecialtyLabel = "",
  selectedCategoryNames = []
) => {
  const normalizedSelectedSpecialty = normalizeName(selectedSpecialtyLabel);
  const normalizedSelectedCategories = selectedCategoryNames.map(normalizeName);

  if (!normalizedSelectedSpecialty && normalizedSelectedCategories.length === 0) {
    return 1;
  }

  const organizationSpecialties = uniqueValues([
    ...(organization.specialties || []),
    ...(organization.majorCategories || []),
  ]);
  const normalizedOrganizationSpecialties = organizationSpecialties.map(normalizeName);
  const organizationText = normalizeName(
    [
      organization.name,
      organization.sector,
      organization.note,
      organization.usage,
      organization.guideSummary,
      ...organizationSpecialties,
    ]
      .filter(Boolean)
      .join(" ")
  );

  const hasDirectSpecialtyMatch =
    normalizedSelectedSpecialty &&
    (organizationText.includes(normalizedSelectedSpecialty) ||
      normalizedOrganizationSpecialties.some(
        (specialtyName) =>
          specialtyName === normalizedSelectedSpecialty ||
          specialtyName.includes(normalizedSelectedSpecialty) ||
          normalizedSelectedSpecialty.includes(specialtyName)
      ));

  if (hasDirectSpecialtyMatch) return 4;

  const hasCategoryMatch =
    normalizedSelectedCategories.length > 0 &&
    normalizedSelectedCategories.some(
      (categoryName) =>
        organizationText.includes(categoryName) ||
        normalizedOrganizationSpecialties.includes(categoryName)
    );

  if (hasCategoryMatch) return 3;

  const relatedSpecialties = getSpecialtiesForCategories(selectedCategoryNames).map(
    normalizeName
  );
  const hasRelatedSpecialtyMatch =
    relatedSpecialties.length > 0 &&
    normalizedOrganizationSpecialties.some((specialtyName) =>
      relatedSpecialties.some(
        (relatedSpecialty) =>
          specialtyName === relatedSpecialty ||
          specialtyName.includes(relatedSpecialty) ||
          relatedSpecialty.includes(specialtyName)
      )
    );

  return hasRelatedSpecialtyMatch ? 2 : 0;
};

const getGuideOrganizationLocationScore = (
  organization = {},
  selectedCityScope = [],
  suggestionRegion = "",
  cityName = ""
) => {
  if (!cityName) return 1;
  if (isNationalGuideOrganization(organization)) return 1;

  const normalizedCity = normalizeName(cityName);
  const normalizedRegionNames = [suggestionRegion, getRegionDisplayName(suggestionRegion)]
    .filter(Boolean)
    .map(normalizeName);
  const normalizedCityScope = selectedCityScope.map(normalizeName);
  const organizationLocations = [
    organization.city,
    organization.region,
    ...(organization.cities || []),
    ...(organization.regions || []),
  ]
    .filter(Boolean)
    .map(normalizeName);

  if (organizationLocations.includes(normalizedCity)) return 4;
  if (
    normalizedRegionNames.some((regionName) =>
      organizationLocations.includes(regionName)
    )
  ) {
    return 3;
  }
  if (
    normalizedCityScope.some((scopeName) => organizationLocations.includes(scopeName))
  ) {
    return 2;
  }

  return 0;
};

export const suggestedOrganizationsByRegion = {
  "منطقة الرياض": [
    { name: "stc", url: "https://www.stc.com.sa/", note: "اتصالات وتقنية" },
    { name: "شركة علم", url: "https://www.elm.sa/", note: "حلول رقمية" },
    { name: "سدايا", url: "https://sdaia.gov.sa/", note: "بيانات وذكاء اصطناعي" },
    { name: "منشآت", url: "https://www.monshaat.gov.sa/", note: "ريادة وأعمال" },
    { name: "القدية", url: "https://www.qiddiya.com/", note: "ترفيه ومشاريع كبرى" },
  ],
  "منطقة مكة المكرمة": [
    { name: "الخطوط السعودية", url: "https://www.saudia.com/", note: "طيران وتشغيل" },
    { name: "بوبا العربية", url: "https://www.bupa.com.sa/", note: "تأمين وصحة" },
    { name: "مجموعة صافولا", url: "https://www.savola.com/", note: "أعمال وسلاسل إمداد" },
    { name: "جامعة الملك عبدالعزيز", url: "https://www.kau.edu.sa/", note: "تعليم وإدارة" },
    { name: "كدانة", url: "https://kidana.com.sa/", note: "تطوير المشاعر" },
    { name: "جامعة أم القرى", url: "https://uqu.edu.sa/", note: "تعليم وبحث" },
  ],
  "منطقة المدينة المنورة": [
    { name: "هيئة تطوير منطقة المدينة المنورة", url: "https://mda.gov.sa/", note: "تطوير حضري" },
    { name: "رؤى المدينة", url: "https://www.ruaalmadinah.com/", note: "تطوير وضيافة" },
    { name: "جامعة طيبة", url: "https://www.taibahu.edu.sa/", note: "تعليم وبحث" },
    { name: "الهيئة الملكية لمحافظة العلا", url: "https://www.rcu.gov.sa/", note: "ثقافة وسياحة" },
    { name: "الهيئة الملكية للجبيل وينبع", url: "https://www.rcjy.gov.sa/", note: "صناعة وإدارة مدن" },
  ],
  "المنطقة الشرقية": [
    { name: "أرامكو", url: "https://www.aramco.com/", note: "طاقة وهندسة" },
    { name: "سابك", url: "https://www.sabic.com/", note: "صناعة وكيمياء" },
    { name: "معادن", url: "https://www.maaden.com.sa/", note: "تعدين وصناعة" },
    { name: "الهيئة الملكية للجبيل وينبع", url: "https://www.rcjy.gov.sa/", note: "صناعة وإدارة مدن" },
    { name: "جامعة الملك فهد للبترول والمعادن", url: "https://www.kfupm.edu.sa/", note: "تعليم وتقنية" },
  ],
  "منطقة القصيم": [
    { name: "جامعة القصيم", url: "https://www.qu.edu.sa/", note: "تعليم وبحث" },
    { name: "غرفة القصيم", url: "https://www.qcc.org.sa/", note: "أعمال وتدريب" },
    { name: "المراعي", url: "https://www.almarai.com/", note: "أغذية وتشغيل" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "زراعة وبيئة" },
    { name: "صندوق التنمية الزراعية", url: "https://www.adf.gov.sa/", note: "تمويل وزراعة" },
  ],
  "منطقة عسير": [
    { name: "هيئة تطوير عسير", url: "https://www.asda.gov.sa/", note: "تطوير وسياحة" },
    { name: "جامعة الملك خالد", url: "https://www.kku.edu.sa/", note: "تعليم وبحث" },
    { name: "أمانة منطقة عسير", url: "https://www.ars.gov.sa/", note: "خدمات بلدية" },
    { name: "وزارة السياحة", url: "https://mt.gov.sa/", note: "سياحة وضيافة" },
    { name: "السودة للتطوير", url: "https://www.soudah.sa/", note: "سياحة ومشاريع كبرى" },
  ],
  "منطقة تبوك": [
    { name: "نيوم", url: "https://www.neom.com/", note: "مشاريع كبرى وتقنية" },
    { name: "البحر الأحمر الدولية", url: "https://www.redseaglobal.com/", note: "سياحة واستدامة" },
    { name: "أمالا", url: "https://www.amaala.com/", note: "سياحة وضيافة" },
    { name: "جامعة تبوك", url: "https://www.ut.edu.sa/", note: "تعليم وبحث" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
  ],
  "منطقة حائل": [
    { name: "جامعة حائل", url: "https://www.uoh.edu.sa/", note: "تعليم وبحث" },
    { name: "المراعي", url: "https://www.almarai.com/", note: "أغذية وتشغيل" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "زراعة وبيئة" },
    { name: "صندوق التنمية الزراعية", url: "https://www.adf.gov.sa/", note: "تمويل وزراعة" },
  ],
  "منطقة الحدود الشمالية": [
    { name: "جامعة الحدود الشمالية", url: "https://www.nbu.edu.sa/", note: "تعليم وبحث" },
    { name: "أمانة منطقة الحدود الشمالية", url: "https://arar-mu.momah.gov.sa/", note: "خدمات بلدية" },
    { name: "معادن", url: "https://www.maaden.com.sa/", note: "تعدين وصناعة" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
  ],
  "منطقة جازان": [
    { name: "جامعة جازان", url: "https://www.jazanu.edu.sa/", note: "تعليم وبحث" },
    { name: "غرفة جازان", url: "https://www.jazancci.org.sa/", note: "أعمال وتدريب" },
    { name: "أمانة منطقة جازان", url: "https://www.jazan.sa/", note: "خدمات بلدية" },
    { name: "أرامكو", url: "https://www.aramco.com/", note: "طاقة وتشغيل" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
  ],
  "منطقة نجران": [
    { name: "جامعة نجران", url: "https://www.nu.edu.sa/", note: "تعليم وبحث" },
    { name: "أمانة منطقة نجران", url: "https://www.najran.gov.sa/", note: "خدمات بلدية" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
    { name: "صندوق التنمية الزراعية", url: "https://www.adf.gov.sa/", note: "تمويل وزراعة" },
  ],
  "منطقة الباحة": [
    { name: "جامعة الباحة", url: "https://bu.edu.sa/", note: "تعليم وبحث" },
    { name: "أمانة منطقة الباحة", url: "https://baha.gov.sa/", note: "خدمات بلدية" },
    { name: "وزارة السياحة", url: "https://mt.gov.sa/", note: "سياحة وضيافة" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
  ],
  "منطقة الجوف": [
    { name: "جامعة الجوف", url: "https://www.ju.edu.sa/", note: "تعليم وبحث" },
    { name: "نادك", url: "https://nadec.com/", note: "زراعة وأغذية" },
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "بيئة وزراعة" },
    { name: "صندوق التنمية الزراعية", url: "https://www.adf.gov.sa/", note: "تمويل وزراعة" },
  ],
};

export const suggestedOrganizationsByMajorCategory = {
  "الطب والعلوم الصحية": [
    { name: "وزارة الصحة", url: "https://www.moh.gov.sa/", note: "صحة عامة وإدارة صحية" },
    { name: "الهيئة العامة للغذاء والدواء", url: "https://www.sfda.gov.sa/", note: "رقابة ومختبرات وصحة" },
    { name: "مستشفى الملك فيصل التخصصي", url: "https://www.kfshrc.edu.sa/", note: "رعاية صحية وبحث" },
    { name: "مجلس الضمان الصحي", url: "https://chi.gov.sa/", note: "تأمين صحي وتنظيم" },
    { name: "بوبا العربية", url: "https://www.bupa.com.sa/", note: "تأمين وخدمات صحية" },
    { name: "مجموعة الدكتور سليمان الحبيب", url: "https://hmg.com/", note: "تشغيل صحي ومستشفيات" },
    { name: "دله الصحية", url: "https://www.dallah-health.com/", note: "رعاية صحية وتشغيل" },
  ],
  "الهندسة والطاقة": [
    { name: "أرامكو", url: "https://www.aramco.com/", note: "طاقة وهندسة وتشغيل" },
    { name: "سابك", url: "https://www.sabic.com/", note: "صناعة وكيمياء وهندسة" },
    { name: "معادن", url: "https://www.maaden.com.sa/", note: "تعدين وصناعة" },
    { name: "الشركة السعودية للكهرباء", url: "https://www.se.com.sa/", note: "طاقة كهربائية وتشغيل" },
    { name: "أكوا باور", url: "https://www.acwapower.com/", note: "طاقة ومياه واستدامة" },
    { name: "الهيئة الملكية للجبيل وينبع", url: "https://www.rcjy.gov.sa/", note: "مدن صناعية وهندسة" },
    { name: "نيوم", url: "https://www.neom.com/", note: "مشاريع كبرى وتقنية" },
    { name: "البحر الأحمر الدولية", url: "https://www.redseaglobal.com/", note: "استدامة ومشاريع" },
  ],
  "الحاسب والتقنية": [
    { name: "سدايا", url: "https://sdaia.gov.sa/", note: "بيانات وذكاء اصطناعي" },
    { name: "هيئة الحكومة الرقمية", url: "https://dga.gov.sa/", note: "تحول رقمي وحوكمة" },
    { name: "هيئة الاتصالات والفضاء والتقنية", url: "https://www.cst.gov.sa/", note: "تقنية واتصالات وتنظيم" },
    { name: "stc", url: "https://www.stc.com.sa/", note: "اتصالات وتقنية" },
    { name: "شركة علم", url: "https://www.elm.sa/", note: "حلول رقمية ومنتجات" },
    { name: "زين السعودية", url: "https://sa.zain.com/", note: "اتصالات وتقنية" },
    { name: "موبايلي", url: "https://www.mobily.com.sa/", note: "اتصالات وتقنية" },
    { name: "SITE", url: "https://site.sa/", note: "أمن سيبراني وتقنية" },
  ],
  "القانون والسياسة": [
    { name: "وزارة العدل", url: "https://www.moj.gov.sa/", note: "قانون وخدمات عدلية" },
    { name: "ديوان المظالم", url: "https://www.bog.gov.sa/", note: "قضاء إداري وأنظمة" },
    { name: "النيابة العامة", url: "https://pp.gov.sa/", note: "أنظمة وعدالة جنائية" },
    { name: "هيئة حقوق الإنسان", url: "https://www.hrc.gov.sa/", note: "حقوق وأنظمة" },
    { name: "هيئة الخبراء بمجلس الوزراء", url: "https://www.boe.gov.sa/", note: "تشريعات وسياسات" },
    { name: "وزارة الخارجية", url: "https://www.mofa.gov.sa/", note: "سياسة وعلاقات دولية" },
    { name: "هيئة السوق المالية", url: "https://cma.org.sa/", note: "أنظمة مالية وتنظيم" },
  ],
  "المالية والإدارية": [
    { name: "البنك المركزي السعودي", url: "https://www.sama.gov.sa/", note: "مالية وبنوك وتنظيم" },
    { name: "هيئة السوق المالية", url: "https://cma.org.sa/", note: "أسواق مالية وحوكمة" },
    { name: "تداول السعودية", url: "https://www.saudiexchange.sa/", note: "أسواق مالية وعمليات" },
    { name: "صندوق الاستثمارات العامة", url: "https://www.pif.gov.sa/", note: "استثمار وإدارة" },
    { name: "وزارة المالية", url: "https://www.mof.gov.sa/", note: "مالية عامة وإدارة" },
    { name: "هيئة الزكاة والضريبة والجمارك", url: "https://zatca.gov.sa/", note: "ضريبة وجمارك وامتثال" },
    { name: "EY", url: "https://www.ey.com/ar_sa", note: "استشارات ومراجعة" },
    { name: "PwC الشرق الأوسط", url: "https://www.pwc.com/m1/en/countries/saudi-arabia.html", note: "استشارات ومراجعة" },
    { name: "Deloitte الشرق الأوسط", url: "https://www.deloitte.com/middle-east/en/about/locations/saudi-arabia.html", note: "استشارات ومراجعة" },
    { name: "KPMG السعودية", url: "https://kpmg.com/sa/", note: "استشارات ومراجعة" },
  ],
  "السياحة والضيافة": [
    { name: "وزارة السياحة", url: "https://mt.gov.sa/", note: "سياحة وتنظيم" },
    { name: "الهيئة السعودية للسياحة", url: "https://www.sta.gov.sa/", note: "تسويق وتجارب سياحية" },
    { name: "البحر الأحمر الدولية", url: "https://www.redseaglobal.com/", note: "سياحة وضيافة واستدامة" },
    { name: "أمالا", url: "https://www.amaala.com/", note: "وجهات سياحية فاخرة" },
    { name: "رؤى المدينة", url: "https://www.ruaalmadinah.com/", note: "ضيافة وتطوير وجهات" },
    { name: "كدانة", url: "https://kidana.com.sa/", note: "تطوير المشاعر وخدمات" },
    { name: "الهيئة الملكية لمحافظة العلا", url: "https://www.rcu.gov.sa/", note: "ثقافة وسياحة" },
    { name: "السودة للتطوير", url: "https://www.soudah.sa/", note: "سياحة ومشاريع كبرى" },
  ],
  "الإعلام والإتصال": [
    { name: "وزارة الإعلام", url: "https://media.gov.sa/", note: "إعلام واتصال حكومي" },
    { name: "هيئة الإذاعة والتلفزيون", url: "https://www.sba.sa/", note: "إنتاج وبث إعلامي" },
    { name: "وكالة الأنباء السعودية", url: "https://www.spa.gov.sa/", note: "صحافة وأخبار" },
    { name: "الهيئة العامة لتنظيم الإعلام", url: "https://gc.gov.sa/", note: "تنظيم إعلامي" },
    { name: "MBC", url: "https://www.mbc.net/", note: "إعلام وإنتاج" },
    { name: "المجموعة السعودية للأبحاث والإعلام", url: "https://www.srmg.com/", note: "إعلام ونشر" },
    { name: "هيئة الاتصالات والفضاء والتقنية", url: "https://www.cst.gov.sa/", note: "اتصال وتقنية وتنظيم" },
  ],
  "اللغات والآداب": [
    { name: "وزارة الثقافة", url: "https://www.moc.gov.sa/", note: "ثقافة ومبادرات" },
    { name: "هيئة الأدب والنشر والترجمة", url: "https://lpt.moc.gov.sa/", note: "أدب ونشر وترجمة" },
    { name: "مجمع الملك سلمان العالمي للغة العربية", url: "https://ksaa.gov.sa/", note: "لغة عربية ومحتوى" },
    { name: "مكتبة الملك فهد الوطنية", url: "https://www.kfnl.gov.sa/", note: "مكتبات ومعلومات" },
    { name: "دارة الملك عبدالعزيز", url: "https://www.darah.org.sa/", note: "توثيق وتاريخ" },
    { name: "هيئة التراث", url: "https://heritage.moc.gov.sa/", note: "تراث ومحتوى ثقافي" },
  ],
  "التصميم والفنون": [
    { name: "وزارة الثقافة", url: "https://www.moc.gov.sa/", note: "ثقافة وفنون" },
    { name: "هيئة فنون العمارة والتصميم", url: "https://archdesign.moc.gov.sa/", note: "تصميم وعمارة" },
    { name: "هيئة الفنون البصرية", url: "https://visualarts.moc.gov.sa/", note: "فنون بصرية" },
    { name: "هيئة الأفلام", url: "https://film.moc.gov.sa/", note: "إنتاج وصناعة أفلام" },
    { name: "معهد مسك للفنون", url: "https://miskartinstitute.org/", note: "فنون وتطوير إبداعي" },
    { name: "إثراء", url: "https://www.ithra.com/", note: "ثقافة وإبداع" },
    { name: "بوابة الدرعية", url: "https://www.diriyah.sa/", note: "تصميم وتجارب ثقافية" },
  ],
  "العلوم الأساسية": [
    { name: "كاوست", url: "https://www.kaust.edu.sa/", note: "بحث وعلوم متقدمة" },
    { name: "مدينة الملك عبدالعزيز للعلوم والتقنية", url: "https://www.kacst.gov.sa/", note: "بحث وابتكار" },
    { name: "هيئة المساحة الجيولوجية السعودية", url: "https://sgs.gov.sa/", note: "جيولوجيا وعلوم أرض" },
    { name: "المركز الوطني للأرصاد", url: "https://ncm.gov.sa/", note: "أرصاد وبيانات" },
    { name: "الهيئة العامة للغذاء والدواء", url: "https://www.sfda.gov.sa/", note: "مختبرات ورقابة" },
    { name: "المركز الوطني للرقابة على الالتزام البيئي", url: "https://ncec.gov.sa/", note: "بيئة واستدامة" },
  ],
  "العلوم الإنسانية": [
    { name: "دارة الملك عبدالعزيز", url: "https://www.darah.org.sa/", note: "تاريخ وتوثيق" },
    { name: "هيئة التراث", url: "https://heritage.moc.gov.sa/", note: "تراث وأبحاث" },
    { name: "وزارة الثقافة", url: "https://www.moc.gov.sa/", note: "ثقافة ومشاريع" },
    { name: "مكتبة الملك فهد الوطنية", url: "https://www.kfnl.gov.sa/", note: "مكتبات ومعلومات" },
    { name: "الهيئة الملكية لمحافظة العلا", url: "https://www.rcu.gov.sa/", note: "تراث وسياحة" },
    { name: "مجمع الملك سلمان العالمي للغة العربية", url: "https://ksaa.gov.sa/", note: "لغة ومحتوى" },
  ],
  "العلوم الإجتماعية": [
    { name: "وزارة الموارد البشرية والتنمية الاجتماعية", url: "https://www.hrsd.gov.sa/", note: "تنمية اجتماعية وعمل" },
    { name: "هيئة حقوق الإنسان", url: "https://www.hrc.gov.sa/", note: "حقوق ومجتمع" },
    { name: "مركز الملك سلمان للإغاثة", url: "https://www.ksrelief.org/", note: "عمل إنساني وتنمية" },
    { name: "جمعية إنسان", url: "https://ensanonline.com/", note: "خدمة اجتماعية" },
    { name: "مؤسسة مسك", url: "https://misk.org.sa/", note: "تمكين شباب ومبادرات" },
    { name: "جمعية الأطفال ذوي الإعاقة", url: "https://dca.org.sa/", note: "خدمة اجتماعية ورعاية" },
  ],
  "العلوم التربوية": [
    { name: "وزارة التعليم", url: "https://www.moe.gov.sa/", note: "تعليم وسياسات" },
    { name: "هيئة تقويم التعليم والتدريب", url: "https://etec.gov.sa/", note: "تقويم وتعليم" },
    { name: "المركز الوطني للتعليم الإلكتروني", url: "https://nelc.gov.sa/", note: "تعليم رقمي" },
    { name: "موهبة", url: "https://www.mawhiba.org/", note: "تعليم وموهوبون" },
    { name: "مؤسسة مسك", url: "https://misk.org.sa/", note: "تعليم وتمكين" },
    { name: "جامعة الملك سعود", url: "https://ksu.edu.sa/", note: "تعليم وبحث" },
  ],
  "العلوم الزراعية": [
    { name: "وزارة البيئة والمياه والزراعة", url: "https://www.mewa.gov.sa/", note: "زراعة وبيئة ومياه" },
    { name: "صندوق التنمية الزراعية", url: "https://www.adf.gov.sa/", note: "تمويل زراعي" },
    { name: "نادك", url: "https://nadec.com/", note: "زراعة وأغذية" },
    { name: "المراعي", url: "https://www.almarai.com/", note: "أغذية وتشغيل" },
    { name: "المركز الوطني لتنمية الغطاء النباتي", url: "https://www.ncv.gov.sa/", note: "بيئة واستدامة" },
    { name: "الهيئة العامة للغذاء والدواء", url: "https://www.sfda.gov.sa/", note: "غذاء ورقابة" },
  ],
  "العلوم الرياضية": [
    { name: "وزارة الرياضة", url: "https://www.mos.gov.sa/", note: "رياضة وإدارة" },
    { name: "اللجنة الأولمبية والبارالمبية السعودية", url: "https://olympic.sa/", note: "رياضة واتحادات" },
    { name: "الاتحاد السعودي لكرة القدم", url: "https://www.saff.com.sa/", note: "إدارة رياضية" },
    { name: "الاتحاد السعودي للرياضة للجميع", url: "https://sportsforall.com.sa/", note: "برامج ومبادرات رياضية" },
    { name: "معهد إعداد القادة", url: "https://leadersinstitute.sa/", note: "تدريب وقيادة رياضية" },
    { name: "نادي الهلال", url: "https://alhilal.com/", note: "إدارة رياضية وتسويق" },
  ],
};

const organizationHomepageEntries = [
  ...guideDirectoryOrganizations
    .filter((organization) => organization.url || organization.sourceUrl)
    .map((organization) => [
      organization.name,
      organization.url || organization.sourceUrl,
    ]),
  ...Object.values(suggestedOrganizationsByRegion)
    .flat()
    .map((organization) => [organization.name, organization.url]),
  ...Object.values(suggestedOrganizationsByMajorCategory)
    .flat()
    .map((organization) => [organization.name, organization.url]),
  ["علم", "https://www.elm.sa/"],
  ["elm", "https://www.elm.sa/"],
  ["اس تي سي", "https://www.stc.com.sa/"],
  ["الاتصالات السعودية", "https://www.stc.com.sa/"],
  ["أرامكو", "https://www.aramco.com/"],
  ["ارامكو", "https://www.aramco.com/"],
  ["aramco", "https://www.aramco.com/"],
  ["سابك", "https://www.sabic.com/"],
  ["sabic", "https://www.sabic.com/"],
  ["هيئة السوق المالية", "https://cma.org.sa/"],
  ["الهيئة السوق المالية", "https://cma.org.sa/"],
  ["cma", "https://cma.org.sa/"],
  ["زين", "https://sa.zain.com/"],
  ["شركة زين", "https://sa.zain.com/"],
  ["zain", "https://sa.zain.com/"],
  ["EY", "https://www.ey.com/ar_sa"],
  ["EY (Ernst & Young)", "https://www.ey.com/ar_sa"],
  ["Ernst & Young", "https://www.ey.com/ar_sa"],
  ["ارامكو", "https://www.aramco.com/"],
  ["معادن", "https://www.maaden.com.sa/"],
  ["maaden", "https://www.maaden.com.sa/"],
  ["سدايا", "https://sdaia.gov.sa/"],
  ["sdaia", "https://sdaia.gov.sa/"],
  ["منشآت", "https://www.monshaat.gov.sa/"],
  ["منشات", "https://www.monshaat.gov.sa/"],
  ["مسك", "https://misk.org.sa/"],
  ["misk", "https://misk.org.sa/"],
];

const organizationHomepageMap = new Map(
  organizationHomepageEntries.map(([name, url]) => [normalizeName(name), url])
);

const getOrganizationLookupKeys = (value = "") => {
  const normalized = normalizeName(value);
  const withoutGenericPrefix = normalized.replace(
    /^(شركه|شركة|الهيئه|هيئه|الوزاره|وزاره|جامعه|غرفه|امانه)\s+/,
    ""
  );

  return Array.from(
    new Set([
      normalized,
      withoutGenericPrefix,
      normalized.replace(/\s+بالرياض$/, ""),
      normalized.replace(/\s+بجده$/, ""),
      normalized.replace(/\s+بمكه$/, ""),
      normalized.replace(/\s+بالمدينه$/, ""),
    ].filter(Boolean))
  );
};

const resolveOrganizationHomepageUrl = (organizationName) => {
  const lookupKeys = getOrganizationLookupKeys(organizationName);
  const directUrl = lookupKeys
    .map((key) => organizationHomepageMap.get(key))
    .find(Boolean);

  if (directUrl) return directUrl;

  const normalizedOrganization = normalizeName(organizationName);
  if (normalizedOrganization.length < 4) return "";

  return organizationHomepageEntries.find(([name]) => {
    const normalizedName = normalizeName(name);
    return (
      normalizedName.length >= 4 &&
      (normalizedOrganization.includes(normalizedName) ||
        normalizedName.includes(normalizedOrganization))
    );
  })?.[1] || "";
};

const getReadableUrlHost = (url = "") => {
  if (!url) return "";

  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  }
};

const getGuideOrganizationContactPreview = (organization = {}) => {
  const emails = getStudentContactEmails(organization);
  if (emails.length > 0) {
    return {
      label: getStudentContactLabel(organization, "email"),
      value: emails[0],
      type: "email",
      sensitive: true,
    };
  }

  const applicationUrl = getStudentContactUrl(organization);

  if (applicationUrl) {
    return {
      label: getStudentContactLabel(organization, "url"),
      value: getReadableUrlHost(applicationUrl),
      url: applicationUrl,
      type: "link",
      sensitive: true,
    };
  }

  return {
    label: "قناة التواصل",
    value: "لا توجد قناة منشورة",
    type: "method",
    sensitive: false,
  };
};

const getGuideOrganizationPublicNote = getStudentContactNote;

const getLockedContactPreviewValue = (type = "") =>
  type === "email" ? "apply@••••••.sa" : "متاح بعد دربك+";

export default function TrainingFinderPage() {
  const resumeDiscovery = useResumeDiscoveryAccess();
  const location = useLocation();
  const navigate = useNavigate();
  const routeParams = useParams();
  const [searchParams] = useSearchParams();
  const routeOpportunityId = routeParams.opportunityId || "";
  const routeSpecialty =
    getSeoSpecialtyBySlug(routeParams.majorSlug)?.label || "";
  const routeCity = getSeoCityBySlug(routeParams.citySlug)?.label || "";
  const querySpecialty = searchParams.get("major") || "";
  const queryCity = searchParams.get("city") || "";
  const queryOrganization =
    searchParams.get("organization") || searchParams.get("company") || "";
  const storedSessionFilters = getTrainingFinderSessionFilters();
  const storedJourneyPreferences = getStoredJourneyPreferences();
  const initialFinderFilters = getTrainingFinderInitialFilters({
    routeSpecialty,
    querySpecialty,
    routeCity,
    queryCity,
    sessionFilters: storedSessionFilters,
    journeyPreferences: storedJourneyPreferences,
  });
  const initialSpecialty = initialFinderFilters.specialty;
  const initialCity = initialFinderFilters.city;
  const seoPath = buildTrainingFinderSeoPath({
    city: routeCity,
    specialty: routeSpecialty,
  });
  const [selectedSpecialty, setSelectedSpecialty] = useState(() =>
    specializationOptions.some((option) => option.value === initialSpecialty)
      ? initialSpecialty
      : ""
  );
  const [specialtyInput, setSpecialtyInput] = useState(initialSpecialty);
  const [city, setCity] = useState(initialCity);
  const [showOtherCityOpportunities, setShowOtherCityOpportunities] = useState(false);
  const [organizationQuery, setOrganizationQuery] = useState(queryOrganization);
  const [showOpportunityPromo, setShowOpportunityPromo] = useState(
    () => window.sessionStorage.getItem(OPPORTUNITY_PROMO_DISMISSED_KEY) !== "1"
  );
  const [showSpecialtySuggestions, setShowSpecialtySuggestions] =
    useState(false);
  const [targets, setTargets] = useState([]);
  const [opportunities, setOpportunities] = useState([]);
  const [tierTwoDisclosure, setTierTwoDisclosure] = useState({ key: "", count: TIER_TWO_PAGE_SIZE });
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [opportunitiesLoading, setOpportunitiesLoading] = useState(false);
  const [error, setError] = useState("");
  const [opportunityRetry, setOpportunityRetry] = useState(null);
  const [faqExpanded, setFaqExpanded] = useState(false);
  const [selectedOpportunity, setSelectedOpportunity] = useState(null);
  useEffect(() => {
    trackResumeDiscovery("resume_discovery_view", {
      onceKey: "opportunity_card", source: "opportunity_card", pageContext: "where_to_train",
      userState: getResumeDiscoveryUserState({ hasAccess: resumeDiscovery.hasAccess, hasMaster: resumeDiscovery.hasMaster }),
    });
  }, [resumeDiscovery.hasAccess, resumeDiscovery.hasMaster]);
  const selectedResumeOpportunityId = selectedOpportunity?._id || selectedOpportunity?.id || "";
  useEffect(() => {
    if (!selectedResumeOpportunityId) return;
    trackResumeDiscovery("resume_discovery_view", {
      source: "opportunity_page", pageContext: "opportunity_detail", opportunityId: selectedResumeOpportunityId,
      userState: getResumeDiscoveryUserState({ hasAccess: resumeDiscovery.hasAccess, hasMaster: resumeDiscovery.hasMaster }),
    });
  }, [selectedResumeOpportunityId, resumeDiscovery.hasAccess, resumeDiscovery.hasMaster]);
  const [selectedGuideOrganization, setSelectedGuideOrganization] =
    useState(null);
  const [showSearchInsightModal, setShowSearchInsightModal] = useState(false);
  const seenSearchSummaryKeysRef = useRef(new Set());
  const [activeResultsTab, setActiveResultsTab] = useState("opportunities");
  const [opportunityFilters, setOpportunityFilters] = useState({
    status: "",
    reward: "",
    mode: "",
    freshness: "",
  });
  const [showOpportunityRequestModal, setShowOpportunityRequestModal] =
    useState(false);
  const [tailorConfirmation, setTailorConfirmation] = useState(null);
  const [opportunityRequest, setOpportunityRequest] = useState(
    emptyOpportunityRequest
  );
  const [savingOpportunityRequest, setSavingOpportunityRequest] = useState(false);
  const [opportunityRequestMessage, setOpportunityRequestMessage] = useState("");
  const [savedItemIds, setSavedItemIds] = useState(() => getSavedItemIds());
  const [appliedOpportunityIds, setAppliedOpportunityIds] = useState(new Set());
  const [savingApplicationId, setSavingApplicationId] = useState("");
  const [showApplicationTrackerIntro, setShowApplicationTrackerIntro] = useState(false);
  const [applicationTrackerAlreadyExists, setApplicationTrackerAlreadyExists] = useState(false);
  const [emailApplication, setEmailApplication] = useState(null);
  const [pendingEmailApplication, setPendingEmailApplication] = useState(() => {
    try {
      const pending = JSON.parse(window.sessionStorage.getItem(PENDING_EMAIL_APPLICATION_KEY) || "null");
      return pending?.id && Date.now() - pending.createdAt < 86400000 ? pending : null;
    } catch { return null; }
  });
  const [canViewGuideContacts, setCanViewGuideContacts] = useState(
    () => !isPremiumGateEnabled() || hasCoreAccess()
  );
  const handledRouteOpportunityIdRef = useRef("");
  const shouldHydrateAccountJourneyRef = useRef(
    !routeSpecialty &&
      !routeCity &&
      !querySpecialty &&
      !queryCity &&
      !queryOrganization &&
      !storedSessionFilters.specialty &&
      !storedSessionFilters.city
  );
  useEffect(() => {
    const updateSavedItems = () => setSavedItemIds(getSavedItemIds());
    window.addEventListener("darbak:saved-items-updated", updateSavedItems);
    return () =>
      window.removeEventListener("darbak:saved-items-updated", updateSavedItems);
  }, []);

  useEffect(() => {
    const identity = getStoredAccessIdentity();
    if (!identity.contact || !identity.accessCode) return undefined;
    let active = true;
    axios.get(`${API_BASE_URL}/api/application-tracker/me`, { headers: getAccessHeaders() })
      .then(({ data }) => {
        if (!active) return;
        setAppliedOpportunityIds(new Set((data?.data || []).map((item) => item.opportunityId).filter(Boolean)));
      })
      .catch(() => null);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const refreshGuideContactAccess = () =>
      setCanViewGuideContacts(!isPremiumGateEnabled() || hasCoreAccess());

    refreshGuideContactAccess();
    window.addEventListener(PREMIUM_STATUS_EVENT, refreshGuideContactAccess);
    return () =>
      window.removeEventListener(PREMIUM_STATUS_EVENT, refreshGuideContactAccess);
  }, []);

  useEffect(() => {
    if (routeOpportunityId) return;
    saveTrainingFinderSessionFilters({ specialty: selectedSpecialty, city });
  }, [city, routeOpportunityId, selectedSpecialty]);

  useEffect(() => {
    setShowOtherCityOpportunities(false);
  }, [city, selectedSpecialty]);

  useEffect(() => {
    if (!selectedOpportunity && !selectedGuideOrganization) return undefined;

    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "contain";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
    };
  }, [selectedOpportunity, selectedGuideOrganization]);

  const selectedSpecialtyOption = useMemo(
    () =>
      specializationOptions.find(
        (option) => option.value === selectedSpecialty
      ),
    [selectedSpecialty]
  );
  const selectedSpecialtyLabel =
    selectedSpecialtyOption?.label || selectedSpecialty;
  const normalizedOrganizationQuery = useMemo(
    () => getOrganizationSearchTerms(organizationQuery),
    [organizationQuery]
  );
  const specialtySuggestionOptions = useMemo(() => {
    const normalizedInput = normalizeName(specialtyInput);
    const options = normalizedInput
      ? specializationOptions.filter((option) =>
          normalizeName(
            [
              option.value,
              option.label,
              ...(option.categories || []),
            ]
              .filter(Boolean)
              .join(" ")
          ).includes(normalizedInput)
        )
      : specializationOptions.slice(0, 14);

    return options.slice(0, 28);
  }, [specialtyInput]);
  const selectedMajorCategories = useMemo(
    () => selectedSpecialtyOption?.categories || [],
    [selectedSpecialtyOption]
  );
  const selectedRelatedSpecialties = useMemo(
    () => getSpecialtiesForCategories(selectedMajorCategories),
    [selectedMajorCategories]
  );
  const suggestionRegion = resolveSuggestionRegion(city);
  const selectedCityScope = useMemo(() => getSelectedCityScope(city), [city]);
  const visibleTargets = useMemo(() => {
    const cityFilteredTargets =
      selectedCityScope.length === 0
        ? targets
        : targets.filter((target) => {
            const allowedCities = new Set(selectedCityScope.map(normalizeName));
            return (target.cities || []).some((targetCity) =>
              allowedCities.has(normalizeName(targetCity))
            );
          });

    return cityFilteredTargets.filter((target) =>
      entityMatchesOrganizationQuery(target, normalizedOrganizationQuery)
    );
  }, [normalizedOrganizationQuery, selectedCityScope, targets]);
  const visibleTargetNames = useMemo(
    () =>
      new Set(
        visibleTargets.map((target) => normalizeName(target.organizationName))
      ),
    [visibleTargets]
  );
  const getRelatedTargetForOpportunity = (opportunity = {}) => {
    const normalizedOpportunityName = normalizeName(opportunity.organizationName);

    return visibleTargets.find((target) => {
      const normalizedTargetName = normalizeName(target.organizationName);
      return (
        normalizedOpportunityName &&
        normalizedTargetName &&
        (normalizedOpportunityName === normalizedTargetName ||
          normalizedOpportunityName.includes(normalizedTargetName) ||
          normalizedTargetName.includes(normalizedOpportunityName))
      );
    });
  };
  const hasTrainingTargets = visibleTargets.length > 0;
  const totalVisibleExperienceCount = useMemo(
    () =>
      visibleTargets.reduce(
        (total, target) => total + (Number(target.count) || 0),
        0
      ),
    [visibleTargets]
  );
  const visibleMethodLabels = useMemo(() => {
    const methods = new Set();
    visibleTargets.forEach((target) => {
      (target.methods || []).forEach((method) => {
        if (method) methods.add(method);
      });
    });
    return Array.from(methods).slice(0, 3);
  }, [visibleTargets]);
  const visibleFaqItems = faqExpanded
    ? trainingFinderFaqItems
    : trainingFinderFaqItems.slice(0, 3);
  const suggestedOrganizations = useMemo(() => {
    const hasSpecialtyFilter = Boolean(
      selectedSpecialtyLabel || selectedMajorCategories.length > 0
    );
    const guideOrganizations = guideDirectoryOrganizations
      .filter((organization) =>
        guideOrganizationMatchesLocation(
          organization,
          selectedCityScope,
          suggestionRegion,
          city
        )
      )
      .map((organization) => ({
        ...organization,
        sourceLabel: organization.sourceLabel || darbakGuideMeta.sourceLabel,
      }));
    const categoryOrganizations = selectedMajorCategories.flatMap((categoryName) =>
      (suggestedOrganizationsByMajorCategory[categoryName] || []).map(
        (organization) => ({
          ...organization,
          sourceLabel: "اقتراح حسب التخصص",
          regions: ["كل المناطق"],
          majorCategories: [categoryName],
          specialties: uniqueValues([
            selectedSpecialtyLabel,
            categoryName,
            ...selectedRelatedSpecialties,
            ...(organization.specialties || []),
          ]),
          applicationWindow:
            organization.applicationWindow || "حسب إعلان الجهة",
        })
      )
    );
    const manualRegionOrganizations = suggestionRegion && !hasSpecialtyFilter
      ? (suggestedOrganizationsByRegion[suggestionRegion] || []).map(
          (organization) => ({
            ...organization,
            sourceLabel: "اقتراح حسب المدينة",
            regions: [suggestionRegion],
            cities: selectedCityScope,
            applicationWindow: "حسب إعلان الجهة",
            specialties: [],
          })
        )
      : [];

    const scoredOrganizations = dedupeOrganizations([
      ...guideOrganizations,
      ...categoryOrganizations,
      ...manualRegionOrganizations,
    ])
      .map((organization) => {
        const contactPreview = getGuideOrganizationContactPreview(organization);

        return {
          ...organization,
          _specialtyScore: getGuideOrganizationSpecialtyScore(
            organization,
            selectedSpecialtyLabel,
            selectedMajorCategories
          ),
          _locationScore: getGuideOrganizationLocationScore(
            organization,
            selectedCityScope,
            suggestionRegion,
            city
          ),
          _hasContactScore:
            contactPreview.type === "email"
              ? 2
              : contactPreview.type === "link"
              ? 1
              : 0,
        };
      })
      .filter(
        (organization) =>
          isStudentContactNameSafe(organization.name) &&
          (!getStudentContactEmails(organization).length && !getStudentContactUrl(organization)
            ? !organization.email && !(organization.emails || []).length
            : true) &&
          entityMatchesOrganizationQuery(
            organization,
            normalizedOrganizationQuery
          ) &&
          !visibleTargetNames.has(normalizeName(organization.name)) &&
          (!hasSpecialtyFilter || organization._specialtyScore > 0)
      );
    const cityMatchedOrganizations =
      city && scoredOrganizations.some((organization) => organization._locationScore > 1)
        ? scoredOrganizations.filter((organization) => organization._locationScore > 1)
        : scoredOrganizations;

    return cityMatchedOrganizations.sort(
        (first, second) =>
          second._locationScore - first._locationScore ||
          second._specialtyScore - first._specialtyScore ||
          second._hasContactScore - first._hasContactScore ||
          normalizeName(first.name).localeCompare(normalizeName(second.name), "ar")
      );
  }, [
    city,
    normalizedOrganizationQuery,
    selectedCityScope,
    selectedMajorCategories,
    selectedRelatedSpecialties,
    selectedSpecialtyLabel,
    suggestionRegion,
    visibleTargetNames,
  ]);
  const visibleOpportunities = useMemo(() => {
    const filteredOpportunities = opportunities.filter((opportunity) => {
      const applicationState = getOpportunityApplicationState(
        opportunity.deadline,
        opportunity.status
      );
      const matchesStatus =
        !opportunityFilters.status ||
        (opportunityFilters.status === "open"
          ? applicationState.tone === "open"
          : applicationState.tone === "closed");
      const matchesReward =
        !opportunityFilters.reward ||
        opportunity.hasReward === opportunityFilters.reward;
      const matchesMode =
        !opportunityFilters.mode ||
        opportunity.trainingMode === opportunityFilters.mode;
      const matchesFreshness =
        opportunityFilters.freshness !== "recent" ||
        isOpportunityRecentlyAdded(opportunity);

      return (
        matchesStatus &&
        matchesReward &&
        matchesMode &&
        matchesFreshness
      );
    });

    const hasTextSearch = normalizedOrganizationQuery.length > 0;
    const generallyRanked = opportunityFilters.freshness === "recent" && !hasTextSearch
      ? [...filteredOpportunities].sort(
        (first, second) =>
          getOpportunityCreatedAtTimestamp(second) -
          getOpportunityCreatedAtTimestamp(first)
      )
      : filteredOpportunities;

    // The backend already matched note and ranked explicit text searches.
    if (hasTextSearch) return generallyRanked;
    return rankOpportunitiesForPersonalization(generallyRanked, {
      specialty: selectedSpecialtyLabel,
      majorCategories: selectedMajorCategories,
      city,
    });
  }, [
    city,
    normalizedOrganizationQuery,
    opportunities,
    opportunityFilters,
    selectedMajorCategories,
    selectedSpecialtyLabel,
  ]);
  const opportunityTierCounts = useMemo(
    () => visibleOpportunities.reduce((counts, opportunity) => {
      const tier = getOpportunityPersonalizationTier({
        opportunity,
        specialty: selectedSpecialtyLabel,
        majorCategories: selectedMajorCategories,
        city,
      });
      if (tier) counts[tier] += 1;
      return counts;
    }, { 1: 0, 2: 0, 3: 0 }),
    [
      city,
      selectedMajorCategories,
      selectedSpecialtyLabel,
      visibleOpportunities,
    ]
  );
  const hasPersonalizationContext = Boolean(selectedSpecialty || city);
  const showOpportunitySections = hasPersonalizationContext &&
    normalizedOrganizationQuery.length === 0;
  const tierTwoSelectionKey = JSON.stringify([selectedSpecialtyLabel, city]);
  const visibleTierTwoCount = tierTwoDisclosure.key === tierTwoSelectionKey
    ? tierTwoDisclosure.count
    : TIER_TWO_PAGE_SIZE;
  let tierTwoSeen = 0;
  const renderedOpportunities = showOpportunitySections && opportunityTierCounts[2] > TIER_TWO_PAGE_SIZE
    ? visibleOpportunities.filter((opportunity) => {
      if (getOpportunityPersonalizationTier({
        opportunity,
        specialty: selectedSpecialtyLabel,
        majorCategories: selectedMajorCategories,
        city,
      }) !== 2) return true;
      tierTwoSeen += 1;
      return tierTwoSeen <= visibleTierTwoCount;
    })
    : visibleOpportunities;
  const showCityClarity = Boolean(city) && showOpportunitySections;
  const opportunityPersonalizations = showCityClarity
    ? visibleOpportunities.map((opportunity) => getOpportunityPersonalization({
      opportunity,
      specialty: selectedSpecialtyLabel,
      majorCategories: selectedMajorCategories,
      city,
    }))
    : [];
  const exactCityCount = opportunityPersonalizations.filter(
    (match) => match.locationMatch === "EXACT_CITY" && match.tier <= 2
  ).length;
  const hasSelectedCityOrRemote = opportunityPersonalizations.some(
    (match) => match.tier <= 2 &&
      (match.locationMatch === "EXACT_CITY" || match.locationMatch === "REMOTE")
  );
  const localOpportunities = showCityClarity
    ? renderedOpportunities.filter((opportunity) => getOpportunityPersonalization({
      opportunity,
      specialty: selectedSpecialtyLabel,
      majorCategories: selectedMajorCategories,
      city,
    }).locationMatch !== "OTHER_CITY")
    : renderedOpportunities;
  const otherCityOpportunities = showCityClarity
    ? renderedOpportunities.filter((opportunity) => getOpportunityPersonalization({
      opportunity,
      specialty: selectedSpecialtyLabel,
      majorCategories: selectedMajorCategories,
      city,
    }).locationMatch === "OTHER_CITY")
    : [];
  const initialOtherCityCount = hasSelectedCityOrRemote ? 0 : 6;
  const shownOtherCityOpportunities = showOtherCityOpportunities
    ? otherCityOpportunities
    : otherCityOpportunities.slice(0, initialOtherCityCount);
  const localDisplayItems = [...localOpportunities];
  if (showCityClarity && opportunityTierCounts[2] > TIER_TWO_PAGE_SIZE) {
    const firstTierThreeIndex = localDisplayItems.findIndex((opportunity) =>
      getOpportunityPersonalizationTier({
        opportunity,
        specialty: selectedSpecialtyLabel,
        majorCategories: selectedMajorCategories,
        city,
      }) === 3
    );
    localDisplayItems.splice(
      firstTierThreeIndex === -1 ? localDisplayItems.length : firstTierThreeIndex,
      0,
      { _tierTwoDisclosure: true }
    );
  }
  const opportunityDisplayItems = showCityClarity
    ? [
      ...localDisplayItems,
      ...(otherCityOpportunities.length
        ? [{ _cityClarityHeader: true }, ...shownOtherCityOpportunities]
        : []),
    ]
    : renderedOpportunities;
  const hasActiveOpportunityFilters = Object.values(opportunityFilters).some(
    Boolean
  );
  const updateOpportunityFilter = (key, value) => {
    setOpportunityFilters((currentFilters) => ({
      ...currentFilters,
      [key]: currentFilters[key] === value ? "" : value,
    }));
    setActiveResultsTab("opportunities");
  };
  const resetOpportunityFilters = () => {
    setOpportunityFilters({
      status: "",
      reward: "",
      mode: "",
      freshness: "",
    });
    setActiveResultsTab("opportunities");
  };
  const showResultsPanel = opportunitiesLoading || opportunities.length > 0 || searched;
  const showSuggestionsWithOpportunities =
    Boolean(selectedSpecialty || city || organizationQuery) &&
    suggestedOrganizations.length > 0;
  const resultTabs = [
    {
      key: "opportunities",
      label: "فرص",
      count:
        visibleOpportunities.length +
        (showSuggestionsWithOpportunities ? suggestedOrganizations.length : 0),
    },
    ...(searched
      ? [
          { key: "targets", label: "تجارب دربك", count: visibleTargets.length },
          ...(showSuggestionsWithOpportunities
            ? []
            : [
                {
                  key: "suggestions",
                  label: "اقتراحات",
                  count: suggestedOrganizations.length,
                },
              ]),
        ]
      : []),
  ];

  useEffect(() => {
    if (showSuggestionsWithOpportunities && activeResultsTab === "suggestions") {
      setActiveResultsTab("opportunities");
    }
  }, [activeResultsTab, showSuggestionsWithOpportunities]);

  const searchInsightOrganizations = useMemo(() => {
    const organizationsMap = new Map();
    const mergeOrganization = (entity = {}) => {
      const name = (entity.name || entity.organizationName || "").trim();
      const key = normalizeName(name);
      if (!key) return;

      const current = organizationsMap.get(key) || { name };
      organizationsMap.set(key, {
        ...current,
        ...entity,
        name: current.name || name,
        organizationName: current.organizationName || entity.organizationName || name,
        specialties: Array.from(
          new Set([
            ...(current.specialties || []),
            ...(entity.specialties || []),
          ].filter(Boolean))
        ),
        majorCategories: Array.from(
          new Set([
            ...(current.majorCategories || []),
            ...(entity.majorCategories || []),
          ].filter(Boolean))
        ),
        majors: Array.from(
          new Set([
            ...(current.majors || []),
            ...(entity.majors || []),
          ].filter(Boolean))
        ),
        methods: Array.from(
          new Set([
            ...(current.methods || []),
            ...(entity.methods || []),
          ].filter(Boolean))
        ),
      });
    };

    visibleOpportunities.forEach((opportunity) =>
      mergeOrganization({
        ...opportunity,
        name: opportunity.organizationName,
      })
    );
    visibleTargets.forEach((target) =>
      mergeOrganization({
        ...target,
        name: target.organizationName,
      })
    );
    suggestedOrganizations.forEach((organization) =>
      mergeOrganization(organization)
    );

    return Array.from(organizationsMap.values());
  }, [suggestedOrganizations, visibleOpportunities, visibleTargets]);
  const searchInsightItems = useMemo(
    () => [
      {
        key: "government",
        label: "جهة حكومية",
        count: searchInsightOrganizations.filter(isGovernmentEntity).length,
      },
      {
        key: "technology",
        label: "شركة تقنية",
        count: searchInsightOrganizations.filter(isTechEntity).length,
      },
      {
        key: "consulting",
        label: "شركة استشارية",
        count: searchInsightOrganizations.filter(isConsultingEntity).length,
      },
      {
        key: "direct",
        label: "جهة تقبل بدون إعلان",
        count: searchInsightOrganizations.filter(acceptsWithoutAnnouncement)
          .length,
      },
    ],
    [searchInsightOrganizations]
  );
  const searchInsightLocationLabel = city || "كل المدن والمناطق";
  const searchInsightTotalOrganizations = searchInsightOrganizations.length;
  const visibleSearchInsightItems = searchInsightItems.filter(
    (item) => item.count > 0
  );
  const buildSubscribePath = (source, options = {}) => {
    const subscribeParams = new URLSearchParams({ source });
    if (options.planId) subscribeParams.set("plan", options.planId);
    if (options.step) subscribeParams.set("step", options.step);
    return `/subscribe?${subscribeParams.toString()}`;
  };

  const goToSubscribePage = (source, metadata = {}) => {
    trackEvent("premium_cta_clicked", {
      major: selectedSpecialtyLabel,
      city,
      resultsCount: visibleOpportunities.length,
      metadata: {
        selectedSpecialty,
        source,
        ...metadata,
      },
    });
    startSubscriptionFlow({
      planId: metadata.planId || "darbak_plus",
      source,
      returnTo: `${location.pathname}${location.search}`,
      navigate,
    });
  };

  const openSearchInsightSubscription = () => {
    const detail = {
      feature: "where_to_train_results",
      source: "where_to_train_search_insight",
      itemKey: `where-to-train:${normalizeName(selectedSpecialty)}:${normalizeName(
        city
      )}:${normalizeName(organizationQuery)}`,
    };

    if (hasCoreAccess()) {
      setShowSearchInsightModal(false);
      return;
    }

    requestPremiumAccess(detail, () => setShowSearchInsightModal(false));
  };

  const fetchOpportunities = async (params = {}) => {
    try {
      setOpportunitiesLoading(true);
      const { data } = await axios.get(`${API_BASE_URL}/api/opportunities`, {
        params,
      });
      setOpportunities(Array.isArray(data.data) ? data.data : []);
    } catch (err) {
      console.error(err);
      setOpportunities([]);
    } finally {
      setOpportunitiesLoading(false);
    }
  };

  const getSpecialtyCategories = (specialtyValue) =>
    specializationOptions.find((option) => option.value === specialtyValue)
      ?.categories || [];

  const saveFinderJourneyPreferences = (specialtyValue, cityValue) => {
    const preferredMajor = String(specialtyValue || "").trim();
    const preferredCity = String(cityValue || "").trim();
    if (!preferredMajor || !preferredCity) return;

    const preferences = saveStoredJourneyPreferences({
      preferredMajor,
      preferredCity,
    });
    const identity = getStoredAccessIdentity();
    if (!identity.contact || !identity.accessCode) return;

    axios
      .post(
        `${API_BASE_URL}/api/account/student-preferences`,
        {
          major: preferences.preferredMajor,
          city: preferences.preferredCity,
        },
        { headers: getAccessHeaders() }
      )
      .catch(() => null);
  };

  const runTrainingTargetSearch = async (
    specialtyValue,
    cityValue = "",
    organizationValue = organizationQuery,
    persistPersonalization = false
  ) => {
    const matchedSpecialty = findSpecializationOptionByInput(specialtyValue);
    const resolvedSpecialtyValue =
      matchedSpecialty?.value || specialtyValue.toString().trim();
    const resolvedOrganizationQuery = organizationValue.toString().trim();

    try {
      setLoading(true);
      setError("");
      setSearched(true);

      if (selectedSpecialty !== resolvedSpecialtyValue) {
        setSelectedSpecialty(resolvedSpecialtyValue);
      }

      if (specialtyInput !== resolvedSpecialtyValue) {
        setSpecialtyInput(resolvedSpecialtyValue);
      }

      if (persistPersonalization) {
        saveFinderJourneyPreferences(resolvedSpecialtyValue, cityValue);
      }

      const majorCategories = getSpecialtyCategories(resolvedSpecialtyValue);
      const queryParams = {
        major: resolvedSpecialtyValue,
        majorCategory: majorCategories[0] || "",
        majorCategories: majorCategories.join(","),
        city: cityValue,
        organization: resolvedOrganizationQuery,
        search: resolvedOrganizationQuery,
      };
      const shouldFetchTrainingTargets = Boolean(
        resolvedSpecialtyValue ||
          majorCategories.length > 0 ||
          resolvedOrganizationQuery
      );
      const [targetsResponse, opportunitiesResponse] = await Promise.all([
        shouldFetchTrainingTargets
          ? axios.get(`${API_BASE_URL}/api/training-targets`, {
              params: queryParams,
            })
          : Promise.resolve({ data: { data: [] } }),
        axios.get(`${API_BASE_URL}/api/opportunities`, {
          params: {
            organization: resolvedOrganizationQuery,
            search: resolvedOrganizationQuery,
          },
        }),
      ]);

      const nextTargets = Array.isArray(targetsResponse.data.data)
        ? targetsResponse.data.data
        : [];
      const nextOpportunities = Array.isArray(opportunitiesResponse.data.data)
        ? opportunitiesResponse.data.data
        : [];

      setTargets(nextTargets);
      setOpportunities(nextOpportunities);
      trackEvent("where_to_train_search", {
        major: resolvedSpecialtyValue || "",
        majorCategory: majorCategories[0] || "",
        city: cityValue,
        organization: resolvedOrganizationQuery,
        resultsCount: nextTargets.length,
        metadata: {
          majorCategories,
          opportunitiesCount: nextOpportunities.length,
          totalResults: nextTargets.length + nextOpportunities.length,
        },
      });
      setActiveResultsTab(
        nextOpportunities.length > 0
          ? "opportunities"
          : nextTargets.length > 0
          ? "targets"
          : "opportunities"
      );
      const hasSearchFilters = Boolean(
        resolvedSpecialtyValue || cityValue || resolvedOrganizationQuery
      );
      const searchSummaryKey = getSearchSummaryKey({
        major: resolvedSpecialtyValue,
        city: cityValue,
        organization: resolvedOrganizationQuery,
      });
      const shouldShowSearchSummary =
        hasSearchFilters &&
        !seenSearchSummaryKeysRef.current.has(searchSummaryKey) &&
        !hasSeenSearchSummary(searchSummaryKey);

      if (shouldShowSearchSummary) {
        seenSearchSummaryKeysRef.current.add(searchSummaryKey);
        markSearchSummarySeen(searchSummaryKey);
      }
      setShowSearchInsightModal(shouldShowSearchSummary);
    } catch (err) {
      console.error(err);
      setError("تعذر عرض النتائج حاليًا.");
      setTargets([]);
      setOpportunities([]);
      setShowSearchInsightModal(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPageSeo(
      buildTrainingFinderSeoMeta({
        city: routeCity,
        specialty: routeSpecialty,
        path: seoPath,
      })
    );
  }, [routeCity, routeSpecialty, seoPath]);

  useEffect(() => {
    if (routeOpportunityId) return;

    const savedSessionFilters = getTrainingFinderSessionFilters();
    const nextFilters = getTrainingFinderInitialFilters({
      routeSpecialty,
      querySpecialty,
      routeCity,
      queryCity,
      sessionFilters: savedSessionFilters,
    });
    const nextMajor = nextFilters.specialty;
    const nextCity = nextFilters.city;
    const nextOrganization = queryOrganization;
    const hasKnownMajor = specializationOptions.some(
      (option) => option.value === nextMajor
    );

    if (!hasKnownMajor && !nextMajor) {
      setSelectedSpecialty("");
      setSpecialtyInput("");
      setCity(nextCity);
      setOrganizationQuery(nextOrganization);
      setSearched(false);
      setTargets([]);
      fetchOpportunities(nextOrganization
        ? { organization: nextOrganization, search: nextOrganization }
        : {});
      return;
    }

    setSelectedSpecialty(nextMajor);
    setSpecialtyInput(nextMajor);
    setCity(nextCity);
    setOrganizationQuery(nextOrganization);
    runTrainingTargetSearch(nextMajor, nextCity, nextOrganization);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    queryCity,
    queryOrganization,
    querySpecialty,
    routeCity,
    routeOpportunityId,
    routeSpecialty,
  ]);

  useEffect(() => {
    if (routeOpportunityId || !shouldHydrateAccountJourneyRef.current) {
      return undefined;
    }

    const identity = getStoredAccessIdentity();
    if (!identity.contact || !identity.accessCode) return undefined;

    let active = true;
    axios
      .get(`${API_BASE_URL}/api/account/student-preferences`, {
        headers: getAccessHeaders(),
      })
      .then(({ data }) => {
        if (!active) return;
        const preferredMajor = String(data?.preferences?.major || "").trim();
        const preferredCity = String(data?.preferences?.city || "").trim();
        if (!preferredMajor || !preferredCity) return;

        saveStoredJourneyPreferences({ preferredMajor, preferredCity });
        setSelectedSpecialty(preferredMajor);
        setSpecialtyInput(preferredMajor);
        setCity(preferredCity);
        setTargets([]);
        setSearched(false);
        fetchOpportunities();
      })
      .catch(() => null);

    return () => {
      active = false;
    };
    // Account preferences are only a fallback when the current route/session has no choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOpportunityId]);

  useEffect(() => {
    if (!routeOpportunityId) {
      handledRouteOpportunityIdRef.current = "";
      setSelectedOpportunity(null);
      return undefined;
    }

    if (handledRouteOpportunityIdRef.current === routeOpportunityId) {
      return undefined;
    }

    handledRouteOpportunityIdRef.current = routeOpportunityId;
    let isActive = true;

    const openRouteOpportunity = () => {
      setError("");
      setOpportunityRetry(null);
      setOpportunitiesLoading(true);
      requestOpportunityAccess(
        {
          feature: "opportunity_details",
          source: "opportunity_direct_link",
          gateMessage: WHERE_TO_TRAIN_GATE_MESSAGE,
          itemKey: `opportunity:${routeOpportunityId}`,
          isActive: () => isActive,
          onError: (err) => {
            if (!isActive) return;
            setOpportunitiesLoading(false);
            setError(getOpportunityErrorMessage(err));
            setOpportunityRetry(() => openRouteOpportunity);
          },
          deferGateOnLimited: true,
          onLimited: () => {
            if (!isActive) return;
            setOpportunitiesLoading(false);
            setSelectedOpportunity({
              _id: routeOpportunityId,
              organizationName: "فرصة تدريب",
              title: "تفاصيل فرصة تدريب",
              note: LOCKED_OPPORTUNITY_PREVIEW,
              isPremiumPreviewLocked: true,
              isPremiumUpsellHidden: false,
            });
          },
        },
        async (opportunity) => {
          try {
            if (!isActive || !opportunity?._id) return;

            setOpportunities([opportunity]);
            setTargets([]);
            setSearched(true);
            setActiveResultsTab("opportunities");

            setPageSeo({
              title: `${opportunity.title || "فرصة تدريب"} - ${
                opportunity.organizationName || "دربك"
              }`,
              description: `فرصة تدريب في ${
                opportunity.organizationName || "جهة تدريب"
              }${getOpportunityCityText(opportunity) ? ` - ${getOpportunityCityText(opportunity)}` : ""} على منصة دربك.`,
              path: buildOpportunityDetailPath(opportunity),
              keywords: [
                "فرصة تدريب",
                "تدريب تعاوني",
                opportunity.organizationName,
                getOpportunityCityText(opportunity),
                opportunity.title,
              ]
                .filter(Boolean)
                .join(", "),
            });

            trackEvent("opportunity_detail_viewed", {
              major: selectedSpecialty,
              city: getOpportunityCityText(opportunity) || city,
              metadata: {
                opportunityId: opportunity._id,
                opportunityTitle: opportunity.title,
                organizationName: opportunity.organizationName,
              },
            });
            markSavedItemSeen(
              `opportunity:${opportunity._id}`,
              getOpportunityUpdateTimestamp(opportunity)
            );
            setSelectedOpportunity(opportunity);
          } catch (err) {
            console.error(err);
            if (isActive) {
              setError(getOpportunityErrorMessage(err));
              setOpportunityRetry(() => openRouteOpportunity);
            }
          } finally {
            if (isActive) setOpportunitiesLoading(false);
          }
        }
      );
    };

    openRouteOpportunity();

    return () => {
      isActive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOpportunityId]);

  const fetchTrainingTargets = async (event) => {
    event.preventDefault();
    runTrainingTargetSearch(specialtyInput, city, organizationQuery, true);
  };

  const clearDiscoveryFilters = () => {
    clearTrainingFinderSessionFilters();
    setSelectedSpecialty("");
    setSpecialtyInput("");
    setCity("");
    setOrganizationQuery("");
    setTargets([]);
    setSearched(false);
    setShowSearchInsightModal(false);
    setActiveResultsTab("opportunities");
    setOpportunityFilters({ status: "", reward: "", mode: "", freshness: "" });
    fetchOpportunities();

    if (location.pathname !== "/where-to-train" || location.search) {
      navigate("/where-to-train", { replace: true });
    }
  };

  const openOpportunityRequestModal = () => {
    setOpportunityRequest({
      ...emptyOpportunityRequest,
      city,
      specialty: selectedSpecialty || specialtyInput,
    });
    setOpportunityRequestMessage("");
    setShowOpportunityRequestModal(true);
    trackEvent("opportunity_submission_started", {
      major: selectedSpecialtyLabel,
      city,
      metadata: { source: "where_to_train" },
    });
  };

  const updateOpportunityRequestField = (field, value) => {
    setOpportunityRequest((current) => ({
      ...current,
      [field]: value,
    }));
    setOpportunityRequestMessage("");
  };

  const submitOpportunityRequest = async (event) => {
    event.preventDefault();

    if (
      !opportunityRequest.organizationName.trim() ||
      !opportunityRequest.title.trim()
    ) {
      setOpportunityRequestMessage("اسم الجهة وعنوان الفرصة مطلوبة.");
      return;
    }

    const selectedRequestSpecialty = specializationOptions.find(
      (option) => option.value === opportunityRequest.specialty
    );

    try {
      setSavingOpportunityRequest(true);
      setOpportunityRequestMessage("");
      await axios.post(`${API_BASE_URL}/api/opportunities`, {
        organizationName: opportunityRequest.organizationName,
        title: opportunityRequest.title,
        city: opportunityRequest.city,
        cities: opportunityRequest.city ? [opportunityRequest.city] : [],
        specialties: opportunityRequest.specialty
          ? [opportunityRequest.specialty]
          : [],
        majorCategories: selectedRequestSpecialty?.categories || [],
        applicationUrl: opportunityRequest.applicationUrl,
        sourceUrl: opportunityRequest.sourceUrl,
        deadline: opportunityRequest.deadline,
        targetAudience: opportunityRequest.targetAudience,
        applicationMethod: opportunityRequest.applicationMethod,
        note: opportunityRequest.note,
        submitterContact: opportunityRequest.submitterContact,
      });

      trackEvent("opportunity_submitted", {
        major: opportunityRequest.specialty,
        city: opportunityRequest.city,
        metadata: {
          organizationName: opportunityRequest.organizationName,
          hasApplicationUrl: Boolean(opportunityRequest.applicationUrl),
          hasSourceUrl: Boolean(opportunityRequest.sourceUrl),
        },
      });

      setOpportunityRequest(emptyOpportunityRequest);
      setOpportunityRequestMessage(
        "تم إرسال الفرصة للمراجعة. شكرًا لأنك تساعد طلاب بعدك."
      );
    } catch (err) {
      console.error(err);
      setOpportunityRequestMessage(
        err.response?.data?.error || "تعذر إرسال الفرصة حاليًا."
      );
    } finally {
      setSavingOpportunityRequest(false);
    }
  };

  const updateSavedState = (id, isSaved) => {
    setSavedItemIds((current) => {
      const next = new Set(current);
      if (isSaved) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleSaveTrainingItem = (event, item) => {
    event.stopPropagation();
    const isSaved = toggleSavedItem(item);
    updateSavedState(item.id, isSaved);
    trackEvent(isSaved ? "saved_item_added" : "saved_item_removed", {
      major: selectedSpecialty,
      city,
      metadata: {
        type: item.type,
        title: item.title,
        subtitle: item.subtitle,
        ...(item.analyticsMetadata || {}),
      },
    });
  };

  const closeOpportunityDetails = () => {
    setSelectedOpportunity(null);

    if (!routeOpportunityId) return;

    const returnPath =
      typeof location.state?.from === "string" &&
      !location.state.from.includes(`/where-to-train/opportunity/`)
        ? location.state.from
        : "/where-to-train";

    navigate(returnPath, { replace: true });
  };

  const openOpportunityDetails = (opportunity) => {
    setError("");
    setOpportunityRetry(null);
    const opportunityId = opportunity._id || opportunity.id || "";
    const opportunityPath = buildOpportunityDetailPath(opportunity);
    setSelectedOpportunity({
      ...opportunity,
      note: "جاري تحميل تفاصيل الفرصة...",
      isLoadingDetails: true,
    });

    requestOpportunityAccess(
      {
        feature: "opportunity_details",
        title: opportunity.title || opportunity.organizationName || "",
        source: "where_to_train",
        gateMessage: WHERE_TO_TRAIN_GATE_MESSAGE,
        itemKey: opportunityId ? `opportunity:${opportunityId}` : "",
        onError: (err) => {
          setSelectedOpportunity(null);
          setError(getOpportunityErrorMessage(err));
          setOpportunityRetry(() => () => openOpportunityDetails(opportunity));
        },
        deferGateOnLimited: true,
        onLimited: () => {
          setSelectedOpportunity({
            ...opportunity,
            note: LOCKED_OPPORTUNITY_PREVIEW,
            applicationUrl: "",
            sourceUrl: "",
            isPremiumPreviewLocked: true,
            isPremiumUpsellHidden: false,
            premiumRequestedAction: "details",
          });
        },
      },
      async (fullOpportunity) => {
        try {
          trackEvent("opportunity_details_clicked", {
            major: selectedSpecialty,
            city,
            metadata: {
              opportunityId,
              opportunityTitle: fullOpportunity.title,
              organizationName: fullOpportunity.organizationName,
            },
          });
          markSavedItemSeen(
            `opportunity:${opportunityId}`,
            getOpportunityUpdateTimestamp(fullOpportunity)
          );
          setSelectedOpportunity({
            ...fullOpportunity,
            isLoadingDetails: false,
          });

          if (opportunityId && location.pathname !== opportunityPath) {
            handledRouteOpportunityIdRef.current = opportunityId;
            navigate(opportunityPath, {
              state: { from: `${location.pathname}${location.search}` },
            });
          }
        } catch (err) {
          console.error(err);
          setSelectedOpportunity(null);
          setError(getOpportunityErrorMessage(err));
          setOpportunityRetry(() => () => openOpportunityDetails(opportunity));
        }
      }
    );
  };

  const closeGuideOrganizationDetails = () => {
    setSelectedGuideOrganization(null);
  };

  const setGuideOrganizationLockedPreview = (organization) => {
    setSelectedGuideOrganization({
      ...organization,
      isPremiumPreviewLocked: true,
    });
  };

  const unlockGuideOrganizationDetails = (
    organization,
    { showGateOnLimited = false } = {}
  ) => {
    if (!organization) return;

    requestPremiumAccess(
      {
        feature: "training_guide_contact_details",
        title: organization.name || "جهة مقترحة",
        source: "where_to_train_guide",
        gateMessage: WHERE_TO_TRAIN_GATE_MESSAGE,
        itemKey: organization.id ? `guide-organization:${organization.id}` : "",
        deferGateOnLimited: !showGateOnLimited,
        onLimited: () => setGuideOrganizationLockedPreview(organization),
      },
      () => {
        trackEvent("training_guide_suggestion_unlocked", {
          major: selectedSpecialty,
          city,
          metadata: {
            organizationId: organization.id || "",
            organizationName: organization.name || "",
            sourceLabel: organization.sourceLabel || "",
          },
        });
        setSelectedGuideOrganization({
          ...organization,
          isPremiumPreviewLocked: false,
        });
      }
    );
  };

  const openGuideOrganizationDetails = (organization) => {
    setGuideOrganizationLockedPreview(organization);
    trackEvent("training_guide_suggestion_details_clicked", {
      major: selectedSpecialty,
      city,
      metadata: {
        organizationId: organization.id || "",
        organizationName: organization.name || "",
        sourceLabel: organization.sourceLabel || "",
      },
    });
    unlockGuideOrganizationDetails(organization);
  };

  const openOpportunityApplication = (opportunity) => {
    setError("");
    setOpportunityRetry(null);
    const opportunityId = opportunity._id || opportunity.id || "";
    const darbakApplyUrl =
      opportunity.darbakApplyUrl ||
      (opportunity.isDarbakApplication ? opportunity.applicationUrl : "");

    if (opportunity.isDarbakApplication && darbakApplyUrl) {
      trackEvent("opportunity_apply_clicked", {
        major: selectedSpecialty,
        city,
        metadata: {
          opportunityId,
          opportunityTitle: opportunity.title || "",
          organizationName: opportunity.organizationName || "",
          applicationMethod: "darbak",
          freeApplication: true,
        },
      });
      window.location.assign(darbakApplyUrl);
      return;
    }

    if (!opportunity.applicationUrl && !opportunity.hasApplicationUrl && !isEmailApplication(opportunity)) return;

    requestOpportunityAccess(
      {
        feature: "opportunity_apply",
        title: opportunity.title || opportunity.organizationName || "",
        source: "where_to_train",
        defaultPlanId: "darbak_plus",
        gateMessage: WHERE_TO_TRAIN_GATE_MESSAGE,
        itemKey: opportunityId ? `opportunity:${opportunityId}` : "",
        onError: (err) => {
          setSelectedOpportunity(null);
          setError(getOpportunityErrorMessage(err));
          setOpportunityRetry(() => () => openOpportunityApplication(opportunity));
        },
        deferGateOnLimited: true,
        onLimited: () => {
          setSelectedOpportunity({
            ...opportunity,
            note: LOCKED_OPPORTUNITY_PREVIEW,
            applicationUrl: "",
            sourceUrl: "",
            isPremiumPreviewLocked: true,
            isPremiumUpsellHidden: false,
            premiumRequestedAction: "apply",
          });
        },
      },
      async (fullOpportunity) => {
        try {
          if (isEmailApplication(fullOpportunity)) {
            setEmailApplication(fullOpportunity);
            try { trackEvent("email_application_modal_opened", { metadata: { opportunityId } }); } catch { /* Non-blocking telemetry. */ }
            return;
          }
          if (!fullOpportunity.applicationUrl) {
            setSelectedOpportunity(null);
            setError("لا يوجد رابط تقديم مباشر لهذه الفرصة حاليًا.");
            return;
          }

          try {
            trackEvent("opportunity_apply_clicked", {
              major: selectedSpecialty,
              city,
              metadata: {
                opportunityId,
                opportunityTitle: fullOpportunity.title,
                organizationName: fullOpportunity.organizationName,
                applicationMethod: fullOpportunity.applicationMethod,
              },
            });
          } catch {
            // Telemetry must never block opening an application.
          }
          window.location.assign(fullOpportunity.applicationUrl);
        } catch (err) {
          console.error(err);
          setSelectedOpportunity(null);
          setError("رابط التقديم غير صالح. يمكنك فتح تفاصيل الفرصة أو اختيار فرصة أخرى.");
        }
      }
    );
  };

  const markOpportunityApplied = async (opportunity) => {
    const identity = getStoredAccessIdentity();
    if (!identity.contact || !identity.accessCode) {
      requestPremiumAccess({
        loginOnly: true,
        feature: "application_tracker",
        title: "سجّل الدخول لإضافة تقديمك",
        source: "where_to_train_application_tracker",
      });
      return false;
    }
    const opportunityId = opportunity?._id || opportunity?.id;
    if (!opportunityId) return false;
    if (appliedOpportunityIds.has(opportunityId)) {
      setApplicationTrackerAlreadyExists(true);
      setShowApplicationTrackerIntro(true);
      return true;
    }
    setSavingApplicationId(opportunityId);
    try {
      const { data } = await axios.post(
        `${API_BASE_URL}/api/application-tracker`,
        { opportunityId },
        { headers: getAccessHeaders() }
      );
      setAppliedOpportunityIds((current) => new Set([...current, opportunityId]));
      setApplicationTrackerAlreadyExists(Boolean(data?.alreadyExists));
      setShowApplicationTrackerIntro(true);
      return true;
    } catch (err) {
      setError(err.response?.data?.error || "تعذر إضافة الفرصة إلى تقديماتك الآن.");
      return false;
    } finally {
      setSavingApplicationId("");
    }
  };

  const clearPendingEmailApplication = () => {
    window.sessionStorage.removeItem(PENDING_EMAIL_APPLICATION_KEY);
    setPendingEmailApplication(null);
  };

  const openEmailClient = (opportunity) => {
    const pending = {
      id: opportunity._id || opportunity.id || "",
      organizationName: opportunity.organizationName || "",
      title: opportunity.title || "",
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(PENDING_EMAIL_APPLICATION_KEY, JSON.stringify(pending));
    setPendingEmailApplication(pending);
    setEmailApplication(null);
    try { trackEvent("email_app_opened", { metadata: { opportunityId: pending.id } }); } catch { /* Non-blocking telemetry. */ }
  };

  const confirmEmailApplication = async () => {
    if (!pendingEmailApplication?.id) return;
    const saved = await markOpportunityApplied({ _id: pendingEmailApplication.id });
    if (!saved) return;
    try { trackEvent("email_application_confirmed_sent", { metadata: { opportunityId: pendingEmailApplication.id } }); } catch { /* Non-blocking telemetry. */ }
    clearPendingEmailApplication();
  };

  const getOpportunityPremiumLockedItems = (opportunity = {}) => {
    const organization = opportunity.organizationName || "جهة تدريب";
    const cityText = getOpportunityCityText(opportunity) || city || "مدينتك";
    const title = opportunity.title || "فرصة تدريب";

    return [
      `${title} في ${organization}`,
      `رابط التقديم في ${organization}`,
      `فرص وجهات مناسبة في ${cityText}`,
      "تفاصيل الموعد وطريقة التقديم",
    ];
  };

  const openPremiumFromLockedOpportunity = (opportunity = {}) => {
    const opportunityId = opportunity._id || opportunity.id || "";
    goToSubscribePage("opportunity_inline_notice", {
      action:
        opportunity.premiumRequestedAction === "apply"
          ? "opportunity_apply"
          : "opportunity_details",
      opportunityId,
      opportunityTitle: opportunity.title || "",
      organizationName: opportunity.organizationName || "",
      itemKey: opportunityId ? `opportunity:${opportunityId}` : "",
    });
  };

  const skipOpportunityPremiumNotice = () => {
    setSelectedOpportunity((current) =>
      current ? { ...current, isPremiumUpsellHidden: true } : current
    );
  };

  const selectedOpportunityRelatedTarget = selectedOpportunity
    ? getRelatedTargetForOpportunity(selectedOpportunity)
    : null;
  const selectedOpportunityStatus = selectedOpportunity
    ? getOpportunityApplicationState(
        selectedOpportunity.deadline,
        selectedOpportunity.status
      )
    : null;
  const selectedOpportunityAudienceBadge = selectedOpportunity
    ? getOpportunityAudienceBadge(selectedOpportunity)
    : null;
  const selectedOpportunityLogoUrl = selectedOpportunity
    ? selectedOpportunity.applicationUrl ||
      selectedOpportunity.sourceUrl ||
      resolveOrganizationHomepageUrl(selectedOpportunity.organizationName)
    : "";
  const selectedOpportunityChips = selectedOpportunity
    ? [
        ["targetAudience", "الفئة", "🎯"],
        ["trainingEnvironment", "البيئة", "👥"],
        ["trainingMode", "النوع", "💻"],
        ["hasReward", "المكافأة", "💰"],
        ["applicationMethod", "التقديم", "🔗"],
      ]
        .map(([field, label, icon]) => ({
          field,
          label,
          icon,
          value: getOpportunityDisplayLabel(field, selectedOpportunity[field]),
        }))
        .filter((chip) => chip.value)
    : [];
  const selectedGuideOrganizationLogoUrl = selectedGuideOrganization
    ? selectedGuideOrganization.url ||
      selectedGuideOrganization.sourceUrl ||
      resolveOrganizationHomepageUrl(selectedGuideOrganization.name)
    : "";
  const isSelectedGuideLocked =
    Boolean(selectedGuideOrganization) &&
    !canViewGuideContacts &&
    selectedGuideOrganization.isPremiumPreviewLocked !== false;
  const selectedGuideSpecialties = selectedGuideOrganization?.specialties || [];
  const selectedGuideEmails = getStudentContactEmails(selectedGuideOrganization);
  const selectedGuideUrl = getStudentContactUrl(selectedGuideOrganization);
  const isSelectedOpportunityLocked =
    Boolean(selectedOpportunity?.isPremiumPreviewLocked) && !canViewGuideContacts;

  const buildTrainingFinderSharePath = () => {
    const params = new URLSearchParams();
    if (selectedSpecialty) params.set("major", selectedSpecialty);
    if (city) params.set("city", city);
    if (organizationQuery.trim()) {
      params.set("organization", organizationQuery.trim());
    }
    const query = params.toString();
    return `/where-to-train${query ? `?${query}` : ""}`;
  };

  const getTrainingTargetSharePath = (organizationName = "") =>
    organizationName
      ? `/experiences?company=${encodeURIComponent(organizationName)}`
      : buildTrainingFinderSharePath();

  const openResumeTailorFromCard = ({ opportunity = null, organization = null }) => {
    if (opportunity?._id || opportunity?.id) {
      navigate(`/my-resume/tailor?opportunityId=${encodeURIComponent(opportunity._id || opportunity.id)}`);
      return;
    }
    const contact = getGuideOrganizationContactPreview(organization || {});
    const contactUrl = contact.type === "email"
      ? `mailto:${contact.value}`
      : contact.type === "link" ? contact.url || organization?.url || organization?.sourceUrl || "" : "";
    navigate("/my-resume/tailor", {
      state: {
        tailorContext: {
          sourceType: "where_to_train",
          title: organization?.applicationWindow || "تدريب تعاوني",
          company: organization?.name || organization?.organizationName || "",
          description: [organization?.sector, organization?.note, ...(organization?.specialties || [])].filter(Boolean).join(". "),
          city: organization?.city || city || "",
          specialties: organization?.specialties || [],
          applicationMethod: contact.type,
          url: contactUrl,
        },
      },
    });
  };

  const requestResumeTailorFromCard = ({ opportunity = null, organization = null }) => {
    const contact = getGuideOrganizationContactPreview(organization || {});
    setTailorConfirmation({
      opportunity,
      organization,
      includesApplicationPack: Boolean(opportunity?._id || opportunity?.id) ||
        contact.type === "email" ||
        contact.type === "link",
    });
  };

  const renderResumeTailorCta = ({ opportunity = null, organization = null, compact = false, detailAction = false }) => {
    if (opportunity && !resumeDiscovery.hasAccess) {
      const opportunityId = opportunity._id || opportunity.id || "";
      const source = compact ? "opportunity_page" : "opportunity_card";
      return (
        <button
          type="button"
          className={`opportunity-secondary-button resume-tailor-cta${detailAction ? " opportunity-detail-resume-action" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            setResumeDiscoveryAttribution({ source, pageContext: source, opportunityId });
            trackResumeDiscovery("resume_discovery_clicked", {
              source, pageContext: source, opportunityId, planId: "darbak_resume",
              userState: "non_subscriber",
            });
            navigate(getResumeLandingPath({ source, pageContext: source, opportunityId }));
          }}
        >
          <span>{detailAction ? "شاهد سيرتي بدربك" : "جهّز سيرتك لهذه الفرصة"}</span>
          {!compact && <small>شوف نموذج السيرة والتخصيص قبل التقديم.</small>}
        </button>
      );
    }
    if (opportunity && !resumeDiscovery.hasMaster) {
      return (
        <button type="button" className={`opportunity-secondary-button resume-tailor-cta${detailAction ? " opportunity-detail-resume-action" : ""}`} onClick={(event) => {
          event.stopPropagation();
          trackResumeDiscovery("resume_discovery_clicked", {
            source: compact ? "opportunity_page" : "opportunity_card",
            pageContext: "resume_not_built", opportunityId: opportunity._id || opportunity.id || "",
            userState: "resume_not_built", planId: "darbak_resume",
          });
          navigate("/my-resume");
        }}><span>{detailAction ? "شاهد سيرتي بدربك" : "ابدأ بناء سيرتي"}</span></button>
      );
    }
    const contact = getGuideOrganizationContactPreview(organization || {});
    const includesApplicationPack = Boolean(opportunity?._id || opportunity?.id) ||
      contact.type === "email" ||
      contact.type === "link";

    return (
      <button
        type="button"
        className={`opportunity-secondary-button resume-tailor-cta${detailAction ? " opportunity-detail-resume-action" : ""}`}
        onClick={(event) => {
          event?.stopPropagation();
          if (opportunity) trackResumeDiscovery("resume_discovery_clicked", {
            source: compact ? "opportunity_page" : "opportunity_card",
            pageContext: "tailoring", opportunityId: opportunity._id || opportunity.id || "",
            userState: getResumeDiscoveryUserState(resumeDiscovery), planId: "darbak_resume",
          });
          requestResumeTailorFromCard({ opportunity, organization });
        }}
      >
        <span>{opportunity ? "خصص سيرتك لهذه الفرصة" : "✨ خلّ دربك يجهّز تقديمك"}</span>
        {!compact && (
          <small>
            {includesApplicationPack
              ? "سيرة مخصصة + خطاب تقديم + رسالة إيميل"
              : "سيرة مخصصة للجهة"}
          </small>
        )}
      </button>
    );
  };

  const trackTrainingShareAction = (action, itemType, metadata = {}) => {
    trackEvent("share_item_clicked", {
      major: selectedSpecialty,
      city,
      metadata: {
        action,
        itemType,
        selectedSpecialtyLabel,
        ...metadata,
      },
    });
  };

  const renderSuggestedOrganizationCard = (organization) => {
    const savedOrganizationId = `suggested-organization:${normalizeName(
      organization.name
    )}`;
    const organizationUrl = organization.url || organization.sourceUrl || "";
    const organizationResolvedUrl =
      organizationUrl || resolveOrganizationHomepageUrl(organization.name);
    const specialtyPreview = getGuideSpecialtyPreview(
      organization,
      selectedSpecialtyLabel
    );
    const locationText = getGuideOrganizationLocationText(organization);
    const contactPreview = getGuideOrganizationContactPreview(organization);
    const isContactPreviewLocked =
      contactPreview.sensitive && !canViewGuideContacts;
    const contactPreviewValue = isContactPreviewLocked
      ? getLockedContactPreviewValue(contactPreview.type)
      : contactPreview.value;

    return (
      <article
        className="finder-result-card suggested-target-card"
        key={`${organization.name}-${organization.url || organization.id || ""}`}
        style={{
          background: "var(--app-surface)",
          border: "1px solid var(--app-border)",
          borderRadius: "15px",
          padding: "14px",
          display: "grid",
          gap: "10px",
          position: "relative",
        }}
      >
        <div className="card-quick-actions">
          <button
            type="button"
            className={`save-item-button ${
              savedItemIds.has(savedOrganizationId) ? "is-saved" : ""
            }`}
            onClick={(event) =>
              handleSaveTrainingItem(event, {
                id: savedOrganizationId,
                type: "suggested-organization",
                title: organization.name,
                subtitle: "اقتراح جهة",
                organizationName: organization.name,
                meta: selectedSpecialtyLabel || city || "",
                url: organizationUrl || buildTrainingFinderSharePath(),
              })
            }
            aria-label={
              savedItemIds.has(savedOrganizationId)
                ? "إزالة الجهة من المحفوظات"
                : "حفظ الجهة"
            }
            title={savedItemIds.has(savedOrganizationId) ? "محفوظة" : "حفظ الجهة"}
          >
            {savedItemIds.has(savedOrganizationId) ? "♥ محفوظة" : "♡ حفظ"}
          </button>
          <ShareButton
            buttonLabel="مشاركة صديق"
            title={`جهة مقترحة في دربك: ${organization.name}`}
            text={`شوف هذه الجهة المقترحة في دربك: ${organization.name}.`}
            url={buildTrainingFinderSharePath()}
            onShareAction={(action) =>
              trackTrainingShareAction(action, "suggested-organization", {
                organizationName: organization.name,
                sourceLabel: organization.sourceLabel || "",
              })
            }
          />
        </div>
        <div
          className="suggested-card-head"
          style={{
            display: "grid",
            gridTemplateColumns: "42px minmax(0, 1fr)",
            gap: "10px",
            alignItems: "start",
          }}
        >
          <OrganizationLogo
            name={organization.name}
            url={organizationResolvedUrl}
            entity={organization}
            imageUrls={[organizationResolvedUrl]}
          />
          <div>
            <div
              className="suggested-card-title-row"
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "8px",
                alignItems: "start",
                marginBottom: "5px",
              }}
            >
              <h3
                style={{
                  margin: 0,
                  color: "var(--app-brand)",
                  fontSize: "17px",
                  lineHeight: 1.4,
                }}
              >
                {organization.name}
              </h3>
              <span className="suggested-organization-source">اقتراح</span>
            </div>
            <p
              style={{
                margin: 0,
                color: "var(--app-text-soft)",
                fontSize: "12px",
                lineHeight: 1.7,
              }}
            >
              {organization.sector || "جهة مقترحة"}
            </p>
          </div>
        </div>

        <div className="finder-card-info">
          <p
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: "10px",
              margin: 0,
              color: "var(--app-text-soft)",
              fontSize: "12px",
              lineHeight: 1.6,
            }}
          >
            <span style={{ color: "var(--app-muted)" }}>المدينة</span>
            <strong
              style={{
                color: "var(--app-brand)",
                fontWeight: "800",
                textAlign: "left",
              }}
            >
              {locationText}
            </strong>
          </p>
          <p
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: "10px",
              margin: 0,
              color: "var(--app-text-soft)",
              fontSize: "12px",
              lineHeight: 1.6,
            }}
          >
            <span style={{ color: "var(--app-muted)" }}>التخصصات</span>
            <strong
              style={{
                color: "var(--app-text)",
                fontWeight: "800",
                textAlign: "left",
                overflowWrap: "anywhere",
              }}
            >
              {specialtyPreview}
            </strong>
          </p>
          <p className="guide-contact-preview-row">
            <span>{contactPreview.label}</span>
            <strong
              className={`guide-contact-preview-value${
                isContactPreviewLocked ? " is-locked" : ""
              }`}
              title={
                isContactPreviewLocked
                  ? "متاح لمشتركي دربك+"
                  : contactPreview.value
              }
            >
              {contactPreviewValue}
            </strong>
            {isContactPreviewLocked && (
              <em className="guide-contact-preview-badge">دربك+</em>
            )}
          </p>
          {getGuideOrganizationPublicNote(organization) && <p
            style={{
              margin: 0,
              color: "var(--app-text-soft)",
              fontSize: "12px",
              lineHeight: 1.75,
            }}
          >
            {getGuideOrganizationPublicNote(organization)}
          </p>}
        </div>
        <div className="finder-card-actions">
          {renderResumeTailorCta({ organization })}
          <button
            type="button"
            className="opportunity-secondary-button"
            onClick={() => openGuideOrganizationDetails(organization)}
          >
            ابدأ التقديم
          </button>
        </div>
      </article>
    );
  };

  const openOpportunityPremiumBanner = () => {
    trackEvent("premium_where_to_train_opportunities_banner_clicked", {
      major: selectedSpecialtyLabel,
      city,
      resultsCount: visibleOpportunities.length,
      metadata: {
        selectedSpecialty,
        source: "where_to_train_opportunities_banner",
      },
    });
  };

  const trackTelegramChannelClick = (source) => {
    trackEvent("telegram_channel_clicked", {
      major: selectedSpecialtyLabel,
      city,
      resultsCount: visibleOpportunities.length,
      metadata: {
        selectedSpecialty,
        source,
      },
    });
  };

  const renderTelegramChannelBanner = () => (
    <aside className="telegram-channel-banner" aria-label="قناة دربك في تيليجرام">
      <div className="telegram-channel-copy">
        <span aria-hidden="true">🔔</span>
        <span>توصلك الفرص الجديدة؟ تابع قناة دربك</span>
      </div>
      <a
        href={TELEGRAM_CHANNEL_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackTelegramChannelClick("where_to_train_banner")}
      >
        انضم
      </a>
    </aside>
  );

  const renderOpportunityPremiumBanner = () => (
    <aside
      className="opportunity-plus-inline-banner"
      aria-label="إعلان دربك بلس للفرص"
      style={{ gridColumn: "1 / -1" }}
    >
      <div className="opportunity-plus-inline-copy">
        <span>تبغى وصول أسرع للفرص؟ استفد من دربك+</span>
      </div>
      <Link
        to={buildSubscribePath("where_to_train_opportunities_banner", {
          planId: "darbak_plus",
        })}
        className="opportunity-plus-inline-cta"
        onClick={(event) => {
          event.preventDefault();
          openOpportunityPremiumBanner();
          startSubscriptionFlow({ planId: "darbak_plus", source: "where_to_train_opportunities_banner", returnTo: `${location.pathname}${location.search}`, navigate });
        }}
        aria-label="افتح باقات دربك بلس لعرض فرصك المناسبة"
      >
        اعرف أكثر
      </Link>
      <button
        type="button"
        className="opportunity-promo-dismiss"
        aria-label="إخفاء إعلان دربك+"
        onClick={() => {
          window.sessionStorage.setItem(OPPORTUNITY_PROMO_DISMISSED_KEY, "1");
          setShowOpportunityPromo(false);
        }}
      >
        ×
      </button>
    </aside>
  );

  return (
    <main
      className="where-to-train-page"
      style={{
        width: "100%",
        minHeight: "70vh",
        direction: "rtl",
        fontFamily: pageFont,
        color: "var(--app-text)",
      }}
    >
      <section
        style={{
          width: "min(100%, 980px)",
          margin: "0 auto",
          display: "grid",
          gap: "18px",
        }}
      >
        <header style={{ textAlign: "center" }}>
          <h1
            style={{
              margin: 0,
              color: "var(--app-text)",
              fontSize: "clamp(28px, 4vw, 44px)",
              lineHeight: 1.35,
            }}
          >
            {routeSpecialty || routeCity
              ? `جهات تدريب ${routeSpecialty || "مناسبة"}${
                  routeCity ? ` في ${routeCity}` : ""
                }`
              : "وين أتدرب؟"}
          </h1>
          <p
            style={{
              margin: "12px auto 0",
              maxWidth: "650px",
              color: "var(--app-text-soft)",
              lineHeight: 1.8,
              fontSize: "15px",
            }}
          >
            {routeSpecialty || routeCity
              ? "شاهد الجهات والفرص والتجارب المقترحة بناءً على اختياراتك، ثم وسّع البحث أو غيّر المدينة والتخصص من الفلاتر."
              : "اكتشف فرص التدريب المناسبة لك"}
          </p>
        </header>

        <form
          id="training-finder-form"
          onSubmit={fetchTrainingTargets}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr)) auto auto",
            gap: "10px",
            alignItems: "end",
            background: "var(--app-surface)",
            border: "1px solid var(--app-border)",
            borderRadius: "16px",
            padding: "14px",
          }}
          className="training-finder-form"
        >
          <label className="training-search-field training-query-field">
            <input
              aria-label="ابحث عن فرصة أو جهة"
              value={organizationQuery}
              onChange={(event) => {
                setOrganizationQuery(event.target.value);
                setShowSearchInsightModal(false);
              }}
              placeholder="ابحث عن فرصة أو جهة..."
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "12px",
                border: "1px solid var(--app-border)",
                background: "var(--app-input-bg)",
                color: "var(--app-text)",
                fontFamily: "inherit",
                boxSizing: "border-box",
              }}
            />
          </label>
          <label
            className="training-search-field training-specialty-field"
            style={{ display: "grid", gap: "7px", color: "var(--app-text-soft)", fontSize: "13px" }}
          >
            التخصص
            <span className="training-autocomplete">
              <input
                value={specialtyInput}
                onFocus={() => setShowSpecialtySuggestions(true)}
                onBlur={() =>
                  window.setTimeout(
                    () => setShowSpecialtySuggestions(false),
                    120
                  )
                }
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setSpecialtyInput(nextValue);
                  if (!nextValue.trim()) {
                    setSelectedSpecialty("");
                  }
                  setShowSpecialtySuggestions(true);
                  setShowSearchInsightModal(false);
                }}
                placeholder="اكتب تخصصك أو اختره"
                style={{
                  width: "100%",
                  padding: "12px",
                  borderRadius: "12px",
                  border: "1px solid var(--app-border)",
                  background: "var(--app-input-bg)",
                  color: "var(--app-text)",
                  fontFamily: "inherit",
                }}
              />
              {showSpecialtySuggestions && specialtySuggestionOptions.length > 0 && (
                <span className="training-specialty-suggestions">
                  {specialtyInput && (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setSelectedSpecialty("");
                        setSpecialtyInput("");
                        setShowSpecialtySuggestions(false);
                        setShowSearchInsightModal(false);
                      }}
                    >
                      كل التخصصات
                    </button>
                  )}
                  {specialtySuggestionOptions.map((specialization) => (
                    <button
                      key={specialization.value}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setSelectedSpecialty(specialization.value);
                        setSpecialtyInput(specialization.value);
                        setShowSpecialtySuggestions(false);
                        setShowSearchInsightModal(false);
                      }}
                    >
                      <strong>{specialization.label}</strong>
                      {specialization.categories?.[0] && (
                        <small>{specialization.categories[0]}</small>
                      )}
                    </button>
                  ))}
                </span>
              )}
            </span>
          </label>

          <label
            className="training-search-field"
            style={{ display: "grid", gap: "7px", color: "var(--app-text-soft)", fontSize: "13px" }}
          >
            المدينة
            <select
              value={city}
              onChange={(event) => {
                setCity(event.target.value);
                setShowSearchInsightModal(false);
              }}
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "12px",
                border: "1px solid var(--app-border)",
                background: "var(--app-input-bg)",
                color: "var(--app-text)",
                fontFamily: "inherit",
              }}
            >
              <option value="">كل المدن والمناطق</option>
              <optgroup label="المناطق الرئيسية">
                {regionOptions.map((region) => (
                  <option key={region.value} value={region.value}>
                    {region.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="المدن">
                {cityOptions.map((cityName) => (
                  <option key={cityName} value={cityName}>
                    {cityName}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          <button
            type="submit"
            disabled={loading}
            style={{
              background: "var(--app-brand)",
              color: "#07100e",
              border: "none",
              borderRadius: "12px",
              padding: "13px 20px",
              cursor: loading ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              fontWeight: "900",
              whiteSpace: "nowrap",
              boxShadow: "0 0 14px var(--app-brand-border)",
            }}
          >
            {loading ? "جاري البحث..." : "ابحث"}
          </button>
          {(selectedSpecialty || city || organizationQuery) && (
            <button
              type="button"
              onClick={clearDiscoveryFilters}
              style={{
                background: "transparent",
                color: "var(--app-text-soft)",
                border: "1px solid var(--app-border)",
                borderRadius: "12px",
                padding: "13px 14px",
                cursor: "pointer",
                fontFamily: "inherit",
                fontWeight: "800",
                whiteSpace: "nowrap",
              }}
            >
              عرض كل الفرص
            </button>
          )}
        </form>

        {!canViewGuideContacts && showOpportunityPromo && renderOpportunityPremiumBanner()}
        {renderTelegramChannelBanner()}
        <div id="where-to-train-tools" className="where-to-train-tools" aria-label="أدوات الصفحة" />

        <div className="opportunity-filter-bar" aria-label="فلاتر الفرص">
          <div className="opportunity-filter-groups">
            {opportunityQuickFilters.map((filter) => (
              <button
                key={`${filter.key}-${filter.value}`}
                type="button"
                className={`opportunity-filter-chip${
                  opportunityFilters[filter.key] === filter.value
                    ? " is-active"
                    : ""
                }`}
                onClick={() => updateOpportunityFilter(filter.key, filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {hasActiveOpportunityFilters && (
            <button
              type="button"
              className="opportunity-filter-reset"
              onClick={resetOpportunityFilters}
            >
              مسح
            </button>
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
            background: "var(--app-card)",
            border: "1px solid var(--app-border)",
            borderRadius: "14px",
            padding: "12px 14px",
            textAlign: "right",
          }}
        >
          <div style={{ display: "grid", gap: "3px", minWidth: 0 }}>
            <strong
              style={{
                color: "var(--app-text)",
                fontSize: "15px",
                lineHeight: 1.5,
              }}
            >
              تعرف فرصة تدريب؟ أرسلها لدربك
            </strong>
            <span
              style={{
                color: "var(--app-text-soft)",
                fontSize: "12.5px",
                lineHeight: 1.7,
              }}
            >
              تظهر للطلاب بعد مراجعتها والتأكد من تفاصيلها.
            </span>
          </div>
          <button
            type="button"
            onClick={openOpportunityRequestModal}
            style={{
              background: "var(--app-brand)",
              color: "#07100e",
              border: "none",
              borderRadius: "12px",
              padding: "10px 14px",
              cursor: "pointer",
              fontFamily: "inherit",
              fontWeight: "900",
              whiteSpace: "nowrap",
            }}
          >
            + أضف فرصة
          </button>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              margin: 0,
              color: "#fecdd3",
              textAlign: "center",
              background: "rgba(244,63,94,0.08)",
              border: "1px solid rgba(244,63,94,0.18)",
              borderRadius: "12px",
              padding: "10px",
            }}
          >
            {error}
            {opportunityRetry && (
              <button type="button" onClick={opportunityRetry} style={{ marginInlineStart: 12, padding: "8px 12px", font: "inherit", color: "inherit", background: "transparent", border: "1px solid currentColor", borderRadius: 8, cursor: "pointer" }}>
                إعادة المحاولة
              </button>
            )}
          </div>
        )}

        {showResultsPanel && (
          <nav
            className="training-results-tabs"
            aria-label="تصنيف نتائج وين أتدرب"
          >
            {resultTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveResultsTab(tab.key)}
                className={`training-results-tab${
                  activeResultsTab === tab.key ? " is-active" : ""
                }`}
              >
                <span>{tab.label}</span>
                <strong>
                  {opportunitiesLoading && tab.key === "opportunities" ? (
                    "..."
                  ) : (
                    <AnimatedCount value={tab.count} suffix="+" />
                  )}
                </strong>
              </button>
            ))}
          </nav>
        )}

        {showResultsPanel && activeResultsTab === "opportunities" && (
          <section
            style={{
              display: "grid",
              gap: "12px",
              textAlign: "right",
            }}
          >
            <AutoApplyPromo placement="where_to_train" />
            {hasPersonalizationContext && (
              <div className="training-selected-filters" aria-label="اختياراتك الحالية">
                <span>
                  اختياراتك: {[selectedSpecialtyLabel, city].filter(Boolean).join(" · ")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const form = document.getElementById("training-finder-form");
                    form?.scrollIntoView?.({ behavior: "smooth", block: "start" });
                    form?.querySelector("input[aria-label='ابحث عن فرصة أو جهة']")?.focus();
                  }}
                >
                  تغيير
                </button>
              </div>
            )}
            {visibleOpportunities.length === 0 &&
            !showSuggestionsWithOpportunities &&
            !opportunitiesLoading ? (
              <p
                style={{
                  margin: 0,
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  lineHeight: 1.8,
                  background: "var(--app-card)",
                  border: "1px solid var(--app-border)",
                  borderRadius: "12px",
                  padding: "12px",
                }}
              >
                ما لقينا فرصة مطابقة تمامًا، جرّب كلمة أقصر أو تخصص قريب.
                {hasActiveOpportunityFilters
                  ? " جرّب تخفيف الفلاتر أو اختيار مدينة أوسع."
                  : ""}
              </p>
            ) : (
              <>
              {visibleOpportunities.length > 0 && (
              <>
              {showOpportunitySections &&
                !showCityClarity &&
                opportunityTierCounts[1] === 0 &&
                opportunityTierCounts[2] > 0 && (
                <p
                  style={{
                    margin: 0,
                    color: "var(--app-text-soft)",
                    fontSize: "13px",
                    lineHeight: 1.7,
                  }}
                >
                  ما لقينا فرصة مطابقة تمامًا الآن، لكن هذه أقرب الفرص لك.
                </p>
              )}
              {showCityClarity && exactCityCount === 0 && (
                <p className="training-city-explanation">
                  <strong>ما لقينا فرصة مطابقة في {city} حاليًا</strong>
                  <span>
                    {otherCityOpportunities.length
                      ? selectedSpecialty
                        ? "لكن عندنا فرص قريبة من تخصصك في مدن أخرى."
                        : "لكن عندنا فرصًا في مدن أخرى."
                      : "لكن عندنا فرصًا أخرى قد تناسب اختيارك."}
                  </span>
                </p>
              )}
              <div
                className="finder-card-grid opportunities-grid"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "10px",
                }}
              >
                {opportunityDisplayItems.map((opportunity, index) => {
                  if (opportunity._tierTwoDisclosure) {
                    return (
                      <div key="tier-two-city-disclosure" style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: "8px", padding: "4px 2px" }}>
                        {visibleTierTwoCount < opportunityTierCounts[2] && (
                          <button
                            type="button"
                            onClick={() => setTierTwoDisclosure({
                              key: tierTwoSelectionKey,
                              count: Math.min(visibleTierTwoCount + TIER_TWO_PAGE_SIZE, opportunityTierCounts[2]),
                            })}
                            style={{ background: "var(--app-card)", color: "var(--app-text)", border: "1px solid var(--app-border)", borderRadius: "10px", padding: "8px 12px", font: "inherit", fontSize: "13px", cursor: "pointer" }}
                          >
                            عرض المزيد من الفرص ({opportunityTierCounts[2] - visibleTierTwoCount})
                          </button>
                        )}
                        {visibleTierTwoCount > TIER_TWO_PAGE_SIZE && (
                          <button
                            type="button"
                            onClick={() => setTierTwoDisclosure({ key: tierTwoSelectionKey, count: TIER_TWO_PAGE_SIZE })}
                            style={{ background: "transparent", color: "var(--app-text-soft)", border: "1px solid var(--app-border)", borderRadius: "10px", padding: "8px 12px", font: "inherit", fontSize: "13px", cursor: "pointer" }}
                          >
                            عرض أقل
                          </button>
                        )}
                      </div>
                    );
                  }
                  if (opportunity._cityClarityHeader) {
                    return (
                      <div key="other-city-opportunities" className="training-other-cities-heading">
                        <div>
                          <h2>فرص في مدن أخرى</h2>
                          <p>خيارات إضافية خارج مدينتك، وقد تناسب تخصصك.</p>
                        </div>
                        {(showOtherCityOpportunities || otherCityOpportunities.length > initialOtherCityCount) && (
                          <button
                            type="button"
                            aria-expanded={showOtherCityOpportunities}
                            onClick={() => setShowOtherCityOpportunities((shown) => !shown)}
                          >
                            {showOtherCityOpportunities
                              ? "إخفاء فرص المدن الأخرى"
                              : `عرض ${otherCityOpportunities.length - initialOtherCityCount} فرصة في مدن أخرى`}
                          </button>
                        )}
                      </div>
                    );
                  }
                  const personalization = getOpportunityPersonalization({
                    opportunity,
                    specialty: selectedSpecialtyLabel,
                    majorCategories: selectedMajorCategories,
                    city,
                  });
                  const localIndex = showCityClarity ? localOpportunities.indexOf(opportunity) : -1;
                  const previousOpportunity = showCityClarity
                    ? (localIndex > 0 ? localOpportunities[localIndex - 1] : null)
                    : (index > 0 ? renderedOpportunities[index - 1] : null);
                  const previousTier = previousOpportunity
                    ? getOpportunityPersonalizationTier({
                      opportunity: previousOpportunity,
                      specialty: selectedSpecialtyLabel,
                      majorCategories: selectedMajorCategories,
                      city,
                    })
                    : 0;
                  const startsSection = showOpportunitySections &&
                    (!showCityClarity || localIndex >= 0) &&
                    personalization.tier !== previousTier;
                  const applicationState = getOpportunityApplicationState(
                    opportunity.deadline,
                    opportunity.status
                  );
                  const adLabel = advertisementLabel(opportunity);
                  const opportunityLogoUrl =
                    opportunity.applicationUrl ||
                    opportunity.sourceUrl ||
                    resolveOrganizationHomepageUrl(opportunity.organizationName);
                  const savedOpportunityId = `opportunity:${opportunity._id}`;
                  const opportunityFreshnessLabel =
                    getOpportunityFreshnessLabel(opportunity);

                  return (
                    <React.Fragment
                      key={
                        opportunity._id ||
                        opportunity.id ||
                        `${opportunity.organizationName}-${index}`
                      }
                    >
                    {startsSection && (
                      <div
                        style={{
                          gridColumn: "1 / -1",
                          display: "grid",
                          gap: "3px",
                          padding: index > 0 ? "12px 2px 2px" : "4px 2px 2px",
                          borderTop: index > 0 ? "1px solid var(--app-border)" : "none",
                        }}
                      >
                        <h2
                          style={{
                            margin: 0,
                            color: "var(--app-text)",
                            fontSize: "18px",
                            lineHeight: 1.5,
                          }}
                        >
                          {showCityClarity && personalization.tier === 1
                            ? `فرص تناسبك في ${city}`
                            : OPPORTUNITY_TIER_SECTIONS[personalization.tier][0]}
                        </h2>
                        <p
                          style={{
                            margin: 0,
                            color: "var(--app-text-soft)",
                            fontSize: "12.5px",
                            lineHeight: 1.7,
                          }}
                        >
                          {showCityClarity && personalization.tier === 1
                            ? "الأقرب لتخصصك ومدينتك."
                            : OPPORTUNITY_TIER_SECTIONS[personalization.tier][1]}
                        </p>
                      </div>
                    )}
                    <article
                      className="finder-result-card suggested-target-card opportunity-card"
                      onClick={() => openOpportunityDetails(opportunity)}
                      tabIndex={0}
                      aria-label={`تفاصيل ${opportunity.title || "فرصة تدريب"}`}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault();
                          openOpportunityDetails(opportunity);
                        }
                      }}
                      style={{
                        background: "var(--app-surface)",
                        border: "1px solid var(--app-border)",
                        borderRadius: "15px",
                        padding: "14px",
                        display: "grid",
                        gap: "10px",
                        position: "relative",
                        cursor: "pointer",
                      }}
                    >
                      <div className="card-quick-actions">
                        <button
                          type="button"
                          className={`save-item-button ${
                            savedItemIds.has(savedOpportunityId) ? "is-saved" : ""
                          }`}
                          onClick={(event) =>
                            handleSaveTrainingItem(event, {
                              id: savedOpportunityId,
                              type: "opportunity",
                              title: opportunity.title || "فرصة تدريب",
                              subtitle: opportunity.organizationName,
                              organizationName: opportunity.organizationName,
                              meta: getOpportunityCityText(opportunity) || city || "",
                              updatedAt: getOpportunityUpdateTimestamp(opportunity),
                              url: buildOpportunityDetailPath(opportunity),
                              analyticsMetadata: {
                                opportunityId: opportunity._id,
                                opportunityTitle: opportunity.title || "",
                                organizationName: opportunity.organizationName || "",
                              },
                            })
                          }
                          aria-label={
                            savedItemIds.has(savedOpportunityId)
                              ? "إزالة الفرصة من المحفوظات"
                              : "حفظ الفرصة"
                          }
                          title={
                            savedItemIds.has(savedOpportunityId)
                              ? "محفوظة"
                              : "حفظ الفرصة"
                          }
                        >
                          {savedItemIds.has(savedOpportunityId)
                            ? "♥"
                            : "♡"}
                        </button>
                        <ShareButton
                          compact
                          buttonLabel="مشاركة صديق"
                          title={opportunity.title || "فرصة تدريب من دربك"}
                          text={`شوف هذه الفرصة في دربك: ${
                            opportunity.organizationName || opportunity.title || "فرصة تدريب"
                          }`}
                          url={buildOpportunityDetailPath(opportunity)}
                          onShareAction={(action) =>
                            trackTrainingShareAction(action, "opportunity", {
                              opportunityId: opportunity._id || "",
                              opportunityTitle: opportunity.title || "",
                              organizationName: opportunity.organizationName || "",
                            })
                          }
                        />
                      </div>
                      <div
                        className="suggested-card-head opportunity-card-head is-organization-first"
                        style={{
                          display: "grid",
                          gridTemplateColumns: "42px minmax(0, 1fr)",
                          gap: "10px",
                          alignItems: "start",
                          minWidth: 0,
                        }}
                      >
                        {adLabel && <OpportunityAdvertisingImpression opportunity={opportunity} />}
                        <OrganizationLogo
                          name={opportunity.organizationName}
                          url={opportunityLogoUrl}
                          imageUrl={opportunity.logoUrl}
                          entity={opportunity}
                          allowGeneratedLogo={false}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            className="suggested-card-title-row"
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: "8px",
                              alignItems: "start",
                              marginBottom: "5px",
                            }}
                          >
                            <h3 className="opportunity-organization-name">
                              {opportunity.organizationName || "جهة تدريب"}
                            </h3>
                            <div className="opportunity-card-badges">
                              {opportunity.trainingMode === "remote" && !hasPersonalizationContext && (
                                <span className="opportunity-audience-badge">
                                  عن بعد
                                </span>
                              )}
                              {(adLabel || opportunity.featured) && (
                                <span className="opportunity-featured-badge">
                                  {adLabel || "مميزة"}
                                </span>
                              )}
                              {!adLabel && !opportunity.featured && applicationState.tone !== "closed" && (
                                <span className={`opportunity-status ${applicationState.tone}`}>
                                  {applicationState.label}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="opportunity-card-title">
                            {getOpportunityCardTitle(opportunity.title)}
                          </p>
                          {(getOpportunityCityText(opportunity) || (showCityClarity && personalization.locationMatch === "REMOTE")) && (
                            <p
                              className="opportunity-card-city"
                              style={{
                                display: "flex",
                                gap: "5px",
                                margin: "4px 0 0",
                                color: "var(--app-muted)",
                                fontSize: "12px",
                                fontWeight: "700",
                                lineHeight: 1.5,
                              }}
                            >
                              <span>
                                {showCityClarity && personalization.locationMatch === "REMOTE"
                                  ? "عن بُعد"
                                  : getOpportunityCityText(opportunity)}
                                {showCityClarity && personalization.locationMatch === "OTHER_CITY"
                                  ? " · مدينة أخرى"
                                  : ""}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      <p className="opportunity-card-majors">
                        {(opportunity.specialties?.length ? opportunity.specialties : opportunity.majorCategories || [])
                          .slice(0, 2).join(" • ") || "جميع التخصصات"}
                        {(opportunity.specialties?.length || opportunity.majorCategories?.length || 0) > 2
                          ? ` +${(opportunity.specialties?.length || opportunity.majorCategories?.length) - 2}`
                          : ""}
                      </p>
                      {opportunity.deadline && applicationState.tone !== "closed" && formatOpportunityDate(opportunity.deadline) && (
                        <p className="opportunity-card-deadline">
                          آخر موعد للتقديم: {formatOpportunityDate(opportunity.deadline)}
                        </p>
                      )}
                      {personalization.labels.length > 0 && (
                        <p className="opportunity-card-meta" aria-label="سبب ظهور الفرصة">
                          {personalization.labels.join(" • ")}
                        </p>
                      )}
                      {(getOpportunityCardStats(opportunity).length > 0 || opportunityFreshnessLabel) && (
                        <p className="opportunity-card-meta">
                          {[
                            ...getOpportunityCardStats(opportunity).map(
                              (stat) => `${formatInteractionCount(stat.value)} ${stat.label}`
                            ),
                            opportunityFreshnessLabel,
                          ].filter(Boolean).join(" • ")}
                        </p>
                      )}

                      <div
                        className="finder-card-actions opportunity-actions"
                        style={{
                          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                        }}
                      >
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openOpportunityDetails(opportunity);
                          }}
                          className="opportunity-secondary-button"
                        >
                          التفاصيل
                        </button>

                        {(opportunity.applicationUrl ||
                          opportunity.darbakApplyUrl ||
                          opportunity.hasApplicationUrl ||
                          opportunity.applicationMethod === "email") &&
                        applicationState.tone !== "closed" ? (
                          <button
                            type="button"
                            className="opportunity-apply-button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openOpportunityApplication(opportunity);
                            }}
                          >
                            {opportunity.isDarbakApplication
                              ? "قدّم مجانًا"
                              : "تقديم الآن"}
                          </button>
                        ) : applicationState.tone === "closed" ? (
                          <button
                            type="button"
                            className="opportunity-apply-button is-disabled"
                            disabled
                          >
                            مغلق
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="opportunity-apply-button is-disabled"
                            disabled
                          >
                            لا يوجد رابط
                          </button>
                        )}
                      </div>
                    </article>
                    {!showCityClarity && showOpportunitySections && personalization.tier === 2 &&
                      (index === renderedOpportunities.length - 1 ||
                        getOpportunityPersonalizationTier({
                          opportunity: renderedOpportunities[index + 1],
                          specialty: selectedSpecialtyLabel,
                          majorCategories: selectedMajorCategories,
                          city,
                        }) !== 2) && opportunityTierCounts[2] > TIER_TWO_PAGE_SIZE && (
                      <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: "8px", padding: "4px 2px" }}>
                        {visibleTierTwoCount < opportunityTierCounts[2] && (
                          <button
                            type="button"
                            onClick={() => setTierTwoDisclosure({
                              key: tierTwoSelectionKey,
                              count: Math.min(visibleTierTwoCount + TIER_TWO_PAGE_SIZE, opportunityTierCounts[2]),
                            })}
                            style={{ background: "var(--app-card)", color: "var(--app-text)", border: "1px solid var(--app-border)", borderRadius: "10px", padding: "8px 12px", font: "inherit", fontSize: "13px", cursor: "pointer" }}
                          >
                            عرض المزيد من الفرص ({opportunityTierCounts[2] - visibleTierTwoCount})
                          </button>
                        )}
                        {visibleTierTwoCount > TIER_TWO_PAGE_SIZE && (
                          <button
                            type="button"
                            onClick={() => setTierTwoDisclosure({ key: tierTwoSelectionKey, count: TIER_TWO_PAGE_SIZE })}
                            style={{ background: "transparent", color: "var(--app-text-soft)", border: "1px solid var(--app-border)", borderRadius: "10px", padding: "8px 12px", font: "inherit", fontSize: "13px", cursor: "pointer" }}
                          >
                            عرض أقل
                          </button>
                        )}
                      </div>
                    )}
                    </React.Fragment>
                  );
                })}
              </div>
              </>
              )}

              {showSuggestionsWithOpportunities && !opportunitiesLoading && (
                <section
                  className="opportunity-inline-suggestions"
                  style={{
                    display: "grid",
                    gap: "12px",
                    marginTop: visibleOpportunities.length > 0 ? "8px" : 0,
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "auto minmax(0, 1fr)",
                      gap: "10px",
                      alignItems: "start",
                      background: "var(--app-card)",
                      border: "1px solid var(--app-brand-border)",
                      borderRadius: "14px",
                      padding: "12px",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-grid",
                        placeItems: "center",
                        width: "32px",
                        height: "32px",
                        borderRadius: "999px",
                        background: "var(--app-brand-soft)",
                        border: "1px solid var(--app-brand-border)",
                        color: "var(--app-brand)",
                        fontSize: "14px",
                        fontWeight: "900",
                      }}
                    >
                      {suggestedOrganizations.length}
                    </span>
                    <div>
                      <h2
                        style={{
                          margin: 0,
                          color: "var(--app-text)",
                          fontSize: "18px",
                          lineHeight: 1.5,
                        }}
                      >
                        اقتراحات مناسبة لتخصصك
                      </h2>
                      <p
                        style={{
                          margin: "3px 0 0",
                          color: "var(--app-muted)",
                          fontSize: "12.5px",
                          lineHeight: 1.75,
                        }}
                      >
                        جهات مقترحة حسب المدينة والتخصص أو تخصص قريب منه، مع
                        وسيلة التقديم المتاحة لكل جهة.
                      </p>
                    </div>
                  </div>

                  <div
                    className="finder-card-grid suggested-targets-grid opportunity-suggestions-grid"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                      gap: "10px",
                    }}
                  >
                    {suggestedOrganizations.map(renderSuggestedOrganizationCard)}
                  </div>
                </section>
              )}
              </>
            )}
          </section>
        )}

        {searched && !loading && !error && activeResultsTab !== "opportunities" && (
          <section style={{ display: "grid", gap: "14px" }}>
            <section
              style={{
                display: "none",
                background:
                  "linear-gradient(135deg, var(--app-brand-soft), var(--app-surface))",
                border: "1px solid var(--app-brand-border)",
                borderRadius: "16px",
                padding: "14px",
                gap: "8px",
                textAlign: "right",
              }}
            >
              <strong
                style={{
                  color: "var(--app-brand)",
                  fontSize: "15px",
                  lineHeight: 1.6,
                }}
              >
                {hasTrainingTargets
                  ? `ملخص بحثك: ${visibleTargets.length} جهة من تجارب دربك`
                  : "ملخص بحثك: جهات مقترحة كبداية مناسبة"}
              </strong>
              <p
                style={{
                  margin: 0,
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  lineHeight: 1.8,
                }}
              >
                {hasTrainingTargets
                  ? `ظهرت نتائج لتخصص ${selectedSpecialtyLabel}${
                      city ? ` في ${city}` : ""
                    } مبنية على ${totalVisibleExperienceCount} تجربة مشاركة. ${
                      visibleMethodLabels.length
                        ? `طرق التقديم المذكورة تشمل: ${visibleMethodLabels.join(
                            "، "
                          )}.`
                        : "اقرأ التجارب لمعرفة تفاصيل التقديم."
                    }`
                  : `لسه ما ظهرت تجارب مطابقة لهذا الاختيار داخل دربك، وهذا لا يقلل من تخصصك أو فرصه. نعرض لك اقتراحات تساعدك تبدأ البحث، ومع مشاركات الطلاب القادمة بتصير النتائج أدق.`}
              </p>
            </section>

            <section
              style={{
                display: activeResultsTab === "targets" ? "grid" : "none",
                gap: "14px",
                order: 1,
                paddingTop: 0,
                borderTop: "none",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto minmax(0, 1fr)",
                  gap: "12px",
                  alignItems: "start",
                  paddingTop: "4px",
                }}
              >
                <span
                  style={{
                    display: "inline-grid",
                    placeItems: "center",
                    width: "34px",
                    height: "34px",
                    borderRadius: "999px",
                    background:
                      !hasTrainingTargets
                        ? "var(--app-input-bg)"
                        : "var(--app-brand)",
                    border:
                      !hasTrainingTargets
                        ? "1px solid var(--app-brand-border)"
                        : "none",
                    color: !hasTrainingTargets ? "var(--app-brand)" : "#07100e",
                    fontSize: "16px",
                    fontWeight: "900",
                    boxShadow:
                      !hasTrainingTargets
                        ? "none"
                        : "0 0 16px var(--app-brand-border)",
                  }}
                >
                  {visibleTargets.length}
                </span>
                <div>
                  <h2
                    style={{
                      margin: 0,
                      color: "var(--app-text)",
                      fontSize: "20px",
                      lineHeight: 1.5,
                    }}
                  >
                    جهات ظهرت في تجارب دربك
                  </h2>
                  <p
                    style={{
                      margin: "4px 0 0",
                      color: "var(--app-muted)",
                      fontSize: "13px",
                      lineHeight: 1.8,
                    }}
                  >
                    جهات لها تجارب طلابية داخل دربك.
                  </p>
                </div>
              </div>

              {!hasTrainingTargets ? (
                <div
                  style={{
                    background: "var(--app-surface)",
                    border: "1px solid var(--app-border)",
                    borderRadius: "16px",
                    padding: "18px",
                    textAlign: "center",
                    color: "var(--app-text-soft)",
                    lineHeight: 1.8,
                  }}
                >
                  لا توجد تجارب مطابقة لهذا الاختيار حتى الآن.
                </div>
              ) : (
                <div
                  className="finder-card-grid training-targets-grid"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: "10px",
                  }}
                >
                  {visibleTargets.map((target) => {
                    const organizationHomepageUrl = resolveOrganizationHomepageUrl(
                      target.organizationName
                    );
                    const relatedOpportunity = opportunities.find((opportunity) =>
                      normalizeName(opportunity.organizationName) === normalizeName(target.organizationName)
                    );
                    const savedTargetId = `training-target:${normalizeName(
                      target.organizationName
                    )}`;

                    return (
                      <article
                        className="finder-result-card suggested-target-card training-target-card"
                        key={target.organizationName}
                        style={{
                          background: "var(--app-surface)",
                          border: "1px solid var(--app-border)",
                          borderRadius: "15px",
                          padding: "14px",
                          display: "grid",
                          gap: "10px",
                          position: "relative",
                        }}
                      >
                        <div className="card-quick-actions">
                          <button
                            type="button"
                            className={`save-item-button ${
                              savedItemIds.has(savedTargetId) ? "is-saved" : ""
                            }`}
                            onClick={(event) =>
                              handleSaveTrainingItem(event, {
                                id: savedTargetId,
                                type: "training-target",
                                title: target.organizationName,
                                subtitle: "جهة من تجارب دربك",
                                organizationName: target.organizationName,
                                meta: target.cities?.join("، ") || "",
                                url: `/experiences?company=${encodeURIComponent(
                                  target.organizationName
                                )}`,
                              })
                            }
                            aria-label={
                              savedItemIds.has(savedTargetId)
                                ? "إزالة الجهة من المحفوظات"
                                : "حفظ الجهة"
                            }
                            title={
                              savedItemIds.has(savedTargetId)
                                ? "محفوظة"
                                : "حفظ الجهة"
                            }
                          >
                            {savedItemIds.has(savedTargetId)
                              ? "♥ محفوظة"
                              : "♡ حفظ"}
                          </button>
                          <ShareButton
                            buttonLabel="مشاركة صديق"
                            title={`تجارب التدريب في ${target.organizationName}`}
                            text={`شوف تجارب الطلاب في ${target.organizationName} على دربك.`}
                            url={getTrainingTargetSharePath(target.organizationName)}
                            onShareAction={(action) =>
                              trackTrainingShareAction(action, "training-target", {
                                organizationName: target.organizationName,
                                experienceCount: target.count || 0,
                              })
                            }
                          />
                        </div>
                        <div
                          className="suggested-card-head"
                          style={{
                            display: "grid",
                            gridTemplateColumns: "42px minmax(0, 1fr)",
                            gap: "10px",
                            alignItems: "start",
                          }}
                        >
                          <OrganizationLogo
                            name={target.organizationName}
                            url={organizationHomepageUrl}
                          />
                          <div style={{ minWidth: 0 }}>
                          <div
                            className="suggested-card-title-row"
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: "8px",
                              alignItems: "start",
                              marginBottom: "5px",
                            }}
                          >
                            <h3
                              className="training-target-title"
                              style={{
                                margin: 0,
                                color: "var(--app-brand)",
                                fontSize: "17px",
                                lineHeight: 1.4,
                                overflowWrap: "anywhere",
                              }}
                            >
                              {target.organizationName}
                            </h3>
                            <span className="suggested-organization-source">
                              {target.count || 1} تجربة
                            </span>
                          </div>
                          <p
                            style={{
                              margin: 0,
                              color: "var(--app-text-soft)",
                              fontSize: "13px",
                            }}
                          >
                            {target.cities?.join("، ") || "مدينة غير محددة"}
                          </p>
                          </div>
                        </div>

                        <div
                          className="finder-card-info training-target-detail"
                          style={{
                            background: "var(--app-card)",
                            border: "1px solid var(--app-border)",
                            borderRadius: "12px",
                            padding: "11px",
                          }}
                        >
                          <p style={{ margin: "0 0 7px", color: "var(--app-brand)", fontWeight: "800", fontSize: "13px" }}>
                            سبق أن تدرب فيها طلاب من:
                          </p>
                          <p style={{ margin: 0, color: "var(--app-text-soft)", fontSize: "13px", lineHeight: 1.7 }}>
                            {target.majors?.length ? target.majors.join("، ") : "تخصصات غير محددة"}
                          </p>
                          <p style={{ margin: "0 0 8px", color: "var(--app-brand)", fontWeight: "800", fontSize: "13px" }}>
                            طرق الحصول على الفرصة المذكورة:
                          </p>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                            {(target.methods?.length ? target.methods : ["غير محدد"]).map((method) => (
                              <span
                                key={method}
                                style={{
                                  background: "var(--app-brand-soft)",
                                  border: "1px solid var(--app-brand-border)",
                                  color: "var(--app-text-soft)",
                                  borderRadius: "999px",
                                  padding: "6px 9px",
                                  fontSize: "12px",
                                }}
                              >
                                {method}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div
                          className="finder-card-actions training-target-actions"
                          style={{
                            display: "grid",
                            gap: "7px",
                            gridTemplateColumns: organizationHomepageUrl
                              ? "repeat(2, minmax(0, 1fr))"
                              : "1fr",
                          }}
                        >
                          <Link
                            to={{
                              pathname: "/experiences",
                              search: `?company=${encodeURIComponent(
                                target.organizationName
                              )}`,
                            }}
                            style={{ textDecoration: "none" }}
                          >
                            <button
                              type="button"
                              className="opportunity-apply-button"
                              style={{
                                width: "100%",
                              }}
                            >
                              قراءة التجارب
                            </button>
                          </Link>
                          {organizationHomepageUrl && (
                            <a
                              href={organizationHomepageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ textDecoration: "none" }}
                            >
                              <button
                                type="button"
                                className="opportunity-secondary-button"
                                style={{
                                  width: "100%",
                                }}
                              >
                                زيارة صفحة الجهة
                              </button>
                            </a>
                          )}
                          {renderResumeTailorCta({
                            opportunity: relatedOpportunity,
                            organization: target,
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {hasTrainingTargets && (
                <p
                  style={{
                    margin: "6px 0 0",
                    color: "var(--app-muted)",
                    fontSize: "13px",
                    lineHeight: 1.8,
                    textAlign: "center",
                  }}
                >
                  الجهات المعروضة مبنية على تجارب طلاب سابقة، ولا يعني ظهور
                  الجهة توفر فرصة تدريب حاليًا.
                </p>
              )}

              {false && hasTrainingTargets && suggestedOrganizations.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                    flexWrap: "wrap",
                    background:
                      "linear-gradient(90deg, var(--app-brand-soft), transparent)",
                    border: "1px solid var(--app-brand-border)",
                    borderRadius: "14px",
                    padding: "11px 13px",
                    color: "var(--app-text-soft)",
                    fontSize: "13px",
                    lineHeight: 1.8,
                  }}
                >
                  <strong style={{ color: "var(--app-brand)", fontSize: "14px" }}>
                    اقتراحات إضافية تحت النتائج
                  </strong>
                  <span>
                    إذا كانت جهات دربك كثيرة، كمل للأسفل بتلقى جهات مقترحة حسب
                    تخصصك والمدينة المختارة.
                  </span>
                </div>
              )}
            </section>

            <section
              style={{
                display: activeResultsTab === "suggestions" ? "grid" : "none",
                gap: "14px",
                order: 1,
                marginTop: 0,
                paddingTop: 0,
                borderTop: "none",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto minmax(0, 1fr)",
                  gap: "12px",
                  alignItems: "start",
                }}
              >
                <span
                  style={{
                    display: "inline-grid",
                    placeItems: "center",
                    width: "34px",
                    height: "34px",
                    borderRadius: "999px",
                    background:
                      !hasTrainingTargets
                        ? "var(--app-brand)"
                        : "var(--app-input-bg)",
                    border:
                      !hasTrainingTargets
                        ? "none"
                        : "1px solid var(--app-brand-border)",
                    color: !hasTrainingTargets ? "#07100e" : "var(--app-brand)",
                    fontSize: "16px",
                    fontWeight: "900",
                    boxShadow:
                      !hasTrainingTargets
                        ? "0 0 16px var(--app-brand-border)"
                        : "none",
                  }}
                >
                  {suggestedOrganizations.length}
                </span>
                <div>
                  <h2
                    style={{
                      margin: "0 0 5px",
                      color: "var(--app-text)",
                      fontSize: "20px",
                      lineHeight: 1.5,
                    }}
                  >
                    جهات مقترحة للتقديم
                  </h2>
                  <p
                    style={{
                      margin: 0,
                      color: "var(--app-muted)",
                      fontSize: "13px",
                      lineHeight: 1.8,
                    }}
                  >
                    جهات مقترحة حسب المدينة والتخصص أو تخصص قريب منه، وتظهر
                    تفاصيل التقديم لمشتركي دربك+.
                  </p>
                </div>
              </div>

              {suggestedOrganizations.length === 0 ? (
                <div
                  style={{
                    background: "var(--app-surface)",
                    border: "1px solid var(--app-border)",
                    borderRadius: "16px",
                    padding: "16px",
                    color: "var(--app-text-soft)",
                    lineHeight: 1.8,
                  }}
                >
                  كل الجهات المقترحة حاليًا ظهرت ضمن نتائج تجارب دربك، جرّب
                  البحث بتخصص أو مدينة أخرى.
                </div>
              ) : (
                <div
                  className="finder-card-grid suggested-targets-grid"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: "10px",
                  }}
                >
                  {suggestedOrganizations.map(renderSuggestedOrganizationCard)}
                </div>
              )}
            </section>
          </section>
        )}

        {SHOW_TRAINING_FINDER_FAQ && (
        <section
          aria-label="أسئلة شائعة عن وين أتدرب"
          style={{
            background: "var(--app-surface)",
            border: "1px solid var(--app-border)",
            borderRadius: "16px",
            padding: "16px",
            display: "grid",
            gap: "12px",
            textAlign: "right",
          }}
        >
          <div>
            <h2
              style={{
                margin: "0 0 6px",
                color: "var(--app-text)",
                fontSize: "20px",
                lineHeight: 1.5,
              }}
            >
              أسئلة شائعة
            </h2>
            <p
              style={{
                margin: 0,
                color: "var(--app-muted)",
                fontSize: "13px",
                lineHeight: 1.8,
              }}
            >
              إجابات مختصرة تساعدك تستخدم الصفحة بدون ما تربط ظهور الجهة بتوفر
              فرصة تدريب حاليًا.
            </p>
          </div>

          <div style={{ display: "grid", gap: "8px" }}>
            {visibleFaqItems.map((item) => (
              <details
                key={item.question}
                style={{
                  background: "var(--app-card)",
                  border: "1px solid var(--app-border)",
                  borderRadius: "12px",
                  padding: "10px 12px",
                  color: "var(--app-text-soft)",
                }}
              >
                <summary
                  style={{
                    cursor: "pointer",
                    color: "var(--app-brand)",
                    fontWeight: "900",
                    fontSize: "13px",
                    lineHeight: 1.7,
                  }}
                >
                  {item.question}
                </summary>
                <p
                  style={{
                    margin: "8px 0 0",
                    color: "var(--app-text-soft)",
                    fontSize: "13px",
                    lineHeight: 1.85,
                  }}
                >
                  {item.answer}
                </p>
              </details>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFaqExpanded((expanded) => !expanded)}
            style={{
              justifySelf: "center",
              background: "var(--app-input-bg)",
              color: "var(--app-brand)",
              border: "1px solid var(--app-brand-border)",
              borderRadius: "999px",
              padding: "8px 14px",
              fontFamily: "inherit",
              fontWeight: "900",
              cursor: "pointer",
            }}
          >
            {faqExpanded ? "عرض أقل" : "اقرأ المزيد"}
          </button>
        </section>
        )}
      </section>

      {showSearchInsightModal &&
        (selectedSpecialty || city || organizationQuery) &&
        searched &&
        !loading && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ملخص نتائج وين أتدرب"
          className="search-insight-overlay"
          onClick={() => setShowSearchInsightModal(false)}
        >
          <div
            className="search-insight-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="search-insight-close"
              aria-label="إغلاق ملخص النتائج"
              onClick={() => setShowSearchInsightModal(false)}
            >
              ×
            </button>
            <p className="search-insight-eyebrow">حسب نتائج بحثك</p>
            <h2>
              حصلنا لك{" "}
              <span>{searchInsightTotalOrganizations}</span>
              {" "}جهة في {searchInsightLocationLabel}
            </h2>
            <p className="search-insight-subtitle">
              اختصر عليك أسابيع بحث... وقدّم اليوم على الجهات الأقرب لاختيارك.
            </p>

            <div className="search-insight-list">
              {(visibleSearchInsightItems.length
                ? visibleSearchInsightItems
                : searchInsightItems
              ).map((item) => (
                <div className="search-insight-item" key={item.key}>
                  <span aria-hidden="true">✔</span>
                  <strong>{item.count}</strong>
                  <p>{item.label}</p>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="search-insight-action"
              onClick={openSearchInsightSubscription}
            >
              ابدأ التقديم الآن
            </button>
          </div>
        </div>
      )}

      {selectedGuideOrganization && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`تفاصيل ${
            selectedGuideOrganization.name || "جهة مقترحة"
          }`}
          onClick={closeGuideOrganizationDetails}
          className="opportunity-detail-overlay"
        >
          <div
            className="opportunity-detail-modal guide-organization-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="opportunity-detail-head">
              <OrganizationLogo
                name={selectedGuideOrganization.name}
                url={selectedGuideOrganizationLogoUrl}
                imageUrl={selectedGuideOrganization.logoUrl}
                entity={selectedGuideOrganization}
              />
              <div>
                <p className="opportunity-detail-eyebrow">اقتراح للتقديم</p>
                <h2>{selectedGuideOrganization.name}</h2>
                <p>
                  {selectedGuideOrganization.sector || "جهة تدريبية"}
                  {" - "}
                  {getGuideOrganizationLocationText(selectedGuideOrganization)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeGuideOrganizationDetails}
                aria-label="إغلاق تفاصيل الجهة"
                className="opportunity-detail-close"
              >
                ×
              </button>
            </div>

            {selectedGuideSpecialties.length > 0 && (
              <div className="guide-specialties-block">
                <strong>التخصصات المناسبة</strong>
                <div className="guide-specialties-list">
                  {selectedGuideSpecialties.map((specialty) => (
                    <span key={`${selectedGuideOrganization.id}-${specialty}`}>
                      {specialty}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {getGuideOrganizationPublicNote(selectedGuideOrganization) && (
              <p className="opportunity-detail-note guide-organization-note">
                {getGuideOrganizationPublicNote(selectedGuideOrganization)}
              </p>
            )}

            {isSelectedGuideLocked && (
              <PremiumInlineNotice
                title="باقي معلومات التقديم لهذه الجهة 👀"
                description="افتح دربك+ لرؤية إيميل أو رابط التقديم ومعلومات التواصل للجهات المناسبة لتخصصك ومدينتك."
                lockedItems={[
                  "إيميل أو رابط التقديم المباشر",
                  "معلومات التواصل مع الجهة",
                  "رابط الجهة إن توفر",
                ]}
                actionLabel="افتح تفاصيل الجهة"
                onUnlock={() =>
                  unlockGuideOrganizationDetails(selectedGuideOrganization, {
                    showGateOnLimited: true,
                  })
                }
                onSkip={closeGuideOrganizationDetails}
              />
            )}

            <div className="premium-preview-blur-wrap">
              <div
                className={`guide-contact-grid${
                  isSelectedGuideLocked ? " is-premium-preview-blurred" : ""
                }`}
              >
                <div>
                  <span>قناة التواصل</span>
                  <strong>
                    {isSelectedGuideLocked
                      ? "متاحة لمشتركي دربك+"
                      : selectedGuideEmails.length || selectedGuideUrl
                      ? getStudentContactLabel(selectedGuideOrganization)
                      : "لا توجد قناة منشورة"}
                  </strong>
                </div>
                {selectedGuideEmails.length > 0 && <div>
                  <span>الإيميل</span>
                  <strong>
                    {isSelectedGuideLocked ? "مقفلة" : selectedGuideEmails.join("، ")}
                  </strong>
                </div>}
                {selectedGuideUrl && <div>
                  <span>رابط التقديم</span>
                  <strong>{isSelectedGuideLocked ? "مقفل" : getReadableUrlHost(selectedGuideUrl)}</strong>
                </div>}
              </div>
              {isSelectedGuideLocked && (
                <span className="premium-preview-blur-label">
                  فعّل دربك+ لرؤية معلومات التواصل كاملة
                </span>
              )}
            </div>

            <div className="opportunity-detail-actions">
              <button
                type="button"
                onClick={closeGuideOrganizationDetails}
                className="opportunity-secondary-button"
              >
                إغلاق
              </button>
              {isSelectedGuideLocked ? (
                <button
                  type="button"
                  className="opportunity-apply-button"
                  onClick={() =>
                    unlockGuideOrganizationDetails(selectedGuideOrganization, {
                      showGateOnLimited: true,
                    })
                  }
                >
                  فتح معلومات التواصل
                </button>
              ) : selectedGuideUrl ? (
                <a
                  href={selectedGuideUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: "none" }}
                >
                  <button type="button" className="opportunity-apply-button">
                    زيارة صفحة الجهة
                  </button>
                </a>
              ) : (
                <button
                  type="button"
                  className="opportunity-apply-button is-disabled"
                  disabled
                >
                  لا يوجد رابط
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {selectedOpportunity && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`تفاصيل ${selectedOpportunity.organizationName || "فرصة تدريب"}`}
          onClick={closeOpportunityDetails}
          className="opportunity-detail-overlay"
        >
          <div
            className="opportunity-detail-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="opportunity-detail-head">
              <OrganizationLogo
                name={selectedOpportunity.organizationName}
                url={selectedOpportunityLogoUrl}
                imageUrl={selectedOpportunity.logoUrl}
                entity={selectedOpportunity}
                allowGeneratedLogo={false}
              />
              <div>
                <p className="opportunity-detail-eyebrow">تفاصيل الفرصة</p>
                <h2>{selectedOpportunity.organizationName}</h2>
                <p>
                  {selectedOpportunity.title}
                  {getOpportunityCityText(selectedOpportunity)
                    ? ` - ${getOpportunityCityText(selectedOpportunity)}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={closeOpportunityDetails}
                aria-label="إغلاق تفاصيل الفرصة"
                className="opportunity-detail-close"
              >
                ×
              </button>
            </div>

            <div className="opportunity-detail-meta">
              {getOpportunityFreshnessLabel(selectedOpportunity) && (
                <span className="detail-time-chip">
                  {getOpportunityFreshnessLabel(selectedOpportunity)}
                </span>
              )}
              {selectedOpportunityAudienceBadge && (
                <span
                  className={`opportunity-audience-badge ${selectedOpportunityAudienceBadge.tone}`}
                >
                  {selectedOpportunityAudienceBadge.label}
                </span>
              )}
              {selectedOpportunityStatus && (
                <span className={`opportunity-status ${selectedOpportunityStatus.tone}`}>
                  {selectedOpportunityStatus.label}
                </span>
              )}
              {(advertisementLabel(selectedOpportunity) || selectedOpportunity.featured) && (
                <span className="opportunity-featured-badge">{advertisementLabel(selectedOpportunity) || "مميزة"}</span>
              )}
              {selectedOpportunity.isDarbakApplication && (
                <span className="opportunity-featured-badge is-darbak-application">
                  قدّم عبر دربك - مجاني
                </span>
              )}
              {selectedOpportunity.deadline && (
                <span className="opportunity-deadline">
                  ينتهي: {formatOpportunityDate(selectedOpportunity.deadline)}
                </span>
              )}
            </div>

            {selectedOpportunityChips.length > 0 && (
              <div className="opportunity-chip-grid opportunity-detail-chips">
                {selectedOpportunityChips.map((chip) => (
                  <span
                    className="opportunity-chip"
                    key={`selected-${selectedOpportunity._id}-${chip.field}`}
                    title={`${chip.label}: ${chip.value}`}
                  >
                    <span aria-hidden="true">{chip.icon}</span>
                    <span>
                      {chip.label}: {chip.value}
                    </span>
                  </span>
                ))}
              </div>
            )}

            {isSelectedOpportunityLocked &&
              !selectedOpportunity.isPremiumUpsellHidden && (
                <PremiumInlineNotice
                  title={WHERE_TO_TRAIN_PREMIUM_TITLE}
                  description={WHERE_TO_TRAIN_PREMIUM_DESCRIPTION}
                  lockedItems={getOpportunityPremiumLockedItems(selectedOpportunity)}
                  actionLabel="افتح تفاصيل الفرصة"
                  onUnlock={() =>
                    openPremiumFromLockedOpportunity(selectedOpportunity)
                  }
                  onSkip={skipOpportunityPremiumNotice}
                />
              )}

            <OpportunityMajors opportunity={selectedOpportunity} />

            <div className="premium-preview-blur-wrap">
              <OpportunityDetailSections opportunity={selectedOpportunity} blurred={isSelectedOpportunityLocked} />
              {isSelectedOpportunityLocked && (
                <span className="premium-preview-blur-label">
                  التفاصيل الكاملة متاحة عبر دربك+
                </span>
              )}
            </div>

            <div className="opportunity-detail-links">
              {selectedOpportunity.sourceUrl && (
                <a
                  href={selectedOpportunity.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  عرض مصدر الفرصة
                </a>
              )}

              {selectedOpportunityRelatedTarget && (
                <Link
                  to={{
                    pathname: "/experiences",
                    search: `?company=${encodeURIComponent(
                      selectedOpportunityRelatedTarget.organizationName
                    )}`,
                  }}
                  onClick={() => setSelectedOpportunity(null)}
                >
                  عرض تجارب الجهة
                </Link>
              )}
            </div>

            <AutoApplyPromo placement="opportunity" variant="inline" />

            <div className="opportunity-detail-footer">
              <section className="opportunity-detail-resume-helper" aria-label="قبل ما تقدم">
                <strong>قبل ما تقدم</strong>
                <p>تأكد أن سيرتك مناسبة لهذه الفرصة.</p>
                {!selectedOpportunity.isDarbakApplication &&
                (selectedOpportunity.applicationUrl || selectedOpportunity.hasApplicationUrl) &&
                !resumeDiscovery.hasAccess ? (
                  <Link
                    className="opportunity-detail-resume-action"
                    to={getResumeLandingPath({ source: "external_apply", opportunityId: selectedOpportunity._id || selectedOpportunity.id || "" })}
                    onClick={() => {
                      setResumeDiscoveryAttribution({ source: "external_apply", pageContext: "opportunity_card", opportunityId: selectedOpportunity._id || selectedOpportunity.id || "" });
                      trackResumeDiscovery("resume_discovery_clicked", { source: "external_apply", pageContext: "opportunity_card", opportunityId: selectedOpportunity._id || selectedOpportunity.id || "", userState: "non_subscriber" });
                    }}
                  >شاهد سيرتي بدربك ←</Link>
                ) : renderResumeTailorCta({ opportunity: selectedOpportunity, compact: true, detailAction: true })}
              </section>

              <div className="opportunity-detail-apply">
                {(selectedOpportunity.applicationUrl || selectedOpportunity.darbakApplyUrl || selectedOpportunity.applicationMethod === "email") &&
                selectedOpportunityStatus?.tone !== "closed" ? (
                  <button
                    type="button"
                    className="opportunity-apply-button"
                    onClick={() => openOpportunityApplication(selectedOpportunity)}
                  >
                    {selectedOpportunity.isDarbakApplication
                      ? "قدّم مجانًا عبر دربك"
                      : "تقديم الآن"}
                  </button>
                ) : selectedOpportunityStatus?.tone === "closed" ? (
                  <button type="button" className="opportunity-apply-button is-disabled" disabled>مغلق</button>
                ) : (
                  <button type="button" className="opportunity-apply-button is-disabled" disabled>لا يوجد رابط تقديم</button>
                )}
              </div>

              <div className="opportunity-detail-tracker">
                <span>قدمت مسبقًا؟</span>
                <button
                  type="button"
                  className="opportunity-secondary-button"
                  disabled={savingApplicationId === (selectedOpportunity._id || selectedOpportunity.id)}
                  onClick={() => {
                    markOpportunityApplied(selectedOpportunity);
                  }}
                >
                  {appliedOpportunityIds.has(selectedOpportunity._id || selectedOpportunity.id)
                    ? "مضاف لتقديماتي ✓"
                    : savingApplicationId === (selectedOpportunity._id || selectedOpportunity.id)
                    ? "جارٍ الحفظ..."
                    : "تم التقديم ✓"}
                </button>
              </div>

              <div className="opportunity-detail-utility">
                <button
                  type="button"
                  className="opportunity-secondary-button"
                  onClick={(event) =>
                    handleSaveTrainingItem(event, {
                      id: `opportunity:${selectedOpportunity._id}`,
                      type: "opportunity",
                      title: selectedOpportunity.title || "فرصة تدريب",
                      subtitle: selectedOpportunity.organizationName,
                      organizationName: selectedOpportunity.organizationName,
                      meta: getOpportunityCityText(selectedOpportunity) || city || "",
                      updatedAt: getOpportunityUpdateTimestamp(selectedOpportunity),
                      url: buildOpportunityDetailPath(selectedOpportunity),
                      analyticsMetadata: {
                        opportunityId: selectedOpportunity._id,
                        opportunityTitle: selectedOpportunity.title || "",
                        organizationName: selectedOpportunity.organizationName || "",
                      },
                    })
                  }
                >
                  <span aria-hidden="true">{savedItemIds.has(`opportunity:${selectedOpportunity._id}`) ? "♥" : "♡"}</span>
                  {savedItemIds.has(`opportunity:${selectedOpportunity._id}`) ? "إزالة من المحفوظات" : "حفظ"}
                </button>
                <ShareButton
                  compact
                  buttonLabel="مشاركة الفرصة"
                  title={selectedOpportunity.title || "فرصة تدريب من دربك"}
                  text={`شوف هذه الفرصة في دربك: ${selectedOpportunity.organizationName || selectedOpportunity.title || "فرصة تدريب"}`}
                  url={buildOpportunityDetailPath(selectedOpportunity)}
                  onShareAction={(action) =>
                    trackTrainingShareAction(action, "opportunity", {
                      opportunityId: selectedOpportunity._id || "",
                      opportunityTitle: selectedOpportunity.title || "",
                      organizationName: selectedOpportunity.organizationName || "",
                    })
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {tailorConfirmation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="تجهيز ملف التقديم"
          onClick={() => setTailorConfirmation(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 3200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            background: "var(--app-overlay)",
            backdropFilter: "blur(8px)",
          }}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(440px, 100%)",
              display: "grid",
              gap: "14px",
              padding: "20px",
              borderRadius: "20px",
              border: "1px solid var(--app-border)",
              background: "var(--app-surface)",
              boxShadow: "0 24px 70px var(--app-shadow)",
              textAlign: "right",
            }}
          >
            <div>
              <p style={{ margin: "0 0 6px", color: "var(--app-brand)", fontSize: "13px", fontWeight: "900" }}>
                ملف تقديم للجهة
              </p>
              <h2 style={{ margin: 0, color: "var(--app-text)", fontSize: "22px", lineHeight: 1.4 }}>
                خلّ دربك يجهّز تقديمك
              </h2>
              <p style={{ margin: "7px 0 0", color: "var(--app-text-soft)", fontSize: "14px", lineHeight: 1.8 }}>
                {tailorConfirmation.opportunity?.organizationName || tailorConfirmation.organization?.name || "للجهة التي اخترتها"}
              </p>
            </div>
            <ul style={{ display: "grid", gap: "8px", margin: 0, padding: "0 18px 0 0", color: "var(--app-text)", fontSize: "14px", lineHeight: 1.7 }}>
              <li>يقرأ متطلبات الجهة</li>
              <li>يخصص السيرة</li>
              {tailorConfirmation.includesApplicationPack ? (
                <>
                  <li>يجهز خطاب التقديم</li>
                  <li>يجهز رسالة الإيميل</li>
                </>
              ) : (
                <li>يحافظ على معلوماتك كما هي</li>
              )}
              <li>يستخدم تخصيصًا واحدًا</li>
            </ul>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
              <button
                type="button"
                className="opportunity-secondary-button"
                onClick={() => setTailorConfirmation(null)}
              >
                رجوع
              </button>
              <button
                type="button"
                className="opportunity-apply-button"
                onClick={() => {
                  const context = tailorConfirmation;
                  setTailorConfirmation(null);
                  openResumeTailorFromCard(context);
                }}
              >
                ابدأ التجهيز
              </button>
            </div>
          </div>
        </div>
      )}

      {emailApplication && <EmailApplicationSheet
        opportunity={emailApplication}
        hasMasterResume={resumeDiscovery.hasMaster}
        onClose={() => setEmailApplication(null)}
        onOpenMail={openEmailClient}
      />}

      {pendingEmailApplication && !emailApplication && (
        <div className="email-application-overlay" onClick={clearPendingEmailApplication}>
          <section className="email-application-sheet email-application-confirmation" role="dialog" aria-modal="true" aria-labelledby="email-application-confirm-title" dir="rtl" onClick={(event) => event.stopPropagation()}>
            <h2 id="email-application-confirm-title">هل أرسلت طلبك؟</h2>
            <p>فتح تطبيق البريد لا يعني أن الرسالة أُرسلت. أكّد فقط بعد إرسالها بنفسك.</p>
            {error && <p role="alert">{error}</p>}
            <div className="email-application-actions">
              <button type="button" className="email-application-primary" disabled={savingApplicationId === pendingEmailApplication.id} onClick={confirmEmailApplication}>نعم، تم الإرسال</button>
              <button type="button" onClick={clearPendingEmailApplication}>ليس بعد</button>
            </div>
          </section>
        </div>
      )}

      {showApplicationTrackerIntro && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="application-tracker-intro-title"
          className="application-tracker-intro-backdrop"
          onClick={() => setShowApplicationTrackerIntro(false)}
        >
          <section
            className="application-tracker-intro"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="application-tracker-intro-title">{applicationTrackerAlreadyExists ? "هذه الفرصة موجودة بالفعل في تقديماتك." : "تمت إضافة الفرصة إلى تقديماتك."}</h2>
            <p>
              {applicationTrackerAlreadyExists ? "يمكن الرجوع لها ومتابعة حالتها من تقديماتك." : "يمكن تحديث حالتها عند وصول رد من الجهة."}
            </p>
            <div>
              <button type="button" onClick={() => navigate("/applications")}>
                فتح تقديماتي
              </button>
              <button type="button" onClick={() => setShowApplicationTrackerIntro(false)}>
                إغلاق
              </button>
            </div>
          </section>
        </div>
      )}

      {showOpportunityRequestModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="إضافة فرصة تدريب"
          onClick={() => setShowOpportunityRequestModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 3200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            background: "var(--app-overlay)",
            backdropFilter: "blur(8px)",
          }}
        >
          <form
            onSubmit={submitOpportunityRequest}
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(620px, 100%)",
              maxHeight: "88vh",
              overflowY: "auto",
              display: "grid",
              gap: "12px",
              background: "var(--app-surface)",
              border: "1px solid var(--app-border)",
              borderRadius: "20px",
              padding: "18px",
              boxShadow: "0 24px 70px var(--app-shadow)",
              textAlign: "right",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "12px",
                alignItems: "start",
              }}
            >
              <div>
                <p
                  style={{
                    margin: "0 0 6px",
                    color: "var(--app-brand)",
                    fontWeight: "900",
                    fontSize: "13px",
                  }}
                >
                  فرصة للمراجعة
                </p>
                <h2
                  style={{
                    margin: 0,
                    color: "var(--app-text)",
                    fontSize: "22px",
                    lineHeight: 1.4,
                  }}
                >
                  أرسل فرصة تدريب للطلاب
                </h2>
                <p
                  style={{
                    margin: "7px 0 0",
                    color: "var(--app-text-soft)",
                    fontSize: "13px",
                    lineHeight: 1.8,
                  }}
                >
                  نحفظها كطلب مراجعة، وبعد اعتمادها تظهر في صفحة وين أتدرب.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOpportunityRequestModal(false)}
                aria-label="إغلاق"
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "50%",
                  border: "1px solid var(--app-border)",
                  background: "var(--app-card)",
                  color: "var(--app-text)",
                  cursor: "pointer",
                  fontSize: "20px",
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            <div className="opportunity-request-grid">
              {[
                ["organizationName", "اسم الجهة", "مثال: STC"],
                ["title", "عنوان الفرصة", "مثال: برنامج التدريب التعاوني"],
                ["applicationUrl", "رابط التقديم", "https://..."],
                ["sourceUrl", "رابط الإعلان أو المصدر", "اختياري"],
              ].map(([field, label, placeholder]) => (
                <label
                  key={field}
                  style={{
                    display: "grid",
                    gap: "6px",
                    color: "var(--app-text-soft)",
                    fontSize: "13px",
                    fontWeight: "800",
                  }}
                >
                  {label}
                  <input
                    required={field === "organizationName" || field === "title"}
                    value={opportunityRequest[field] || ""}
                    onChange={(event) =>
                      updateOpportunityRequestField(field, event.target.value)
                    }
                    placeholder={placeholder}
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      padding: "11px 12px",
                      borderRadius: "12px",
                      border: "1px solid var(--app-border)",
                      background: "var(--app-input-bg)",
                      color: "var(--app-text)",
                      fontFamily: "inherit",
                    }}
                  />
                </label>
              ))}

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                المدينة أو المنطقة
                <select
                  value={opportunityRequest.city}
                  onChange={(event) =>
                    updateOpportunityRequestField("city", event.target.value)
                  }
                  style={{
                    width: "100%",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                >
                  <option value="">كل المدن أو غير محدد</option>
                  {[
                    ...regionOptions.map((region) => region.value),
                    ...cityOptions,
                  ].map((cityName) => (
                    <option key={cityName} value={cityName}>
                      {cityName}
                    </option>
                  ))}
                </select>
              </label>

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                الفئة المناسبة
                <select
                  value={opportunityRequest.targetAudience}
                  onChange={(event) =>
                    updateOpportunityRequestField(
                      "targetAudience",
                      event.target.value
                    )
                  }
                  style={{
                    width: "100%",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                >
                  <option value="">غير محدد</option>
                  <option value="all">للجميع</option>
                  <option value="women">بنات</option>
                  <option value="men">رجال</option>
                </select>
              </label>

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                التخصص المناسب
                <select
                  value={opportunityRequest.specialty}
                  onChange={(event) =>
                    updateOpportunityRequestField("specialty", event.target.value)
                  }
                  style={{
                    width: "100%",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                >
                  <option value="">كل التخصصات أو غير محدد</option>
                  {specializationOptions.map((specialization) => (
                    <option key={specialization.value} value={specialization.value}>
                      {specialization.label}
                    </option>
                  ))}
                </select>
              </label>

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                طريقة التقديم
                <select
                  value={opportunityRequest.applicationMethod}
                  onChange={(event) =>
                    updateOpportunityRequestField(
                      "applicationMethod",
                      event.target.value
                    )
                  }
                  style={{
                    width: "100%",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                >
                  <option value="">غير محدد</option>
                  <option value="website">موقع</option>
                  <option value="email">إيميل</option>
                  <option value="linkedin">لينكدإن</option>
                  <option value="manual">يدوي</option>
                  <option value="other">أخرى</option>
                </select>
              </label>

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                تاريخ انتهاء التقديم
                <input
                  type="date"
                  value={opportunityRequest.deadline}
                  onChange={(event) =>
                    updateOpportunityRequestField("deadline", event.target.value)
                  }
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                />
              </label>

              <label
                style={{
                  display: "grid",
                  gap: "6px",
                  color: "var(--app-text-soft)",
                  fontSize: "13px",
                  fontWeight: "800",
                }}
              >
                وسيلة تواصل اختيارية
                <input
                  value={opportunityRequest.submitterContact}
                  onChange={(event) =>
                    updateOpportunityRequestField(
                      "submitterContact",
                      event.target.value
                    )
                  }
                  placeholder="إيميل أو حساب للتواصل عند الحاجة"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "11px 12px",
                    borderRadius: "12px",
                    border: "1px solid var(--app-border)",
                    background: "var(--app-input-bg)",
                    color: "var(--app-text)",
                    fontFamily: "inherit",
                  }}
                />
              </label>
            </div>

            <label
              style={{
                display: "grid",
                gap: "6px",
                color: "var(--app-text-soft)",
                fontSize: "13px",
                fontWeight: "800",
              }}
            >
              ملاحظة قصيرة
              <textarea
                rows={3}
                value={opportunityRequest.note}
                onChange={(event) =>
                  updateOpportunityRequestField("note", event.target.value)
                }
                placeholder="مثال: الإعلان موجه لطلاب التدريب التعاوني، يرجى التأكد من الشروط قبل التقديم."
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "11px 12px",
                  borderRadius: "12px",
                  border: "1px solid var(--app-border)",
                  background: "var(--app-input-bg)",
                  color: "var(--app-text)",
                  fontFamily: "inherit",
                  lineHeight: 1.8,
                  resize: "vertical",
                }}
              />
            </label>

            {opportunityRequestMessage && (
              <p
                style={{
                  margin: 0,
                  color: opportunityRequestMessage.includes("تم إرسال")
                    ? "var(--app-brand)"
                    : "#fecaca",
                  background: opportunityRequestMessage.includes("تم إرسال")
                    ? "var(--app-brand-soft)"
                    : "rgba(248,113,113,0.1)",
                  border: opportunityRequestMessage.includes("تم إرسال")
                    ? "1px solid var(--app-brand-border)"
                    : "1px solid rgba(248,113,113,0.22)",
                  borderRadius: "12px",
                  padding: "10px 12px",
                  fontSize: "13px",
                  lineHeight: 1.7,
                }}
              >
                {opportunityRequestMessage}
              </p>
            )}

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <button
                type="button"
                onClick={() => setShowOpportunityRequestModal(false)}
                style={{
                  background: "transparent",
                  color: "var(--app-text-soft)",
                  border: "1px solid var(--app-border)",
                  borderRadius: "12px",
                  padding: "10px 14px",
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontWeight: "800",
                }}
              >
                إغلاق
              </button>
              <button
                type="submit"
                disabled={savingOpportunityRequest}
                style={{
                  background: "var(--app-brand)",
                  color: "#07100e",
                  border: "none",
                  borderRadius: "12px",
                  padding: "10px 16px",
                  cursor: savingOpportunityRequest ? "not-allowed" : "pointer",
                  fontFamily: "inherit",
                  fontWeight: "900",
                }}
              >
                {savingOpportunityRequest ? "جاري الإرسال..." : "إرسال للمراجعة"}
              </button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        .opportunity-request-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .training-search-field {
          min-width: 0;
        }

        .training-autocomplete {
          position: relative;
          display: block;
          min-width: 0;
        }

        .training-specialty-suggestions {
          position: absolute;
          top: calc(100% + 6px);
          inset-inline: 0;
          z-index: 35;
          display: grid;
          gap: 5px;
          max-height: 236px;
          overflow-y: auto;
          padding: 7px;
          background: var(--app-surface);
          border: 1px solid var(--app-border);
          border-radius: 14px;
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.28);
        }

        .training-specialty-suggestions button {
          display: grid;
          gap: 2px;
          width: 100%;
          border: 1px solid transparent;
          border-radius: 10px;
          padding: 8px 9px;
          background: transparent;
          color: var(--app-text);
          font-family: inherit;
          text-align: right;
          cursor: pointer;
        }

        .training-specialty-suggestions button:hover,
        .training-specialty-suggestions button:focus-visible {
          background: var(--app-input-bg);
          border-color: var(--app-brand-border);
          outline: none;
        }

        .training-specialty-suggestions strong {
          font-size: 12px;
          line-height: 1.4;
        }

        .training-specialty-suggestions small {
          color: var(--app-text-soft);
          font-size: 10px;
          line-height: 1.3;
        }

        .training-selected-filters {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px 12px;
          min-width: 0;
          color: var(--app-text-soft);
          font-size: 13px;
          line-height: 1.6;
        }

        .training-selected-filters button,
        .training-other-cities-heading button {
          border: 1px solid var(--app-border);
          border-radius: 999px;
          padding: 7px 12px;
          background: var(--app-input-bg);
          color: var(--app-text);
          font: inherit;
          font-weight: 700;
          cursor: pointer;
        }

        .training-city-explanation {
          display: grid;
          gap: 2px;
          margin: 0;
          color: var(--app-text-soft);
          font-size: 13px;
          line-height: 1.7;
        }

        .training-city-explanation strong {
          color: var(--app-text);
        }

        .training-other-cities-heading {
          grid-column: 1 / -1;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-width: 0;
          padding: 12px 2px 2px;
          border-top: 1px solid var(--app-border);
        }

        .training-other-cities-heading h2,
        .training-other-cities-heading p {
          margin: 0;
        }

        .training-other-cities-heading h2 {
          color: var(--app-text);
          font-size: 18px;
          line-height: 1.5;
        }

        .training-other-cities-heading p {
          color: var(--app-text-soft);
          font-size: 12.5px;
          line-height: 1.7;
        }

        .opportunity-filter-bar {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 8px;
          align-items: center;
          background: transparent;
          border: none;
          border-radius: 0;
          padding: 0 2px;
          text-align: right;
        }

        .opportunity-filter-groups {
          display: flex;
          align-items: center;
          gap: 7px;
          overflow-x: auto;
          scrollbar-width: none;
          -webkit-overflow-scrolling: touch;
        }

        .opportunity-filter-groups::-webkit-scrollbar {
          display: none;
        }

        .opportunity-filter-chip,
        .opportunity-filter-reset {
          border: 1px solid var(--app-border);
          background: var(--app-input-bg);
          color: var(--app-text-soft);
          border-radius: 999px;
          padding: 7px 10px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 900;
          line-height: 1;
          white-space: nowrap;
          cursor: pointer;
          transition: 0.18s ease;
        }

        .opportunity-filter-chip {
          flex: 0 0 auto;
        }

        .opportunity-filter-chip::before {
          content: "";
          width: 5px;
          height: 5px;
          border-radius: 999px;
          display: inline-block;
          margin-inline-end: 5px;
          background: currentColor;
          opacity: 0.65;
          vertical-align: middle;
        }

        .opportunity-filter-chip:hover,
        .opportunity-filter-reset:hover {
          border-color: var(--app-brand-border);
          color: var(--app-brand);
        }

        .opportunity-filter-chip.is-active {
          background: var(--app-brand);
          border-color: var(--app-brand);
          color: #07100e;
          box-shadow: 0 0 14px var(--app-brand-border);
        }

        .opportunity-filter-reset {
          justify-self: end;
          background: transparent;
          color: var(--app-muted);
          padding-inline: 8px;
        }

        .training-results-tabs {
          display: flex;
          gap: 8px;
          align-items: center;
          overflow-x: auto;
          scrollbar-width: none;
          -webkit-overflow-scrolling: touch;
          padding: 2px;
        }

        .training-results-tabs::-webkit-scrollbar {
          display: none;
        }

        .training-results-tab {
          flex: 0 0 auto;
          min-width: 120px;
          display: inline-flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          background: var(--app-surface);
          color: var(--app-text-soft);
          border: 1px solid var(--app-border);
          border-radius: 999px;
          padding: 9px 12px;
          font-family: inherit;
          font-weight: 900;
          cursor: pointer;
          transition: 0.18s ease;
        }

        .training-results-tab strong {
          min-width: 26px;
          height: 26px;
          display: inline-grid;
          place-items: center;
          border-radius: 999px;
          background: var(--app-input-bg);
          color: var(--app-brand);
          font-size: 12px;
          line-height: 1;
        }

        .training-results-tab.is-active {
          background: var(--app-brand);
          border-color: var(--app-brand);
          color: #07100e;
          box-shadow: 0 0 16px var(--app-brand-border);
        }

        .training-results-tab.is-active strong {
          background: rgba(7, 16, 14, 0.14);
          color: #07100e;
        }

        .finder-card-grid {
          align-items: stretch;
        }

        .finder-result-card {
          display: flex !important;
          flex-direction: column;
          min-height: 250px;
          align-content: start;
          box-shadow: none;
        }

        .finder-card-info {
          display: grid;
          gap: 7px;
          background: var(--app-card);
          border: 1px solid var(--app-border);
          border-radius: 12px;
          padding: 10px;
        }

        .finder-card-actions {
          display: grid;
          gap: 7px;
          align-self: end;
          margin-top: auto;
        }

        .finder-card-actions a {
          display: block;
          min-width: 0;
        }

        .finder-card-actions button {
          width: 100%;
        }

        .guide-contact-preview-row {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto;
          align-items: center;
          gap: 7px;
          margin: 0;
          color: var(--app-text-soft);
          font-size: 12px;
          line-height: 1.6;
        }

        .guide-contact-preview-row > span:first-child {
          color: var(--app-muted);
        }

        .guide-contact-preview-value {
          color: var(--app-brand);
          font-weight: 900;
          text-align: left;
          direction: ltr;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .guide-contact-preview-value.is-locked {
          color: var(--app-text-soft);
          filter: blur(2.4px);
          user-select: none;
        }

        .guide-contact-preview-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid var(--app-brand-border);
          border-radius: 999px;
          padding: 3px 6px;
          color: var(--app-brand);
          background: var(--app-brand-soft);
          font-style: normal;
          font-size: 10px;
          font-weight: 900;
          white-space: nowrap;
        }

        .suggested-organization-source {
          flex: 0 0 auto;
          background: var(--app-brand-soft);
          border: 1px solid var(--app-brand-border);
          color: var(--app-text-soft);
          border-radius: 999px;
          padding: 4px 7px;
          font-size: 11px;
          line-height: 1.3;
          white-space: nowrap;
        }

        .suggested-organization-logo {
          width: 42px;
          height: 42px;
          min-width: 42px;
          max-width: 42px;
          min-height: 42px;
          max-height: 42px;
          aspect-ratio: 1 / 1;
          display: inline-grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 14px;
          background:
            linear-gradient(145deg, var(--app-card), var(--app-brand-soft));
          border: 1px solid var(--app-brand-border);
          color: var(--app-brand);
          line-height: 1;
          overflow: hidden;
          box-shadow:
            inset 0 0 0 1px rgba(255,255,255,0.04),
            0 10px 24px rgba(0, 0, 0, 0.08);
        }

        .organization-logo-image-frame {
          width: 32px;
          height: 32px;
          min-width: 32px;
          min-height: 32px;
          display: inline-grid;
          place-items: center;
          border-radius: 10px;
          background:
            linear-gradient(145deg, #ffffff 0%, #f7fffd 100%);
          border: 1px solid rgba(15, 23, 42, 0.08);
          box-shadow:
            0 1px 3px rgba(15, 23, 42, 0.12),
            inset 0 0 0 1px rgba(255,255,255,0.7);
        }

        .organization-logo-image-frame img {
          width: 25px;
          height: 25px;
          min-width: 25px;
          min-height: 25px;
          max-width: 25px;
          max-height: 25px;
          display: block;
          object-fit: contain;
          border-radius: 6px;
          filter: drop-shadow(0 0 1px rgba(15, 23, 42, 0.28));
        }

        .organization-logo-initial {
          width: 32px;
          height: 32px;
          display: inline-grid;
          place-items: center;
          border-radius: 10px;
          background: var(--app-input-bg);
          border: 1px solid var(--app-brand-border);
          color: var(--app-brand);
          font-size: 18px;
          font-weight: 900;
          line-height: 1;
        }

        .opportunity-card {
          min-height: 250px;
        }

        .opportunity-card-title {
          min-height: 40px;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }

        .opportunity-card-city {
          display: none;
          margin: 0;
          color: var(--app-muted);
          font-size: 11px;
          font-weight: 800;
          line-height: 1.4;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .opportunity-card-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          justify-content: flex-end;
          align-items: center;
        }

        .opportunity-status,
        .opportunity-featured-badge,
        .opportunity-audience-badge {
          border-radius: 999px;
          padding: 5px 8px;
          font-size: 11px;
          font-weight: 900;
          line-height: 1.2;
          white-space: nowrap;
        }

        .opportunity-status.open {
          background: rgba(34, 197, 94, 0.13);
          border: 1px solid rgba(34, 197, 94, 0.34);
          color: #86efac;
        }

        .opportunity-status.closed {
          background: rgba(248, 113, 113, 0.12);
          border: 1px solid rgba(248, 113, 113, 0.32);
          color: #fecaca;
        }

        .opportunity-featured-badge {
          background: rgba(250,204,21,0.12);
          border: 1px solid rgba(250,204,21,0.28);
          color: #fde68a;
        }

        .opportunity-featured-badge.is-darbak-application {
          background: rgba(45, 212, 191, 0.14);
          border-color: rgba(94, 234, 212, 0.38);
          color: #99f6e4;
        }

        .opportunity-audience-badge.women {
          background: rgba(187, 247, 208, 0.18);
          border: 1px solid rgba(134, 239, 172, 0.42);
          color: #bbf7d0;
        }

        .opportunity-audience-badge.men {
          background: rgba(34, 211, 238, 0.15);
          border: 1px solid rgba(34, 211, 238, 0.38);
          color: #67e8f9;
        }

        :root[data-theme="light"] .opportunity-audience-badge.women {
          background: rgba(187, 247, 208, 0.72);
          border-color: rgba(34, 197, 94, 0.34);
          color: #166534;
        }

        :root[data-theme="light"] .opportunity-audience-badge.men {
          background: rgba(207, 250, 254, 0.84);
          border-color: rgba(14, 116, 144, 0.28);
          color: #0e7490;
        }

        .opportunity-chip-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 6px;
        }

        .opportunity-chip {
          min-height: 32px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          background: var(--app-brand-soft);
          border: 1px solid var(--app-brand-border);
          color: var(--app-text-soft);
          border-radius: 999px;
          padding: 5px 7px;
          font-size: 11px;
          line-height: 1.35;
          text-align: center;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .opportunity-chip span:last-child {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .opportunity-deadline {
          justify-self: start;
          background: rgba(250,204,21,0.1);
          border: 1px solid rgba(250,204,21,0.25);
          color: #fde68a;
          border-radius: 999px;
          padding: 5px 9px;
          font-size: 11px;
          line-height: 1.4;
        }

        .opportunity-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          gap: 7px;
          align-items: stretch;
          align-self: end;
          margin-top: auto;
        }

        .opportunity-actions a,
        .opportunity-actions button {
          min-height: 40px;
        }

        .opportunity-secondary-button,
        .opportunity-apply-button {
          width: 100%;
          min-height: 40px;
          display: inline-grid;
          place-items: center;
          border-radius: 10px;
          padding: 9px 10px;
          font-family: inherit;
          font-weight: 900;
          cursor: pointer;
          font-size: 12px;
          line-height: 1.35;
          text-align: center;
        }

        .opportunity-secondary-button {
          background: var(--app-input-bg);
          color: var(--app-brand);
          border: 1px solid var(--app-brand-border);
        }

        .opportunity-apply-button {
          background: var(--app-brand);
          color: #07100e;
          border: none;
        }

        .opportunity-apply-button.is-disabled {
          cursor: not-allowed;
          opacity: 0.52;
          filter: grayscale(0.2);
        }

        .opportunity-inline-link {
          color: var(--app-brand);
          font-size: 12px;
          text-decoration: none;
          font-weight: 800;
        }

        .opportunity-detail-overlay {
          position: fixed;
          inset: 0;
          z-index: 3300;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          background: var(--app-overlay);
          overscroll-behavior: contain;
        }

        .opportunity-detail-modal {
          width: min(620px, 100%);
          max-height: 88vh;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          display: grid;
          gap: 13px;
          background: var(--app-surface);
          border: 1px solid var(--app-border);
          border-radius: 20px;
          padding: 18px;
          box-shadow: 0 24px 70px var(--app-shadow);
          text-align: right;
        }

        .opportunity-detail-head {
          display: grid;
          grid-template-columns: 50px minmax(0, 1fr) 34px;
          gap: 12px;
          align-items: start;
        }

        .opportunity-detail-eyebrow {
          margin: 0 0 4px;
          color: var(--app-brand);
          font-size: 12px;
          font-weight: 900;
        }

        .opportunity-detail-head h2 {
          margin: 0;
          color: var(--app-text);
          font-size: 23px;
          line-height: 1.35;
          overflow-wrap: anywhere;
        }

        .opportunity-detail-head p:not(.opportunity-detail-eyebrow) {
          margin: 5px 0 0;
          color: var(--app-text-soft);
          font-size: 13px;
          line-height: 1.75;
          overflow-wrap: anywhere;
        }

        .opportunity-detail-close {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1px solid var(--app-border);
          background: var(--app-card);
          color: var(--app-text);
          cursor: pointer;
          font-size: 20px;
          line-height: 1;
        }

        .opportunity-detail-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          align-items: center;
        }

        .opportunity-detail-chips {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .opportunity-detail-note {
          margin: 0;
          color: var(--app-text-soft);
          background: var(--app-card);
          border: 1px solid var(--app-border);
          border-radius: 14px;
          padding: 12px;
          font-size: 13px;
          line-height: 1.9;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .premium-preview-blur-wrap {
          position: relative;
        }

        .is-premium-preview-blurred {
          filter: blur(5px);
          user-select: none;
          min-height: 96px;
        }

        .premium-preview-blur-label {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--app-brand);
          font-size: 13px;
          font-weight: 800;
          text-align: center;
          pointer-events: none;
          text-shadow: 0 1px 10px var(--app-bg);
        }

        .opportunity-detail-links {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .opportunity-detail-links a {
          color: var(--app-brand);
          background: var(--app-brand-soft);
          border: 1px solid var(--app-brand-border);
          border-radius: 999px;
          padding: 8px 11px;
          font-size: 12px;
          font-weight: 900;
          text-decoration: none;
        }

        .opportunity-detail-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }

        .search-insight-overlay {
          position: fixed;
          inset: 0;
          z-index: 3290;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          background: var(--app-overlay);
          backdrop-filter: blur(8px);
        }

        .search-insight-modal {
          position: relative;
          width: min(480px, 100%);
          display: grid;
          gap: 12px;
          background:
            radial-gradient(circle at top right, var(--app-brand-soft), transparent 48%),
            var(--app-surface);
          border: 1px solid var(--app-brand-border);
          border-radius: 20px;
          padding: 20px;
          text-align: right;
          box-shadow: 0 24px 70px var(--app-shadow);
        }

        .search-insight-close {
          position: absolute;
          top: 12px;
          left: 12px;
          width: 32px;
          height: 32px;
          display: inline-grid;
          place-items: center;
          border-radius: 50%;
          border: 1px solid var(--app-border);
          background: var(--app-card);
          color: var(--app-text);
          font-size: 19px;
          cursor: pointer;
        }

        .resume-external-apply-hint { margin: 0; color: var(--app-muted); font-size: 12px; line-height: 1.6; }
        .resume-external-apply-hint a { color: var(--app-brand); font-weight: 800; text-decoration: underline; text-underline-offset: 3px; }
        .resume-tailor-cta {
          display: grid;
          gap: 2px;
          min-height: 48px;
          padding: 7px 8px;
          text-align: center;
        }

        .resume-tailor-cta span {
          font-weight: 900;
        }

        .resume-tailor-cta small {
          color: var(--app-text-soft);
          font-size: 10px;
          font-weight: 700;
          line-height: 1.35;
        }

        .search-insight-eyebrow {
          margin: 0;
          color: var(--app-brand);
          font-size: 12px;
          font-weight: 900;
          line-height: 1.5;
        }

        .search-insight-modal h2 {
          margin: 0;
          color: var(--app-text);
          font-size: 24px;
          line-height: 1.45;
          padding-left: 34px;
        }

        .search-insight-modal h2 span {
          color: var(--app-brand);
          font-size: 1.18em;
          font-weight: 900;
        }

        .search-insight-subtitle {
          margin: -4px 0 0;
          color: var(--app-text-soft);
          font-size: 13px;
          line-height: 1.8;
        }

        .search-insight-list {
          display: grid;
          gap: 9px;
          margin-top: 2px;
        }

        .search-insight-item {
          min-height: 42px;
          display: grid;
          grid-template-columns: 22px 44px minmax(0, 1fr);
          gap: 8px;
          align-items: center;
          background: var(--app-card);
          border: 1px solid var(--app-border);
          border-radius: 13px;
          padding: 9px 11px;
        }

        .search-insight-item span {
          color: var(--app-brand);
          font-size: 15px;
          line-height: 1;
        }

        .search-insight-item strong {
          color: var(--app-brand);
          font-size: 20px;
          line-height: 1;
          font-weight: 900;
        }

        .search-insight-item p {
          margin: 0;
          color: var(--app-text);
          font-size: 14px;
          font-weight: 800;
          line-height: 1.5;
        }

        .search-insight-action {
          min-height: 44px;
          border: none;
          border-radius: 12px;
          background: var(--app-brand);
          color: #07100e;
          font-family: inherit;
          font-weight: 900;
          cursor: pointer;
        }

        .guide-specialties-block {
          display: grid;
          gap: 9px;
          background: var(--app-card);
          border: 1px solid var(--app-border);
          border-radius: 14px;
          padding: 12px;
        }

        .guide-specialties-block > strong {
          color: var(--app-brand);
          font-size: 13px;
          line-height: 1.4;
        }

        .guide-specialties-list {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
        }

        .guide-specialties-list span {
          background: var(--app-brand-soft);
          border: 1px solid var(--app-brand-border);
          color: var(--app-text-soft);
          border-radius: 999px;
          padding: 6px 9px;
          font-size: 12px;
          font-weight: 800;
          line-height: 1.35;
        }

        .guide-contact-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }

        .guide-contact-grid > div {
          min-width: 0;
          display: grid;
          gap: 4px;
          background: var(--app-card);
          border: 1px solid var(--app-border);
          border-radius: 13px;
          padding: 10px;
        }

        .guide-contact-grid span {
          color: var(--app-muted);
          font-size: 11px;
          font-weight: 800;
          line-height: 1.4;
        }

        .guide-contact-grid strong {
          color: var(--app-text);
          font-size: 12px;
          line-height: 1.7;
          overflow-wrap: anywhere;
        }

        .guide-source-line {
          margin: -2px 2px 0;
          color: var(--app-muted);
          font-size: 11px;
          line-height: 1.5;
        }

        .opportunity-plus-inline-banner {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px;
          padding: 15px 16px;
          border-radius: 18px;
          border: 1px solid var(--app-brand-border);
          background:
            radial-gradient(circle at 12% 10%, rgba(125, 219, 205, 0.2), transparent 36%),
            linear-gradient(135deg, color-mix(in srgb, var(--app-brand) 12%, var(--app-surface)), var(--app-surface));
          box-shadow: 0 16px 34px var(--app-shadow);
          overflow: hidden;
        }

        .opportunity-plus-inline-copy {
          min-width: 0;
          display: grid;
          gap: 5px;
        }

        .opportunity-plus-inline-copy span {
          width: fit-content;
          padding: 4px 10px;
          border-radius: 999px;
          background: var(--app-brand);
          color: #071315;
          font-size: 12px;
          font-weight: 900;
          line-height: 1.4;
        }

        .opportunity-plus-inline-copy strong {
          color: var(--app-text);
          font-size: clamp(16px, 2vw, 21px);
          line-height: 1.55;
          font-weight: 900;
        }

        .opportunity-plus-inline-copy p {
          margin: 0;
          max-width: 620px;
          color: var(--app-text-soft);
          font-size: 13px;
          font-weight: 800;
          line-height: 1.8;
        }

        .opportunity-plus-inline-points {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 7px;
          min-width: 0;
        }

        .opportunity-plus-inline-points span {
          border: 1px solid var(--app-brand-border);
          border-radius: 999px;
          background: rgba(125, 219, 205, 0.08);
          color: var(--app-text-soft);
          font-size: 11.5px;
          font-weight: 900;
          line-height: 1.4;
          padding: 6px 9px;
          white-space: nowrap;
        }

        .opportunity-plus-inline-cta {
          grid-column: 2;
          grid-row: 1 / span 2;
          align-self: center;
          display: inline-flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
          min-height: 48px;
          text-decoration: none;
          border: 1px solid color-mix(in srgb, var(--app-brand) 70%, transparent);
          border-radius: 999px;
          background: var(--app-brand);
          color: #071315;
          cursor: pointer;
          font-family: inherit;
          font-size: 13px;
          font-weight: 900;
          padding: 10px 18px;
          white-space: nowrap;
          box-shadow: 0 10px 24px rgba(125, 219, 205, 0.22);
          transition: transform 0.18s ease, box-shadow 0.18s ease, filter 0.18s ease;
        }

        .opportunity-plus-inline-cta small {
          color: rgba(7, 19, 21, 0.72);
          font-size: 10.5px;
          font-weight: 900;
          line-height: 1.3;
        }

        .opportunity-plus-inline-cta:hover {
          transform: translateY(-1px);
          filter: brightness(1.03);
          box-shadow: 0 14px 30px rgba(125, 219, 205, 0.28);
        }

        .telegram-channel-banner {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 12px;
          padding: 13px 15px;
          border-radius: 16px;
          border: 1px solid var(--app-border);
          background:
            linear-gradient(135deg, var(--app-brand-soft), transparent 68%),
            var(--app-card);
          box-shadow: 0 12px 28px var(--app-shadow);
          text-align: right;
        }

        .telegram-channel-copy {
          min-width: 0;
          display: grid;
          gap: 4px;
        }

        .telegram-channel-copy span {
          width: fit-content;
          color: var(--app-brand);
          font-size: 12px;
          font-weight: 900;
          line-height: 1.4;
        }

        .telegram-channel-copy strong {
          color: var(--app-text);
          font-size: 16px;
          line-height: 1.55;
          font-weight: 900;
        }

        .telegram-channel-copy p {
          margin: 0;
          color: var(--app-text-soft);
          font-size: 12.5px;
          font-weight: 750;
          line-height: 1.75;
        }

        .telegram-channel-banner a {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 40px;
          border: 1px solid var(--app-brand-border);
          border-radius: 999px;
          background: var(--app-brand);
          color: #071315;
          padding: 9px 15px;
          text-decoration: none;
          font-size: 13px;
          font-weight: 900;
          white-space: nowrap;
          box-shadow: 0 10px 24px rgba(125, 219, 205, 0.16);
        }

        @media (max-width: 760px) {
          .telegram-channel-banner {
            grid-template-columns: 1fr !important;
            gap: 10px !important;
            padding: 12px !important;
          }

          .telegram-channel-banner a {
            width: 100% !important;
            box-sizing: border-box;
          }

          .telegram-channel-copy strong {
            font-size: 15px !important;
          }

          .telegram-channel-copy p {
            font-size: 12px !important;
          }

          .opportunity-guide-inline-banner {
            grid-template-columns: 1fr !important;
          }

          .opportunity-guide-inline-banner a,
          .opportunity-guide-inline-banner button {
            width: 100% !important;
            max-width: none !important;
          }

          .opportunity-plus-inline-banner {
            grid-template-columns: 1fr !important;
            gap: 10px !important;
            padding: 13px !important;
          }

          .opportunity-plus-inline-points {
            justify-content: flex-start !important;
          }

          .opportunity-plus-inline-points span {
            font-size: 10.5px !important;
            padding: 5px 8px !important;
          }

          .opportunity-plus-inline-cta {
            grid-column: auto !important;
            grid-row: auto !important;
            width: 100% !important;
          }

          .training-finder-form {
            grid-template-columns: 1fr !important;
          }

          .training-specialty-suggestions {
            position: static !important;
            max-height: 176px !important;
            margin-top: 6px !important;
            box-shadow: none !important;
          }

          .opportunity-filter-bar {
            grid-template-columns: minmax(0, 1fr) auto !important;
            gap: 6px !important;
            padding: 0 1px !important;
          }

          .opportunity-filter-groups {
            gap: 6px !important;
            padding-bottom: 1px !important;
          }

          .opportunity-filter-chip,
          .opportunity-filter-reset {
            padding: 7px 8px !important;
            font-size: 10.5px !important;
          }

          .opportunity-filter-reset {
            justify-self: end !important;
          }

          .opportunity-request-grid {
            grid-template-columns: 1fr !important;
          }

          .training-results-tabs {
            gap: 6px !important;
            padding-bottom: 2px !important;
          }

          .training-results-tab {
            min-width: 104px !important;
            padding: 8px 10px !important;
            font-size: 12px !important;
          }

          .training-results-tab strong {
            min-width: 23px !important;
            height: 23px !important;
            font-size: 11px !important;
          }

          .training-targets-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important;
          }

          .suggested-targets-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important;
          }

          .opportunities-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important;
          }

          .finder-result-card,
          .opportunity-card {
            padding: 10px !important;
            border-radius: 13px !important;
            gap: 8px !important;
            min-height: 0 !important;
          }

          .opportunity-card {
            justify-items: stretch !important;
          }

          .opportunity-card::after {
            display: none;
          }

          .opportunity-card .card-quick-actions {
            align-items: center !important;
            gap: 4px !important;
          }

          .opportunity-card .save-item-button {
            width: 25px !important;
            min-width: 25px !important;
            height: 25px !important;
            min-height: 25px !important;
            padding: 0 !important;
            font-size: 0 !important;
            border-radius: 999px !important;
          }

          .opportunity-card .save-item-button::before {
            content: "♡";
            font-size: 13px;
            line-height: 1;
          }

          .opportunity-card .save-item-button.is-saved::before {
            content: "♥";
          }

          .opportunity-card .share-card-control {
            flex: 0 0 auto !important;
            max-width: 25px !important;
          }

          .opportunity-card .share-card-button {
            width: 25px !important;
            min-width: 25px !important;
            height: 25px !important;
            min-height: 25px !important;
            gap: 0 !important;
            padding: 0 !important;
            border-radius: 999px !important;
            font-size: 0 !important;
          }

          .opportunity-card .share-card-button span {
            display: none !important;
          }

          .opportunity-card .share-card-button svg {
            width: 13px !important;
            height: 13px !important;
          }

          .opportunity-card .card-timestamp-row {
            display: flex !important;
          }

          .opportunity-card-head {
            grid-template-columns: 36px minmax(0, 1fr) !important;
            justify-items: stretch !important;
            gap: 7px !important;
            text-align: right !important;
          }

          .opportunity-card-head .suggested-organization-logo {
            width: 36px !important;
            height: 36px !important;
            min-width: 36px !important;
            min-height: 36px !important;
            max-width: 36px !important;
            max-height: 36px !important;
            border-radius: 12px !important;
          }

          .opportunity-card-head .organization-logo-image-frame,
          .opportunity-card-head .organization-logo-initial {
            width: 28px !important;
            height: 28px !important;
            min-width: 28px !important;
            min-height: 28px !important;
            border-radius: 9px !important;
          }

          .opportunity-card-head .organization-logo-image-frame img {
            width: 22px !important;
            height: 22px !important;
            min-width: 22px !important;
            min-height: 22px !important;
            max-width: 22px !important;
            max-height: 22px !important;
          }

          .opportunity-card-badges {
            display: flex !important;
            justify-content: flex-start !important;
            gap: 5px !important;
          }

          .opportunity-status,
          .opportunity-featured-badge,
          .opportunity-audience-badge {
            padding: 4px 6px !important;
            font-size: 9px !important;
          }

          .opportunity-organization-name {
            min-height: 0 !important;
            margin-bottom: 3px !important;
            font-size: 12px !important;
            line-height: 1.35 !important;
            text-align: right !important;
            display: -webkit-box !important;
            -webkit-line-clamp: 2 !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
          }

          .opportunity-card-city {
            display: block !important;
          }

          .opportunity-chip-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 3px !important;
          }

          .opportunity-actions {
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important;
            margin-top: 2px !important;
          }

          .opportunity-card-title {
            display: -webkit-box !important;
            min-height: 0 !important;
            font-size: 13px !important;
            text-align: right !important;
          }

          .opportunity-interaction-count {
            display: flex !important;
            justify-content: flex-start !important;
            margin: 0 !important;
          }

          .opportunity-card .finder-card-info {
            display: grid !important;
          }

          .opportunity-chip {
            min-height: 22px !important;
            padding: 2px 3px !important;
            gap: 0 !important;
            font-size: 12px !important;
          }

          .opportunity-chip span:last-child {
            display: none !important;
          }

          .opportunity-deadline {
            max-width: 100% !important;
            padding: 3px 5px !important;
            font-size: 9px !important;
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
          }

          .opportunity-secondary-button,
          .opportunity-apply-button {
            min-height: 32px !important;
            padding: 6px 4px !important;
            border-radius: 8px !important;
            font-size: 10px !important;
            line-height: 1.25 !important;
          }

          .resume-tailor-cta {
            min-height: 44px !important;
            font-size: 12px !important;
          }

          .resume-tailor-cta small {
            display: none;
          }

          .opportunity-actions a,
          .opportunity-actions button {
            min-height: 32px !important;
          }

          .opportunity-detail-overlay {
            align-items: end !important;
            padding: 10px !important;
          }

          .opportunity-detail-modal {
            max-height: 84vh !important;
            border-radius: 18px 18px 14px 14px !important;
            padding: 14px !important;
            gap: 11px !important;
          }

          .opportunity-detail-head {
            grid-template-columns: 42px minmax(0, 1fr) 32px !important;
            gap: 9px !important;
          }

          .opportunity-detail-head h2 {
            font-size: 19px !important;
          }

          .opportunity-detail-head p:not(.opportunity-detail-eyebrow),
          .opportunity-detail-note {
            font-size: 12px !important;
          }

          .opportunity-detail-actions {
            grid-template-columns: 1fr !important;
          }

          .search-insight-overlay {
            align-items: end !important;
            padding: 10px !important;
          }

          .search-insight-modal {
            border-radius: 18px 18px 14px 14px !important;
            padding: 17px !important;
            gap: 10px !important;
          }

          .search-insight-modal h2 {
            font-size: 19px !important;
            padding-left: 30px !important;
          }

          .search-insight-item {
            grid-template-columns: 19px 34px minmax(0, 1fr) !important;
            min-height: 38px !important;
            padding: 8px 9px !important;
          }

          .search-insight-item strong {
            font-size: 17px !important;
          }

          .search-insight-item p {
            font-size: 12.5px !important;
          }

          .guide-contact-grid {
            grid-template-columns: 1fr !important;
          }

          .guide-specialties-list span {
            font-size: 11px !important;
            padding: 5px 7px !important;
          }

          .training-target-card,
          .suggested-target-card {
            padding: 10px !important;
            border-radius: 13px !important;
            gap: 8px !important;
            min-height: 220px !important;
            box-shadow: none !important;
          }

          .training-target-title {
            font-size: 15px !important;
            line-height: 1.45 !important;
            margin-bottom: 4px !important;
          }

          .training-target-card p,
          .suggested-target-card p {
            font-size: 11.5px !important;
            line-height: 1.65 !important;
          }

          .training-target-detail {
            padding: 8px !important;
            border-radius: 10px !important;
          }

          .training-target-actions {
            display: grid !important;
            grid-template-columns: 1fr !important;
            gap: 6px !important;
          }

          .training-target-actions a,
          .training-target-actions button {
            width: 100% !important;
          }

          .suggested-organization-logo {
            width: 34px !important;
            height: 34px !important;
            min-width: 34px !important;
            max-width: 34px !important;
            min-height: 34px !important;
            max-height: 34px !important;
            border-radius: 11px !important;
          }

          .organization-logo-image-frame,
          .organization-logo-initial {
            width: 26px !important;
            height: 26px !important;
            min-width: 26px !important;
            min-height: 26px !important;
            border-radius: 7px !important;
          }

          .organization-logo-image-frame img {
            width: 21px !important;
            height: 21px !important;
            min-width: 21px !important;
            min-height: 21px !important;
            max-width: 21px !important;
            max-height: 21px !important;
            border-radius: 5px !important;
          }

          .organization-logo-initial {
            font-size: 15px !important;
          }

          .suggested-card-head {
            grid-template-columns: 34px minmax(0, 1fr) !important;
            gap: 8px !important;
            align-items: start !important;
          }

          .suggested-card-title-row {
            display: grid !important;
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 5px !important;
            margin-bottom: 4px !important;
          }

          .suggested-organization-source {
            justify-self: start !important;
            max-width: 100% !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            white-space: nowrap !important;
          }

          .guide-contact-preview-row {
            grid-template-columns: minmax(0, 1fr) auto !important;
            gap: 4px !important;
          }

          .guide-contact-preview-row > span:first-child {
            grid-column: 1 / -1 !important;
          }

          .opportunity-card.suggested-target-card {
            padding: 10px !important;
            gap: 8px !important;
            min-height: 0 !important;
          }

          .opportunity-card .opportunity-card-head {
            grid-template-columns: 36px minmax(0, 1fr) !important;
            justify-items: stretch !important;
            text-align: right !important;
          }

          .opportunity-card .suggested-card-title-row {
            display: flex !important;
            justify-content: space-between !important;
            align-items: flex-start !important;
            gap: 8px !important;
          }

          .opportunity-card .finder-card-info {
            display: grid !important;
          }

          .opportunity-card .opportunity-card-title {
            display: -webkit-box !important;
          }

          .opportunity-card .opportunity-interaction-count {
            display: flex !important;
            justify-content: flex-start !important;
          }
        }

        @media (min-width: 520px) and (max-width: 760px) {
          .opportunity-card .opportunity-card-head,
          .opportunity-card-head {
            grid-template-columns: 38px minmax(0, 1fr) !important;
          }

          .opportunity-card .suggested-card-title-row {
            display: grid !important;
            grid-template-columns: minmax(0, 1fr) !important;
          }

          .opportunity-card-badges {
            justify-content: flex-start !important;
          }
        }

        @media (max-width: 600px) {
          .opportunities-grid,
          .training-targets-grid,
          .suggested-targets-grid {
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 12px !important;
          }

          .finder-result-card,
          .opportunity-card,
          .training-target-card,
          .suggested-target-card,
          .opportunity-card.suggested-target-card {
            padding: 16px !important;
            gap: 12px !important;
          }

          .training-target-card,
          .suggested-target-card {
            min-height: 0 !important;
          }

          .opportunity-card .save-item-button,
          .opportunity-card .share-card-button,
          .opportunity-card .share-card-control {
            width: 40px !important;
            min-width: 40px !important;
            max-width: 40px !important;
            height: 40px !important;
            min-height: 40px !important;
          }

          .opportunity-card .save-item-button::before {
            font-size: 19px;
          }

          .opportunity-card .share-card-button svg {
            width: 18px !important;
            height: 18px !important;
          }

          .opportunity-organization-name {
            font-size: 14px !important;
          }

          .opportunity-card-title {
            font-size: 16px !important;
            line-height: 1.5 !important;
          }

          .opportunity-status,
          .opportunity-featured-badge,
          .opportunity-audience-badge,
          .opportunity-deadline {
            font-size: 11px !important;
          }

          .opportunity-chip {
            min-height: 30px !important;
            padding: 5px 8px !important;
            gap: 5px !important;
            font-size: 12px !important;
          }

          .opportunity-chip span:last-child {
            display: inline !important;
          }

          .opportunity-secondary-button,
          .opportunity-apply-button,
          .opportunity-actions a,
          .opportunity-actions button,
          .training-target-actions a,
          .training-target-actions button {
            min-height: 44px !important;
            padding: 8px !important;
            font-size: 13px !important;
          }

          .training-target-card p,
          .suggested-target-card p {
            font-size: 13px !important;
          }
        }

        @media (max-width: 340px) {
          .opportunity-actions {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }

        .where-to-train-page .training-query-field {
          grid-column: 1 / -1;
          min-width: 0;
        }

        .where-to-train-page .training-finder-form > * {
          min-width: 0;
        }

        .where-to-train-page .training-finder-form input,
        .where-to-train-page .training-finder-form select {
          box-sizing: border-box;
          min-width: 0;
        }

        .where-to-train-page .opportunity-plus-inline-banner {
          grid-template-columns: minmax(0, 1fr) auto auto;
          gap: 10px;
          padding: 8px 12px;
          border-radius: 12px;
          background: var(--app-surface);
          box-shadow: none;
        }

        .where-to-train-page .opportunity-plus-inline-copy span {
          background: transparent;
          color: var(--app-text-soft);
          padding: 0;
          font-size: 12px;
          font-weight: 700;
        }

        .where-to-train-page .opportunity-plus-inline-cta {
          grid-column: auto;
          grid-row: auto;
          min-height: 32px;
          padding: 5px 10px;
          border-radius: 9px;
          background: transparent;
          color: var(--app-brand);
          box-shadow: none;
          font-size: 12px;
        }

        .where-to-train-page .opportunity-promo-dismiss {
          width: 32px;
          height: 32px;
          border: 0;
          background: transparent;
          color: var(--app-muted);
          cursor: pointer;
          font-size: 20px;
        }

        .where-to-train-page .telegram-channel-banner {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          padding: 4px 2px;
          border: 0;
          background: none;
          box-shadow: none;
        }

        .where-to-train-page .telegram-channel-copy {
          display: flex;
          align-items: center;
          gap: 6px;
          color: var(--app-muted);
          font-size: 12px;
        }

        .where-to-train-page .telegram-channel-copy span {
          color: inherit;
          font-size: inherit;
          font-weight: 600;
        }

        .where-to-train-page .telegram-channel-banner a {
          min-height: 32px;
          padding: 4px 10px;
          background: transparent;
          color: var(--app-brand);
          box-shadow: none;
          font-size: 12px;
        }

        .where-to-train-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          justify-content: flex-end;
        }

        .where-to-train-tools .saved-items-trigger,
        .where-to-train-tools .darbak-assistant-trigger {
          min-height: 36px;
          padding: 5px 10px;
          border-radius: 10px;
          box-shadow: none;
          font-size: 12px;
        }

        .where-to-train-tools .darbak-assistant-trigger-icon,
        .where-to-train-tools .darbak-assistant-trigger-copy small {
          display: none;
        }

        .where-to-train-page .opportunity-card-title {
          color: var(--app-text) !important;
          font-size: 17px !important;
          font-weight: 900;
          line-height: 1.45 !important;
          overflow-wrap: anywhere;
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          overflow: hidden;
        }

        .where-to-train-page .opportunity-organization-name {
          color: var(--app-text-soft) !important;
          font-size: 13px !important;
          font-weight: 700;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        /* Card reads top-down: who is offering, then what the opportunity is. */
        .where-to-train-page .opportunity-card-head.is-organization-first .opportunity-organization-name {
          min-width: 0;
          margin: 0 !important;
          color: var(--app-text) !important;
          font-size: 17px !important;
          font-weight: 900;
          line-height: 1.45 !important;
          text-align: start !important;
          white-space: normal;
          overflow-wrap: anywhere;
          display: -webkit-box !important;
          -webkit-box-orient: vertical !important;
          -webkit-line-clamp: 2 !important;
          overflow: hidden !important;
        }

        .where-to-train-page .opportunity-card-head.is-organization-first .opportunity-card-title {
          min-height: 0 !important;
          margin: 0 !important;
          color: var(--app-brand) !important;
          font-size: 13.5px !important;
          font-weight: 800;
          line-height: 1.6 !important;
          text-align: start !important;
        }

        .where-to-train-page .opportunity-card-deadline {
          margin: 0;
          color: var(--app-text-soft);
          font-size: 12px;
          font-weight: 700;
          line-height: 1.5;
        }

        @media (max-width: 520px) {
          .where-to-train-page .opportunity-card-head.is-organization-first .opportunity-organization-name {
            font-size: 15px !important;
          }

          .where-to-train-page .opportunity-card-head.is-organization-first .opportunity-card-title {
            font-size: 12.5px !important;
          }
        }

        .where-to-train-page .opportunity-card-majors,
        .where-to-train-page .opportunity-card-meta {
          min-width: 0;
          margin: 0;
          color: var(--app-text-soft);
          font-size: 12px;
          line-height: 1.5;
          overflow-wrap: anywhere;
        }

        .where-to-train-page .opportunity-card-meta {
          color: var(--app-muted);
          font-size: 11px;
        }

        .where-to-train-page .opportunity-card .card-quick-actions {
          justify-content: flex-end;
        }

        .where-to-train-page .opportunity-card .save-item-button,
        .where-to-train-page .opportunity-card .share-card-button {
          width: 40px !important;
          min-width: 40px !important;
          height: 40px !important;
          min-height: 40px !important;
          font-size: 19px !important;
          padding: 0 !important;
        }

        .where-to-train-page .opportunity-card .share-card-button span {
          display: none !important;
        }

        .where-to-train-page .opportunity-card .save-item-button::before {
          content: none !important;
        }

        .where-to-train-page .opportunity-card .opportunity-actions {
          grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        }

        .where-to-train-page .opportunity-detail-section-title {
          margin: 10px 0 0;
          color: var(--app-text);
          font-size: 14px;
        }

        .where-to-train-page .opportunity-detail-footer {
          display: grid;
          gap: 12px;
          min-width: 0;
          padding-top: 16px;
          border-top: 1px solid var(--app-border);
        }

        .where-to-train-page .opportunity-detail-resume-helper {
          display: grid;
          justify-items: start;
          gap: 3px;
          min-width: 0;
        }

        .where-to-train-page .opportunity-detail-resume-helper strong {
          color: var(--app-text);
          font-size: 13px;
        }

        .where-to-train-page .opportunity-detail-resume-helper p {
          margin: 0;
          color: var(--app-text-soft);
          font-size: 12px;
        }

        .where-to-train-page .opportunity-detail-resume-action {
          display: inline-flex !important;
          align-items: center;
          width: auto !important;
          min-height: 40px !important;
          padding: 5px 0 !important;
          border: 0 !important;
          background: transparent !important;
          color: var(--app-brand) !important;
          font-size: 13px !important;
          text-align: start;
          text-decoration: none;
        }

        .where-to-train-page .opportunity-detail-apply .opportunity-apply-button {
          width: 100%;
          min-height: 50px !important;
          padding: 12px !important;
          font-size: 15px !important;
        }

        .where-to-train-page .opportunity-detail-tracker {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 6px;
          color: var(--app-text-soft);
          font-size: 12px;
        }

        .where-to-train-page .opportunity-detail-tracker .opportunity-secondary-button {
          width: auto !important;
          min-height: 40px !important;
          padding: 5px 8px !important;
          border: 0 !important;
          background: transparent !important;
          font-size: 12px !important;
        }

        .where-to-train-page .opportunity-detail-utility {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }

        .where-to-train-page .opportunity-detail-utility .share-card-control {
          width: auto;
          min-width: 0;
        }

        .where-to-train-page .opportunity-detail-utility > button,
        .where-to-train-page .opportunity-detail-utility .share-card-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          width: auto !important;
          min-width: 0;
          min-height: 40px !important;
          padding: 6px 10px !important;
          border: 1px solid var(--app-border) !important;
          background: transparent !important;
          color: var(--app-text-soft) !important;
          font-size: 12px !important;
          white-space: nowrap;
        }

        @media (max-width: 760px) {
          .where-to-train-page .training-finder-form {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }

          .where-to-train-page .opportunities-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }

          .where-to-train-page .opportunity-plus-inline-banner {
            grid-template-columns: minmax(0, 1fr) auto auto !important;
            gap: 6px !important;
            padding: 7px 9px !important;
          }

          .where-to-train-page .opportunity-plus-inline-cta {
            width: auto !important;
          }

          .where-to-train-page .telegram-channel-banner {
            flex-direction: row;
            padding: 4px 2px !important;
          }

          .where-to-train-page .telegram-channel-banner a {
            width: auto !important;
          }
        }
      `}</style>
    </main>
  );
}
