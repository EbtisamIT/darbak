import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BrowserRouter as Router,
  Link,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import "./App.css";
import { getSavedTheme, resolveInitialTheme, THEME_STORAGE_KEY } from "./utils/themePreference";
import Navbar from "./pages/Navbar";
import HomePage from "./pages/HomePage";
import Footer from "./pages/Footer";
import {
  cityOptions as trainingCityOptions,
  specializationOptions,
} from "./data/trainingOptions";
import { trackEvent } from "./utils/analytics";
import { getResumeDiscoveryAttribution, setResumeDiscoveryAttribution, trackResumeDiscovery } from "./utils/resumeDiscovery";
import {
  PREMIUM_ACCESS_EVENT,
  PREMIUM_STATUS_EVENT,
  getSubscriptionCapabilities,
  getStoredPremiumPass,
  hasActivePremiumPass,
  startSubscriptionFlow,
} from "./utils/premiumAccess";
import NationalDayOffer from "./components/NationalDayOffer";
import PremiumAccessGate from "./components/PremiumAccessGate";

const ExperiencesPage = lazy(() => import("./pages/ExperiencesPage"));
const InterviewsPage = lazy(() => import("./pages/InterviewsPage"));
const TrainingFinderPage = lazy(() => import("./pages/TrainingFinderPage"));
const AddExperienceModal = lazy(() => import("./pages/AddExperienceModal"));
const ExperienceContributionEntry = lazy(() => import("./pages/ExperienceContributionEntry"));
const ExperienceRewardResumePage = lazy(() => import("./pages/ExperienceRewardResumePage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const AdminReviewPage = lazy(() => import("./pages/AdminReviewPage"));
const PortfolioPage = lazy(() => import("./pages/PortfolioPage"));
const PortfolioBuilderPage = lazy(() => import("./pages/PortfolioBuilderPage"));
const CompanyApplyPage = lazy(() => import("./pages/CompanyApplyPage"));
const CompanyApplicationsSharePage = lazy(() => import("./pages/CompanyApplicationsSharePage"));
const CompanyAdvertisingPage = lazy(() => import("./pages/CompanyAdvertisingPage"));
const CompanyPortalPage = lazy(() => import("./pages/CompanyPortalPage"));
const CompanyProgramOverviewPage = lazy(() => import("./pages/CompanyProgramOverviewPage"));
const CompanyPortalLoginPage = lazy(() => import("./pages/CompanyPortalLoginPage"));
const CompanyPortalPasswordPage = lazy(() => import("./pages/CompanyPortalPasswordPage"));
const CompanyPortalRegisterPage = lazy(() => import("./pages/CompanyPortalRegisterPage"));
const CompanyAccountPortalPage = lazy(() => import("./pages/CompanyAccountPortalPage"));
const CompaniesPage = lazy(() => import("./pages/CompaniesPage"));
const CompanyProfilePage = lazy(() => import("./pages/CompanyProfilePage"));
const MyApplicationsPage = lazy(() => import("./pages/MyApplicationsPage"));
const AutoApplyPage = lazy(() => import("./pages/AutoApplyPage"));
const PartnersPage = lazy(() => import("./pages/PartnersPage"));
const ClubDemoPage = lazy(() => import("./pages/ClubDemoPage"));
const MyResumePage = lazy(() => import("./pages/MyResumePage"));
const ResumeLandingPage = lazy(() => import("./pages/ResumeLandingPage"));
const AccountModal = lazy(() => import("./components/AccountModal"));
const SavedItemsDrawer = lazy(() => import("./components/SavedItemsDrawer"));
const DarbakAssistant = lazy(() => import("./components/DarbakAssistant"));
const WeeklyOpportunityNudge = lazy(() =>
  import("./components/WeeklyOpportunityNudge")
);
const StudentFeedbackSurvey = lazy(() =>
  import("./components/StudentFeedbackSurvey")
);

const ADMIN_REVIEW_PATH = "/darbak-owner-review-2026";

const diagnosisFearOptions = [
  { value: "unknownTargets", label: "ما أعرف الجهات" },
  { value: "noCv", label: "ما عندي CV" },
  { value: "rejection", label: "أخاف ما أنقبل" },
  { value: "email", label: "ما أعرف أرسل إيميل" },
  { value: "late", label: "البداية متأخرة" },
];

const diagnosisDefaultAnswers = {
  major: "",
  city: "",
  hasCv: "",
  appliedBefore: "",
  knowsWhere: "",
  priority: "",
  fear: "",
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const buildTrainingDiagnosis = (answers) => {
  let lostScore = 34;

  if (answers.hasCv === "no") lostScore += 18;
  if (answers.appliedBefore === "no") lostScore += 12;
  if (answers.knowsWhere === "no") lostScore += 16;
  if (!answers.city) lostScore += 5;
  if (answers.priority === "reward") lostScore += 6;

  const fearScores = {
    unknownTargets: 14,
    noCv: 18,
    rejection: 12,
    email: 10,
    late: 18,
  };
  lostScore += fearScores[answers.fear] || 8;

  if (answers.hasCv === "yes") lostScore -= 7;
  if (answers.appliedBefore === "yes") lostScore -= 6;
  if (answers.knowsWhere === "yes") lostScore -= 8;

  const percent = clamp(lostScore, 29, 96);

  if (answers.priority === "reward") {
    return {
      name: "صياد المكافآت",
      percent,
      stage: "عين على التجربة وعين على المكافأة",
      note: "الطموح مفهوم، بس لا تخلي المكافأة تخفي جودة البيئة.",
    };
  }

  if (answers.fear === "late") {
    return {
      name: "طالب آخر لحظة",
      percent,
      stage: "الوقت بدأ يركض، بس باقي في مجال",
      note: "لا تنتظر القروب. ابدأ بخطوة صغيرة اليوم.",
    };
  }

  if (answers.hasCv === "no" || answers.fear === "noCv") {
    return {
      name: "جاهز لكن ناقصك CV",
      percent,
      stage: "الحماس موجود، الملف يحتاج ترتيب",
      note: "ابدأ بالسيرة ثم اطلع على الجهات المناسبة.",
    };
  }

  if (answers.appliedBefore === "yes" && answers.knowsWhere === "yes") {
    return {
      name: "باحث تدريب محترف",
      percent,
      stage: "باقي لك جهة مرتبة تبدأ منها",
      note: "رتب خياراتك حسب المدينة والتخصص وكمّل تقديمك.",
    };
  }

  if (answers.knowsWhere === "no" && answers.appliedBefore === "no") {
    return {
      name: "بانتظار رابط القروب",
      percent,
      stage: "لا تجعل القروب هو الخطة الوحيدة",
      note: "دربك يعطيك قائمة تبدأ منها بدون دوخة البحث.",
    };
  }

  if (answers.fear === "unknownTargets" || answers.fear === "email") {
    return {
      name: "جاهز لكن ضايع",
      percent,
      stage: "الهدف معروف، لكن البداية مو واضحة",
      note: "ابدأ بجهات مناسبة ثم استخدم نموذج تواصل بسيط.",
    };
  }

  return {
    name: "متدرب تحت الضغط",
    percent,
    stage: "قبل الزحمة بخطوة",
    note: "وضعك قابل للإنقاذ، بس يحتاج بداية مرتبة.",
  };
};

const buildGuideRecommendation = (answers) => {
  if (answers.fear === "unknownTargets") {
    return {
      title: "ابدأ بقائمة جهات بدل البحث من الصفر",
      text: "رتب أول قائمة تقديم لك بروابط وجهات واضحة بدل التنقل بين مصادر كثيرة.",
    };
  }

  if (answers.fear === "email") {
    return {
      title: "خل أول تواصل أسهل",
      text: "ابدأ بصياغة مرتبة وخطة متابعة واضحة بدل التردد قبل إرسال أول رسالة.",
    };
  }

  if (answers.fear === "late") {
    return {
      title: "اختصر وقت البحث وابدأ مباشرة",
      text: "لما الوقت يضغط، الأفضل تمشي على خطوات قصيرة: جهات، روابط، متابعة، ثم تقرير.",
    };
  }

  if (answers.hasCv === "no" || answers.fear === "noCv") {
    return {
      title: "رتب ملفك ثم ابدأ التقديم بثقة",
      text: "ابدأ من ترتيب الاستعداد، ثم انتقل للتقديم والمتابعة بدون تشتت.",
    };
  }

  if (answers.priority === "reward") {
    return {
      title: "دور على فرصة مناسبة بدون ما تضيع الجودة",
      text: "وازن بين المكافأة، البيئة، وجودة التجربة بخطة بحث ومتابعة أوضح.",
    };
  }

  return {
    title: "حوّل التشخيص إلى خطة تقديم",
    text: "خذ نتيجة التشخيص وحولها لخطوات عملية من البحث إلى التقديم والمتابعة.",
  };
};

const PageLoadingFallback = () => (
  <div
    style={{
      minHeight: "260px",
      display: "grid",
      placeItems: "center",
      color: "var(--app-text-soft)",
      fontFamily: "'IBM Plex Sans Arabic', 'Aniq', 'Cairo', sans-serif",
      fontWeight: 800,
    }}
  >
    جارِ التحميل...
  </div>
);

function SubscribeRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const subscribeSource = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get("source") || "subscribe_page";
  }, [location.search]);
  const subscribePlan = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const plan = params.get("plan") || "";
    if (["resume", "darbak_resume", "darbak_plus_resume"].includes(plan)) {
      return "darbak_resume";
    }
    return ["monthly", "darbak_plus"].includes(plan) ? "darbak_plus" : plan;
  }, [location.search]);
  const subscribeStep = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get("step") || "";
  }, [location.search]);
  const subscribeReturnTo = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get("returnTo") || "";
  }, [location.search]);
  const hasRequestedPlanAccess = useCallback(() => {
    const pass = getStoredPremiumPass();
    if (!pass) return false;

    const capabilities = getSubscriptionCapabilities(pass);

    if (subscribePlan === "darbak_resume") return capabilities.hasResumeAccess;
    if (subscribePlan === "darbak_plus") return capabilities.hasCoreAccess;

    if (!subscribePlan) return hasActivePremiumPass();

    return pass.planId === subscribePlan;
  }, [subscribePlan]);
  const [isPremiumActive, setIsPremiumActive] = useState(
    () => typeof window !== "undefined" && hasRequestedPlanAccess()
  );
  const openSubscribeGate = useCallback(() => {
    if (hasRequestedPlanAccess()) {
      setIsPremiumActive(true);
      return;
    }

    window.dispatchEvent(
      new CustomEvent(PREMIUM_ACCESS_EVENT, {
        detail: {
          feature: "subscribe_page",
          title: subscribePlan === "darbak_resume" ? "دربك+ سيرة" : "دربك+",
          source: subscribeSource,
          returnTo: subscribeReturnTo,
          defaultPlanId: subscribePlan || "darbak_plus",
          openCheckout: subscribeStep === "checkout",
        },
      })
    );
  }, [hasRequestedPlanAccess, subscribePlan, subscribeSource, subscribeStep, subscribeReturnTo]);

  useEffect(() => {
    const refreshPremiumStatus = () =>
      setIsPremiumActive(hasRequestedPlanAccess());

    refreshPremiumStatus();
    window.addEventListener(PREMIUM_STATUS_EVENT, refreshPremiumStatus);
    window.addEventListener("storage", refreshPremiumStatus);
    window.addEventListener("focus", refreshPremiumStatus);
    return () => {
      window.removeEventListener(PREMIUM_STATUS_EVENT, refreshPremiumStatus);
      window.removeEventListener("storage", refreshPremiumStatus);
      window.removeEventListener("focus", refreshPremiumStatus);
    };
  }, [hasRequestedPlanAccess]);

  useEffect(() => {
    trackEvent("subscribe_page_view", {
      page: location.pathname,
      metadata: {
        source: subscribeSource,
        plan: subscribePlan || "darbak_plus",
      },
    });

    if (isPremiumActive) return undefined;

    const openTimer = window.setTimeout(openSubscribeGate, 0);
    return () => window.clearTimeout(openTimer);
  }, [
    isPremiumActive,
    location.pathname,
    openSubscribeGate,
    subscribePlan,
    subscribeSource,
    subscribeStep,
  ]);

  if (isPremiumActive) {
    return (
      <section
        dir="rtl"
        style={{
          minHeight: "52vh",
          display: "grid",
          placeItems: "center",
          textAlign: "center",
          padding: "28px 14px",
        }}
      >
        <div
          style={{
            width: "min(520px, 100%)",
            border: "1px solid var(--app-brand-border)",
            borderRadius: "22px",
            background: "var(--app-surface)",
            boxShadow: "0 18px 46px var(--app-shadow)",
            padding: "28px",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              borderRadius: "999px",
              background: "var(--app-brand-soft)",
              color: "var(--app-brand)",
              padding: "6px 14px",
              fontWeight: 900,
              marginBottom: "12px",
            }}
          >
            {subscribePlan === "darbak_resume"
              ? "دربك+ سيرة فعال"
              : "دربك+ فعال"}
          </span>
          <h1
            style={{
              margin: "0 0 10px",
              color: "var(--app-text)",
              fontSize: "clamp(24px, 4vw, 34px)",
              lineHeight: 1.35,
            }}
          >
            المزايا المتقدمة مفتوحة لك
          </h1>
          <p
            style={{
              margin: "0 auto 20px",
              color: "var(--app-text-soft)",
              lineHeight: 1.8,
              maxWidth: "420px",
            }}
          >
            حسابك يملك وصولًا كاملًا، لذلك ما نعرض لك باقات الاشتراك.
          </p>
          <button
            type="button"
            onClick={() =>
              navigate(
                subscribePlan === "darbak_resume"
                  ? "/my-resume"
                  : "/where-to-train"
              )
            }
            style={{
              border: "none",
              borderRadius: "14px",
              background: "var(--app-brand)",
              color: "var(--app-bg)",
              padding: "12px 20px",
              fontFamily: "inherit",
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            {subscribePlan === "darbak_resume"
              ? "افتح سيرتي بدربك"
              : "استكشف الفرص والجهات"}
          </button>
          {subscribePlan === "darbak_resume" && <p><Link to="/resume?source=subscription_page" style={{ color: "var(--app-brand)" }} onClick={() => { if (!getResumeDiscoveryAttribution().source) setResumeDiscoveryAttribution({ source: "subscription_page", pageContext: "subscribe" }); trackResumeDiscovery("resume_example_clicked", { source: "subscription_page", pageContext: "subscribe", planId: "darbak_resume" }); }}>شاهد نموذج السيرة قبل الاشتراك</Link></p>}
        </div>
      </section>
    );
  }

  return (
    <section
      dir="rtl"
      style={{
        minHeight: "52vh",
        display: "grid",
        placeItems: "center",
        textAlign: "center",
        padding: "28px 14px",
      }}
    >
      <div
        style={{
          width: "min(560px, 100%)",
          border: "1px solid var(--app-border)",
          borderRadius: "22px",
          background: "var(--app-surface)",
          boxShadow: "0 18px 46px var(--app-shadow)",
          padding: "28px",
        }}
      >
        <span
          style={{
            display: "inline-flex",
            borderRadius: "999px",
            background: "var(--app-brand-soft)",
            color: "var(--app-brand)",
            padding: "6px 14px",
            fontWeight: 900,
            marginBottom: "12px",
          }}
        >
          دربك+
        </span>
        <h1
          style={{
            margin: "0 0 10px",
            color: "var(--app-text)",
            fontSize: "clamp(26px, 4vw, 38px)",
            lineHeight: 1.35,
          }}
        >
          كمل استكشاف التجارب والفرص
        </h1>
        <p
          style={{
            margin: "0 auto 20px",
            color: "var(--app-text-soft)",
            lineHeight: 1.8,
            maxWidth: "430px",
          }}
        >
          باقات دربك+ تفتح لك المزايا المتقدمة، ولو ما ظهرت النافذة اضغط الزر
          بالأسفل.
        </p>
        <div
          style={{
            display: "flex",
            gap: "10px",
            justifyContent: "center",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => startSubscriptionFlow({ source: "subscription_page", navigate })}
            style={{
              border: "none",
              borderRadius: "14px",
              background: "var(--app-brand)",
              color: "var(--app-bg)",
              padding: "12px 20px",
              fontFamily: "inherit",
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            عرض باقات دربك+
          </button>
          <Link to="/resume?source=subscription_page" style={{ color: "var(--app-brand)", alignSelf: "center" }} onClick={() => { if (!getResumeDiscoveryAttribution().source) setResumeDiscoveryAttribution({ source: "subscription_page", pageContext: "subscribe" }); trackResumeDiscovery("resume_example_clicked", { source: "subscription_page", pageContext: "subscribe", planId: "darbak_resume" }); }}>شاهد نموذج السيرة قبل الاشتراك</Link>
          <button
            type="button"
            onClick={() => navigate("/")}
            style={{
              border: "1px solid var(--app-border)",
              borderRadius: "14px",
              background: "transparent",
              color: "var(--app-text)",
              padding: "12px 20px",
              fontFamily: "inherit",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            الرجوع للرئيسية
          </button>
        </div>
      </div>
    </section>
  );
}

function PlatformUpdateNotice() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showNotice, setShowNotice] = useState(false);
  const [step, setStep] = useState("intro");
  const [answers, setAnswers] = useState(diagnosisDefaultAnswers);
  const [shareStatus, setShareStatus] = useState("");

  useEffect(() => {
    const isAdminPage = location.pathname === ADMIN_REVIEW_PATH;
    if (isAdminPage) setShowNotice(false);
  }, [location.pathname]);

  useEffect(() => {
    const openDiagnosisCard = () => {
      setStep("intro");
      setAnswers(diagnosisDefaultAnswers);
      setShareStatus("");
      setShowNotice(true);
    };

    window.addEventListener("darbak:open-training-diagnosis", openDiagnosisCard);
    return () => {
      window.removeEventListener(
        "darbak:open-training-diagnosis",
        openDiagnosisCard
      );
    };
  }, []);

  const diagnosis = useMemo(
    () => buildTrainingDiagnosis(answers),
    [answers]
  );
  const selectedMajorLabel =
    specializationOptions.find((option) => option.value === answers.major)
      ?.label || answers.major;
  const selectedCityLabel = answers.city || "كل المدن";
  const isReadyForDiagnosis =
    answers.major &&
    answers.hasCv &&
    answers.appliedBefore &&
    answers.knowsWhere &&
    answers.priority &&
    answers.fear;
  const targetCount = answers.city ? 12 : 15;
  const experienceCount = answers.appliedBefore === "yes" ? 6 : 4;
  const suggestedSolution = `${targetCount} جهة مناسبة + ${experienceCount} تجارب سابقة + نموذج إيميل تقديم`;
  const guideRecommendation = buildGuideRecommendation(answers);
  const shareOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://darbak.space";
  const shareText = `تشخيص دربك
الاسم: ${diagnosis.name}
التخصص: ${selectedMajorLabel || "غير محدد"}
المدينة: ${selectedCityLabel}
مستوى الضياع: ${diagnosis.percent}%
الحالة: ${diagnosis.stage}
الحل المقترح: ${suggestedSolution}
التوصية: ${diagnosis.note}

ابدأ من دربك: ${shareOrigin}/where-to-train`;

  const closeNotice = () => setShowNotice(false);

  const updateAnswer = (field, value) => {
    setAnswers((currentAnswers) => ({
      ...currentAnswers,
      [field]: value,
    }));
    setShareStatus("");
  };

  const openTrainingFinder = () => {
    closeNotice();
    navigate("/where-to-train");
  };

  const completeDiagnosis = () => {
    trackEvent("diagnosis_completed", {
      major: selectedMajorLabel,
      city: answers.city,
      resultsCount: diagnosis.percent,
      metadata: {
        diagnosisName: diagnosis.name,
        diagnosisPercent: diagnosis.percent,
        stage: diagnosis.stage,
        hasCv: answers.hasCv,
        appliedBefore: answers.appliedBefore,
        knowsWhere: answers.knowsWhere,
        priority: answers.priority,
        fear: answers.fear,
      },
    });
    setStep("result");
  };

  const shareDiagnosis = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: "تشخيص دربك",
          text: shareText,
        });
        setShareStatus("تم فتح المشاركة.");
        return;
      }

      await navigator.clipboard.writeText(shareText);
      setShareStatus("تم نسخ التشخيص.");
    } catch {
      setShareStatus("انسخ التشخيص يدويًا إذا ما ظهرت المشاركة.");
    }
  };

  const optionButtonStyle = (active) => ({
    border: `1px solid ${
      active ? "var(--app-brand)" : "var(--app-brand-border)"
    }`,
    background: active ? "var(--app-brand)" : "var(--app-input-bg)",
    color: active ? "#07100e" : "var(--app-text)",
    borderRadius: "999px",
    padding: "9px 12px",
    cursor: "pointer",
    fontFamily: "inherit",
    fontWeight: active ? "900" : "700",
    fontSize: "13px",
    lineHeight: 1.4,
  });
  const fieldLabelStyle = {
    display: "grid",
    gap: "7px",
    color: "var(--app-text-soft)",
    fontSize: "13px",
    fontWeight: "800",
    textAlign: "right",
  };
  const selectStyle = {
    width: "100%",
    padding: "11px 12px",
    borderRadius: "13px",
    border: "1px solid var(--app-border)",
    background: "var(--app-input-bg)",
    color: "var(--app-text)",
    fontFamily: "inherit",
    outline: "none",
  };

  const renderIntro = () => (
    <>
      <div
        aria-hidden="true"
        style={{
          width: "54px",
          height: "54px",
          borderRadius: "18px",
          display: "grid",
          placeItems: "center",
          margin: "0 auto 12px",
          background: "var(--app-brand-soft)",
          color: "var(--app-brand)",
          fontSize: "25px",
        }}
      >
        🎯
      </div>
      <p
        style={{
          margin: 0,
          color: "var(--app-brand)",
          fontWeight: "800",
          fontSize: "14px",
        }}
      >
        بطاقة تشخيص المتدرب
      </p>
      <h2
        id="platform-update-title"
        style={{
          margin: "4px 0 0",
          color: "var(--app-text)",
          fontSize: "clamp(22px, 4vw, 29px)",
          lineHeight: 1.45,
        }}
      >
        خل دربك يرتب لك البداية
      </h2>
      <p
        style={{
          margin: "10px auto 0",
          color: "var(--app-text-soft)",
          fontSize: "14px",
          lineHeight: 1.9,
          maxWidth: "410px",
        }}
      >
        جاوب على كم سؤال، ودربك يشخّص لك حالتك التدريبية ويعطيك أول خطوة
        تبدأ منها.
      </p>
      <div
        style={{
          display: "flex",
          gap: "10px",
          flexWrap: "wrap",
          justifyContent: "center",
          marginTop: "18px",
        }}
      >
        <button
          type="button"
          onClick={() => setStep("questions")}
          style={{
            background: "var(--app-brand)",
            color: "#07100e",
            border: "none",
            borderRadius: "12px",
            padding: "10px 16px",
            cursor: "pointer",
            fontFamily: "inherit",
            fontWeight: "900",
            boxShadow: "0 0 14px var(--app-brand-border)",
          }}
        >
          ابدأ التشخيص
        </button>
        <button
          type="button"
          onClick={closeNotice}
          style={{
            background: "transparent",
            color: "var(--app-text-soft)",
            border: "1px solid var(--app-border)",
            borderRadius: "12px",
            padding: "10px 14px",
            cursor: "pointer",
            fontFamily: "inherit",
            fontWeight: "700",
          }}
        >
          لاحقًا
        </button>
      </div>
    </>
  );

  const renderQuestions = () => (
    <div style={{ display: "grid", gap: "13px" }}>
      <div style={{ textAlign: "center" }}>
        <p
          style={{
            margin: 0,
            color: "var(--app-brand)",
            fontSize: "13px",
            fontWeight: "900",
          }}
        >
          أسئلة سريعة
        </p>
        <h2
          id="platform-update-title"
          style={{
            margin: "3px 0 0",
            color: "var(--app-text)",
            fontSize: "clamp(20px, 4vw, 25px)",
            lineHeight: 1.45,
          }}
        >
          نعطيك تشخيصك التدريبي
        </h2>
      </div>

      <label style={fieldLabelStyle}>
        وش تخصصك؟
        <select
          value={answers.major}
          onChange={(event) => updateAnswer("major", event.target.value)}
          style={selectStyle}
        >
          <option value="">اختر تخصصك</option>
          {specializationOptions.map((specialization) => (
            <option key={specialization.value} value={specialization.value}>
              {specialization.label}
            </option>
          ))}
        </select>
      </label>

      <label style={fieldLabelStyle}>
        أي مدينة مناسبة للتدريب؟
        <select
          value={answers.city}
          onChange={(event) => updateAnswer("city", event.target.value)}
          style={selectStyle}
        >
          <option value="">كل المدن</option>
          {trainingCityOptions.map((cityName) => (
            <option key={cityName} value={cityName}>
              {cityName}
            </option>
          ))}
        </select>
      </label>

      {[
        {
          field: "hasCv",
          label: "عندك CV جاهز؟",
          options: [
            ["yes", "نعم جاهز"],
            ["no", "لسه أحتاج أرتبه"],
          ],
        },
        {
          field: "appliedBefore",
          label: "قدمت على جهات قبل؟",
          options: [
            ["yes", "نعم قدمت"],
            ["no", "لا، ما بدأت"],
          ],
        },
        {
          field: "knowsWhere",
          label: "تعرف وين تقدم؟",
          options: [
            ["yes", "عندي فكرة"],
            ["no", "ضايع شوي"],
          ],
        },
        {
          field: "priority",
          label: "المكافأة أهم أم التجربة؟",
          options: [
            ["experience", "الأهم التجربة"],
            ["reward", "المكافأة أهم شيء"],
            ["both", "الاثنين مهمين"],
          ],
        },
      ].map((question) => (
        <div key={question.field} style={{ display: "grid", gap: "8px" }}>
          <div style={{ ...fieldLabelStyle, display: "block" }}>
            {question.label}
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {question.options.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => updateAnswer(question.field, value)}
                style={optionButtonStyle(answers[question.field] === value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div style={{ display: "grid", gap: "8px" }}>
        <div style={{ ...fieldLabelStyle, display: "block" }}>
          أكثر شيء مخوفك؟
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {diagnosisFearOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateAnswer("fear", option.value)}
              style={optionButtonStyle(answers.fear === option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
          marginTop: "2px",
        }}
      >
        <button
          type="button"
          onClick={() => setStep("intro")}
          style={{
            background: "transparent",
            color: "var(--app-text-soft)",
            border: "1px solid var(--app-border)",
            borderRadius: "12px",
            padding: "10px 14px",
            cursor: "pointer",
            fontFamily: "inherit",
            fontWeight: "700",
          }}
        >
          رجوع
        </button>
        <button
          type="button"
          disabled={!isReadyForDiagnosis}
          onClick={completeDiagnosis}
          style={{
            background: isReadyForDiagnosis
              ? "var(--app-brand)"
              : "var(--app-border)",
            color: isReadyForDiagnosis ? "#07100e" : "var(--app-text-soft)",
            border: "none",
            borderRadius: "12px",
            padding: "10px 16px",
            cursor: isReadyForDiagnosis ? "pointer" : "not-allowed",
            fontFamily: "inherit",
            fontWeight: "900",
          }}
        >
          اعرض التشخيص
        </button>
      </div>
    </div>
  );

  const renderResult = () => (
    <div
      style={{
        border: "1px solid var(--app-brand-border)",
        borderRadius: "22px",
        padding: "18px",
        background:
          "linear-gradient(145deg, var(--app-card), var(--app-surface))",
        boxShadow: "0 18px 40px var(--app-shadow)",
        textAlign: "right",
        display: "grid",
        gap: "16px",
      }}
    >
      <div>
        <p
          id="platform-update-title"
          style={{
            margin: "0 0 10px",
            textAlign: "center",
            color: "var(--app-brand)",
            fontSize: "15px",
            fontWeight: "900",
          }}
        >
          تشخيص دربك
        </p>
        <strong
          style={{
            display: "block",
            fontSize: "24px",
            lineHeight: 1.35,
            textAlign: "center",
            color: "var(--app-text)",
            marginBottom: "12px",
          }}
        >
          {diagnosis.name}
        </strong>

        <div style={{ display: "grid", gap: "13px", color: "var(--app-text)" }}>
          {[
            ["التخصص", selectedMajorLabel],
            ["المدينة", selectedCityLabel],
            ["مستوى الضياع", `${diagnosis.percent}%`],
            ["المرحلة الحالية", diagnosis.stage],
            ["الحل المقترح", suggestedSolution],
            ["التوصية", diagnosis.note],
          ].map(([label, value]) => (
            <div key={label} style={{ display: "grid", gap: "3px" }}>
              <span
                style={{
                  color: "var(--app-brand)",
                  fontSize: "15px",
                  fontWeight: "900",
                  lineHeight: 1.4,
                }}
              >
                {label}
              </span>
              <span
                style={{
                  color: "var(--app-text)",
                  fontSize: label === "مستوى الضياع" ? "22px" : "15px",
                  lineHeight: 1.8,
                  fontWeight: label === "مستوى الضياع" ? "900" : "700",
                }}
              >
                {value}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          borderTop: "1px solid var(--app-border)",
          paddingTop: "15px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div style={{ display: "grid", gap: "5px" }}>
          <span
            style={{
              color: "var(--app-brand)",
              fontSize: "14px",
              fontWeight: "900",
            }}
          >
            الخطوة التالية
          </span>
          <strong
            style={{
              color: "var(--app-text)",
              fontSize: "18px",
              lineHeight: 1.55,
            }}
          >
            {guideRecommendation.title}
          </strong>
          <p
            style={{
              margin: 0,
              color: "var(--app-text-soft)",
              fontSize: "14px",
              lineHeight: 1.8,
            }}
          >
            {guideRecommendation.text}
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "9px",
          }}
        >
          <button
            type="button"
            onClick={openTrainingFinder}
            style={{
              display: "grid",
              gap: "4px",
              background: "var(--app-brand)",
              color: "#07100e",
              border: "none",
              borderRadius: "14px",
              padding: "12px",
              cursor: "pointer",
              fontFamily: "inherit",
              textAlign: "right",
            }}
          >
            <strong style={{ fontSize: "14px", lineHeight: 1.5 }}>
              اعرض جهات تناسبك الآن
            </strong>
            <span style={{ fontSize: "12px", lineHeight: 1.6, fontWeight: "700" }}>
              نبدأ من تخصصك ومدينتك مباشرة
            </span>
          </button>

        </div>

        <div
          style={{
            display: "flex",
            gap: "9px",
            justifyContent: "center",
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => setStep("questions")}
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
            تعديل الإجابات
          </button>
          <button
            type="button"
            onClick={shareDiagnosis}
            style={{
              background: "transparent",
              color: "var(--app-brand)",
              border: "1px solid var(--app-brand-border)",
              borderRadius: "12px",
              padding: "10px 14px",
              cursor: "pointer",
              fontFamily: "inherit",
              fontWeight: "800",
            }}
          >
            مشاركة التشخيص
          </button>
        </div>

        {shareStatus && (
          <p
            style={{
              margin: 0,
              color: "var(--app-text-soft)",
              textAlign: "center",
              fontSize: "12px",
            }}
          >
            {shareStatus}
          </p>
        )}
      </div>
    </div>
  );

  if (!showNotice) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="platform-update-title"
      onClick={closeNotice}
      aria-live="polite"
      className="platform-update-overlay"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="platform-update-card"
        style={
          step === "questions"
            ? { width: "min(680px, 100%)" }
            : undefined
        }
      >
        <button
          type="button"
          onClick={closeNotice}
          aria-label="إغلاق بطاقة التشخيص"
          className="platform-update-close"
        >
          ×
        </button>

        {step === "intro" && renderIntro()}
        {step === "questions" && renderQuestions()}
        {step === "result" && renderResult()}
      </div>
    </div>
  );
}

function AppLayout({ theme, setTheme }) {
  const location = useLocation();
  const isAdminPage = location.pathname === ADMIN_REVIEW_PATH;
  const isPublicPortfolioPage = location.pathname.startsWith("/p/");
  const isCompanyApplicationsSharePage = location.pathname.startsWith(
    "/company-applications/"
  );
  const isCompanyPortalPage =
    location.pathname.startsWith("/company/") ||
    location.pathname === "/company-portal" ||
    location.pathname.startsWith("/company-portal/");
  const isHomePage = location.pathname === "/";
  const appStyle = {
    minHeight: "100vh",
    backgroundColor: "var(--app-bg)",
    color: "var(--app-text-soft)",
    fontFamily: "'IBM Plex Sans Arabic', 'Aniq', 'Cairo', sans-serif",
    display: "flex",
    flexDirection: "column",
    transition: "background-color 0.25s ease, color 0.25s ease",
  };

  const contentContainer = {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  };

  const contentStyle = {
    width: "100%",
    maxWidth: isHomePage ? "none" : "1200px",
    padding: isHomePage ? "0" : "40px 20px",
  };

  useEffect(() => {
    if (isAdminPage) return;

    trackEvent("page_view", {
      page: location.pathname,
      metadata: { search: location.search },
    });
  }, [isAdminPage, location.pathname, location.search]);

  const sessionStartedAtRef = useRef(null);
  const activeStartedAtRef = useRef(null);
  const activeDurationRef = useRef(0);
  const lastActivityAtRef = useRef(0);
  const sessionFlushedRef = useRef(false);

  useEffect(() => {
    if (isAdminPage || typeof window === "undefined") return undefined;

    const now = Date.now();
    sessionStartedAtRef.current = now;
    activeStartedAtRef.current = now;
    activeDurationRef.current = 0;
    lastActivityAtRef.current = now;
    sessionFlushedRef.current = false;

    const pauseActiveTime = () => {
      if (!activeStartedAtRef.current) return;
      const elapsed = Date.now() - activeStartedAtRef.current;
      // Five idle minutes end the active segment instead of inflating time.
      if (elapsed <= 5 * 60 * 1000) {
        activeDurationRef.current += elapsed;
      }
      activeStartedAtRef.current = null;
    };

    const markActivity = () => {
      if (document.visibilityState !== "visible") return;
      const activityNow = Date.now();
      if (sessionFlushedRef.current) {
        sessionStartedAtRef.current = activityNow;
        activeDurationRef.current = 0;
        sessionFlushedRef.current = false;
        activeStartedAtRef.current = activityNow;
      }
      if (activityNow - lastActivityAtRef.current > 5 * 60 * 1000) {
        activeStartedAtRef.current = activityNow;
      } else if (!activeStartedAtRef.current) {
        activeStartedAtRef.current = activityNow;
      }
      lastActivityAtRef.current = activityNow;
    };

    const sendSessionDuration = (reason = "exit") => {
      if (sessionFlushedRef.current) return;
      pauseActiveTime();
      const durationSeconds = Math.min(
        Math.round(activeDurationRef.current / 1000),
        3 * 60 * 60
      );
      if (durationSeconds < 5) return;

      sessionFlushedRef.current = true;
      trackEvent("user_session", {
        resultsCount: durationSeconds,
        metadata: { durationSeconds, reason },
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sendSessionDuration("hidden");
      } else {
        markActivity();
      }
    };

    const handlePageHide = () => {
      sendSessionDuration("exit");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);
    ["pointerdown", "keydown", "touchstart", "scroll"].forEach((eventName) =>
      window.addEventListener(eventName, markActivity, { passive: true })
    );

    return () => {
      sendSessionDuration("exit");
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      ["pointerdown", "keydown", "touchstart", "scroll"].forEach((eventName) =>
        window.removeEventListener(eventName, markActivity)
      );
    };
  }, [isAdminPage]);

  if (isAdminPage) {
    return (
      <div
        style={{
          ...appStyle,
          backgroundColor: "#0b0f14",
          color: "#d8e5e2",
        }}
      >
        <div
          style={{
            width: "100%",
            minHeight: "100vh",
            boxSizing: "border-box",
            padding: "34px 16px",
          }}
        >
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
              <Route path={ADMIN_REVIEW_PATH} element={<AdminReviewPage />} />
            </Routes>
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div style={appStyle}>
      {!isCompanyApplicationsSharePage && !isCompanyPortalPage && <Navbar theme={theme} setTheme={setTheme} />}
      <NationalDayOffer />

      {!isPublicPortfolioPage && !isCompanyApplicationsSharePage && !isCompanyPortalPage && <PlatformUpdateNotice />}
      {!isPublicPortfolioPage && !isCompanyApplicationsSharePage && !isCompanyPortalPage && <PremiumAccessGate />}
      {!isPublicPortfolioPage && !isCompanyApplicationsSharePage && !isCompanyPortalPage && (
        <Suspense fallback={null}>
          <AccountModal />
          <SavedItemsDrawer />
          <DarbakAssistant />
          <WeeklyOpportunityNudge />
          <StudentFeedbackSurvey />
        </Suspense>
      )}

      {/* المحتوى */}
      <div style={contentContainer}>
        <div className="app-content-frame" style={contentStyle}>
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/experiences" element={<ExperiencesPage />} />
              <Route path="/experiences/city/:citySlug" element={<ExperiencesPage />} />
              <Route path="/experiences/major/:majorSlug" element={<ExperiencesPage />} />
              <Route
                path="/experiences/city/:citySlug/major/:majorSlug"
                element={<ExperiencesPage />}
              />
              <Route path="/experiences/:experienceId" element={<ExperiencesPage />} />
              <Route path="/interviews" element={<InterviewsPage />} />
              <Route path="/companies" element={<CompaniesPage />} />
              <Route path="/companies/:companySlug" element={<CompanyProfilePage />} />
              <Route path="/where-to-train" element={<TrainingFinderPage />} />
              <Route path="/subscribe" element={<SubscribeRoute />} />
              <Route path="/resume" element={<ResumeLandingPage />} />
              <Route path="/my-resume" element={<MyResumePage />} />
              <Route path="/my-resume/setup" element={<MyResumePage />} />
              <Route path="/my-resume/build" element={<MyResumePage />} />
              <Route path="/my-resume/edit" element={<Navigate to="/my-resume/master" replace />} />
              <Route path="/my-resume/master" element={<MyResumePage />} />
              <Route path="/my-resume/review" element={<MyResumePage />} />
              <Route path="/my-resume/customizations" element={<MyResumePage />} />
              <Route path="/my-resume/versions/:versionId" element={<MyResumePage />} />
              <Route path="/my-resume/tailor" element={<MyResumePage />} />
              <Route path="/partners" element={<PartnersPage />} />
              <Route path="/for-companies" element={<CompanyAdvertisingPage />} />
              <Route path="/for-companies/order" element={<CompanyAdvertisingPage />} />
              <Route path="/clubs/demo" element={<ClubDemoPage />} />
              <Route path="/portofoili" element={<PortfolioBuilderPage />} />
              <Route path="/portfolio" element={<PortfolioBuilderPage />} />
              <Route path="/applications" element={<MyApplicationsPage />} />
              <Route path="/auto-apply" element={<AutoApplyPage />} />
              <Route
                path="/where-to-train/opportunity/:organizationSlug/:opportunityId"
                element={<TrainingFinderPage />}
              />
              <Route
                path="/where-to-train/opportunity/:opportunityId"
                element={<TrainingFinderPage />}
              />
              <Route
                path="/where-to-train/city/:citySlug"
                element={<TrainingFinderPage />}
              />
              <Route
                path="/where-to-train/major/:majorSlug"
                element={<TrainingFinderPage />}
              />
              <Route
                path="/where-to-train/city/:citySlug/major/:majorSlug"
                element={<TrainingFinderPage />}
              />
              <Route path="/apply/:companySlug" element={<CompanyApplyPage />} />
              <Route
                path="/company-applications/:shareToken"
                element={<CompanyApplicationsSharePage />}
              />
              <Route path="/company-portal/login" element={<CompanyPortalLoginPage theme={theme} setTheme={setTheme} />} />
              <Route path="/company-portal/register" element={<CompanyPortalRegisterPage theme={theme} setTheme={setTheme} />} />
              <Route path="/company-portal/set-password" element={<CompanyPortalPasswordPage kind="setup" theme={theme} setTheme={setTheme} />} />
              <Route path="/company-portal/reset-password" element={<CompanyPortalPasswordPage kind="reset" theme={theme} setTheme={setTheme} />} />
              <Route path="/company-portal/admin-view/:campaignId" element={<CompanyAccountPortalPage theme={theme} setTheme={setTheme} />} />
              <Route path="/company-portal" element={<CompanyAccountPortalPage theme={theme} setTheme={setTheme} />} />
              <Route path="/company/:companySlug" element={<CompanyPortalPage theme={theme} setTheme={setTheme} />} />
              <Route path="/company/:companySlug/program/:programId" element={<CompanyProgramOverviewPage theme={theme} setTheme={setTheme} />} />
              <Route path="/p/:slug" element={<PortfolioPage />} />
              <Route path="/legal" element={<LegalPage />} />
              <Route path="/terms" element={<LegalPage />} />
              <Route path="/privacy" element={<LegalPage />} />
              <Route path="/add-experience" element={<AddExperienceModal />} />
              <Route path="/share-experience" element={<ExperienceContributionEntry />} />
              <Route path="/rewards/resume" element={<ExperienceRewardResumePage />} />
              <Route path="/AddExperienceModal" element={<AddExperienceModal />} />
            </Routes>
          </Suspense>
        </div>
      </div>

      {!isCompanyApplicationsSharePage && !isCompanyPortalPage && <Footer />}
    </div>
  );
}

function App() {
  const [theme, setTheme] = useState(() => {
    if (typeof window === "undefined") return "dark";
    return resolveInitialTheme({
      pathname: window.location.pathname,
      storage: window.localStorage,
      matchMedia: window.matchMedia?.bind(window),
    });
  });

  // Only a theme the visitor picked is saved, so a system-based default keeps
  // following the system until they choose.
  const [themeChosen, setThemeChosen] = useState(() =>
    typeof window !== "undefined" && Boolean(getSavedTheme(window.localStorage))
  );
  const chooseTheme = useCallback((value) => {
    setThemeChosen(true);
    setTheme(value);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (themeChosen) window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme, themeChosen]);

  return (
    <Router>
      <AppLayout theme={theme} setTheme={chooseTheme} />
    </Router>
  );
}

export default App;
