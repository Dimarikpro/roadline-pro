"use strict";

(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.RoadlineFormat = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createRoadlineFormat(){
  const LOCALE_TAGS = Object.freeze({ru:"ru-RU", uk:"uk-UA", en:"en-GB", pl:"pl-PL"});

  function localeTag(locale){
    if(typeof locale !== "string") return LOCALE_TAGS.en;
    const base = locale.trim().split("-")[0].toLowerCase();
    return LOCALE_TAGS[base === "ua" ? "uk" : base] || LOCALE_TAGS.en;
  }

  function dateParts(value){
    if(typeof value !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if(!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if(year < 1 || month < 1 || month > 12 || day < 1) return null;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return day <= daysInMonth ? {year, month, day} : null;
  }

  function yearMonthParts(value){
    if(typeof value !== "string") return null;
    const match = /^(\d{4})-(\d{2})$/.exec(value);
    if(!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    return year >= 1 && month >= 1 && month <= 12 ? {year, month} : null;
  }

  function utcDate(parts){
    const value = new Date(0);
    value.setUTCFullYear(parts.year, parts.month - 1, parts.day || 1);
    value.setUTCHours(0, 0, 0, 0);
    return value;
  }

  function sentinel(value, options){
    if(value === "unknown") return options.unknown === undefined ? "unknown" : String(options.unknown);
    if(value === "ongoing") return options.ongoing === undefined ? "ongoing" : String(options.ongoing);
    return null;
  }

  function formatDate(value, locale, options = {}){
    const special = sentinel(value, options);
    if(special !== null) return special;
    const parts = dateParts(value);
    if(!parts) return options.invalid === undefined ? "" : String(options.invalid);
    try{
      return new Intl.DateTimeFormat(localeTag(locale), {
        year:"numeric", month:"short", day:"numeric", timeZone:"UTC"
      }).format(utcDate(parts));
    }catch(_error){
      return value;
    }
  }

  function formatYearMonth(value, locale, options = {}){
    const special = sentinel(value, options);
    if(special !== null) return special;
    const parts = yearMonthParts(value);
    if(!parts) return options.invalid === undefined ? "" : String(options.invalid);
    try{
      return new Intl.DateTimeFormat(localeTag(locale), {
        year:"numeric", month:"long", timeZone:"UTC"
      }).format(utcDate(parts));
    }catch(_error){
      return value;
    }
  }

  function formatList(values, locale, options = {}){
    const items = Array.isArray(values) ? values.filter(value=>value !== "" && value !== null && value !== undefined).map(String) : [];
    if(items.length < 2) return items[0] || "";
    try{
      return new Intl.ListFormat(localeTag(locale), {
        style:options.style || "long",
        type:options.type || "conjunction"
      }).format(items);
    }catch(_error){
      return items.join(options.fallbackSeparator || ", ");
    }
  }

  function formatRelativeDate(value, locale, options = {}){
    const parts = dateParts(value);
    const today = dateParts(options.today);
    if(!parts || !today) return formatDate(value, locale, options);
    const difference = Math.round((utcDate(parts).getTime() - utcDate(today).getTime()) / 86400000);
    if(difference === 0 && options.todayLabel !== undefined) return String(options.todayLabel);
    if(difference === -1 && options.yesterdayLabel !== undefined) return String(options.yesterdayLabel);
    return formatDate(value, locale, options);
  }

  return Object.freeze({
    LOCALE_TAGS,
    localeTag,
    isCalendarDate:value=>Boolean(dateParts(value)),
    isYearMonth:value=>Boolean(yearMonthParts(value)),
    formatDate,
    formatYearMonth,
    formatList,
    formatRelativeDate
  });
});
