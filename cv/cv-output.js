"use strict";

(function(root, factory){
  const defaultFormat = typeof module === "object" && module.exports
    ? require("../i18n/format.js")
    : root.RoadlineFormat;
  const api = factory(defaultFormat);
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineCVOutput = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createRoadlineCVOutput(defaultFormat){
  const VALIDATION_MESSAGE_KEYS = Object.freeze({
    qualification_ce:"validation.qualification_ce",
    qualification_cpc:"validation.qualification_cpc",
    qualification_tachograph:"validation.qualification_tachograph",
    experience_range:"validation.experience_range",
    equipment_answer:"validation.equipment_answer",
    equipment_selection:"validation.equipment_selection",
    working_languages:"validation.working_languages",
    base_country:"validation.base_country",
    route_types:"validation.route_types",
    rotation:"validation.rotation",
    home_time:"validation.home_time",
    shifts:"validation.shifts",
    overnights:"validation.overnights",
    availability:"validation.availability",
    availability_date:"validation.availability_date",
    cv_name:"validation.cv_name",
    contact:"validation.contact",
    contact_email:"validation.contact_email",
    contact_phone:"validation.contact_phone"
  });

  function createProjector(dependencies){
    const options = dependencies && typeof dependencies === "object" ? dependencies : {};
    const model = options.model;
    const format = options.format || defaultFormat;
    const message = typeof options.message === "function" ? options.message : (_locale, key)=>key;
    const term = typeof options.term === "function" ? options.term : (_locale, group, code)=>`${group}.${code}`;
    if(!model || !format) throw new Error("CV output projection requires model and format dependencies.");

    const t = (locale, key)=>message(locale, key);
    const label = (locale, group, code)=>term(locale, group, code);
    const list = (values, locale)=>format.formatList(values, locale);
    const displayDate = (value, locale)=>format.formatDate(value, locale, {
      unknown:t(locale, "unknown"), ongoing:t(locale, "ongoing")
    });
    const displayMonth = (value, locale)=>format.formatYearMonth(value, locale, {
      unknown:t(locale, "unknown"), ongoing:t(locale, "ongoing")
    });

    function field(id, fieldLabel, value){
      return {id, label:fieldLabel, value:value === null || value === undefined ? "" : String(value)};
    }

    function section(id, title, fields = [], entries = [], className = ""){
      return {
        id,
        title,
        className,
        fields:fields.filter(item=>item.value !== ""),
        entries:entries.filter(item=>item.title || item.period || item.summary)
      };
    }

    function qualificationValue(qualification, code, locale, publicMode){
      const parts = [label(locale, "status", qualification.status || "unknown")];
      if(code === "cpc" && qualification.cpcType && qualification.cpcType !== "unknown"){
        parts.push(label(locale, "cpc", qualification.cpcType));
      }
      if(code === "adr" && Array.isArray(qualification.specialisations) && qualification.specialisations.length){
        parts.push(list(qualification.specialisations.map(value=>label(locale, "adr", value)), locale));
      }
      if(!publicMode && qualification.issuingCountry){
        parts.push(label(locale, "country", qualification.issuingCountry));
      }
      if(!publicMode && qualification.validUntil){
        const validUntil = displayDate(qualification.validUntil, locale);
        if(validUntil) parts.push(`${t(locale, "validUntil")} ${validUntil}`);
      }
      return parts.join(" · ");
    }

    function pairedFacts(items, locale, group){
      return list(items.map(item=>`${label(locale, group, item.code)} — ${label(locale, "level", item.level)}`), locale);
    }

    function routeValue(routes, locale){
      const types = routes.types || routes.routeTypes || [];
      const regions = routes.regions || routes.routeRegions || [];
      const countries = routes.countries || routes.routeCountries || [];
      const groups = [
        list(types.map(value=>label(locale, "route", value)), locale),
        list(regions.map(value=>label(locale, "routeRegion", value)), locale),
        list(countries.map(value=>label(locale, "country", value)), locale)
      ].filter(Boolean);
      return groups.join(" · ");
    }

    function publicProjection(dto, locale, projectionOptions = {}){
      const equipment = pairedFacts(dto.experience.equipment, locale, "equipment");
      const cargo = pairedFacts(dto.experience.cargo, locale, "cargo");
      const languages = list(dto.workingLanguages.map(item=>`${label(locale, "language", item.code)} — ${label(locale, "languageLevel", item.level)}`), locale);
      const base = list([label(locale, "country", dto.region.country), dto.region.city].filter(Boolean), locale);
      const shifts = list([
        `${t(locale, "dayShift")}: ${label(locale, "pref", dto.preferences.shifts.day)}`,
        `${t(locale, "nightShift")}: ${label(locale, "pref", dto.preferences.shifts.night)}`,
        `${t(locale, "weekends")}: ${label(locale, "pref", dto.preferences.shifts.weekends)}`
      ], locale);
      const availabilityParts = [label(locale, "availability", dto.preferences.availability.type)];
      if(dto.preferences.availability.period){
        const period = displayMonth(dto.preferences.availability.period, locale);
        if(period) availabilityParts.push(period);
      }
      const updated = format.formatRelativeDate(dto.updatedOn, locale, {
        today:projectionOptions.today,
        todayLabel:t(locale, "today"),
        yesterdayLabel:t(locale, "yesterday"),
        unknown:t(locale, "unknown")
      });
      return {
        kind:"public",
        locale,
        title:dto.displayName || "Driver C+E",
        badge:t(locale, "selfDeclared"),
        metadata:updated ? [field("updated", t(locale, "publicUpdated"), updated)] : [],
        sections:[
          section("qualifications", t(locale, "qualifications"), [
            field("ce", t(locale, "ceStatus"), qualificationValue(dto.qualifications.ce, "ce", locale, true)),
            field("cpc", t(locale, "cpcStatus"), qualificationValue(dto.qualifications.cpc, "cpc", locale, true)),
            field("tachograph", t(locale, "tachoStatus"), qualificationValue(dto.qualifications.tachograph, "tachograph", locale, true)),
            field("adr", t(locale, "adrStatus"), qualificationValue(dto.qualifications.adr, "adr", locale, true))
          ]),
          section("experience", t(locale, "experience"), [
            field("experience-range", t(locale, "actualExperience"), label(locale, "experience", dto.experience.ceRange)),
            field("equipment", t(locale, "equipmentRow"), equipment || t(locale, "noData")),
            field("cargo", t(locale, "cargoRow"), cargo || t(locale, "noData"))
          ]),
          section("languages", t(locale, "languages"), [
            field("working-languages", t(locale, "workingLanguageRow"), languages || t(locale, "noData"))
          ]),
          section("preferences", t(locale, "preferences"), [
            field("base", t(locale, "base"), base || t(locale, "unknown")),
            field("routes", t(locale, "routeType"), routeValue(dto.routes, locale) || t(locale, "unknown")),
            field("rotation", t(locale, "rotation"), label(locale, "rotation", dto.preferences.rotation)),
            field("home-time", t(locale, "homeTime"), label(locale, "homeTime", dto.preferences.homeTime)),
            field("conditions", t(locale, "conditions"), shifts),
            field("overnights", t(locale, "overnights"), label(locale, "overnight", dto.preferences.overnights)),
            field("availability", t(locale, "availabilityRow"), availabilityParts.join(" · ")),
            field("training", t(locale, "trainingRow"), list(dto.training.map(value=>label(locale, "training", value)), locale))
          ])
        ]
      };
    }

    function operationFields(profile, locale, mode){
      if(mode === "short"){
        const facts = model.getAddressedOperationFacts(profile, "short").map(operation=>{
          const parts = [
            operation.experience ? `${t(locale, "operationExperience")}: ${label(locale, "operationExperience", operation.experience)}` : "",
            operation.authorization ? `${t(locale, "operationAuthorization")}: ${label(locale, "authorization", operation.authorization)}` : "",
            operation.willingness ? `${t(locale, "operationWillingness")}: ${label(locale, "willingness", operation.willingness)}` : ""
          ].filter(Boolean);
          return `${label(locale, "operation", operation.code)} — ${list(parts, locale)}`;
        });
        return [field("operations", t(locale, "operationsRow"), list(facts, locale))];
      }
      const fieldLabels = {
        experience:["operationExperience", "operationExperience"],
        authorization:["operationAuthorization", "authorization"],
        willingness:["operationWillingness", "willingness"]
      };
      return model.getAddressedOperationFacts(profile, "detailed").map((fact, index)=>field(
        `operation-${fact.code}-${fact.field}-${index}`,
        `${label(locale, "operation", fact.code)} · ${t(locale, fieldLabels[fact.field][0])}`,
        label(locale, fieldLabels[fact.field][1], fact.value)
      ));
    }

    function addressedProjection(profile, projectionOptions = {}){
      const mode = projectionOptions.mode === "detailed" ? "detailed" : "short";
      const settings = model.getAddressedCVSettings(profile, mode);
      const locale = projectionOptions.locale || settings.locale;
      const selected = Array.isArray(projectionOptions.sections) ? projectionOptions.sections : settings.sections;
      const recipient = projectionOptions.recipient === undefined ? settings.recipient : projectionOptions.recipient;
      const q = profile.qualifications;
      const qualificationFields = [
        {code:"ce", key:"ceStatus", value:q.ce},
        {code:"cpc", key:"cpcStatus", value:q.cpc},
        {code:"tachograph", key:"tachoStatus", value:q.tachograph},
        {code:"adr", key:"adrStatus", value:q.adr}
      ].filter(item=>item.value.status && !(mode === "short" && item.code === "adr" && item.value.status === "absent"))
        .map(item=>field(item.code, t(locale, item.key), qualificationValue({
          ...item.value,
          status:model.effectiveQualificationStatus(item.value, projectionOptions.today)
        }, item.code, locale, false)));
      const base = list([label(locale, "country", profile.preferences.baseCountry), profile.preferences.baseCity].filter(Boolean), locale);
      const availabilityParts = profile.preferences.availability.type
        ? [label(locale, "availability", profile.preferences.availability.type)]
        : [];
      if(profile.preferences.availability.date){
        const availableOn = displayDate(profile.preferences.availability.date, locale);
        if(availableOn) availabilityParts.push(availableOn);
      }
      const shiftParts = [
        ["dayShift", profile.preferences.shifts.day],
        ["nightShift", profile.preferences.shifts.night],
        ["weekends", profile.preferences.shifts.weekends]
      ].filter(([, value])=>value).map(([key, value])=>`${t(locale, key)}: ${label(locale, "pref", value)}`);
      const preferenceFields = mode === "short"
        ? [
            field("base", t(locale, "base"), base),
            field("routes", t(locale, "routeType"), routeValue(profile.preferences, locale)),
            field("rotation", t(locale, "rotation"), profile.preferences.rotation ? label(locale, "rotation", profile.preferences.rotation) : ""),
            field("availability", t(locale, "availabilityRow"), availabilityParts.join(" · "))
          ]
        : [
            field("base", t(locale, "base"), base),
            field("routes", t(locale, "routeType"), routeValue(profile.preferences, locale)),
            field("rotation", t(locale, "rotation"), profile.preferences.rotation ? label(locale, "rotation", profile.preferences.rotation) : ""),
            field("home-time", t(locale, "homeTime"), profile.preferences.homeTime ? label(locale, "homeTime", profile.preferences.homeTime) : ""),
            field("conditions", t(locale, "conditions"), list(shiftParts, locale)),
            field("overnights", t(locale, "overnights"), profile.preferences.overnights ? label(locale, "overnight", profile.preferences.overnights) : ""),
            field("availability", t(locale, "availabilityRow"), availabilityParts.join(" · ")),
            field("training", t(locale, "trainingRow"), list(profile.training.map(value=>label(locale, "training", value)), locale))
          ];
      const history = profile.experience.employmentHistory
        .filter(entry=>entry.employer || entry.role || entry.startMonth || entry.endMonth || entry.summary)
        .map((entry, index)=>{
          const start = entry.startMonth ? displayMonth(entry.startMonth, locale) : "";
          const end = entry.endMonth ? displayMonth(entry.endMonth, locale) : (start ? t(locale, "ongoing") : "");
          return {
            id:`history-${index}`,
            title:[entry.role, entry.employer].filter(Boolean).join(" — ") || t(locale, "history"),
            period:[start, end].filter(Boolean).join(" — "),
            summary:entry.summary
          };
        });
      const allSections = [
        section("qualifications", t(locale, "qualifications"), qualificationFields),
        section("experience", t(locale, "experience"), [
          field("experience-range", t(locale, "actualExperience"), profile.experience.ceRange ? label(locale, "experience", profile.experience.ceRange) : ""),
          field("equipment", t(locale, "equipmentRow"), pairedFacts(profile.experience.equipment, locale, "equipment")),
          field("cargo", t(locale, "cargoRow"), pairedFacts(profile.experience.cargo, locale, "cargo")),
          ...operationFields(profile, locale, mode)
        ]),
        section("languages", t(locale, "languages"), [
          field("working-languages", t(locale, "workingLanguageRow"), list(profile.workingLanguages.map(item=>`${label(locale, "language", item.code)} — ${label(locale, "languageLevel", item.level)}`), locale))
        ]),
        section("preferences", t(locale, "preferences"), preferenceFields, [], mode === "short" ? "recruiter-snapshot full" : ""),
        section("history", t(locale, "history"), [], history, "full"),
        section("contact", t(locale, "contact"), [
          field("contact", t(locale, "contact"), profile.privateIdentity.contact.type && profile.privateIdentity.contact.value
            ? `${label(locale, "contact", profile.privateIdentity.contact.type)}: ${profile.privateIdentity.contact.value}`
            : ""),
          field("best-time", t(locale, "bestTime"), profile.privateIdentity.contact.bestTime)
        ], [], "full")
      ].filter(item=>selected.includes(item.id) && (item.fields.length || item.entries.length));
      const generatedDate = projectionOptions.generatedDate || model.localDateString();
      return {
        kind:"addressed",
        locale,
        mode,
        title:`${profile.privateIdentity.cvName || "Driver C+E"} — C+E`,
        badge:"",
        metadata:[
          recipient ? field("recipient", t(locale, "recipientRow"), recipient) : null,
          field("generated", t(locale, "generated"), displayDate(generatedDate, locale))
        ].filter(Boolean),
        sections:allSections
      };
    }

    return Object.freeze({publicProjection, addressedProjection});
  }

  function projectionText(projection){
    const lines = [projection.title];
    for(const item of projection.metadata || []) lines.push(`${item.label}: ${item.value}`);
    for(const section of projection.sections || []){
      lines.push("", section.title);
      for(const item of section.fields || []) lines.push(`${item.label}: ${item.value}`);
      for(const entry of section.entries || []){
        if(entry.title) lines.push(entry.title);
        if(entry.period) lines.push(entry.period);
        if(entry.summary) lines.push(entry.summary);
      }
    }
    return lines.join("\n");
  }

  function projectionSemantics(projection){
    return {
      locale:projection.locale,
      title:projection.title,
      metadata:(projection.metadata || []).map(({id, label, value})=>({id, label, value})),
      sections:(projection.sections || []).map(item=>({
        id:item.id,
        title:item.title,
        fields:item.fields.map(({id, label, value})=>({id, label, value})),
        entries:item.entries.map(({id, title, period, summary})=>({id, title, period, summary}))
      }))
    };
  }

  function exportValidationMessage(validation, locale, dependencies){
    const options = dependencies && typeof dependencies === "object" ? dependencies : {};
    const format = options.format || defaultFormat;
    const message = typeof options.message === "function" ? options.message : (_locale, key)=>key;
    const errors = validation && Array.isArray(validation.errors) ? validation.errors : [];
    const reasons = errors.map(code=>message(locale, VALIDATION_MESSAGE_KEYS[code] || "cvIncomplete"));
    return `${message(locale, "exportBlocked")} ${format.formatList(reasons,locale)}.`;
  }

  return Object.freeze({createProjector, projectionText, projectionSemantics, exportValidationMessage, VALIDATION_MESSAGE_KEYS});
});
