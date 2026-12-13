import {message} from "./messages.mjs";

const records = value => Array.isArray(value) ? value.filter(item => item && typeof item === "object" && !Array.isArray(item)) : [];
const list = value => Array.isArray(value) ? value : [];
const string = value => typeof value === "string" ? value.trim() : "";
const join = (...parts) => parts.filter(Boolean).join(" · ");
const moffett = "truck_mounted_forklift";

// Private addressed document. Only the leaves explicitly read here can reach the renderer.
// The caller supplies the civil date so preview and print can use the same expiry rules.
export function projectAddressed(profile, mode, today, {bridge, format, model}) {
  if (profile?.schemaVersion !== 3 || profile.professionCode !== "road_driver" || !["short","detailed"].includes(mode)) {
    throw new TypeError("Expected a v3 addressed CV");
  }
  const settings = profile.cvVariants?.[mode];
  const locale = bridge.locale(settings?.locale, "cv");
  const t = key => message(locale, key, bridge);
  const term = (group, code) => typeof code === "string" && code && bridge.codes(group).includes(code)
    ? bridge.term(locale, group, code) : "";
  const terms = (group, values) => format.formatList(list(values).map(code => term(group, code)), locale);
  const asset = code => ["vehicle","trailerBody","handlingEquipment","equipment"].map(group => term(group, code)).find(Boolean);
  const detail = mode === "detailed";
  const sections = [];
  function section(id, build) {
    if (!list(settings?.sections).includes(id)) return;
    const rows = [];
    build((label, ...values) => {
      const value = join(...values);
      if (label && value) rows.push({label, value});
    });
    if (rows.length) sections.push({id, title:t(id), rows});
  }
  const labeled = (key, value) => value ? t(key) + ": " + value : "";
  function documentStatus(record) {
    if (["held","valid"].includes(record.status) && record.validUntil && !format.isCalendarDate(record.validUntil)) return "unknown";
    return model.effectiveStatus(record, today);
  }
  const status = record => term("status", documentStatus(record)) || term("status", "unknown");
  function documentDetails(record) {
    const country = string(record.issuingCountry);
    const until = format.isCalendarDate(record.validUntil) && format.formatDate(record.validUntil, locale);
    return join(/^[A-Z]{2}$/.test(country) && (term("country",country) || country), labeled("validUntil", until),
      record.scope !== "legacy_declared" && labeled("scope", string(record.scope)));
  }
  const exp = profile.experience ?? {};
  const q = profile.qualifications ?? {};
  section("qualifications", row => {
    for (const licence of records(profile.licences?.entries)) {
      const category = term("licenceCategory", licence.category);
      const issued = licence.issuedOn;
      row(category, status(licence), licence.category === "B" && terms("licenceEndorsement", licence.endorsements),
        detail && issued?.precision && model.issuedOnPrecision(issued.value) === issued.precision && labeled("issuedDate", issued.value),
        documentDetails(licence));
    }
    for (const cpc of records(q.cpc)) row(t("cpcStatus"), status(cpc), cpc.cpcType !== "unknown" && term("cpc", cpc.cpcType),
      terms("licenceCategory", cpc.categories), documentDetails(cpc));
    for (const adr of records(q.adr)) row(t("adrStatus"), status(adr), terms("adr", adr.specialisations), documentDetails(adr));
    if (q.tachographCard) row(t("tachoStatus"), status(q.tachographCard), documentDetails(q.tachographCard));
    if (detail) for (const rec of records(profile.trainingRecords)) {
      if (!["course","certificate","employer_authorization","unspecified_legacy"].includes(rec.kind)) continue;
      const effective = documentStatus(rec);
      row(t(rec.kind), term("authorization", effective) || status(rec), asset(rec.assetCode),
        labeled("jurisdiction", string(rec.jurisdiction)), documentDetails(rec));
    }
  });
  section("experience", row => {
    for (const entry of records(exp.byCategory)) {
      const category = term("licenceCategory", entry.category);
      const historic = model.historicRanges.includes(entry.legacyRange) && entry.provenance === "v1" && entry.legacyRange + " " + t("yearRange");
      const duration = entry.state === "declared" ? term("experience", entry.range) || historic || t("declared")
        : ["none","unknown"].includes(entry.state) && term("experience", entry.state);
      row(category, duration);
    }
    const featured = settings?.featuredAssetCodes;
    const candidates = [];
    if (exp.equipmentAnswer !== "none") for (const entry of records(exp.assets)) {
      const label = asset(entry.code);
      if (label && entry.code !== moffett && term("level", entry.level)) candidates.push({
        code:entry.code, label, value:join(term("level", entry.level), term("experience", entry.durationRange)), level:entry.level
      });
    }
    if (detail && exp.equipmentAnswer === "none") row(t("equipmentRow"), t("noneEquipment"));
    for (const op of records(exp.operations)) {
      const label = term("operation", op.code);
      const practice = term("operationExperience", op.experience) || (op.experience === "unknown" && t("unknown"));
      const value = join(labeled("operationExperience", practice), term("experience", op.durationRange),
        labeled("operationAuthorization", term("authorization", op.authorization)),
        labeled("operationWillingness", term("willingness", op.willingness)));
      if (op.code === moffett && value) candidates.push({code:moffett, label, value, level:op.experience});
      else if (detail) row(label, value);
    }
    let shown = candidates;
    if (!detail) {
      const priority = ["independent","assisted","learning"];
      const rank = item => priority.includes(item.level) ? priority.indexOf(item.level) : priority.length;
      shown = featured === null ? candidates.sort((a,b) => rank(a) - rank(b)).slice(0,3)
        : list(featured).map(code => candidates.find(item => item.code === code)).filter(Boolean);
    }
    for (const item of shown) row(item.label, item.value);
    if (detail) {
      for (const cargo of records(exp.cargo)) row(term("cargo", cargo.code), term("level", cargo.level));
      const use = exp.tachographUse;
      if (use && ["never","unknown","assisted","independent"].includes(use.state)) {
        row(t("tachoUse"), use.state === "never" ? t("never") : term("level", use.state),
          list(use.types).filter(type => ["analogue","digital","smart"].includes(type)).map(t).join(", "),
          term("experience", use.durationRange));
      }
    }
  });
  section("preferences", row => {
    const p = profile.preferences ?? {};
    row(t("interest"), terms("workInterest", profile.workInterests?.roles));
    row(t("base"), term("country", p.baseCountry), string(p.baseCity));
    row(t("routes"), terms("route", p.routeTypes), terms("routeRegion", p.routeRegions), terms("country", p.routeCountries));
    row(t("rotation"), term("rotation", p.rotation));
    const availability = p.availability ?? {};
    const date = format.isCalendarDate(availability.date) && format.formatDate(availability.date, locale);
    if (availability.type !== "date" || date) row(t("availability"), term("availability", availability.type), availability.type === "date" && date);
    if (detail) {
      row(t("homeTime"), term("homeTime", p.homeTime));
      row(t("overnights"), term("overnight", p.overnights));
      for (const key of ["day","night","weekends"]) row(t(key === "weekends" ? key : key + "Shift"), term("pref", p.shifts?.[key]));
      row(t("willingToTrain"), terms("training", profile.training));
    }
  });
  section("languages", row => {
    for (const item of records(profile.workingLanguages)) row(term("language", item.code), term("languageLevel", item.level));
  });
  section("history", row => {
    for (const job of records(exp.employmentHistory)) {
      const role = join(string(job.role), string(job.employer));
      const start = format.isYearMonth(job.startMonth) && labeled("startMonth", format.formatYearMonth(job.startMonth, locale));
      const end = format.isYearMonth(job.endMonth) && labeled("endMonth", format.formatYearMonth(job.endMonth, locale));
      row(role || t("history"), join(start, end, string(job.summary)) || (role && "—"));
    }
  });
  section("contact", row => {
    const contact = profile.privateIdentity?.contact;
    if (term("contact", contact?.type) && string(contact.value)) {
      row(term("contact", contact.type), string(contact.value));
      row(t("bestTime"), string(contact.bestTime));
    }
  });
  return {mode, locale, heading:t(mode + "Cv"), declaration:t("driverDeclaration"),
    name:string(profile.privateIdentity?.cvName), recipient:labeled("recipientRow", string(settings?.recipient)), sections};
}
