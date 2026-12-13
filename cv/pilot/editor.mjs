import {createProfile, createStorage, validateDraft, validateAddressedExport} from "../driver-profile-browser.mjs";
import "../../i18n/catalog-bridge.js";
import {message} from "./messages.mjs";
import {element, button, renderForm} from "./form.mjs";
import {projectAddressed} from "./projection.mjs";
import {renderDocument, printDocument} from "./document.mjs";

const bridge = globalThis.RoadlineCatalogBridge;
const store = createStorage({returnToken:true});
const get = id => document.getElementById(id);
const steps = ["identity", "practice", "settings"];
const failures = {
  "conflict":"conflict", "recovery-required":"attention", "attention-required":"attention",
  "unsupported-version":"future", "storage-denied":"denied", "storage-unavailable":"denied",
  "quota-exceeded":"quota", "too-large":"size", "source-changed":"changed",
  "source-missing":"missing", "no-migration":"native", "invalid-record":"invalid",
  "invalid-source":"invalid", "malformed-json":"invalid"
};
const errorKey = code => failures[code] ?? "failure";
let locale = bridge.locale(navigator.language);
let localeChosen = false;
let draft, baseToken, observed, previews = [];
let step = 0, dirty = false, choosing = false, conflict = false, review = false;
let feedback = "", failure = "", invalidForm = false;
const t = key => message(locale, key);
const locales = bridge.availableLocales("ui");
const localeName = code => locales.find(item => item.locale === code)?.autonym ?? t("unknown");
const projectionTools = {bridge, format:globalThis.RoadlineFormat, model:globalThis.RoadlineDriverProfileV3};

function currentCV() {
  return projectAddressed(draft, draft.cvVariants.active, globalThis.RoadlineCVModel.localDateString(), projectionTools);
}
function exportError(path) {
  if (path === "licences.answer" || path === "licences.entries") return t("fixLicence");
  if (path === "privateIdentity.cvName") return t("fixName");
  if (path === "privateIdentity.contact") return t("fixContact");
  const field = path.split(".").at(-1);
  const labels = {category:"licence", endorsements:"licence", issuedOn:"issued", dateOrder:"exactDate",
    issuingCountry:"country", validUntil:"validUntil", locale:"cvLanguage", sections:"sections",
    featuredAssetCodes:"featured", recipient:"recipient", status:"status"};
  const row = path.match(/^licences\.entries\.(\d+)/);
  return [row && t("licence") + " " + (Number(row[1]) + 1), t(labels[field] || (row ? "licence" : "privateCv"))].filter(Boolean).join(" · ");
}
function preview() {
  const area = get("cv-output");
  area.hidden = step !== 2 || !draft || choosing || invalidForm;
  get("export-errors").textContent = "";
  if (area.hidden) { get("cv-preview").replaceChildren(); return; }
  const cv = currentCV();
  get("preview-heading").textContent = t("previewCv");
  const complete = validateAddressedExport(draft, cv.mode).valid;
  get("preview-state").textContent = [!complete && t("incompleteCv"), dirty && t("unsaved")].filter(Boolean).join(" · ");
  get("print-guide").textContent = t("printGuide");
  get("export-pdf").textContent = t("exportPdf");
  renderDocument(get("cv-preview"), cv);
}
get("export-pdf").onclick = () => {
  const {valid, errors} = validateAddressedExport(draft, draft.cvVariants.active);
  if (!valid) {
    get("export-errors").textContent = [...new Set(errors.map(exportError))].join(" ");
    return;
  }
  printDocument(currentCV());
};

