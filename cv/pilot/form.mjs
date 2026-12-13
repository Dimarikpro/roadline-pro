import {message} from "./messages.mjs";

export function element(tag, parent, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

export function button(parent, text, click, id) {
  const node = element("button", parent, text);
  node.type = "button";
  if (id) node.id = id;
  node.addEventListener("click", click);
  return node;
}

export function renderForm(root, profile, step, locale, edited, redraw) {
  const bridge = globalThis.RoadlineCatalogBridge;
  const t = key => message(locale, key);
  const codes = group => bridge.codes(group);
  const term = (group, code) => bridge.term(locale, group, code);
  const terms = (group, values = codes(group)) => values.filter(Boolean).map(code => [code, term(group, code)]);
  const named = keys => keys.map(key => [key, t(key)]);
  const localeOptions = bridge.availableLocales("cv").map(({locale, autonym}) => [locale, autonym]);
  const blank = ["", t("unknown")];
  const ranges = terms("experience").filter(([code]) => !["none", "unknown"].includes(code));
  const assets = ["vehicle", "trailerBody", "handlingEquipment", "equipment"].flatMap(group => terms(group));
  const moffett = "truck_mounted_forklift";
  const native = {provenance:"self_declared"};

  function field(parent, id, label) {
    const wrap = element("label", parent, label);
    wrap.className = "field";
    wrap.htmlFor = id;
    return wrap;
  }
  function change(set, refresh) {
    return event => {
      set(event.target.value);
      edited();
      if (refresh) redraw(event.target.id);
    };
  }
  function input(parent, id, label, value, set, type = "text") {
    const node = element("input", field(parent, id, label));
    node.id = id;
    node.type = type;
    node.value = value ?? "";
    node.addEventListener("input", change(set, false));
  }
  function select(parent, id, label, value, options, set, refresh = false) {
    const node = element("select", field(parent, id, label));
    node.id = id;
    for (const [code, name] of options) node.add(new Option(name, code));
    node.value = value ?? "";
    node.addEventListener("change", change(set, refresh));
    return node;
  }
  function checks(parent, id, label, values, options, set, refresh = false) {
    const group = element("fieldset", parent);
    element("legend", group, label);
    for (const [code, name] of options) {
      const wrap = element("label", group);
      wrap.className = "check";
      const node = element("input", wrap);
      node.type = "checkbox";
      node.id = id + "-" + code;
      node.checked = values.includes(code);
      wrap.append(name);
      node.onchange = () => {
        values = node.checked ? [...values, code] : values.filter(item => item !== code);
        set(values);
        edited();
        if (refresh) redraw(node.id);
      };
    }
  }
  function panel(id, label, help) {
    const details = element("details", root);
    details.id = id;
    const summary = element("summary", details, t(label));
    summary.id = id + "-heading";
    if (help) element("p", details, t(help));
    return details;
  }
  function textField(parent, prefix, record, key, label = key, type) {
    input(parent, prefix + "-" + key, t(label), record[key], value => { record[key] = value; }, type);
  }
  function termField(parent, prefix, record, key, group, label) {
    select(parent, prefix + "-" + key, t(label), record[key], [blank, ...terms(group)], value => { record[key] = value; });
  }
  function docFields(parent, id, record) {
    textField(parent, id, record, "issuingCountry", "country");
    textField(parent, id, record, "validUntil", "validUntil", "date");
    textField(parent, id, record, "scope");
  }

  // Existing rows are edited in place so untouched optional fields and extensions survive.
  function rows(parent, id, list, draw, addLabel, create, choices, onRemove) {
    for (const [index, record] of list.entries()) {
      const row = element("div", parent);
      row.className = "row";
      const prefix = id + "-" + index;
      draw(row, prefix, record);
      button(row, t("remove"), () => {
        if (!confirm(t("remove") + "?")) return;
        list.splice(index, 1);
        onRemove?.();
        edited();
        redraw(id + "-add");
      }, prefix + "-remove");
    }
    const addRow = code => {
      list.push(create(code));
      edited();
      redraw(id + "-" + (list.length - 1) + "-first");
    };
    if (choices) {
      const available = choices.filter(([code]) => !list.some(record => record.code === code));
      if (available.length) select(parent, id + "-add", t(addLabel), "", [["", "—"], ...available], addRow);
    } else button(parent, t(addLabel), () => addRow(), id + "-add");
  }
  function rowTitle(parent, id, name) {
    const heading = element("h3", parent, name);
    heading.id = id + "-first";
    heading.tabIndex = -1;
  }
  function identity() {
    textField(root, "identity", profile.privateIdentity, "cvName");
    textField(root, "identity", profile.publicIdentity, "displayName", "alias");
    const licences = element("fieldset", root);
    element("legend", licences, t("licence"));
    if (!profile.licences.entries.length) {
      select(licences, "licence-answer", t("status"), profile.licences.answer,
        [["","—"],["none", t("noLicence")],["deferred", t("deferred")]], v => { profile.licences.answer = v || null; });
    }
    for (const category of codes("licenceCategory")) {
      const id = "licence-" + category;
      const list = profile.licences.entries;
      const entry = list.find(item => item.category === category);
      const currentStatuses = ["valid","expired","unknown"];
      if (["pending","absent"].includes(entry?.status)) currentStatuses.push(entry.status);
      const statuses = terms("status", currentStatuses);
      select(licences, id, term("licenceCategory", category), entry?.status, [["", "—"], ...statuses], status => {
        if (!status && entry) {
          if (!confirm(t("remove") + "?")) return;
          list.splice(list.indexOf(entry), 1);
        } else if (status) {
          if (entry) Object.assign(entry, {status, ...native});
          else list.push({category, status, ...native});
        }
        profile.licences.answer = list.length ? "declared" : null;
      }, true);
      if (entry) {
        const details = element("details", licences);
        details.id = id + "-details";
        element("summary", details, category + " · " + t("optionalDetails"));
        input(details, id + "-issued", t("issued"), entry.issuedOn?.value, value => {
          entry.issuedOn = value ? {value, precision:globalThis.RoadlineDriverProfileV3.issuedOnPrecision(value)} : null;
        });
        docFields(details, id, entry);
        if (category === "B") checks(licences, id, category, entry.endorsements ?? [], terms("licenceEndorsement"), value => { entry.endorsements = value; });
      }
    }
    checks(root, "interest", t("interest"), profile.workInterests.roles, terms("workInterest"), values => { profile.workInterests.roles = values; });
  }
  function practice() {
    const exp = profile.experience;
    element("p", root, t("categoryHelp"));
    for (const category of codes("licenceCategory")) {
      const entry = exp.byCategory.find(item => item.category === category);
      const options = [["", "—"], ...terms("experience", ["none","unknown"]), ...named(["declared"]), ...ranges];
      if (entry?.legacyRange) options.push([entry.legacyRange, entry.legacyRange + " " + t("yearRange")]);
      select(root, "practice-" + category, term("licenceCategory", category), entry?.legacyRange ?? entry?.range ?? entry?.state, options, value => {
        if (!value) {
          if (entry) exp.byCategory.splice(exp.byCategory.indexOf(entry), 1);
          return;
        }
        const item = entry ?? {category};
        delete item.legacyRange;
        delete item.range;
        item.provenance = "self_declared";
        item.state = ["none","unknown"].includes(value) ? value : "declared";
        if (ranges.some(([code]) => code === value)) item.range = value;
        if (!entry) exp.byCategory.push(item);
      }, true);
    }
    const gear = panel("gear", "vehicles", "equipmentGuide");
    rows(gear, "asset", exp.assets, (row, id, record) => {
      rowTitle(row, id, assets.find(([code]) => code === record.code)?.[1] ?? t("unknown"));
      select(row, id + "-level", t("experienceLevel"), record.level, terms("level"), v => { record.level = v; });
      select(row, id + "-duration", t("duration"), record.durationRange, [blank, ...ranges], v => { record.durationRange = v || null; });
    }, "selectEquipment", code => {
      exp.equipmentAnswer = "selected";
      return {code, level:"unknown", ...native};
    }, assets.filter(([code]) => code !== moffett), () => {
      if (!exp.assets.length) exp.equipmentAnswer = null;
    });
    const ops = panel("operations", "professionalOperations", "professionalOperationsCopy");
    rows(ops, "op", exp.operations, (row, id, record) => {
      rowTitle(row, id, term("operation", record.code));
      if (record.code === moffett) element("p", row, t("moffettDisclaimer"));
      const levels = terms("operationExperience");
      if (record.code === moffett) levels.push(["unknown", t("unknown")]);
      select(row, id + "-experience", t("operationExperience"), record.experience, [blank, ...levels], v => { record.experience = v; });
      termField(row, id, record, "authorization", "authorization", "operationAuthorization");
      termField(row, id, record, "willingness", "willingness", "operationWillingness");
      select(row, id + "-duration", t("duration"), record.durationRange, [blank, ...ranges], v => { record.durationRange = v || null; });
    }, "add", code => ({code, experience:"", authorization:"", willingness:"", ...native}), terms("operation"));
    const cargo = panel("cargo", "cargo");
    rows(cargo, "cargo-item", exp.cargo, (row, id, record) => {
      rowTitle(row, id, term("cargo", record.code));
      select(row, id + "-level", t("level"), record.level, terms("level"), v => { record.level = v; });
    }, "add", code => ({code, level:"unknown"}), terms("cargo"));
    const history = panel("jobs", "history");
    rows(history, "job", exp.employmentHistory, (row, id, rec) => {
      rowTitle(row, id, t("history"));
      for (const key of ["employer","role","startMonth","endMonth","summary"]) {
        textField(row, id, rec, key, key === "summary" ? "taskSummary" : key, key.endsWith("Month") ? "month" : "text");
      }
    }, "addJob", () => ({}));
  }
  function qualifications() {
    const q = profile.qualifications;
    for (const kind of ["cpc","adr"]) {
      const group = panel(kind, kind + "Status");
      rows(group, kind + "-record", q[kind], (row, id, rec) => {
        rowTitle(row, id, t(kind + "Status"));
        select(row, id + "-status", t("status"), rec.status, terms("status"), v => { rec.status = v; });
        if (kind === "cpc") {
          select(row, id + "-type", t("cpcType"), rec.cpcType, terms("cpc"), v => { rec.cpcType = v; });
          checks(row, id, t("licence"), rec.categories ?? [], terms("licenceCategory"), v => { rec.categories = v; });
        } else checks(row, id, t("adrSpecialisations"), rec.specialisations, terms("adr"), v => { rec.specialisations = v; });
        docFields(row, id, rec);
      }, "add", () => ({status:"unknown", ...native, ...(kind === "cpc" ? {cpcType:"unknown", categories:[]} : {specialisations:[]})}));
    }
    const card = panel("tachograph", "tachoStatus");
    select(card, "card-status", t("status"), q.tachographCard?.status, [["", "—"], ...terms("status")], status => {
      if (status) q.tachographCard = {...(q.tachographCard ?? native), status};
      else if (confirm(t("remove") + "?")) q.tachographCard = null;
    }, true);
    if (q.tachographCard) docFields(card, "card", q.tachographCard);
    const exp = profile.experience;
    select(card, "tacho-use", t("tachoUse"), exp.tachographUse?.state, [["","—"], ...named(["never"]), ...terms("level", ["unknown","assisted","independent"])], state => {
      if (state) exp.tachographUse = {...exp.tachographUse, state};
      else if (confirm(t("remove") + "?")) exp.tachographUse = null;
    }, true);
    if (exp.tachographUse) {
      checks(card, "tacho", t("tachoUse"), exp.tachographUse.types ?? [], named(["analogue","digital","smart"]), v => { exp.tachographUse.types = v; });
      select(card, "tacho-duration", t("duration"), exp.tachographUse.durationRange, [blank, ...ranges], v => { exp.tachographUse.durationRange = v || null; });
    }
    const training = panel("training", "records");
    rows(training, "training-record", profile.trainingRecords, (row, id, rec) => {
      rowTitle(row, id, t("records"));
      const kinds = ["course","certificate","employer_authorization"];
      if (rec.kind === "unspecified_legacy") kinds.push(rec.kind);
      select(row, id + "-kind", t("recordType"), rec.kind, named(kinds), v => { rec.kind = v; });
      select(row, id + "-status", t("status"), rec.status, terms("authorization").concat(terms("status", ["expired"])), v => { rec.status = v; });
      const equipment = assets.filter(([code]) => code !== moffett || rec.assetCode === moffett);
      select(row, id + "-asset", t("equipment"), rec.assetCode, [blank, ...equipment], v => { rec.assetCode = v || null; });
      textField(row, id, rec, "jurisdiction");
      docFields(row, id, rec);
    }, "add", () => ({id:crypto.randomUUID(), kind:"course", status:"unknown", ...native}));
    checks(training, "willing", t("training"), profile.training, terms("training"), v => { profile.training = v; });
    const lang = panel("languages", "workingLanguages", "workingLanguagesHelp");
    rows(lang, "lang", profile.workingLanguages, (row, id, rec) => {
      rowTitle(row, id, term("language", rec.code));
      select(row, id + "-level", t("level"), rec.level, [blank, ...terms("languageLevel")], v => { rec.level = v; });
    }, "addLanguage", code => ({code, level:""}), terms("language"));
  }
  function preferences() {
    const p = profile.preferences;
    const group = panel("preferences", "preferences", "geographyHelp");
    termField(group, "pref", p, "baseCountry", "country", "baseCountry");
    textField(group, "pref", p, "baseCity");
    for (const [key, catalog, label] of [["routeTypes","route","routes"],["routeRegions","routeRegion","routeRegions"],["routeCountries","country","routeCountries"]]) {
      checks(group, "pref-" + key, t(label), p[key], terms(catalog), v => { p[key] = v; });
    }
    for (const [key, catalog] of [["rotation","rotation"],["homeTime","homeTime"],["overnights","overnight"]]) termField(group, "pref", p, key, catalog, key);
    for (const key of ["day","night","weekends"]) termField(group, "shift", p.shifts, key, "pref", key === "weekends" ? key : key + "Shift");
    select(group, "availability", t("availability"), p.availability.type, [blank, ...terms("availability")], v => { p.availability.type = v; }, true);
    if (p.availability.type === "date") textField(group, "availability", p.availability, "date", "exactDate", "date");
  }
  function cv() {
    const group = panel("cv", "privateCv");
    const contact = profile.privateIdentity.contact;
    termField(group, "contact", contact, "type", "contact", "contactType");
    textField(group, "contact", contact, "value", "contactValue");
    textField(group, "contact", contact, "bestTime");
    const variants = profile.cvVariants;
    const modes = ["short","detailed"].map(mode => [mode, t(mode + "Cv")]);
    select(group, "cv-mode", t("cvVariant"), variants.active, modes, v => { variants.active = v; }, true);
    const settings = variants[variants.active];
    select(group, "cv-locale", t("cvLanguage"), settings.locale, localeOptions, v => { settings.locale = v; });
    textField(group, "cv", settings, "recipient");
    checks(group, "section", t("sections"), settings.sections, named(globalThis.RoadlineCVModel.CV_DEFAULT_SECTIONS.detailed), v => {
      settings.sections = v;
      updateWarning();
    });
    const warning = element("p", group, t("reach"));
    function updateWarning() { warning.hidden = settings.sections.includes("contact") && Boolean(contact.value?.trim()); }
    group.querySelector("#contact-value").addEventListener("input", updateWarning);
    updateWarning();
    if (variants.active === "short") {
      const auto = settings.featuredAssetCodes === null;
      select(group, "feature-mode", t("featured"), auto ? "automatic" : "custom", named(["automatic","custom"]), v => {
        settings.featuredAssetCodes = v === "automatic" ? null : [];
      }, true);
      if (!auto) checks(group, "feature", t("featured"), settings.featuredAssetCodes, assets, v => { settings.featuredAssetCodes = v; });
    }
    element("p", group, t("exportNote"));
  }
  if (step === 0) identity();
  if (step === 1) practice();
  if (step === 2) { qualifications(); preferences(); cv(); }
}
