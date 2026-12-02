"use strict";

(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineCVState = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createRoadlineCVState(){
  const LOCALES = Object.freeze(["ru", "uk", "en", "pl"]);
  const KEYS = Object.freeze({
    profile:"roadline_cv_profile_v2",
    legacy:"roadline_cv_answers_v1",
    uiLocale:"roadline_lang",
    publicLocale:"roadline_public_preview_lang",
    step:"roadline_cv_step_v2"
  });

  function normalizeLocale(tag, allowedLocales = LOCALES){
    if(typeof tag !== "string") return null;
    const trimmed = tag.trim();
    if(!trimmed || trimmed.length > 64) return null;
    const parts = trimmed.split("-");
    if(parts[0].toLowerCase() === "ua") parts[0] = "uk";
    try{
      const base = Intl.getCanonicalLocales(parts.join("-"))[0].split("-")[0].toLowerCase();
      const allowed = allowedLocales instanceof Set ? allowedLocales : new Set(allowedLocales);
      return allowed.has(base) ? base : null;
    }catch(_error){
      return null;
    }
  }

  function navigatorLocales(source){
    const values = source && Array.isArray(source.languages) ? [...source.languages] : [];
    if(source && typeof source.language === "string") values.push(source.language);
    return [...new Set(values)];
  }

  function resolveLocale(options = {}){
    const candidates = [options.explicit, options.stored, ...navigatorLocales(options.navigator)];
    for(const candidate of candidates){
      const locale = normalizeLocale(candidate, options.allowedLocales || LOCALES);
      if(locale) return locale;
    }
    return normalizeLocale(options.fallback, options.allowedLocales || LOCALES) || "en";
  }

  function safeGet(storage, key){
    if(!storage || typeof storage.getItem !== "function") return null;
    try{ return storage.getItem(key); }
    catch(_error){ return null; }
  }

  function safeSet(storage, key, value){
    if(!storage || typeof storage.setItem !== "function") return false;
    try{ storage.setItem(key, value); return true; }
    catch(_error){ return false; }
  }

  function safeRemove(storage, key){
    if(!storage || typeof storage.removeItem !== "function") return false;
    try{ storage.removeItem(key); return true; }
    catch(_error){ return false; }
  }

  function route(href){
    const url = new URL(href);
    return Object.freeze({
      shared:url.searchParams.has("profile"),
      encodedProfile:url.searchParams.get("profile"),
      requestedLocale:url.searchParams.get("lang"),
      url
    });
  }

  function sharedBootstrap(href, navigatorSource, options = {}){
    const current = route(href);
    const readerLocale = resolveLocale({
      explicit:current.requestedLocale,
      navigator:navigatorSource,
      fallback:"en",
      allowedLocales:options.publicLocales || LOCALES
    });
    return Object.freeze({
      mode:"shared",
      route:current,
      uiLocale:readerLocale,
      publicLocale:readerLocale,
      step:0
    });
  }

  function readerLocaleUrl(href, locale, allowedLocales = LOCALES){
    const normalized = normalizeLocale(locale, allowedLocales);
    if(!normalized) return href;
    const url = new URL(href);
    url.searchParams.set("lang", normalized);
    return url.toString();
  }

  function editorBootstrap(href, storage, navigatorSource, stepCount, options = {}){
    const current = route(href);
    const uiLocale = resolveLocale({
      stored:safeGet(storage, KEYS.uiLocale),
      navigator:navigatorSource,
      fallback:"en",
      allowedLocales:options.uiLocales || LOCALES
    });
    const publicLocales = options.publicLocales || LOCALES;
    const publicLocale = normalizeLocale(safeGet(storage, KEYS.publicLocale), publicLocales)
      || normalizeLocale(uiLocale, publicLocales)
      || resolveLocale({navigator:navigatorSource, fallback:"en", allowedLocales:publicLocales});
    const storedStep = Number(safeGet(storage, KEYS.step));
    const validStep = Number.isInteger(storedStep) && storedStep >= 0 && storedStep < stepCount;
    return Object.freeze({
      mode:"editor",
      route:current,
      uiLocale,
      publicLocale,
      step:validStep ? storedStep : 0
    });
  }

  function direction(_locale){ return "ltr"; }

  return Object.freeze({
    LOCALES,
    KEYS,
    normalizeLocale,
    navigatorLocales,
    resolveLocale,
    safeGet,
    safeSet,
    safeRemove,
    route,
    sharedBootstrap,
    readerLocaleUrl,
    editorBootstrap,
    direction
  });
});