// Serialize notifications, locale-dependent previews and mutations. A notification
// can update observed, but only adopting a snapshot can advance the draft's base.
let queue = Promise.resolve();
function schedule(task) {
  queue = queue.then(task).catch(() => { failure = "failure"; notices(); });
  return queue;
}
function busy(value) {
  document.querySelector("main").inert = value;
  document.querySelector("main").setAttribute("aria-busy", String(value));
}
function action(task) {
  if (document.querySelector("main").inert) return;
  const trigger = document.activeElement?.id;
  busy(true);
  schedule(async () => {
    try { await task(); }
    finally {
      busy(false);
      (get(trigger) ?? get("screen-heading") ?? get("locale-select")).focus();
    }
  });
}
function inspectState() {
  const states = [observed?.primary?.state, observed?.backup?.state];
  if (states.includes("unsupported-version")) return "future";
  if (states.includes("too-large")) return "size";
  return observed?.state === "attention-required" ? "attention" : "";
}
async function sources() {
  previews = await Promise.all(["v1","v2"].map(async version => ({
    version, locale, ...await store.previewMigration(version, locale)
  })));
  previews = previews.filter(item => item.code !== "source-missing");
}
async function adopt(snapshot) {
  observed = snapshot;
  if (!snapshot.ok) { failure = errorKey(snapshot.code); return; }
  baseToken = snapshot.token;
  dirty = conflict = review = false;
  previews = [];
  if (snapshot.profile && !localeChosen) locale = bridge.locale(snapshot.profile.locale);
  draft = snapshot.profile ? structuredClone(snapshot.profile) : (snapshot.state === "empty" ? createProfile(locale) : null);
  if (snapshot.state === "empty") await sources();
  choosing = snapshot.state === "empty" && previews.length > 0;
}
async function refresh(force = false) {
  const snapshot = await store.read();
  if (!snapshot.ok) {
    observed = snapshot;
    failure = errorKey(snapshot.code);
  } else if (force || !baseToken || (!dirty && snapshot.token !== baseToken)) {
    feedback = failure = "";
    await adopt(snapshot);
  } else {
    observed = snapshot;
    conflict = snapshot.token !== baseToken;
    if (snapshot.state === "empty") {
      const wasEmpty = previews.length === 0;
      await sources();
      if (!dirty && (choosing || wasEmpty)) choosing = previews.length > 0;
    }
  }
  render();
}
async function mutate(operation, success) {
  failure = feedback = "";
  const result = await operation();
  const after = await store.read();
  if (!result.ok) {
    failure = errorKey(result.code);
    if (after.ok) {
      observed = after;
      conflict = baseToken !== after.token;
      if (after.state === "empty") await sources();
    } else observed = after;
  } else if (!after.ok) {
    observed = after;
    failure = errorKey(after.code);
  } else if (after.token !== result.token) {
    observed = after;
    conflict = true;
    failure = "conflict";
  } else {
    await adopt(after);
    feedback = success;
  }
  render();
}
function changed() {
  dirty = true;
  feedback = "";
  notices();
  preview();
}
function diagnostics() {
  if (!draft || invalidForm || choosing) return [];
  const labels = {
    licences:"licence", workInterests:"interest", training:"training", workingLanguages:"workingLanguages",
    publicIdentity:"alias", privateIdentity:"cvName", trainingRecords:"records", cvVariants:"privateCv",
    preferences:"preferences", byCategory:"practice", assets:"equipment", authorization:"operationAuthorization",
    equipmentAnswer:"equipmentAnswer", operations:"professionalOperations", employmentHistory:"history",
    tachographUse:"tachoUse", tachographCard:"tachoStatus", cpc:"cpcStatus", adr:"adrStatus", dateOrder:"exactDate",
    issuedOn:"issued", durationRange:"duration", range:"duration", level:"level", status:"status",
    issuingCountry:"country", validUntil:"validUntil", cargo:"cargo", sections:"sections", contact:"contact",
    availability:"availability", startMonth:"startMonth", endMonth:"endMonth", short:"shortCv", detailed:"detailedCv"
  };
  return [...new Set(validateDraft(draft).errors.map(path => {
    const parts = path.split(".").flatMap(part => labels[part] ? [t(labels[part])] : /^\d+$/.test(part) ? [Number(part) + 1] : []);
    return parts.join(" · ") || t("profile");
  }))];
}
function notices() {
  get("status").textContent = [feedback && t(feedback), dirty && t("unsaved")].filter(Boolean).join(" · ");
  const out = get("errors");
  const errors = [...new Set([failure, conflict && "conflict", inspectState(), invalidForm && "invalid"].filter(Boolean))].map(t);
  const fields = diagnostics();
  if (fields.length) errors.push(t("checkFields") + " " + fields.join(", "));
  const text = errors.join(" ");
  if (out.textContent !== text) out.textContent = text;
}
function summary(parent, p) {
  // Fixed allowlist for a private comparison. Never enumerate profile or recovery metadata.
  const entries = Array.isArray(p?.licences?.entries) ? p.licences.entries : [];
  const categories = entries.filter(e => bridge.codes("licenceCategory").includes(e?.category))
    .map(e => e.category + " · " + (bridge.codes("status").includes(e.status) ? bridge.term(locale,"status",e.status) : t("unknown")));
  element("p", parent, t("licence") + " — " + (categories.join(", ") || t("unknown")));
  for (const mode of ["short","detailed"]) element("p", parent, t(mode + "Cv") + " · " + localeName(p?.cvVariants?.[mode]?.locale));
  element("p", parent, t("history") + " · " + (Array.isArray(p?.experience?.employmentHistory) ? p.experience.employmentHistory.length : 0));
}
function sourcePanel() {
  const area = get("sources");
  area.replaceChildren();
  if (!choosing) return;
  element("h2", area, t("sources"));
  element("p", area, t("sourceHelp"));
  for (const preview of previews) {
    const box = element("article", area);
    element("h3", box, t(preview.version));
    if (preview.ok) {
      summary(box, preview.profile);
      const token = baseToken;
      button(box, t("import"), () => {
        if (confirm(t("import") + "? " + t(preview.version) + ". " + t("sourceHelp"))) {
          action(() => mutate(() => store.migrate(preview.version, preview.fingerprint, token, preview.locale), "done"));
        }
      }, "import-" + preview.version);
    } else element("p", box, t(errorKey(preview.code)));
  }
  button(area, t("blank"), () => { choosing = false; render("screen-heading"); }, "blank");
}
function navigate(index) {
  step = index;
  render("screen-heading");
}
// Compare the visible form vocabulary. Source snapshots, tokens and arbitrary
// extension fields are deliberately outside the renderer's input controls.
function screenValues(profile) {
  const fragment = document.createDocumentFragment();
  renderForm(fragment, profile, step, locale, () => {}, () => {});
  const values = new Map();
  for (const control of fragment.querySelectorAll("input,select")) {
    if (control.id.endsWith("-add")) continue;
    const label = control.closest("label");
    const caption = Array.from(label.childNodes).filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent.trim()).join(" ");
    const group = control.closest(".row")?.querySelector("h3")?.textContent;
    let value = control.value;
    if (control.type === "checkbox") value = control.checked ? caption : "";
    if (control.tagName === "SELECT") value = control.value ? control.selectedOptions[0]?.textContent : "";
    values.set(control.id, {label:[group, caption].filter(Boolean).join(" · "), value});
  }
  return values;
}
function compareSaved(panel) {
  if (!draft || invalidForm) return;
  element("h3", panel, t("differences"));
  try {
    const saved = screenValues(observed.profile);
    const local = screenValues(draft);
    const list = element("ul", panel);
    for (const id of new Set([...saved.keys(), ...local.keys()])) {
      const before = saved.get(id), after = local.get(id);
      if ((before?.value ?? "") !== (after?.value ?? "")) {
        element("li", list, (before ?? after).label + " — " + (before?.value || "—"));
      }
    }
    if (!list.childElementCount) list.replaceWith(t("same"));
  } catch {
    element("p", panel, t("invalid"));
  }
}
function controls(editable) {
  const area = get("actions");
  area.replaceChildren();
  const bar = element("div", area);
  bar.className = "buttons";
  if (editable) {
    if (step > 0) button(bar, t("back"), () => navigate(step - 1), "back");
    if (step < 2) button(bar, t("next"), () => navigate(step + 1), "next");
    const save = button(bar, t("save"), () => {
      const token = baseToken;
      action(() => mutate(() => store.writeDraft(draft, token), "saved"));
    }, "save");
    save.className = "primary";
    save.disabled = !observed?.ok || conflict || observed.state === "attention-required" || invalidForm;
  }
  const panel = element("details", area);
  panel.id = "recovery";
  panel.open = Boolean(conflict || inspectState() || failure || review);
  element("summary", panel, t("recovery"));
  if (observed?.profile) {
    element("p", panel, t("savedRevision") + " " + observed.primary.revision);
    button(panel, t("review"), () => { review = true; action(() => refresh()); }, "review");
    if (review) { summary(panel, observed.profile); compareSaved(panel); }
  }
  button(panel, t("reload"), () => {
    if (!dirty || confirm(t("discard"))) action(async () => { feedback = failure = ""; await refresh(true); });
  }, "reload");
  if (!observed?.ok || observed.state === "empty" || inspectState() === "future") return;
  const token = observed.token;
  function recoveryButton(key, method, prompt) {
    button(panel, t(key), () => {
      const detail = key === "repair" && dirty ? t("discard") : t(prompt);
      if (confirm(t(key) + "? " + detail)) action(() => mutate(() => store[method](token), "done"));
    }, key);
  }
  if (observed.backup.state === "ready") recoveryButton("restore","restore","restoreConfirm");
  if (observed.primary.state === "ready" && observed.backup.state !== "ready") recoveryButton("repair","repairBackup","repair");
  if (observed.primary.state === "ready") recoveryButton("rollback","rollback","eraseConfirm");
  recoveryButton("erase","deleteProfile","eraseConfirm");
}
function render(focusId) {
  const active = focusId ?? document.activeElement?.id;
  const open = Array.from(document.querySelectorAll("details[open]"), node => node.id);
  document.documentElement.lang = locale;
  get("title").textContent = document.title = t("title");
  get("privacy").textContent = t("privacy");
  const picker = get("locale");
  picker.replaceChildren();
  const label = element("label", picker, t("language") + " ");
  const select = element("select", label);
  select.id = "locale-select";
  for (const item of locales) select.add(new Option(item.autonym, item.locale));
  select.value = locale;
  select.onchange = () => action(async () => {
    locale = select.value;
    localeChosen = true;
    if (draft && !choosing && draft.locale !== locale) { draft.locale = locale; dirty = true; }
    if (observed?.state === "empty") {
      await sources();
      if (choosing) draft = createProfile(locale);
    }
    render();
  });
  sourcePanel();
  const nav = get("steps");
  nav.replaceChildren();
  nav.setAttribute("aria-label", t("profileStepsAria"));
  const screen = get("screen");
  screen.replaceChildren();
  invalidForm = false;
  const editable = Boolean(draft && !choosing);
  if (editable) {
    steps.forEach((name, index) => {
      const link = button(nav, (index + 1) + " · " + t(name), () => navigate(index), "step-" + index);
      if (step === index) link.setAttribute("aria-current","step");
    });
    const heading = element("h2", screen, t(steps[step]));
    heading.id = "screen-heading";
    heading.tabIndex = -1;
    element("p", screen, t("optional"));
    try {
      renderForm(screen, draft, step, locale, changed, render);
      validateDraft(draft);
    } catch {
      screen.replaceChildren(heading);
      invalidForm = true;
    }
  }
  controls(editable);
  notices();
  preview();
  for (const id of open) if (get(id)?.tagName === "DETAILS") get(id).open = true;
  if (active) get(active)?.focus({preventScroll:!focusId});
}

window.addEventListener("beforeunload", event => {
  if (dirty) { event.preventDefault(); event.returnValue = ""; }
});
store.subscribe(() => schedule(() => refresh()));
schedule(() => refresh(true));
