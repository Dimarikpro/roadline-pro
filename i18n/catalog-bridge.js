"use strict";

(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineCatalogBridge = api.createBridge(root.RoadlineCatalogData);
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  function isObject(value){
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function sameKeys(left, right){
    const a = Object.keys(left).sort();
    const b = Object.keys(right).sort();
    return a.length === b.length && a.every((key, index)=>key === b[index]);
  }

  function canonicalBase(tag, aliases){
    if(typeof tag !== "string") return null;
    const trimmed = tag.trim();
    if(!trimmed || trimmed.length > 64) return null;
    const parts = trimmed.split("-");
    const alias = aliases[parts[0].toLowerCase()];
    if(alias) parts[0] = alias;
    try{
      return Intl.getCanonicalLocales(parts.join("-"))[0].split("-")[0].toLowerCase();
    }catch(_error){
      return null;
    }
  }

  function deepFreeze(value){
    if(!value || typeof value !== "object") return value;
    for(const child of Object.values(value)) deepFreeze(child);
    if(!Object.isFrozen(value)) Object.freeze(value);
    return value;
  }

  function createBridge(rawData){
    if(!isObject(rawData) || rawData.schemaVersion !== 1) throw new Error("A valid preloaded catalog package is required.");
    const data = deepFreeze(rawData);
    const localeSet = new Set(data.locales);
    if(!localeSet.has(data.defaultLocale)) throw new Error("The fallback catalog locale is unavailable.");
    if(!isObject(data.bundles) || !isObject(data.requiredKeys)) throw new Error("Catalog bundle contracts are unavailable.");
    const surfaces = Object.keys(data.bundles);
    const localeMeta = isObject(data.localeMeta) ? data.localeMeta : {};

    function completeNamespace(locale, namespace){
      const catalogs = data.catalogs[locale];
      const required = data.requiredKeys[namespace];
      return isObject(catalogs) && Array.isArray(required) && isObject(catalogs[namespace]) &&
        sameKeys(catalogs[namespace], Object.fromEntries(required.map(key=>[key, true]))) &&
        Object.values(catalogs[namespace]).every(message=>typeof message === "string" && message.length > 0);
    }

    const readyBySurface = new Map();
    for(const surface of surfaces){
      const namespaces = data.bundles[surface];
      if(!Array.isArray(namespaces) || namespaces.length === 0) throw new Error(`Bundle ${surface} is invalid.`);
      const ready = new Set();
      for(const locale of data.locales){
        const meta = localeMeta[locale];
        const enabled = meta ? isObject(meta.enabled) && meta.enabled[surface] === true : true;
        if(enabled && namespaces.every(namespace=>completeNamespace(locale, namespace))) ready.add(locale);
      }
      if(!ready.has(data.defaultLocale)) throw new Error(`The fallback ${surface} catalog package is incomplete.`);
      readyBySurface.set(surface, ready);
    }

    const conceptIndex = new Map();
    if(!isObject(data.concepts) || data.concepts.schemaVersion !== 1 || !isObject(data.concepts.groups)){
      throw new Error("A valid professional concept registry is required.");
    }
    for(const [group, entries] of Object.entries(data.concepts.groups)){
      if(!Array.isArray(entries) || entries.length === 0) throw new Error(`Concept group ${group} is empty.`);
      const codes = new Set();
      const ids = new Set();
      for(const entry of entries){
        if(!isObject(entry) || typeof entry.code !== "string" || typeof entry.id !== "string" || !entry.id){
          throw new Error(`Concept group ${group} contains an invalid entry.`);
        }
        if(codes.has(entry.code) || ids.has(entry.id)) throw new Error(`Concept group ${group} contains duplicates.`);
        codes.add(entry.code);
        ids.add(entry.id);
        conceptIndex.set(`${group}\u0000${entry.code}`, entry.id);
      }
    }

    function assertSurface(surface){
      if(!readyBySurface.has(surface)) throw new Error(`Unknown localization surface: ${String(surface)}`);
      return surface;
    }

    function locale(requested, surface = "ui"){
      assertSurface(surface);
      const candidate = canonicalBase(requested, data.aliases || {});
      return candidate && readyBySurface.get(surface).has(candidate) ? candidate : data.defaultLocale;
    }

    function lookup(messageLocale, key, surface){
      const catalogs = data.catalogs[messageLocale];
      const preferred = surface === "cv"
        ? ["common", "cv"]
        : surface === "public"
          ? ["common", "public"]
          : ["common", "landing", "companies", "cv", "public"];
      for(const namespace of preferred){
        if(isObject(catalogs[namespace]) && Object.prototype.hasOwnProperty.call(catalogs[namespace], key)) return catalogs[namespace][key];
      }
      return null;
    }

    function message(requestedLocale, key, surface = "ui"){
      if(typeof key !== "string" || !key) return String(key || "");
      const selected = locale(requestedLocale, surface);
      return lookup(selected, key, surface) || key;
    }

    function term(requestedLocale, group, code, surface = "cv"){
      const id = conceptIndex.get(`${group}\u0000${String(code === undefined ? "" : code)}`);
      if(!id) return String(code || message(requestedLocale, "unknown", surface));
      const selected = locale(requestedLocale, surface);
      return isObject(data.catalogs[selected].terms) && data.catalogs[selected].terms[id] || id;
    }

    function codes(group){
      const entries = data.concepts.groups[group];
      if(!Array.isArray(entries)) return Object.freeze([]);
      return Object.freeze(entries.map(entry=>entry.code));
    }

    function isReady(requestedLocale, surface){
      if(!readyBySurface.has(surface)) return false;
      const selected = canonicalBase(requestedLocale, data.aliases || {});
      return Boolean(selected && readyBySurface.get(surface).has(selected));
    }

    function availableLocales(surface){
      assertSurface(surface);
      return Object.freeze(data.locales
        .filter(localeCode=>readyBySurface.get(surface).has(localeCode))
        .map(localeCode=>Object.freeze({
          locale:localeCode,
          autonym:localeMeta[localeCode] && localeMeta[localeCode].autonym || localeCode.toUpperCase(),
          direction:localeMeta[localeCode] && localeMeta[localeCode].direction || "ltr"
        })));
    }

    function direction(requestedLocale, surface = "ui"){
      const selected = locale(requestedLocale, surface);
      return localeMeta[selected] && localeMeta[selected].direction || "ltr";
    }

    return Object.freeze({locale, message, term, codes, isReady, availableLocales, direction, data});
  }

  return Object.freeze({createBridge});
});
