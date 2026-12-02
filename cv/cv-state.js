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

  function normalizeLocale(tag){
    if(typeof tag !== "string") return null;
    const trimmed = tag.trim();
    if(!trimmed || trimmed.length > 64) return null;
    const parts = trimmed.split("-");
    if(parts[0].toLowerCase() === "ua") parts[0] = "uk";
    try{
      const base = Intl.getCanonicalLocales(parts.join("-"))[0].split("-")[0].toLowerCase();
      return LOCALES.includes(base) ? base : null;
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
      const locale = normalizeLocale(candidate);
      if(locale) return locale;
    }
    return normalizeLocale(options.fallback) || "en";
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

  function sharedBootstrap(href, navigatorSource){
    const current = route(href);
    const readerLocale = resolveLocale({
      explicit:current.requestedLocale,
      navigator:navigatorSource,
      fallback:"en"
    });
    return Object.freeze({
      mode:"shared",
      route:current,
      uiLocale:readerLocale,
      publicLocale:readerLocale,
      step:0
    });
  }

  function readerLocaleUrl(href, locale){
    const normalized = normalizeLocale(locale);
    if(!normalized) return href;
    const url = new URL(href);
    url.searchParams.set("lang", normalized);
    return url.toString();
  }

  function editorBootstrap(href, storage, navigatorSource, stepCount){
    const current = route(href);
    const uiLocale = resolveLocale({
      stored:safeGet(storage, KEYS.uiLocale),
      navigator:navigatorSource,
      fallback:"en"
    });
    const publicLocale = normalizeLocale(safeGet(storage, KEYS.publicLocale)) || uiLocale;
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
