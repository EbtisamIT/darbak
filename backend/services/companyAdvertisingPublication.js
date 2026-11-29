const { AdvertisingError } = require("./companyAdvertising");

function createAdvertisingPublisher({
  Company, Campaign, Opportunity, normalizeSlug, matchesCompany, createPortalToken, createShareToken, hydrateOpportunity, frontUrl,
}) {
  return async function publish(order, { activatedAt, expiresAt, applicationDeadline, companySlug, session }) {
    const draft = order.opportunityDraft;
    const normalizedSlug = normalizeSlug(companySlug || order.company.name);
    if (!normalizedSlug) throw new AdvertisingError(400, "اختاروا رابط الجهة من دليل الشركات.");
    let company = await Company.findOne({ slug: normalizedSlug }).session(session).lean();
    if (companySlug && (!company || !matchesCompany(company, order.company.name))) {
      throw new AdvertisingError(409, "رابط الجهة لا يطابق اسمها في الطلب. تحققوا من الاسم والأسماء البديلة في دليل الشركات.");
    }
    if (!companySlug) {
      const sameName = company || await Company.findOne({ $or: [
        { name: order.company.name }, { nameAr: order.company.name }, { nameEn: order.company.name },
        { aliases: order.company.name }, { contentAliases: order.company.name },
      ] }).session(session).lean();
      if (sameName) throw new AdvertisingError(409, "الجهة موجودة في الدليل. أدخلوا الرابط المختصر لربط الإعلان بها.");
      [company] = await Company.create([{
        name: order.company.name, slug: normalizedSlug, logoUrl: order.company.logoUrl, website: order.company.website,
        contactName: order.contact.name, contactEmail: order.contact.workEmail, status: "active", isPublished: true,
        showInStudentDirectory: true,
        ...(order.packageSnapshot.campaign ? { portalAccessToken: createPortalToken() } : {}),
      }], { session });
    } else if (company.status === "inactive" || !(company.isPublished || company.showInStudentDirectory)) {
      throw new AdvertisingError(409, "انشروا صفحة الجهة من دليل الشركات أولًا أو اختاروا جهة منشورة.");
    }
    const identity = { companyId: company._id, organizationName: company.name, city: draft.city,
      cities: [draft.city], specialties: draft.majors };
    let campaign;
    let payload;
    if (order.packageSnapshot.campaign) {
      [campaign] = await Campaign.create([{
        ...identity, slug: "training-" + order._id, companySlug: company.slug,
        organizationLogoUrl: order.company.logoUrl || company.logoUrl,
        opportunityTitle: draft.title, programType: draft.trainingType, description: draft.description,
        applicationDeadline, status: "open", applicationShareToken: createShareToken(),
        advertisingOrderId: order._id, advertisingEndsAt: expiresAt,
      }], { session });
      payload = await hydrateOpportunity({
        isDarbakApplication: true, companyApplicationCampaignId: String(campaign._id),
      }, campaign.toObject());
      // Company portal links are available to the admin after review. No
      // receipt-holder receives a credential for an existing company account.
      if (!company.portalAccessToken) {
        const token = createPortalToken();
        company = await Company.findOneAndUpdate({ _id: company._id }, { $set: { portalAccessToken: token } },
          { new: true, session }).lean();
      }
    } else {
      payload = {
        ...identity, title: draft.title, logoUrl: order.company.logoUrl || company.logoUrl, note: draft.description,
        applicationMethod: draft.applicationMethod,
        applicationUrl: draft.applicationMethod === "email" ? "mailto:" + draft.applicationEmail : draft.applicationUrl,
        sourceUrl: "", keywords: [draft.trainingType], deadline: applicationDeadline,
        sourceType: "admin", status: "active",
      };
    }
    const [opportunity] = await Opportunity.create([{
      ...payload, featured: false, advertisingOrderId: order._id, isSponsored: true,
      sponsorshipPackage: order.packageId, sponsoredFrom: activatedAt, sponsoredUntil: expiresAt,
    }], { session });
    return {
      companyId: company._id, opportunityId: opportunity._id, campaignId: campaign?._id,
      ...(campaign ? { portalUrl: frontUrl() + "/company/" + company.slug + "?access=" + company.portalAccessToken } : {}),
    };
  };
}

module.exports = { createAdvertisingPublisher };
