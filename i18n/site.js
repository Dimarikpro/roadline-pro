"use strict";

(function(root){
  const document = root.document;
  const i18n = root.RoadlineI18n;
  if(!document || !i18n) return;

  const html = document.documentElement;
  const page = html.dataset.i18nPage || "";
  const languageSelect = document.getElementById("langSelect");
  const namespaces = page === "companies" ? ["companies"] : [];
  let runtime = null;

  function storedLocale(){
    try{
      return root.localStorage.getItem("roadline_lang");
    }catch(_error){
      return null;
    }
  }

  function storeExplicitLocale(locale){
    try{
      root.localStorage.setItem("roadline_lang", locale);
    }catch(_error){
      // Storage can be unavailable in privacy-restricted contexts; the explicit choice still applies.
    }
  }

  function navigatorLocales(){
    const values = Array.isArray(root.navigator && root.navigator.languages)
      ? root.navigator.languages.filter(value=>typeof value === "string")
      : [];
    const primary = root.navigator && root.navigator.language;
    if(typeof primary === "string" && !values.includes(primary)) values.push(primary);
    return values;
  }

  function messagesFrom(catalogs){
    return Object.assign({}, ...Object.values(catalogs));
  }

  function applyMessages(result){
    if(!result || result.stale || !result.complete) return;
    const messages = messagesFrom(result.catalogs);
    for(const element of document.querySelectorAll("[data-i18n]")){
      const key = element.dataset.i18n;
      if(Object.prototype.hasOwnProperty.call(messages, key)) element.textContent = messages[key];
    }
    for(const element of document.querySelectorAll("[data-i18n-content]")){
      const key = element.dataset.i18nContent;
      if(Object.prototype.hasOwnProperty.call(messages, key)) element.setAttribute("content", messages[key]);
    }
    for(const element of document.querySelectorAll("[data-i18n-aria-label]")){
      const key = element.dataset.i18nAriaLabel;
      if(Object.prototype.hasOwnProperty.call(messages, key)) element.setAttribute("aria-label", messages[key]);
    }

    const locale = result.packageLocale;
    const localeEntry = runtime.registry.locales[locale];
    html.lang = locale;
    html.dir = localeEntry && localeEntry.direction === "rtl" ? "rtl" : "ltr";
    html.dataset.i18nLocale = locale;
    html.dataset.i18nState = result.resolution.catalogFallback ? "fallback" : "ready";
    if(languageSelect && [...languageSelect.options].some(option=>option.value === locale)){
      languageSelect.value = locale;
    }
    document.dispatchEvent(new CustomEvent("roadline:i18n-ready", {detail:{page, locale}}));
  }

  async function render(explicit){
    if(!runtime) return;
    try{
      const result = await runtime.loadLatestChoice({
        surface:"ui",
        namespaces,
        explicit,
        stored:storedLocale(),
        navigatorLocales:navigatorLocales()
      });
      applyMessages(result);
    }catch(_error){
      html.dataset.i18nState = "default";
    }
  }

  if(languageSelect){
    languageSelect.addEventListener("change", ()=>{
      const explicit = languageSelect.value;
      storeExplicitLocale(explicit);
      render(explicit);
    });
  }

  html.dataset.i18nState = "loading";
  i18n.bootstrap()
    .then(instance=>{
      runtime = instance;
      return render(null);
    })
    .catch(()=>{
      html.dataset.i18nState = "default";
    });
})(typeof globalThis !== "undefined" ? globalThis : this);
