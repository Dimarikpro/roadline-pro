"use strict";

(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineCatalogBridge = api.createBridge(root.RoadlineCatalogData);
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  const REQUIRED_NAMESPACES = ["common", "cv", "public", "terms"];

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
    const fallbackCatalogs = data.catalogs[data.defaultLocale];
    if(!isObject(fallbackCatalogs)) throw new Error("The fallback catalog package is unavailable.");
    for(const namespace of REQUIRED_NAMESPACES){
      if(!isObject(fallbackCatalogs[namespace])) throw new Error(`Fallback namespace ${namespace} is unavailable.`);
      if(!isObject(data.requiredKeys) || !Array.isArray(data.requiredKeys[namespace])){
        throw new Error(`Required key contract for ${namespace} is unavailable.`);
      }
      const expected = Object.fromEntries(data.requiredKeys[namespace].map(key=>[key, true]));
      if(!sameKeys(fallbackCatalogs[namespace], expected)) throw new Error("The fallback catalog package is incomplete.");
    }

    const completeLocales = new Set();
    for(const locale of data.locales){
      const catalogs = data.catalogs[locale];
      if(!isObject(catalogs)) continue;
      if(REQUIRED_NAMESPACES.every(namespace=>
        isObject(catalogs[namespace]) && sameKeys(catalogs[namespace], Object.fromEntries(data.requiredKeys[namespace].map(key=>[key, true]))) &&
        Object.values(catalogs[namespace]).every(message=>typeof message === "string" && message.length > 0)
      )) completeLocales.add(locale);
    }
    if(!completeLocales.has(data.defaultLocale)) throw new Error("The fallback catalog package is incomplete.");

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

    function locale(requested){
      const candidate = canonicalBase(requested, data.aliases || {});
      return candidate && completeLocales.has(candidate) ? candidate : data.defaultLocale;
    }

    function lookup(messageLocale, key){
      const catalogs = data.catalogs[messageLocale];
      for(const namespace of ["common", "cv", "public"]){
        if(Object.prototype.hasOwnProperty.call(catalogs[namespace], key)) return catalogs[namespace][key];
      }
      return null;
    }

    function message(requestedLocale, key){
      if(typeof key !== "string" || !key) return String(key || "");
      const selected = locale(requestedLocale);
      return lookup(selected, key) || lookup(data.defaultLocale, key) || key;
    }

    function term(requestedLocale, group, code){
      const id = conceptIndex.get(`${group}\u0000${String(code === undefined ? "" : code)}`);
      if(!id) return String(code || message(requestedLocale, "unknown"));
      const selected = locale(requestedLocale);
      return data.catalogs[selected].terms[id] || data.catalogs[data.defaultLocale].terms[id] || id;
    }

    function codes(group){
      const entries = data.concepts.groups[group];
      if(!Array.isArray(entries)) return Object.freeze([]);
      return Object.freeze(entries.map(entry=>entry.code));
    }

    function isReady(requestedLocale, surface){
      const selected = canonicalBase(requestedLocale, data.aliases || {});
      const namespaces = data.bundles[surface];
      return Boolean(selected && completeLocales.has(selected) && Array.isArray(namespaces) && namespaces.every(namespace=>isObject(data.catalogs[selected][namespace])));
    }

    return Object.freeze({locale, message, term, codes, isReady, data});
  }

  return Object.freeze({createBridge});
});
