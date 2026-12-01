"use strict";

(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineI18n = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;
  const HTML_TEMPLATE = /<\/?[A-Za-z][^>]*>/;
  const RUNTIME_BASE_URL = typeof document !== "undefined" && document.currentScript && document.currentScript.src
    ? new URL("./", document.currentScript.src).href
    : null;

  function runtimeError(code, message, cause){
    const error = new Error(message);
    error.code = code;
    if(cause !== undefined) error.cause = cause;
    return error;
  }

  function isPlainObject(value){
    if(!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function canonicalize(tag){
    if(typeof tag !== "string") return null;
    const trimmed = tag.trim();
    if(!trimmed || trimmed.length > 64) return null;
    try{
      const canonical = Intl.getCanonicalLocales(trimmed);
      return canonical.length === 1 ? canonical[0] : null;
    }catch(_error){
      return null;
    }
  }

  function normalizeLocale(tag, registry){
    if(typeof tag !== "string" || !registry || !isPlainObject(registry.aliases)) return null;
    const trimmed = tag.trim();
    if(!trimmed) return null;

    const parts = trimmed.split("-");
    const alias = registry.aliases[parts[0].toLowerCase()];
    if(alias) parts[0] = alias;
    return canonicalize(parts.join("-"));
  }

  function localeCandidates(tag){
    const parts = tag.split("-");
    const candidates = [];
    for(let length = parts.length; length > 0; length -= 1){
      candidates.push(parts.slice(0, length).join("-").toLowerCase());
    }
    return candidates;
  }

  function registryLocale(normalized, registry){
    if(!normalized || !registry || !isPlainObject(registry.locales)) return null;
    const candidates = localeCandidates(normalized);
    for(const candidate of candidates){
      for(const entry of Object.values(registry.locales)){
        if(entry && typeof entry.tag === "string" && entry.tag.toLowerCase() === candidate) return entry;
      }
    }
    return null;
  }

  function matchLocale(tag, registry, surface){
    if(typeof surface !== "string" || !Array.isArray(registry && registry.surfaces) || !registry.surfaces.includes(surface)) return null;
    const normalized = normalizeLocale(tag, registry);
    const entry = registryLocale(normalized, registry);
    return entry && entry.enabled && entry.enabled[surface] === true ? entry.tag : null;
  }

  function resolveLocaleChoice(options){
    const settings = options || {};
    const registry = settings.registry;
    const surface = settings.surface;
    if(!registry || !isPlainObject(registry.locales)) throw runtimeError("INVALID_REGISTRY", "A locale registry is required.");
    if(!Array.isArray(registry.surfaces) || !registry.surfaces.includes(surface)){
      throw runtimeError("INVALID_SURFACE", `Unknown localization surface: ${String(surface)}`);
    }

    const browserLocales = Array.isArray(settings.navigatorLocales) ? settings.navigatorLocales : [];
    const candidates = [
      {source:"explicit", value:settings.explicit},
      {source:"stored", value:settings.stored},
      ...browserLocales.map(value=>({source:"navigator", value}))
    ];
    let selected = null;
    for(const candidate of candidates){
      const locale = matchLocale(candidate.value, registry, surface);
      if(locale){
        selected = {...candidate, locale};
        break;
      }
    }

    const fallback = matchLocale(registry.defaultLocale || "en", registry, surface);
    if(!selected && !fallback) throw runtimeError("NO_FALLBACK_LOCALE", `No enabled fallback locale exists for ${surface}.`);

    const normalizedExplicit = normalizeLocale(settings.explicit, registry);
    const normalizedStored = normalizeLocale(settings.stored, registry);
    const requestedLocale = normalizedExplicit || normalizedStored || null;
    const storedAvailable = Boolean(matchLocale(settings.stored, registry, surface));
    return {
      locale:selected ? selected.locale : fallback,
      source:selected ? selected.source : "fallback",
      requestedLocale,
      storedPreference:normalizedStored,
      preserveStoredPreference:Boolean(normalizedStored && !storedAvailable),
      preferenceToStore:selected && selected.source === "explicit" ? selected.locale : null
    };
  }

  function extractPlaceholders(message){
    if(typeof message !== "string") return [];
    const names = [];
    const seen = new Set();
    for(const match of message.matchAll(PLACEHOLDER)){
      if(!seen.has(match[1])){
        seen.add(match[1]);
        names.push(match[1]);
      }
    }
    return names;
  }

  function assertMessageSyntax(message, label){
    if(typeof message !== "string") throw runtimeError("INVALID_MESSAGE", `${label} must be a string.`);
    if(HTML_TEMPLATE.test(message)) throw runtimeError("HTML_TEMPLATE", `${label} must not contain HTML templates.`);
    const remaining = message.replace(PLACEHOLDER, "");
    if(/[{}]/.test(remaining)) throw runtimeError("UNSUPPORTED_MESSAGE_GRAMMAR", `${label} uses unsupported placeholder grammar.`);
  }

  function scalarText(value, name){
    if(!["string", "number", "boolean", "bigint"].includes(typeof value)){
      throw runtimeError("INVALID_PLACEHOLDER_VALUE", `Placeholder ${name} must be a scalar value.`);
    }
    return String(value);
  }

  function escapeHtml(value){
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatMessage(message, values){
    assertMessageSyntax(message, "Message");
    const replacements = values || {};
    if(!isPlainObject(replacements)) throw runtimeError("INVALID_PLACEHOLDERS", "Placeholder values must be an object.");
    const required = extractPlaceholders(message);
    for(const name of required){
      if(!Object.prototype.hasOwnProperty.call(replacements, name)){
        throw runtimeError("MISSING_PLACEHOLDER", `Missing placeholder value: ${name}`);
      }
    }
    return message.replace(PLACEHOLDER, (_match, name)=>escapeHtml(scalarText(replacements[name], name)));
  }

  function legalApproval(contract, request){
    const policy = contract && contract.legalPolicy;
    if(!policy || policy.enabled !== true || !Array.isArray(policy.approvals) || !request) return null;
    return policy.approvals.find(approval=>
      approval && approval.enabled === true &&
      approval.locale === request.locale &&
      approval.jurisdiction === request.jurisdiction &&
      approval.revision === request.revision
    ) || null;
  }

  function validateCatalogPayload(payload, namespace, locale, contract, legalRequest){
    const namespaceContract = contract.namespaces[namespace];
    let messages = payload;
    if(namespaceContract.legal){
      const approval = legalApproval(contract, legalRequest);
      if(!approval) throw runtimeError("LEGAL_NOT_APPROVED", "The requested legal text is not approved.");
      if(!isPlainObject(payload) || !isPlainObject(payload.meta) || !isPlainObject(payload.messages)){
        throw runtimeError("INVALID_LEGAL_CATALOG", "A legal catalog must contain meta and messages objects.");
      }
      for(const field of ["locale", "jurisdiction", "revision"]){
        if(payload.meta[field] !== legalRequest[field]){
          throw runtimeError("LEGAL_METADATA_MISMATCH", `Legal catalog ${field} does not match the approved request.`);
        }
      }
      messages = payload.messages;
    }
    if(!isPlainObject(messages)) throw runtimeError("INVALID_CATALOG", `Catalog ${locale}/${namespace} must be an object.`);

    for(const [key, message] of Object.entries(messages)) assertMessageSyntax(message, `${locale}/${namespace}:${key}`);
    for(const key of namespaceContract.requiredKeys){
      if(!Object.prototype.hasOwnProperty.call(messages, key)){
        throw runtimeError("MISSING_CATALOG_KEY", `Catalog ${locale}/${namespace} is missing required key ${key}.`);
      }
    }
    for(const key of Object.keys(messages)){
      if(!namespaceContract.requiredKeys.includes(key)){
        throw runtimeError("UNEXPECTED_CATALOG_KEY", `Catalog ${locale}/${namespace} has unexpected key ${key}.`);
      }
    }
    for(const [key, expected] of Object.entries(namespaceContract.placeholders)){
      if(!Object.prototype.hasOwnProperty.call(messages, key)) continue;
      const actual = extractPlaceholders(messages[key]).sort();
      const wanted = [...expected].sort();
      if(actual.length !== wanted.length || actual.some((name, index)=>name !== wanted[index])){
        throw runtimeError("PLACEHOLDER_MISMATCH", `Catalog ${locale}/${namespace}:${key} has a placeholder mismatch.`);
      }
    }
    return Object.freeze({...messages});
  }

  function defaultBaseUrl(){
    if(RUNTIME_BASE_URL) return RUNTIME_BASE_URL;
    if(typeof location !== "undefined" && location.href) return new URL("./i18n/", location.href).href;
    return null;
  }

  function fixedSameOriginUrl(relativePath, baseUrl){
    if(typeof relativePath !== "string" || !relativePath.startsWith("./")){
      throw runtimeError("UNSAFE_CATALOG_PATH", "Catalog paths must be fixed relative paths.");
    }
    let base;
    let target;
    try{
      base = new URL(baseUrl);
      target = new URL(relativePath, base);
    }catch(error){
      throw runtimeError("INVALID_BASE_URL", "A valid absolute i18n base URL is required.", error);
    }
    if(target.origin !== base.origin || target.username || target.password){
      throw runtimeError("CROSS_ORIGIN_CATALOG", "Catalog requests must remain same-origin.");
    }
    return target.href;
  }

  function createRuntime(options){
    const settings = options || {};
    const registry = settings.registry;
    const contract = settings.contract;
    const fetchImpl = settings.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const baseUrl = settings.baseUrl || defaultBaseUrl();
    if(!registry || !contract) throw runtimeError("INVALID_CONFIGURATION", "Registry and catalog contract are required.");
    if(typeof fetchImpl !== "function") throw runtimeError("MISSING_FETCH", "A fetch implementation is required.");
    if(contract.defaultLocale !== registry.defaultLocale) throw runtimeError("DEFAULT_LOCALE_MISMATCH", "Registry and contract fallback locales differ.");
    if(registry.defaultLocale !== "en") throw runtimeError("INVALID_FALLBACK_LOCALE", "The required fallback locale is en.");

    const release = settings.release || contract.release;
    const cache = new Map();
    const pending = new Map();
    const latestChoices = new Map();

    function namespaceContract(namespace, surface){
      if(typeof namespace !== "string" || !Object.prototype.hasOwnProperty.call(contract.namespaces, namespace)){
        throw runtimeError("INVALID_NAMESPACE", `Unknown catalog namespace: ${String(namespace)}`);
      }
      const entry = contract.namespaces[namespace];
      if(entry.legal) return entry;
      if(!entry.surfaces.includes(surface)){
        throw runtimeError("NAMESPACE_NOT_ALLOWED", `Namespace ${namespace} is not allowed on ${surface}.`);
      }
      return entry;
    }

    async function fetchCatalog(locale, namespace, surface, legalRequest){
      const namespaceEntry = namespaceContract(namespace, surface);
      const localeEntry = registry.locales[locale];
      if(!localeEntry || localeEntry.enabled[surface] !== true){
        throw runtimeError("LOCALE_NOT_AVAILABLE", `Locale ${locale} is not enabled on ${surface}.`);
      }
      let approval = null;
      if(namespaceEntry.legal){
        if(!legalRequest || legalRequest.locale !== locale){
          throw runtimeError("LEGAL_LOCALE_MISMATCH", "The legal request locale must exactly match the catalog locale.");
        }
        approval = legalApproval(contract, legalRequest);
        if(!approval) throw runtimeError("LEGAL_NOT_APPROVED", "The requested legal text is not approved.");
      }
      const path = localeEntry.catalogs[namespace];
      if(!path) throw runtimeError("CATALOG_NOT_REGISTERED", `No fixed catalog path exists for ${locale}/${namespace}.`);
      const url = fixedSameOriginUrl(path, baseUrl);
      const cacheKey = JSON.stringify(namespaceEntry.legal
        ? [release, locale, namespace, approval.jurisdiction, approval.revision]
        : [release, locale, namespace]);
      if(cache.has(cacheKey)) return cache.get(cacheKey);
      if(pending.has(cacheKey)) return pending.get(cacheKey);

      const request = (async ()=>{
        let response;
        try{
          response = await fetchImpl(url, {
            method:"GET",
            credentials:"same-origin",
            headers:{Accept:"application/json"}
          });
        }catch(error){
          throw runtimeError("CATALOG_NETWORK_ERROR", `Could not load catalog ${locale}/${namespace}.`, error);
        }
        if(!response || response.ok !== true){
          throw runtimeError("CATALOG_HTTP_ERROR", `Catalog ${locale}/${namespace} returned HTTP ${response ? response.status : "unknown"}.`);
        }
        let payload;
        try{
          payload = await response.json();
        }catch(error){
          throw runtimeError("CATALOG_JSON_ERROR", `Catalog ${locale}/${namespace} is not valid JSON.`, error);
        }
        const messages = validateCatalogPayload(payload, namespace, locale, contract, legalRequest);
        const result = Object.freeze({locale, namespace, messages, url});
        cache.set(cacheKey, result);
        return result;
      })();
      pending.set(cacheKey, request);
      try{
        return await request;
      }finally{
        pending.delete(cacheKey);
      }
    }

    function packageNamespaces(surface, requestedNamespaces){
      if(requestedNamespaces !== undefined && !Array.isArray(requestedNamespaces)){
        throw runtimeError("INVALID_CATALOG_PACKAGE", "Catalog package namespaces must be an array.");
      }
      const required = contract.bundles && contract.bundles[surface];
      if(["cv", "public"].includes(surface) && !Array.isArray(required)){
        throw runtimeError("INVALID_PACKAGE_CONTRACT", `The ${surface} surface has no required catalog bundle.`);
      }
      const namespaces = [...new Set([...(required || []), ...(requestedNamespaces || [])])];
      if(namespaces.length === 0) throw runtimeError("EMPTY_CATALOG_PACKAGE", "A catalog package must include at least one namespace.");
      for(const namespace of namespaces){
        const entry = namespaceContract(namespace, surface);
        if(entry.legal) throw runtimeError("LEGAL_PACKAGE_NOT_ALLOWED", "Legal catalogs must be loaded through an exact approved request.");
      }
      return namespaces;
    }

    function incompletePackageError(surface, locale, failures){
      const error = runtimeError(
        "CATALOG_PACKAGE_INCOMPLETE",
        `A complete ${surface} catalog package could not be loaded in ${locale}.`,
        failures[failures.length - 1]
      );
      error.failures = failures.map(failure=>failure && failure.code ? failure.code : "UNKNOWN_ERROR");
      return error;
    }

    async function loadCatalogPackage(request){
      const input = request || {};
      const surface = input.surface;
      const namespaces = packageNamespaces(surface, input.namespaces);
      const requestedLocale = matchLocale(input.locale, registry, surface);
      const normalizedRequest = normalizeLocale(input.locale, registry);
      const fallbackLocale = matchLocale(registry.defaultLocale, registry, surface);
      const locale = requestedLocale || fallbackLocale;
      if(!locale || !fallbackLocale) throw runtimeError("NO_FALLBACK_LOCALE", `No locale is enabled for ${surface}.`);

      async function loadCompletePackage(packageLocale){
        const loaded = await Promise.all(namespaces.map(namespace=>fetchCatalog(packageLocale, namespace, surface, null)));
        if(loaded.some(item=>item.locale !== packageLocale)){
          throw runtimeError("CATALOG_LANGUAGE_MISMATCH", `The ${surface} package contains mixed catalog locales.`);
        }
        return Object.freeze(Object.fromEntries(loaded.map(item=>[item.namespace, item.messages])));
      }

      try{
        const catalogs = await loadCompletePackage(locale);
        return Object.freeze({
          locale,
          requestedLocale:normalizedRequest,
          namespaces:Object.freeze([...namespaces]),
          catalogs,
          complete:true,
          fallback:locale !== requestedLocale,
          fallbackReason:locale !== requestedLocale ? "LOCALE_NOT_AVAILABLE" : null
        });
      }catch(requestedError){
        const canFallback = input.allowFallback !== false && locale !== fallbackLocale;
        if(!canFallback) throw incompletePackageError(surface, locale, [requestedError]);
        try{
          const catalogs = await loadCompletePackage(fallbackLocale);
          return Object.freeze({
            locale:fallbackLocale,
            requestedLocale:normalizedRequest,
            namespaces:Object.freeze([...namespaces]),
            catalogs,
            complete:true,
            fallback:true,
            fallbackReason:requestedError.code || "CATALOG_PACKAGE_ERROR"
          });
        }catch(fallbackError){
          throw incompletePackageError(surface, fallbackLocale, [requestedError, fallbackError]);
        }
      }
    }

    async function loadNamespace(request){
      const input = request || {};
      namespaceContract(input.namespace, input.surface);
      const requestedLocale = matchLocale(input.locale, registry, input.surface);
      const fallbackLocale = matchLocale(registry.defaultLocale, registry, input.surface);
      const locale = requestedLocale || fallbackLocale;
      if(!locale) throw runtimeError("NO_FALLBACK_LOCALE", `No locale is enabled for ${input.surface}.`);
      try{
        const result = await fetchCatalog(locale, input.namespace, input.surface, input.legal);
        return {...result, requestedLocale:normalizeLocale(input.locale, registry), fallback:locale !== requestedLocale};
      }catch(error){
        const canFallback = input.allowFallback !== false && locale !== fallbackLocale && !contract.namespaces[input.namespace].legal;
        if(!canFallback) throw error;
        const result = await fetchCatalog(fallbackLocale, input.namespace, input.surface, null);
        return {...result, requestedLocale:normalizeLocale(input.locale, registry), fallback:true, fallbackReason:error.code};
      }
    }

    async function loadLatestChoice(request){
      const input = request || {};
      const surface = input.surface;
      const sequence = (latestChoices.get(surface) || 0) + 1;
      latestChoices.set(surface, sequence);
      const resolution = resolveLocaleChoice({
        registry,
        surface,
        explicit:input.explicit,
        stored:input.stored,
        navigatorLocales:input.navigatorLocales
      });
      try{
        const loadedPackage = await loadCatalogPackage({
          locale:resolution.locale,
          surface,
          namespaces:input.namespaces,
          allowFallback:input.allowFallback
        });
        const stale = latestChoices.get(surface) !== sequence;
        const effectiveResolution = {
          ...resolution,
          locale:loadedPackage.locale,
          catalogFallback:loadedPackage.fallback,
          catalogFallbackReason:loadedPackage.fallbackReason
        };
        const result = {
          resolution:effectiveResolution,
          catalogs:loadedPackage.catalogs,
          packageLocale:loadedPackage.locale,
          complete:true,
          stale
        };
        if(!stale && typeof input.onReady === "function") input.onReady(result);
        return result;
      }catch(error){
        if(latestChoices.get(surface) !== sequence) return {resolution, catalogs:{}, complete:false, stale:true, error};
        throw error;
      }
    }

    return Object.freeze({
      registry,
      contract,
      resolveLocale(request){ return resolveLocaleChoice({...request, registry}); },
      loadNamespace,
      loadCatalogPackage,
      loadLatestChoice,
      formatMessage,
      format(messages, key, values){
        if(!isPlainObject(messages) || typeof messages[key] !== "string"){
          throw runtimeError("UNKNOWN_MESSAGE_KEY", `Unknown message key: ${String(key)}`);
        }
        return formatMessage(messages[key], values);
      },
      isLegalApproved(request){ return Boolean(legalApproval(contract, request)); },
      clearCache(){ cache.clear(); pending.clear(); }
    });
  }

  async function bootstrap(options){
    const settings = options || {};
    const fetchImpl = settings.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const baseUrl = settings.baseUrl || defaultBaseUrl();
    if(typeof fetchImpl !== "function") throw runtimeError("MISSING_FETCH", "A fetch implementation is required.");
    const registryUrl = fixedSameOriginUrl("./locales.json", baseUrl);
    const contractUrl = fixedSameOriginUrl("./catalog-contract.json", baseUrl);
    const responses = await Promise.all([
      fetchImpl(registryUrl, {method:"GET", credentials:"same-origin", headers:{Accept:"application/json"}}),
      fetchImpl(contractUrl, {method:"GET", credentials:"same-origin", headers:{Accept:"application/json"}})
    ]);
    if(responses.some(response=>!response || response.ok !== true)){
      throw runtimeError("CONFIGURATION_HTTP_ERROR", "Could not load the i18n registry and contract.");
    }
    const [registry, contract] = await Promise.all(responses.map(response=>response.json()));
    return createRuntime({...settings, registry, contract, fetch:fetchImpl, baseUrl});
  }

  return Object.freeze({
    normalizeLocale,
    matchLocale,
    resolveLocaleChoice,
    extractPlaceholders,
    formatMessage,
    createRuntime,
    bootstrap
  });
});
