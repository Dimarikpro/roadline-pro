(function initRoadlineCV(){
  "use strict";

  const model = globalThis.RoadlineCVModel;
  if(!model) throw new Error("RoadlineCVModel is required");
  const lifecycle = globalThis.RoadlineCVState;
  if(!lifecycle) throw new Error("RoadlineCVState is required");
  const formatter = globalThis.RoadlineFormat;
  if(!formatter) throw new Error("RoadlineFormat is required");
  const output = globalThis.RoadlineCVOutput;
  if(!output) throw new Error("RoadlineCVOutput is required");

  const PROFILE_KEY = "roadline_cv_profile_v2";
  const LEGACY_KEY = "roadline_cv_answers_v1";
  const LANG_KEY = "roadline_lang";
  const PUBLIC_LANG_KEY = "roadline_public_preview_lang";
  const STEP_KEY = "roadline_cv_step_v2";
  const SHARE_PARAM = "profile";
  const PUBLIC_LANG_PARAM = "lang";
  const STEP_COUNT = 6;

  const catalogs = globalThis.RoadlineCatalogBridge;
  if(!catalogs) throw new Error("Roadline localization catalogs must load before cv.js.");
  const localeCodes = surface=>catalogs.availableLocales(surface).map(entry=>entry.locale);
  const cvProjector = output.createProjector({
    model,
    format:formatter,
    message:(locale,key)=>catalogs.message(locale,key,"cv"),
    term:(locale,group,code)=>catalogs.term(locale,group,code,"cv")
  });
  const publicProjector = output.createProjector({
    model,
    format:formatter,
    message:(locale,key)=>catalogs.message(locale,key,"public"),
    term:(locale,group,code)=>catalogs.term(locale,group,code,"public")
  });

  function t(key, locale = state.lang, surface = "ui"){ return catalogs.message(locale, key, surface); }
  function valueLabel(group, code, locale = state.lang){ return catalogs.term(locale, group, code, "ui"); }
  function node(tag, className, text){
    const element = document.createElement(tag);
    if(className) element.className = className;
    if(text !== undefined) element.textContent = text;
    return element;
  }
  function option(value, label){ const item = document.createElement("option"); item.value = value; item.textContent = label; return item; }

  function populateLocaleSelect(id, surface, autonyms){
    const select = document.getElementById(id);
    select.replaceChildren(...catalogs.availableLocales(surface).map(entry=>option(
      entry.locale,
      autonyms ? entry.autonym : (entry.locale === "uk" ? "UA" : entry.locale.toUpperCase())
    )));
  }

  populateLocaleSelect("langSelect", "ui", false);
  populateLocaleSelect("publicLanguage", "public", false);
  populateLocaleSelect("sharedPublicLanguage", "public", false);
  populateLocaleSelect("cvLanguage", "cv", true);

  let migrationNotice = false;
  function loadProfile(locale, storage){
    try{
      const raw = lifecycle.safeGet(storage, PROFILE_KEY);
      if(raw){
        const profile = model.sanitizeProfile(JSON.parse(raw), {locale});
        const legacy = lifecycle.safeGet(storage, LEGACY_KEY);
        if(!profile.migration && legacy){
          try{
            const restored = model.backfillLegacyMigration(profile, JSON.parse(legacy), {locale});
            migrationNotice = lifecycle.safeSet(storage, PROFILE_KEY, JSON.stringify(restored));
            return restored;
          }catch(error){ return profile; }
        }
        return profile;
      }
    }catch(error){ /* use a clean profile */ }
    try{
      const legacy = lifecycle.safeGet(storage, LEGACY_KEY);
      if(legacy){
        const migrated = model.migrateLegacyAnswers(JSON.parse(legacy), {locale});
        migrationNotice = lifecycle.safeSet(storage, PROFILE_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }catch(error){ /* preserve legacy data and start without deleting it */ }
    return model.createEmptyProfile(locale);
  }

  function loadShared(currentRoute, locale){
    const decoded = model.decodeSharedProfile(currentRoute.encodedProfile || "", {locale});
    if(!decoded) return model.sanitizePublicProfile({});
    const current = currentRoute.url;
    const safe = new URL(current.origin + current.pathname);
    safe.searchParams.set(SHARE_PARAM, model.encodePublicProfile(decoded.publicProfile));
    const requestedLocale = current.searchParams.get(PUBLIC_LANG_PARAM);
    const normalizedRequestedLocale = lifecycle.normalizeLocale(requestedLocale, localeCodes("public"));
    if(normalizedRequestedLocale) safe.searchParams.set(PUBLIC_LANG_PARAM, normalizedRequestedLocale);
    safe.hash = "public-profile";
    if(safe.href !== current.href) history.replaceState(null, "", safe);
    return decoded.publicProfile;
  }

  const initialRoute = lifecycle.route(location.href);
  let storage = null;
  if(!initialRoute.shared){
    try{ storage = window.localStorage; }
    catch(_error){ storage = null; }
  }
  const bootstrap = initialRoute.shared
    ? lifecycle.sharedBootstrap(location.href, navigator, {publicLocales:localeCodes("public")})
    : lifecycle.editorBootstrap(location.href, storage, navigator, STEP_COUNT, {
      uiLocales:localeCodes("ui"),
      publicLocales:localeCodes("public")
    });
  const initialLang = catalogs.locale(bootstrap.uiLocale, "ui");
  const initialPublicLocale = catalogs.locale(bootstrap.publicLocale, "public");
  const sharedProfile = initialRoute.shared ? loadShared(bootstrap.route, initialPublicLocale) : null;
  const state = {
    lang:initialLang,
    publicLocale:initialPublicLocale,
    profile:initialRoute.shared ? null : loadProfile(initialLang, storage),
    step:bootstrap.step,
    sharedRequest:initialRoute.shared,
    sharedProfile,
    saveStatusKey:migrationNotice ? "migrated" : "saved",
    toastTimer:null,
    publicProjection:null,
    cvProjection:null,
    sharedProjection:null
  };

  function toast(message){
    const target = document.getElementById("toast");
    target.textContent = message;
    target.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(()=>target.classList.remove("show"), 2200);
  }

  function saveProfile(){
    state.profile.updatedAt = new Date().toISOString();
    state.profile = model.sanitizeProfile(state.profile, {locale:state.profile.locale});
    state.saveStatusKey = lifecycle.safeSet(storage, PROFILE_KEY, JSON.stringify(state.profile)) ? "saved" : null;
    renderSaveStatus();
    renderOutputs();
  }

  function saveCVSettings(){
    state.saveStatusKey = lifecycle.safeSet(storage, PROFILE_KEY, JSON.stringify(state.profile)) ? "saved" : null;
    renderSaveStatus();
  }

  function update(mutator, rerender = false){
    mutator(state.profile);
    saveProfile();
    if(rerender) renderStep();
  }

  function applyTranslations(){
    document.documentElement.lang = state.lang;
    document.documentElement.dir = catalogs.direction(state.lang, "ui");
    document.querySelectorAll("[data-i18n]").forEach(element=>{ element.textContent = t(element.dataset.i18n); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(element=>{ element.placeholder = t(element.dataset.i18nPlaceholder); });
    document.querySelectorAll("[data-i18n-aria-label]").forEach(element=>{ element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel)); });
    document.getElementById("langSelect").value = state.lang;
    renderSaveStatus();
  }

  function renderSaveStatus(){
    document.getElementById("saveState").textContent = state.sharedRequest || !state.saveStatusKey ? "" : t(state.saveStatusKey);
  }

  function applyRegionLocale(element, locale, surface){
    element.lang = locale;
    element.dir = catalogs.direction(locale, surface);
  }

  function syncPublicLanguageControls(){
    ["publicLanguage", "sharedPublicLanguage"].forEach(id=>{
      document.getElementById(id).value = state.publicLocale;
    });
  }

  function setPublicLocale(locale){
    const normalized = lifecycle.normalizeLocale(locale, localeCodes("public"));
    if(!normalized) return;
    state.publicLocale = catalogs.locale(normalized, "public");
    if(state.sharedRequest){
      state.lang = catalogs.locale(normalized, "ui");
      history.replaceState(null, "", lifecycle.readerLocaleUrl(location.href, normalized, localeCodes("public")));
      applyTranslations();
      syncPublicLanguageControls();
      renderShared();
      return;
    }
    lifecycle.safeSet(storage, PUBLIC_LANG_KEY, normalized);
    syncPublicLanguageControls();
    renderPublicOutput();
  }

  let generatedFieldId = 0;
  function makeField(labelText, input, helpText){
    const wrap = node("div", "field");
    const label = node("label", "", labelText);
    if(!input.id) input.id = `roadline-field-${++generatedFieldId}`;
    label.htmlFor = input.id;
    if(input.id) label.htmlFor = input.id;
    wrap.append(label, input);
    if(helpText) wrap.append(node("p", "field-help", helpText));
    return wrap;
  }

  function makeRadioGroup(config){
    const fieldset = node("fieldset", "field-group");
    const legend = node("legend", "field-label", config.label);
    fieldset.appendChild(legend);
    if(config.help) fieldset.appendChild(node("p", "field-help", config.help));
    const grid = node("div", `option-grid ${config.three ? "three" : ""}`);
    config.options.forEach(item=>{
      const label = node("label", "option-card");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = config.name;
      input.value = item.value;
      input.checked = config.value === item.value;
      input.addEventListener("change", ()=>config.onChange(item.value));
      label.append(input, node("span", "", item.label));
      grid.appendChild(label);
    });
    fieldset.appendChild(grid);
    return fieldset;
  }

  function makeCheckboxGroup(config){
    const fieldset = node("fieldset", "field-group");
    fieldset.appendChild(node("legend", "field-label", config.label));
    if(config.help) fieldset.appendChild(node("p", "field-help", config.help));
    const grid = node("div", `option-grid ${config.three ? "three" : ""}`);
    config.options.forEach(item=>{
      const label = node("label", "option-card");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = item.value;
      input.checked = config.values.includes(item.value);
      input.addEventListener("change", ()=>{
        const next = [...grid.querySelectorAll('input[type="checkbox"]:checked')]
          .map(current=>current.value);
        config.onChange(next, item.value, input.checked);
      });
      label.append(input, node("span", "", item.label));
      grid.appendChild(label);
    });
    fieldset.appendChild(grid);
    return fieldset;
  }

  function makeSelect(id, items, selected, includeBlank = true){
    const select = document.createElement("select");
    select.id = id;
    select.className = "select-control";
    if(includeBlank) select.appendChild(option("", "—"));
    items.forEach(item=>select.appendChild(option(item.value, item.label)));
    select.value = selected || "";
    return select;
  }

  function statusOptions(includeEmpty = false){
    const codes = includeEmpty ? ["", "valid", "expired", "pending", "absent", "unknown"] : ["valid", "expired", "pending", "absent", "unknown"];
    return codes.map(value=>({value,label:valueLabel("status", value)}));
  }

  function renderQualification(container, code, labelKey, extra){
    const qualification = state.profile.qualifications[code];
    const section = node("section", "subsection qualification-block");
    section.appendChild(makeRadioGroup({
      name:`status-${code}`, label:t(labelKey), options:statusOptions(), value:qualification.status,
      onChange:value=>update(profile=>{ profile.qualifications[code].status = value; }, true)
    }));
    const details = node("details", "details-panel");
    if(qualification.issuingCountry || qualification.validUntil || (code === "cpc" && qualification.cpcType)) details.open = true;
    details.appendChild(node("summary", "", t("optionalDetails")));
    const grid = node("div", "details-grid");
    if(code === "cpc"){
      const cpc = makeSelect(`cpc-type`, ["eu_code_95","uk_national","uk_international","other","unknown"].map(value=>({value,label:valueLabel("cpc",value)})), qualification.cpcType);
      cpc.addEventListener("change", ()=>update(profile=>{ profile.qualifications.cpc.cpcType = cpc.value; }));
      grid.appendChild(makeField(t("cpcType"), cpc));
    }
    const country = document.createElement("input");
    country.id = `country-${code}`; country.className = "text-control"; country.maxLength = 2; country.value = qualification.issuingCountry; country.placeholder = "PL"; country.autocapitalize = "characters";
    country.addEventListener("input", ()=>update(profile=>{ profile.qualifications[code].issuingCountry = country.value.toUpperCase(); }));
    const date = document.createElement("input");
    date.id = `date-${code}`; date.className = "text-control"; date.type = "date"; date.value = qualification.validUntil;
    date.addEventListener("change", ()=>update(profile=>{ profile.qualifications[code].validUntil = date.value; }));
    grid.append(makeField(t("country"), country), makeField(t("validUntil"), date));
    if(extra) extra(grid, details);
    details.appendChild(grid);
    details.appendChild(node("p", "field-help", t("noUpload")));
    section.appendChild(details);
    container.appendChild(section);
  }

  function renderQualifications(container){
    const callout = node("div", "details-panel");
    callout.append(node("strong", "", t("profession")), node("p", "field-help", t("professionValue")));
    container.appendChild(callout);
    renderQualification(container, "ce", "ceStatus");
    renderQualification(container, "cpc", "cpcStatus");
    renderQualification(container, "tachograph", "tachoStatus");
    renderQualification(container, "adr", "adrStatus", (grid)=>{
      const wrapper = node("div", "wide");
      wrapper.appendChild(makeCheckboxGroup({
        label:t("adrSpecialisations"), values:state.profile.qualifications.adr.specialisations,
        options:["base","tank","class_1","class_7"].map(value=>({value,label:valueLabel("adr",value)})),
        onChange:values=>update(profile=>{ profile.qualifications.adr.specialisations = values; })
      }));
      grid.appendChild(wrapper);
    });
  }

  function renderExperience(container){
    container.appendChild(makeRadioGroup({
      name:"ce-range", label:t("ceExperience"), help:t("ceExperienceHelp"), three:true,
      value:state.profile.experience.ceRange,
      options:["none","lt_6m","6_12m","1_2y","2_5y","5y_plus"].map(value=>({value,label:valueLabel("experience",value)})),
      onChange:value=>update(profile=>{ profile.experience.ceRange = value; })
    }));
    container.appendChild(makeRadioGroup({
      name:"equipment-answer", label:t("equipmentAnswer"),
      value:state.profile.experience.equipmentAnswer,
      options:[{value:"none",label:t("noneEquipment")},{value:"selected",label:t("selectEquipment")}],
      onChange:value=>update(profile=>{
        profile.experience.equipmentAnswer = value;
        if(value === "none"){
          profile.experience.equipment = [];
          profile.experience.cargo = [];
        }
      }, true)
    }));
    if(state.profile.experience.equipmentAnswer === "selected"){
      const selectedCodes = state.profile.experience.equipment.map(item=>item.code);
      container.appendChild(makeCheckboxGroup({
        label:t("equipment"), help:t("equipmentHelp"), values:selectedCodes, three:true,
        options:catalogs.codes("equipment").map(value=>({value,label:valueLabel("equipment",value)})),
        onChange:values=>update(profile=>{
          profile.experience.equipment = values.map(code=>profile.experience.equipment.find(item=>item.code === code) || {code,level:"unknown"});
        }, true)
      }));
      if(state.profile.experience.equipment.length){
        const list = node("div", "equipment-list");
        state.profile.experience.equipment.forEach(item=>{
          const row = node("div", "equipment-row");
          row.appendChild(node("strong", "", valueLabel("equipment", item.code)));
          const select = makeSelect(`equipment-level-${item.code}`, ["unknown","learning","assisted","independent"].map(value=>({value,label:valueLabel("level",value)})), item.level, false);
          select.addEventListener("change", ()=>update(profile=>{
            const target = profile.experience.equipment.find(current=>current.code === item.code);
            if(target) target.level = select.value;
          }, true));
          row.appendChild(makeField(t("experienceLevel"), select));
          list.appendChild(row);
        });
        container.appendChild(list);
      }
      const selectedCargo = state.profile.experience.cargo.map(item=>item.code);
      container.appendChild(makeCheckboxGroup({
        label:t("cargo"), help:t("cargoHelp"), values:selectedCargo, three:true,
        options:catalogs.codes("cargo").map(value=>({value,label:valueLabel("cargo",value)})),
        onChange:values=>update(profile=>{
          profile.experience.cargo = values.map(code=>profile.experience.cargo.find(item=>item.code === code) || {code,level:"unknown"});
        }, true)
      }));
      if(state.profile.experience.cargo.length){
        const cargoList = node("div", "equipment-list");
        state.profile.experience.cargo.forEach(item=>{
          const row = node("div", "equipment-row");
          row.appendChild(node("strong", "", valueLabel("cargo", item.code)));
          const select = makeSelect(`cargo-level-${item.code}`, ["unknown","learning","assisted","independent"].map(value=>({value,label:valueLabel("level",value)})), item.level, false);
          select.addEventListener("change", ()=>update(profile=>{
            const target = profile.experience.cargo.find(current=>current.code === item.code);
            if(target) target.level = select.value;
          }, true));
          row.appendChild(makeField(t("experienceLevel"), select));
          cargoList.appendChild(row);
        });
        container.appendChild(cargoList);
      }
    }

    const operationsSection = node("section", "subsection operations-section");
    operationsSection.append(
      node("h3", "", t("professionalOperations")),
      node("p", "", t("professionalOperationsCopy"))
    );
    const operationsList = node("div", "operations-list");
    state.profile.experience.operations.forEach(operation=>{
      const card = node("div", "operation-card");
      card.appendChild(node("strong", "operation-name", valueLabel("operation", operation.code)));
      if(operation.code === "truck_mounted_forklift"){
        card.appendChild(node("p", "operation-help", t("moffettDisclaimer")));
      }
      const fields = node("div", "operation-fields");
      const experienceSelect = makeSelect(
        `operation-experience-${operation.code}`,
        ["", "none", "learning", "assisted", "independent"].map(value=>({value,label:valueLabel("operationExperience",value)})),
        operation.experience,
        false
      );
      experienceSelect.addEventListener("change", ()=>update(profile=>{
        const target = profile.experience.operations.find(item=>item.code === operation.code);
        if(target) target.experience = experienceSelect.value;
      }));
      fields.appendChild(makeField(t("operationExperience"), experienceSelect));

      const authorizationSelect = makeSelect(
        `operation-authorization-${operation.code}`,
        ["", "held", "pending", "absent", "unknown"].map(value=>({value,label:valueLabel("authorization",value)})),
        operation.authorization,
        false
      );
      authorizationSelect.addEventListener("change", ()=>update(profile=>{
        const target = profile.experience.operations.find(item=>item.code === operation.code);
        if(target) target.authorization = authorizationSelect.value;
      }));
      fields.appendChild(makeField(t("operationAuthorization"), authorizationSelect));

      const willingnessSelect = makeSelect(
        `operation-willingness-${operation.code}`,
        ["", "yes", "negotiable", "no"].map(value=>({value,label:valueLabel("willingness",value)})),
        operation.willingness,
        false
      );
      willingnessSelect.addEventListener("change", ()=>update(profile=>{
        const target = profile.experience.operations.find(item=>item.code === operation.code);
        if(target) target.willingness = willingnessSelect.value;
      }));
      fields.appendChild(makeField(t("operationWillingness"), willingnessSelect));
      card.appendChild(fields);
      operationsList.appendChild(card);
    });
    operationsSection.appendChild(operationsList);
    container.appendChild(operationsSection);

    const needsTraining = state.profile.qualifications.adr.status !== "valid" ||
      [...state.profile.experience.equipment, ...state.profile.experience.cargo].some(item=>item.level !== "independent");
    if(needsTraining){
      container.appendChild(makeCheckboxGroup({
        label:t("training"), help:t("trainingCopy"), values:state.profile.training,
        options:["adr","equipment","routes"].map(value=>({value,label:valueLabel("training",value)})),
        onChange:values=>update(profile=>{ profile.training = values; })
      }));
    }

    const historySection = node("section", "subsection");
    historySection.append(node("h3", "", t("optionalHistory")), node("p", "", t("optionalHistoryCopy")));
    const list = node("div", "history-list");
    state.profile.experience.employmentHistory.forEach((entry,index)=>{
      const card = node("div", "history-card");
      const fields = [
        ["employer", "text", "employer"], ["role", "text", "role"], ["startMonth", "month", "startMonth"], ["endMonth", "month", "endMonth"]
      ];
      fields.forEach(([key,type,labelKey])=>{
        const input = document.createElement("input"); input.type = type; input.className = "text-control"; input.value = entry[key] || ""; input.maxLength = 80;
        input.addEventListener("input", ()=>update(profile=>{ profile.experience.employmentHistory[index][key] = input.value; }));
        card.appendChild(makeField(t(labelKey), input));
      });
      const summary = document.createElement("textarea"); summary.className = "text-control"; summary.maxLength = 240; summary.value = entry.summary || "";
      summary.addEventListener("input", ()=>update(profile=>{ profile.experience.employmentHistory[index].summary = summary.value; }));
      const wide = makeField(t("taskSummary"), summary); wide.classList.add("wide"); card.appendChild(wide);
      const remove = node("button", "remove-button wide", t("remove")); remove.type = "button";
      remove.addEventListener("click", ()=>update(profile=>{ profile.experience.employmentHistory.splice(index,1); }, true));
      card.appendChild(remove); list.appendChild(card);
    });
    historySection.appendChild(list);
    const add = node("button", "button ghost", t("addJob")); add.type = "button";
    add.addEventListener("click", ()=>update(profile=>{ profile.experience.employmentHistory.push({employer:"",role:"",startMonth:"",endMonth:"",summary:""}); }, true));
    historySection.appendChild(add); container.appendChild(historySection);
  }

  function renderLanguages(container){
    container.appendChild(node("p", "field-help", t("workingLanguagesHelp")));
    const values = state.profile.workingLanguages.map(item=>item.code);
    container.appendChild(makeCheckboxGroup({
      label:t("workingLanguages"), values, three:true,
      options:catalogs.codes("language").map(value=>({value,label:valueLabel("language",value)})),
      onChange:next=>update(profile=>{ profile.workingLanguages = next.map(code=>profile.workingLanguages.find(item=>item.code === code) || {code,level:"operational"}); }, true)
    }));
    const list = node("div", "language-list");
    state.profile.workingLanguages.forEach(item=>{
      const row = node("div", "language-row");
      row.appendChild(node("strong", "", valueLabel("language",item.code)));
      const select = makeSelect(`language-level-${item.code}`, ["basic","operational","confident","native"].map(value=>({value,label:valueLabel("languageLevel",value)})), item.level, false);
      select.addEventListener("change", ()=>update(profile=>{
        const target = profile.workingLanguages.find(current=>current.code === item.code);
        if(target) target.level = select.value;
      }));
      row.appendChild(makeField(t("level"),select)); list.appendChild(row);
    });
    container.appendChild(list);
  }

  function countryOptions(){ return catalogs.codes("country").map(value=>({value,label:valueLabel("country",value)})); }

  function renderGeography(container){
    container.appendChild(node("p", "field-help", t("geographyHelp")));
    const grid = node("div", "details-grid");
    const country = makeSelect("base-country", countryOptions(), state.profile.preferences.baseCountry);
    country.addEventListener("change", ()=>update(profile=>{ profile.preferences.baseCountry = country.value; }));
    const city = document.createElement("input"); city.id = "base-city"; city.className = "text-control"; city.maxLength = 80; city.value = state.profile.preferences.baseCity;
    city.addEventListener("input", ()=>update(profile=>{ profile.preferences.baseCity = city.value; }));
    grid.append(makeField(t("baseCountry"),country), makeField(t("baseCity"),city)); container.appendChild(grid);
    container.appendChild(makeCheckboxGroup({
      label:t("routes"), values:state.profile.preferences.routeTypes,
      options:["local","domestic","international","any"].map(value=>({value,label:valueLabel("route",value)})),
      onChange:(values,changed,checked)=>update(profile=>{
        if(changed === "any" && checked) profile.preferences.routeTypes = ["any"];
        else profile.preferences.routeTypes = values.filter(value=>value !== "any");
      }, true)
    }));
    container.appendChild(makeCheckboxGroup({
      label:t("routeRegions"), values:state.profile.preferences.routeRegions, three:true,
      options:["benelux","scandinavia","europe"].map(value=>({value,label:valueLabel("routeRegion",value)})),
      onChange:values=>update(profile=>{ profile.preferences.routeRegions = values; })
    }));
    container.appendChild(makeCheckboxGroup({
      label:t("routeCountries"), values:state.profile.preferences.routeCountries, three:true,
      options:countryOptions().filter(item=>item.value !== "ZZ"),
      onChange:values=>update(profile=>{ profile.preferences.routeCountries = values; })
    }));
  }

  function renderPreferences(container){
    container.appendChild(makeRadioGroup({ name:"rotation", label:t("rotation"), three:true, value:state.profile.preferences.rotation,
      options:["daily","weekends","2_2","3_1","4_1","negotiable"].map(value=>({value,label:valueLabel("rotation",value)})),
      onChange:value=>update(profile=>{ profile.preferences.rotation = value; }) }));
    container.appendChild(makeRadioGroup({ name:"home-time", label:t("homeTime"), value:state.profile.preferences.homeTime,
      options:["daily","weekly","rotation","negotiable"].map(value=>({value,label:valueLabel("homeTime",value)})),
      onChange:value=>update(profile=>{ profile.preferences.homeTime = value; }) }));
    [["day","dayShift"],["night","nightShift"],["weekends","weekends"]].forEach(([key,labelKey])=>{
      container.appendChild(makeRadioGroup({ name:`shift-${key}`, label:t(labelKey), value:state.profile.preferences.shifts[key],
        options:["accepted","negotiable","excluded"].map(value=>({value,label:valueLabel("pref",value)})),
        onChange:value=>update(profile=>{ profile.preferences.shifts[key] = value; }) }));
    });
    container.appendChild(makeRadioGroup({ name:"overnights", label:t("overnights"), three:true, value:state.profile.preferences.overnights,
      options:["none","1_2","3_5","longer","negotiable"].map(value=>({value,label:valueLabel("overnight",value)})),
      onChange:value=>update(profile=>{ profile.preferences.overnights = value; }) }));
    container.appendChild(makeRadioGroup({ name:"availability", label:t("availability"), three:true, value:state.profile.preferences.availability.type,
      options:["now","2_weeks","4_weeks","date","not_looking"].map(value=>({value,label:valueLabel("availability",value)})),
      onChange:value=>update(profile=>{ profile.preferences.availability.type = value; if(value !== "date") profile.preferences.availability.date = ""; }, true) }));
    if(state.profile.preferences.availability.type === "date"){
      const date = document.createElement("input"); date.type = "date"; date.className = "text-control"; date.value = state.profile.preferences.availability.date;
      date.addEventListener("change", ()=>update(profile=>{ profile.preferences.availability.date = date.value; }));
      container.appendChild(makeField(t("availabilityDate"),date));
    }
  }

  function renderReview(container){
    const completion = model.validateProfessionalProfile(state.profile);
    const banner = node("div", "details-panel");
    banner.appendChild(node("strong", "", completion.valid ? t("reviewReady") : t("reviewNotReady")));
    banner.appendChild(node("p", "field-help", t("contactOptional")));
    container.appendChild(banner);
    const displayName = document.createElement("input"); displayName.className = "text-control"; displayName.maxLength = 40; displayName.value = state.profile.publicIdentity.displayName; displayName.placeholder = "Driver C+E";
    displayName.addEventListener("input", ()=>update(profile=>{ profile.publicIdentity.displayName = displayName.value; }));
    container.appendChild(makeField(t("displayName"),displayName,t("displayNameHelp")));
    const privateSection = node("section", "subsection");
    privateSection.append(node("h3", "", t("privateCv")), node("p", "", t("privateOnly")));
    const cvName = document.createElement("input"); cvName.className = "text-control"; cvName.maxLength = 80; cvName.autocomplete = "name"; cvName.value = state.profile.privateIdentity.cvName;
    cvName.addEventListener("input", ()=>update(profile=>{ profile.privateIdentity.cvName = cvName.value; }));
    privateSection.appendChild(makeField(t("cvName"),cvName));
    const contactType = makeSelect("contact-type", ["phone","email","messenger"].map(value=>({value,label:valueLabel("contact",value)})), state.profile.privateIdentity.contact.type);
    contactType.addEventListener("change", ()=>update(profile=>{ profile.privateIdentity.contact.type = contactType.value; }));
    const contactValue = document.createElement("input"); contactValue.className = "text-control"; contactValue.maxLength = 120; contactValue.value = state.profile.privateIdentity.contact.value; contactValue.autocomplete = "off";
    contactValue.addEventListener("input", ()=>update(profile=>{ profile.privateIdentity.contact.value = contactValue.value; }));
    const bestTime = document.createElement("input"); bestTime.className = "text-control"; bestTime.maxLength = 80; bestTime.value = state.profile.privateIdentity.contact.bestTime;
    bestTime.addEventListener("input", ()=>update(profile=>{ profile.privateIdentity.contact.bestTime = bestTime.value; }));
    const grid = node("div", "details-grid");
    grid.append(makeField(t("contactType"),contactType),makeField(t("contactValue"),contactValue),makeField(t("bestTime"),bestTime));
    privateSection.appendChild(grid); container.appendChild(privateSection);
  }

  const STEP_RENDERERS = [renderQualifications,renderExperience,renderLanguages,renderGeography,renderPreferences,renderReview];

  function renderStepNavigation(){
    const list = document.getElementById("stepList"); list.replaceChildren();
    Array.from({length:STEP_COUNT}, (_value,index)=>t(`stepNames.${index}`)).forEach((name,index)=>{
      const item = document.createElement("li");
      const button = document.createElement("button"); button.type = "button";
      if(index === state.step) button.classList.add("active");
      if(index < state.step || model.validateStep(state.profile,index).valid) button.classList.add("done");
      button.append(node("span","",String(index+1)),node("span","",name));
      button.addEventListener("click", ()=>{ state.step=index; lifecycle.safeSet(storage, STEP_KEY, String(index)); renderStep(); document.getElementById("builder").scrollIntoView({behavior:"smooth"}); });
      item.appendChild(button); list.appendChild(item);
    });
  }

  function renderStep(){
    renderStepNavigation();
    document.getElementById("stepCount").textContent = `${t("step")} ${state.step+1} ${t("of")} ${STEP_COUNT}`;
    document.getElementById("stepTitle").textContent = t(`stepTitles.${state.step}`);
    document.getElementById("stepIntro").textContent = t(`stepIntros.${state.step}`);
    const progress = Math.round(((state.step+1)/STEP_COUNT)*100);
    document.getElementById("progressRing").style.setProperty("--progress",`${progress}%`);
    document.getElementById("progressValue").textContent = `${progress}%`;
    document.getElementById("progressBar").style.width = `${progress}%`;
    const area = document.getElementById("questionArea"); area.replaceChildren();
    STEP_RENDERERS[state.step](area);
    document.getElementById("backBtn").disabled = state.step === 0;
    document.getElementById("nextBtn").textContent = state.step === STEP_COUNT-1 ? t("viewResults") : t("next");
    document.getElementById("formError").hidden = true;
  }

  function renderProjectionSections(grid,projection){
    grid.replaceChildren();
    grid.dataset.outputLocale = projection.locale;
    projection.sections.forEach(section=>{
      const block = node("section", `document-section ${section.className || ""}`.trim());
      block.dataset.outputSection = section.id;
      block.appendChild(node("h4", "", section.title));
      section.fields.forEach(field=>{
        const line = node("div", "fact-row");
        line.dataset.outputField = field.id;
        line.append(node("span", "key", field.label), node("span", "value", field.value));
        block.appendChild(line);
      });
      section.entries.forEach(entry=>{
        const item = node("div", "history-entry");
        item.dataset.outputEntry = entry.id;
        if(entry.title) item.appendChild(node("strong", "", entry.title));
        if(entry.period) item.appendChild(node("span", "", entry.period));
        if(entry.summary) item.appendChild(node("p", "", entry.summary));
        block.appendChild(item);
      });
      grid.appendChild(block);
    });
  }

  function renderPublicDocument(grid,titleElement,badgeElement,metadataElement,dto,locale){
    const region = grid.closest ? grid.closest("article") : null;
    applyRegionLocale(region || grid, locale, "public");
    const projection = publicProjector.publicProjection(dto,locale,{today:model.localDateString()});
    titleElement.textContent = projection.title;
    badgeElement.textContent = projection.badge;
    metadataElement.textContent = projection.metadata.map(item=>`${item.label}: ${item.value}`).join(" · ");
    renderProjectionSections(grid,projection);
    return projection;
  }

  function selectedCvSections(){ return [...document.querySelectorAll('input[name="cvSection"]:checked')].map(input=>input.value); }
  function selectedCvMode(){ return document.querySelector('input[name="cvMode"]:checked')?.value || "short"; }

  function syncCvControls(mode){
    const settings = model.getAddressedCVSettings(state.profile,mode);
    document.querySelectorAll('input[name="cvMode"]').forEach(input=>{ input.checked = input.value === settings.mode; });
    document.getElementById("cvLanguage").value = catalogs.locale(settings.locale, "cv");
    document.getElementById("cvRecipient").value = settings.recipient;
    document.querySelectorAll('input[name="cvSection"]').forEach(input=>{ input.checked = settings.sections.includes(input.value); });
  }

  function exportValidationMessage(validation,uiLocale){
    return output.exportValidationMessage(validation,uiLocale,{
      format:formatter,
      message:(locale,key)=>catalogs.message(locale,key)
    });
  }

  function rejectInvalidExport(validation){
    const message = exportValidationMessage(validation,state.lang);
    document.getElementById("exportSummary").textContent = message;
    toast(message);
    state.step=5;
    renderStep();
    document.getElementById("builder").scrollIntoView({behavior:"smooth"});
  }

  function renderCV(){
    const mode = selectedCvMode();
    const settings = model.getAddressedCVSettings(state.profile,mode);
    const locale = catalogs.locale(settings.locale, "cv");
    const selected = settings.sections;
    const recipient = settings.recipient;
    const projection = cvProjector.addressedProjection(state.profile,{
      mode,
      locale,
      sections:selected,
      recipient,
      generatedDate:model.localDateString(),
      today:model.localDateString()
    });
    state.cvProjection = projection;
    document.getElementById("cvDocumentTitle").textContent = projection.title;
    const documentElement = document.getElementById("cvDocument");
    documentElement.classList.toggle("short",mode === "short");
    documentElement.classList.toggle("detailed",mode === "detailed");
    documentElement.dataset.cvMode = mode;
    applyRegionLocale(documentElement, locale, "cv");
    const recipientFact = projection.metadata.find(item=>item.id === "recipient");
    const generatedFact = projection.metadata.find(item=>item.id === "generated");
    const recipientLine = document.getElementById("cvRecipientLine");
    recipientLine.hidden = !recipientFact;
    recipientLine.textContent = recipientFact ? `${recipientFact.label}: ${recipientFact.value}` : "";
    document.getElementById("cvDate").textContent = generatedFact ? `${generatedFact.label}: ${generatedFact.value}` : "";
    renderProjectionSections(document.getElementById("cvGrid"),projection);
    const validation = model.validateAddressedCV(state.profile,{mode});
    const sectionNames = selected.map(id=>t(id,locale,"cv")).join(", ");
    document.getElementById("exportSummary").textContent = validation.valid
      ? `${t(mode === "short" ? "shortCv" : "detailedCv",locale,"cv")} · ${t("cvReady",locale,"cv")} · ${t("language",locale,"cv")}: ${locale.toUpperCase()} · ${t("sectionsSelected",locale,"cv")}: ${sectionNames || "—"}${recipient ? ` · ${t("recipientRow",locale,"cv")}: ${recipient}` : ""}`
      : exportValidationMessage(validation,state.lang);
  }

  function renderOutputs(){
    if(state.sharedRequest || !state.profile) return;
    renderPublicOutput();
    renderCV();
  }

  function renderPublicOutput(){
    if(state.sharedRequest || !state.profile) return;
    const dto = model.buildPublicProfile(state.profile);
    state.publicProjection = renderPublicDocument(
      document.getElementById("publicGrid"),
      document.getElementById("publicDocumentTitle"),
      document.getElementById("publicSelfDeclared"),
      document.getElementById("publicDocumentMeta"),
      dto,
      state.publicLocale
    );
  }

  async function copyText(text){
    try{ await navigator.clipboard.writeText(text); toast(t("copied")); return true; }
    catch(error){ toast(t("copyFailed")); return false; }
  }

  function waitForRender(){
    return new Promise(resolve=>{
      if(typeof window.requestAnimationFrame !== "function"){ resolve(); return; }
      window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve));
    });
  }

  async function preparePrintDocument(){
    renderCV();
    if(document.fonts && document.fonts.ready){
      try{ await document.fonts.ready; }
      catch(error){ /* System fonts remain available when the FontFaceSet rejects. */ }
    }
    await waitForRender();
  }

  function ensureDraft(){
    const validation = model.validateDraft(state.profile);
    if(validation.valid) return true;
    toast(t("draftIncomplete"));
    const firstIncomplete = [0,1,2,3,4].find(index=>!model.validateStep(state.profile,index).valid);
    if(firstIncomplete !== undefined){ state.step=firstIncomplete; renderStep(); document.getElementById("builder").scrollIntoView({behavior:"smooth"}); }
    return false;
  }

  function setOutputTab(tab){
    if(state.sharedRequest) return;
    const publicSelected = tab === "public";
    document.getElementById("publicPanel").hidden = !publicSelected;
    document.getElementById("cvPanel").hidden = publicSelected;
    document.getElementById("publicTab").setAttribute("aria-selected",String(publicSelected));
    document.getElementById("cvTab").setAttribute("aria-selected",String(!publicSelected));
    renderCV();
  }

  function renderShared(){
    const editor = document.getElementById("editorView");
    const intro = document.getElementById("intro");
    const shared = document.getElementById("sharedView");
    if(!state.sharedRequest){ editor.hidden=false; intro.hidden=false; shared.hidden=true; return; }
    editor.hidden=true; intro.hidden=true; shared.hidden=false;
    document.getElementById("sharedTitle").textContent = state.sharedProfile.displayName || "Driver C+E";
    state.sharedProjection = renderPublicDocument(
      document.getElementById("sharedGrid"),
      document.getElementById("sharedDocumentTitle"),
      document.getElementById("sharedSelfDeclared"),
      document.getElementById("sharedDocumentMeta"),
      state.sharedProfile,
      state.publicLocale
    );
  }

  document.getElementById("langSelect").addEventListener("change",event=>{
    if(state.sharedRequest){ setPublicLocale(event.target.value); return; }
    const locale = lifecycle.normalizeLocale(event.target.value, localeCodes("ui"));
    if(!locale) return;
    state.lang = locale;
    lifecycle.safeSet(storage, LANG_KEY, state.lang);
    applyTranslations();
    renderStep(); renderOutputs(); renderShared();
  });

  document.getElementById("stepForm").addEventListener("submit",event=>{
    event.preventDefault();
    if(state.step < STEP_COUNT-1){ state.step += 1; lifecycle.safeSet(storage, STEP_KEY, String(state.step)); renderStep(); document.getElementById("builder").scrollIntoView({behavior:"smooth"}); }
    else{ renderOutputs(); document.getElementById("outputs").scrollIntoView({behavior:"smooth"}); }
  });
  document.getElementById("backBtn").addEventListener("click",()=>{ if(state.step>0){state.step-=1;lifecycle.safeSet(storage, STEP_KEY, String(state.step));renderStep();} });
  document.getElementById("publicTab").addEventListener("click",()=>setOutputTab("public"));
  document.getElementById("cvTab").addEventListener("click",()=>setOutputTab("cv"));
  document.getElementById("publicLanguage").addEventListener("change",event=>setPublicLocale(event.target.value));
  document.getElementById("sharedPublicLanguage").addEventListener("change",event=>setPublicLocale(event.target.value));
  document.querySelectorAll('input[name="cvMode"]').forEach(input=>input.addEventListener("change",event=>{
    state.profile = model.patchAddressedCVSettings(state.profile,event.target.value,{});
    saveCVSettings();
    syncCvControls(event.target.value);
    renderCV();
  }));
  document.getElementById("cvLanguage").addEventListener("change",event=>{
    const mode = selectedCvMode();
    state.profile = model.patchAddressedCVSettings(state.profile,mode,{locale:event.target.value});
    saveCVSettings();
    syncCvControls(mode);
    renderCV();
  });
  document.getElementById("cvRecipient").addEventListener("input",event=>{
    const mode = selectedCvMode();
    state.profile = model.patchAddressedCVSettings(state.profile,mode,{recipient:event.target.value});
    saveCVSettings();
    renderCV();
  });
  document.querySelectorAll('input[name="cvSection"]').forEach(input=>input.addEventListener("change",()=>{
    const mode = selectedCvMode();
    state.profile = model.patchAddressedCVSettings(state.profile,mode,{sections:selectedCvSections()});
    saveCVSettings();
    renderCV();
  }));
  document.getElementById("copyPublicTextBtn").addEventListener("click",()=>{
    if(!ensureDraft()) return;
    copyText(output.projectionText(state.publicProjection));
  });
  document.getElementById("copyPreviewLinkBtn").addEventListener("click",()=>{
    if(!ensureDraft()) return;
    const url = new URL(location.origin + location.pathname);
    url.searchParams.set(SHARE_PARAM,model.encodePublicProfile(model.buildPublicProfile(state.profile)));
    url.searchParams.set(PUBLIC_LANG_PARAM,state.publicLocale);
    url.hash = "public-profile";
    copyText(url.toString()).then(success=>{if(success) toast(t("previewReady"));});
  });
  document.getElementById("copyCvBtn").addEventListener("click",()=>{
    const validation = model.validateAddressedCV(state.profile,{mode:selectedCvMode()});
    if(!validation.valid){rejectInvalidExport(validation);return;}
    copyText(output.projectionText(state.cvProjection));
  });
  document.getElementById("printCvBtn").addEventListener("click",async()=>{
    const validation = model.validateAddressedCV(state.profile,{mode:selectedCvMode()});
    if(!validation.valid){rejectInvalidExport(validation);return;}
    toast(t("printHint"));
    await preparePrintDocument();
    window.print();
  });
  document.getElementById("deleteDraftBtn").addEventListener("click",()=>{
    if(!window.confirm(t("deleteConfirm"))) return;
    lifecycle.safeRemove(storage, PROFILE_KEY); lifecycle.safeRemove(storage, LEGACY_KEY); lifecycle.safeRemove(storage, STEP_KEY);
    state.profile=model.createEmptyProfile(state.lang);state.step=0;syncCvControls(state.profile.cvVariants.active);renderStep();renderOutputs();toast(t("deleted"));
  });
  document.getElementById("buildOwnBtn").addEventListener("click",()=>{
    const url = new URL(location.origin + location.pathname); url.hash="builder"; location.assign(url);
  });

  applyTranslations();
  syncPublicLanguageControls();
  if(state.sharedRequest){
    renderShared();
  }else{
    syncCvControls(state.profile.cvVariants.active);
    renderStep(); renderOutputs(); renderShared();
    if(location.hash === "#addressed-cv"){
      setOutputTab("cv");
      document.getElementById("cvPanel").scrollIntoView();
    }
  }
})();
