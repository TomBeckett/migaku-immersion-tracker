// ==UserScript==
// @name         Immersion Tracker
// @namespace    migaku-export
// @version      1.3.7
// @homepageURL  https://github.com/TomBeckett/migaku-immersion-tracker
// @supportURL   https://github.com/TomBeckett/migaku-immersion-tracker/issues
// @updateURL    https://raw.githubusercontent.com/TomBeckett/migaku-immersion-tracker/main/migaku-immersion-tracker.user.js
// @downloadURL  https://raw.githubusercontent.com/TomBeckett/migaku-immersion-tracker/main/migaku-immersion-tracker.user.js
// @license      MIT
// @description  Automatic immersion tracking, session history and configurable hour goals for video pages with active Migaku controls.
// @match        https://bettermelon.ru/*
// @match        https://*.bettermelon.ru/*
// @match        https://youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      api.tenrai.org
// ==/UserScript==

(() => {
  'use strict';

  // Install the overlay-only event gate before the site's player listeners.
  // The main UI still initializes after the DOM is available. Window capture
  // matters because a document-capture player handler runs before a button's
  // normal click handler, even when the button stops bubbling.
  let handleCounterInput = null;
  const inputEvents = [
    'pointerdown','pointermove','pointerup','pointercancel',
    'mousedown','mousemove','mouseup','click','dblclick','auxclick','contextmenu',
    'touchstart','touchmove','touchend','touchcancel','dragstart','wheel',
    'keydown','keyup','keypress'
  ];
  for (const type of inputEvents) {
    window.addEventListener(type, event => handleCounterInput?.(event), {capture:true, passive:false});
  }

  function start() {
  // Sessions stay in userscript storage. Optional MAL lookups send only a series title to Tenrai.
  const VERSION = '1.3.7';
  const APP_NAME = 'Immersion Tracker';
  const DEFAULT_GOAL_HOURS = 1400;
  const MAX_GOAL_HOURS = 100000;
  const DEFAULT_DAILY_MINUTES = 60;
  const MAX_DAILY_MINUTES = 1440;
  const HOUR_MS = 3600000;
  // Keep the legacy namespace/storage keys: an edit of an existing installation
  // must not invalidate its saved immersion history or display preferences.
  const PREFIX = 'p1400.entry.';
  const SETTINGS = 'p1400.settings.v1';
  const LEASE = 'p1400.lease.v1';
  const POSITION = 'p1400.position.v1';
  const SAVE_INTERVAL = 5000;
  const SESSION_GAP = 20 * 60 * 1000;
  const MAL_PREFIX = 'p1400.mal.v1.';
  const MAL_PROVIDER = 'tenrai';
  const MAL_DETAILS_VERSION = 2;
  const MAL_API = 'https://api.tenrai.org/v1';
  const MAL_RATE_LIMIT_KEY = 'p1400.mal.tenrai.rate-limit-until';
  const MAL_TTL = 30 * 86400000, MAL_MISS_TTL = 86400000, MAL_RETRY_TTL = 5 * 60000;
  const MAL_RATE_LIMIT_TTL = 60000, MAL_REQUEST_GAP = 2000;
  const DEFAULTS = { studyIdleMinutes: 5, goalHours: DEFAULT_GOAL_HOURS, dailyTargetMinutes: DEFAULT_DAILY_MINUTES, malMetadata: true };
  const TAB = makeId();
  const source = /(^|\.)youtube\.com$/i.test(location.hostname) ? 'YouTube' : 'BetterMelon';
  let settings = { ...DEFAULTS, ...GM_getValue(SETTINGS, {}) };

  function validGoalHours(value) {
    const hours = Number(value);
    return Number.isSafeInteger(hours) && hours >= 1 && hours <= MAX_GOAL_HOURS;
  }
  function goalHours() {
    return validGoalHours(settings.goalHours) ? Number(settings.goalHours) : DEFAULT_GOAL_HOURS;
  }
  function validDailyMinutes(value) {
    if((typeof value!=='string'&&typeof value!=='number')||String(value).trim()==='')return false;
    const minutes=Number(value);
    return Number.isSafeInteger(minutes)&&minutes>=0&&minutes<=MAX_DAILY_MINUTES;
  }
  function dailyTargetMinutes() {
    return validDailyMinutes(settings.dailyTargetMinutes)?Number(settings.dailyTargetMinutes):DEFAULT_DAILY_MINUTES;
  }
  function persistSettings(patch) {
    settings = { ...DEFAULTS, ...GM_getValue(SETTINGS, {}), ...patch };
    GM_setValue(SETTINGS, settings);
  }

  function makeId() {
    return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const pad = n => String(n).padStart(2, '0');
  function clock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return [Math.floor(s / 3600).toLocaleString('en-GB', { minimumIntegerDigits: 2, useGrouping: false }), pad(Math.floor(s / 60) % 60), pad(s % 60)].join(':');
  }
  function duration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return s >= 3600 ? Math.floor(s / 3600).toLocaleString('en-GB') + 'h ' + pad(Math.floor(s / 60) % 60) + 'm'
      : s >= 60 ? Math.floor(s / 60) + 'm ' + pad(s % 60) + 's' : s + 's';
  }
  function dayKey(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dayDate(key) { return new Date(key + 'T00:00:00'); }
  function dayAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); }
  function total(e) { return e.playback_ms + e.study_ms; }
  function sum(entries) { return entries.reduce((acc, e) => acc + total(e), 0); }
  function summarizeDays(entries) {
    const days=new Map();
    for(const e of entries){
      if(!days.has(e.day))days.set(e.day,{playback_ms:0,study_ms:0});
      const d=days.get(e.day);d.playback_ms+=e.playback_ms;d.study_ms+=e.study_ms;
    }
    return days;
  }
  function shortChartTime(ms) {
    if(!ms)return '—';
    if(ms<60000)return '<1m';
    if(ms<3600000)return Math.floor(ms/60000)+'m';
    return (ms/3600000).toFixed(1).replace(/\.0$/,'')+'h';
  }
  function sourceURL() {
    const u = new URL(location.href);
    // Keep useful episode/video identifiers but omit tracking and session parameters.
    const keep = source === 'YouTube' ? ['v'] : ['id','episode','ep','season','video','anime','series','e','s','episode_id','anime_id','watch','slug'];
    const out = new URL(u.origin + u.pathname);
    for (const k of keep) if (u.searchParams.has(k)) out.searchParams.set(k, u.searchParams.get(k));
    if (source === 'BetterMelon' && /^#\/[a-z0-9/_-]+$/i.test(u.hash)) out.hash = u.hash;
    return out.href;
  }
  function routeAllowed() {
    return source === 'BetterMelon' ? /^\/watch(?:\/|$)/i.test(location.pathname) : (location.pathname === '/watch' && new URLSearchParams(location.search).has('v')) || /^\/(shorts|live)\//.test(location.pathname);
  }
  function titleFor() {
    if (source === 'YouTube') {
      const title = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1, #title h1, h1.ytd-watch-metadata, yt-formatted-string.ytd-video-primary-info-renderer')?.textContent?.trim();
      if (title) return title.slice(0, 240);
    } else if (source === 'BetterMelon' && routeAllowed()) {
      // BetterMelon uses a generic document title. Its episode card contains
      // the series name and numbered episode even with the player controls hidden.
      for (const card of document.querySelectorAll('[data-slot="card-header"] [data-slot="card-title"]')) {
        const seriesNode = card.querySelector('p[title]');
        const series = (seriesNode?.getAttribute('title') || seriesNode?.textContent || '').trim();
        const heading = Array.from(card.childNodes)
          .filter(node => node.nodeType === 3).map(node => node.textContent).join(' ').trim();
        const episode = heading.match(/^(?:Episode\s+)?(\d+(?:\.\d+)?)\s*(?:[.:–—-]|$)/i)?.[1];
        if (series && !isGenericTitle(series) && episode) {
          return (series + ' - Episode ' + episode).slice(0, 240);
        }
      }
      // The player also exposes the full series/episode label in its timeline
      // tooltip. Ignore ordinary chapter names and the site's generic title.
      for (const node of document.querySelectorAll('[data-media-player] .vds-slider-chapter-title')) {
        const label = node.textContent.trim();
        if (/\S\s+[-–—]\s+Episode\s+\d+(?:\.\d+)?\b/i.test(label)) return label.slice(0, 240);
      }
    }
    const title = document.title.trim().replace(/\s*[-|–—]\s*(YouTube|BetterMelon)\s*$/i, '');
    if (source === 'BetterMelon' && isGenericTitle(title)) {
      const candidate = document.querySelector('h1, [itemprop="name"]')?.textContent?.trim();
      if (candidate && !isGenericTitle(candidate)) return candidate.slice(0,240);
    }
    return (title || source + ' video').slice(0, 240);
  }
  function isGenericTitle(title) { return !title || /^(YouTube|BetterMelon|YouTube video|BetterMelon video)$/i.test(title); }
  function shortText(value, max=120) {
    return typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,max) : '';
  }
  function numericText(value) {
    const text = shortText(String(value ?? '')).replace(/,/g,'');
    return /^\d+(?:\.\d+)?$/.test(text) ? text : '';
  }
  function youtubeVideoId(raw) {
    try {
      const u=new URL(raw);
      if(u.protocol!=='https:'||!['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)||
        u.port||u.username||u.password)return '';
      const id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|live)\/([^/]+)\/?$/)?.[1];
      return /^[A-Za-z0-9_-]{1,100}$/.test(id||'')?id:'';
    }catch{return '';}
  }
  function cleanYouTubeChannel(raw) {
    if(!raw||typeof raw!=='object')return null;
    const name=shortText(raw.name,160);
    if(!name||isGenericTitle(name))return null;
    try{
      const u=new URL(raw.url,'https://www.youtube.com');
      if(u.protocol!=='https:'||!['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)||
        u.port||u.username||u.password)return null;
      const parts=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      let path='';
      if(parts.length===1 && /^@[\p{L}\p{N}\p{M}_.-]{1,100}$/u.test(parts[0])){
        path='/@'+encodeURIComponent(parts[0].slice(1).normalize('NFC').toLowerCase());
      }else if(parts.length===2 && parts[0]==='channel' && /^UC[A-Za-z0-9_-]{22}$/.test(parts[1])){
        path='/channel/'+parts[1]; // channel IDs are case-sensitive
      }else if(parts.length===2 && ['c','user'].includes(parts[0]) && /^[\p{L}\p{N}\p{M}_.-]{1,100}$/u.test(parts[1])){
        path='/'+parts[0]+'/'+encodeURIComponent(parts[1]);
      }
      return path?{name,url:'https://www.youtube.com'+path}:null;
    }catch{return null;}
  }
  function youtubeChannelFor(e) {
    return e?.source==='YouTube'&&youtubeVideoId(e.url)?cleanYouTubeChannel(e.youtube_channel):null;
  }
  function readYouTubeChannel() {
    if(source!=='YouTube'||!routeAllowed())return null;
    const id=youtubeVideoId(sourceURL());
    if(!id)return null;
    // SPA navigation can keep the previous owner in the DOM. Read only from
    // a player/watch container explicitly identifying the current video.
    const shorts=location.pathname.startsWith('/shorts/');
    const roots=document.querySelectorAll(shorts?'ytd-reel-video-renderer[is-active], ytm-reel-item-renderer[is-active]':
      'ytd-watch-flexy, ytm-watch, ytm-watch-page');
    for(const root of roots){
      const rootId=root.getAttribute('video-id')||root.getAttribute('data-video-id');
      if(rootId!==id||root.hidden)continue;
      const selectors=shorts?
        'ytd-reel-player-header-renderer #channel-name a[href], #channel-name a[href], #channel-info a[href], yt-reel-channel-bar-view-model a[href]':
        'ytd-watch-metadata #owner #channel-name a[href], ytd-video-owner-renderer #channel-name a[href], ytm-slim-owner-renderer a[href], ytm-video-owner-renderer a[href]';
      for(const a of root.querySelectorAll(selectors)){
        const channel=cleanYouTubeChannel({name:a.textContent,url:a.getAttribute('href')});
        if(channel)return channel;
      }
    }
    return null;
  }
  function betterMelonPoster(raw, base='https://bettermelon.ru') {
    // Keep only BetterMelon's already-published Kitsu episode-thumbnail image
    // URLs. Do not render arbitrary image links found in imported backups.
    try {
      const u = new URL(raw, base);
      if (u.protocol !== 'https:' || !/(^|\.)bettermelon\.ru$/i.test(u.hostname) ||
          u.username || u.password || u.port || u.pathname !== '/_next/image') return '';
      const remote = new URL(u.searchParams.get('url') || '');
      if (remote.origin !== 'https://media.kitsu.app' ||
          !/^\/episodes\/thumbnails\/\d+\/original\.(?:jpe?g|png|webp)$/i.test(remote.pathname)) return '';
      const out = new URL('/_next/image',u.origin);
      out.searchParams.set('url',remote.origin+remote.pathname);
      out.searchParams.set('w','384');
      out.searchParams.set('q','75');
      return out.href;
    } catch { return ''; }
  }
  function cleanEpisodeInfo(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const episode = numericText(raw.episode);
    if (!episode) return null;
    const info = {
      episode, name:shortText(raw.name,160), difficulty:shortText(raw.difficulty,40),
      words:numericText(raw.words), uniqueWords:numericText(raw.uniqueWords),
      speechDuration:shortText(raw.speechDuration,24), speechSpeed:numericText(raw.speechSpeed),
      poster:betterMelonPoster(raw.poster)
    };
    return Object.entries(info).some(([key,value])=>key!=='episode'&&value) ? info : null;
  }
  function readBetterMelonDetails(title) {
    if (source !== 'BetterMelon' || !routeAllowed()) return null;
    const parsed = episodeTitle(title);
    if (!parsed) return null;
    for (const headingNode of document.querySelectorAll('[data-slot="card-header"] [data-slot="card-title"]')) {
      const seriesNode = headingNode.querySelector('p[title]');
      const series = shortText(seriesNode?.getAttribute('title') || seriesNode?.textContent,240);
      const heading = Array.from(headingNode.childNodes).filter(node=>node.nodeType===3).map(node=>node.textContent).join(' ').trim();
      const match = heading.match(/^(?:Episode\s+)?(\d+(?:\.\d+)?)\s*(?:[.:–—-]\s*(.*)|$)/i);
      if (!match || series.toLowerCase()!==parsed.anime.toLowerCase() || match[1]!==parsed.episode) continue;
      const info = {episode:parsed.episode,name:match[2]||''};
      const card = headingNode.closest?.('[data-slot="card"]');
      for (const row of card?.querySelectorAll('[data-slot="card-content"] div') || []) {
        const children = row.children;
        if (children.length !== 2 || children[0].tagName !== 'SPAN' || children[1].tagName !== 'SPAN') continue;
        const label=shortText(children[0].textContent), value=shortText(children[1].textContent);
        if (label==='Difficulty') info.difficulty=value;
        else if (label==='Word count') info.words=value;
        else if (/^Unique words\b/.test(label)) info.uniqueWords=value;
        else if (label==='Speech duration') info.speechDuration=value;
        else if (label==='Speech speed') info.speechSpeed=value;
      }
      const poster = document.querySelector('[data-media-player] img.vds-poster');
      // The image refers to the current episode, not the whole series.
      info.poster=betterMelonPoster(poster?.getAttribute('src'),location.origin);
      return cleanEpisodeInfo(info);
    }
    return null;
  }
  function episodeInfoFor(e) {
    if (e.source !== 'BetterMelon') return null;
    const info=cleanEpisodeInfo(e.episode_info), episode=episodeTitle(e.title)?.episode || betterMelonRouteInfo(e.url)?.episode;
    return info && info.episode===episode ? info : null;
  }

  function recordFingerprint(e) {
    return e ? JSON.stringify([e.id,e.title,e.source,e.url,e.day,e.started_at,e.ended_at,e.playback_ms,e.study_ms,e.episode_info || null,e.youtube_channel || null]) : null;
  }
  function checkRecordConflict() {
    if (!record || recordCheckpoint === null) return false;
    const persisted = GM_getValue(PREFIX + record.id, null);
    if (recordFingerprint(persisted) === recordCheckpoint) return false;
    // Another tab edited or removed the record. Do not restore stale data.
    record = null; recordCheckpoint = null; dirty = false; previousKind = null;
    lastCounted = 0; lastFinishedMs = 0; manuallyPaused = true;
    historyDirty = true; recordConflict = true; releaseLease();
    return true;
  }
  function records() {
    checkRecordConflict();
    const out = [];
    for (const k of GM_listValues()) {
      if (!k.startsWith(PREFIX)) continue;
      const e = GM_getValue(k, null);
      if (e && Number.isFinite(e.playback_ms) && Number.isFinite(e.study_ms) && e.playback_ms >= 0 && e.study_ms >= 0 && total(e) > 0) out.push(e);
    }
    // Include the latest in-memory seconds before the next checkpoint.
    if (record && total(record) > 0) {
      const i = out.findIndex(e => e.id === record.id);
      if (i >= 0) out[i] = { ...record }; else out.push({ ...record });
    }
    return out.sort((a, b) => b.started_at.localeCompare(a.started_at));
  }
  function saveRecord(force = false) {
    if (!record || checkRecordConflict() || total(record) <= 0 || (!dirty && !force)) return;
    GM_setValue(PREFIX + record.id, { ...record });
    recordCheckpoint = recordFingerprint(record);
    dirty = false;
    lastSave = Date.now();
  }
  function releaseLease() {
    if (GM_getValue(LEASE, null)?.tab === TAB) GM_deleteValue(LEASE);
  }
  function acquireLease(now) {
    // Best-effort cross-tab coordination; only one visible player normally records.
    const current = GM_getValue(LEASE, null);
    if (current && current.tab !== TAB && current.until > now) return false;
    if (!current || current.tab !== TAB || current.until < now + 1800) {
      GM_setValue(LEASE, { tab: TAB, until: now + 3500 });
    }
    return GM_getValue(LEASE, null)?.tab === TAB;
  }

  // Media/session state. Tracking uses elapsed wall time, not video timestamps:
  // a replay counts again, and 2x playback counts only actual time spent watching.
  let record = null, dirty = false, lastSave = 0, recordCheckpoint = null, recordConflict = false;
  let media = null, mediaDoc = document, currentRoute = sourceURL();
  let manuallyPaused = false;
  let migakuStatus = { active: false, reason: 'Waiting for Migaku' };
  let idlePaused = false, lastFinishedMs = 0;
  let armed = false, lastActivity = Date.now(), lastCounted = 0, lastTick = Date.now();
  let previousKind = null, stateLabel = 'Ready', lastPosition = NaN, lastProgressAt = Date.now();
  let wasPaused = true, previousSrc = '', previousTitle = '';
  let observedDocs = new WeakSet();
  let dashboardOpen = false, historyDirty = true, dashUpdateAt = 0, lastEpisodeInfoAt = 0, lastYouTubeInfoAt = 0;
  let mediaListenerAbort = null;
  let playerScan = { videos: 0, frames: 0, inaccessibleFrames: 0, shadowRoots: 0 };
  const shadowCache = new WeakMap();

  function newRecord(now) {
    record = {
      id: makeId(), title: titleFor(), source, url: currentRoute, day: dayKey(new Date(now)),
      started_at: new Date(now).toISOString(), ended_at: new Date(now).toISOString(),
      playback_ms: 0, study_ms: 0
    };
    const info = readBetterMelonDetails(record.title);
    if(info) record.episode_info=info;
    const channel=readYouTubeChannel();
    if(channel)record.youtube_channel=channel;
    lastEpisodeInfoAt=lastYouTubeInfoAt=now;
    recordCheckpoint = null; recordConflict = false; dirty = false; historyDirty = true;
  }
  function finishSession() {
    saveRecord(true);
    record = null; recordCheckpoint = null; dirty = false; previousKind = null; lastCounted = 0; historyDirty = true;
    releaseLease();
  }
  function resetVideo() {
    finishSession();
    armed = false; manuallyPaused = false; recordConflict = false; idlePaused = false; lastFinishedMs = 0;
    lastActivity = Date.now(); lastProgressAt = lastActivity;
    lastPosition = NaN; wasPaused = true; previousSrc = ''; previousTitle = '';
  }
  function isVisible(doc) { return document.visibilityState === 'visible' && doc.visibilityState === 'visible'; }
  function visibleRect(el) {
    const r = el.getBoundingClientRect();
    let doc = el.ownerDocument;
    let left = r.left, top = r.top;
    // DOM document identity is reliable in userscript isolated worlds, unlike
    // comparing the page's WindowProxy with the userscript's window wrapper.
    for (let depth = 0; doc !== document && doc?.documentElement !== document.documentElement; depth++) {
      if (depth > 4) return null;
      try {
        const f = doc?.defaultView?.frameElement;
        if (!f) return null;
        const fr = f.getBoundingClientRect();
        left += fr.left + (f.clientLeft || 0);
        top += fr.top + (f.clientTop || 0);
        doc = f.ownerDocument;
      } catch { return null; }
    }
    const width = Math.max(0, Math.min(left + r.width, innerWidth) - Math.max(left, 0));
    const height = Math.max(0, Math.min(top + r.height, innerHeight) - Math.max(top, 0));
    return { left, top, width: r.width, height: r.height, visibleWidth: width, visibleHeight: height };
  }
  function discoverShadowRoots(root) {
    const now = Date.now();
    const cached = shadowCache.get(root);
    if (cached && now - cached.at < 3000) return cached.roots.filter(r => r.host?.isConnected);
    const roots = [];
    for (const el of root.querySelectorAll('*')) {
      // Inspect open DOM only, and never descend into our own UI.
      if (el.id !== 'immersion-tracker-root' && el.shadowRoot) roots.push(el.shadowRoot);
    }
    shadowCache.set(root, { at: now, roots });
    return roots;
  }
  function playerCandidates(doc, list, root = doc, depth = 0, deep = false) {
    if (depth > 6) return;
    if (root === doc) observeActivity(doc);
    for (const v of root.querySelectorAll('video')) {
      playerScan.videos++;
      const r = visibleRect(v);
      if (r && r.width >= 120 && r.height >= 70 && r.visibleWidth >= 80 && r.visibleHeight >= 45) {
        const c = doc.defaultView?.getComputedStyle(v);
        if (c && c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0')
          list.push({ v, doc, r, score: r.visibleWidth * r.visibleHeight });
      }
    }
    for (const frame of root.querySelectorAll('iframe')) {
      playerScan.frames++;
      try {
        if (frame.contentDocument && frame.contentDocument.defaultView)
          playerCandidates(frame.contentDocument, list, frame.contentDocument, depth + 1, deep);
        else playerScan.inaccessibleFrames++;
      } catch { playerScan.inaccessibleFrames++; }
    }
    if (deep) for (const shadowRoot of discoverShadowRoots(root)) {
      playerScan.shadowRoots++;
      playerCandidates(doc, list, shadowRoot, depth + 1, true);
    }
  }
  function watchPage() {
    return source === 'BetterMelon' ? /^\/watch(?:\/|$)/i.test(location.pathname) : routeAllowed();
  }
  function findMedia() {
    playerScan = { videos: 0, frames: 0, inaccessibleFrames: 0, shadowRoots: 0 };
    if (!routeAllowed()) return null;
    const list = [];
    playerCandidates(document, list);
    // Some sites wrap their player in a web component. Try open shadow roots
    // only when the light-DOM pass finds no player, to avoid scanning constantly.
    if (!list.length && watchPage()) {
      playerScan = { videos: 0, frames: 0, inaccessibleFrames: 0, shadowRoots: 0 };
      playerCandidates(document, list, document, 0, true);
    }
    if (source === 'YouTube') {
      const main = list.filter(x => x.v.classList.contains('html5-main-video') || x.v.closest('#movie_player, #player-container, ytd-shorts'));
      if (main.length) return main.sort((a,b) => b.score-a.score)[0];
    }
    return list.sort((a,b) => b.score-a.score)[0] || null;
  }
  // Require evidence of the active video interface, not just an injected extension
  // container or a browser toolbar icon. These are DOM integration markers, not a
  // supported Migaku API; unknown/hidden/disabled interfaces deliberately fail closed.
  // Modern markers: #MigakuShadowDom, Toolbar__control__item,
  // ToolbarVideoOptions__column and SubtitleBrowser__header.
  // Legacy marker: #migaku-toolbar-lsp-selected[data-lang].
  function renderedMigakuControl(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    // Traverse shadow-host boundaries too, so a hidden/disabled toolbar cannot count.
    for (let node = el; node; node = node.parentElement || node.getRootNode()?.host || null) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' ||
          node.getAttribute('aria-disabled') === 'true' || node.hasAttribute('inert')) return false;
      const css = node.ownerDocument.defaultView?.getComputedStyle(node);
      if (!css || css.display === 'none' || css.visibility === 'hidden' ||
          css.visibility === 'collapse' || css.opacity === '0') return false;
    }
    return true;
  }
  function controlLabels(el) {
    return [el.textContent, el.getAttribute('aria-label'), el.getAttribute('title')]
      .filter(Boolean).map(label => label.replace(/\s+/g, ' ').trim());
  }
  function controlText(el) {
    return [el, ...el.querySelectorAll('[aria-label], [title]')].flatMap(controlLabels).join(' ');
  }
  function detectMigaku(doc = mediaDoc) {
    let reason = 'Migaku not detected on this page';
    for (const d of new Set([document, doc])) {
      if (!d || !d.defaultView) continue;
      if (d !== document && !d.defaultView.frameElement?.isConnected) continue;
      try {
        const modern = d.getElementById('MigakuShadowDom');
        if (modern?.isConnected) {
          const root = modern.shadowRoot;
          if (!root) { reason = 'Migaku container found, but its controls are not accessible'; continue; }
          const enablePrompt = [...root.querySelectorAll('button, [role="button"]')].some(el =>
            renderedMigakuControl(el) && controlLabels(el).some(label =>
              /^(?:enable|activate|turn on|start) migaku(?: toolbar| on this page)?[.!]?$/i.test(label)));
          if (enablePrompt) { reason = 'Migaku is waiting to be enabled'; continue; }
          const option = [...root.querySelectorAll('.ToolbarVideoOptions__column, .SubtitleBrowser__header')]
            .some(renderedMigakuControl);
          const videoControl = [...root.querySelectorAll('.Toolbar__control__item')].some(el =>
            renderedMigakuControl(el) &&
            /\b(?:subtitle(?:s| browser)?|video settings|video options|playback|pause on|skip mode)\b/i.test(controlText(el)));
          if (option || videoControl) return { active: true, reason: 'Migaku video controls detected' };
          reason = 'Migaku container found; active video controls not detected';
          continue;
        }
        const legacy = d.getElementById('migaku-toolbar-lsp-selected');
        if (legacy) {
          const lang = (legacy.getAttribute('data-lang') || '').trim().toLowerCase();
          const loading = d.getElementById('migaku-toolbar-loading');
          if (lang && !/^(disabled|none|off|false|undefined|null)$/.test(lang) &&
              renderedMigakuControl(legacy) && !renderedMigakuControl(loading))
            return { active: true, reason: 'Migaku legacy toolbar enabled' };
          reason = 'Migaku legacy toolbar inactive or loading';
        }
      } catch { reason = 'Migaku state could not be verified'; }
    }
    return { active: false, reason };
  }
  function isAd() {
    return source === 'YouTube' && !!document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting, .html5-video-player.ad-showing');
  }
  function observeActivity(doc) {
    if (observedDocs.has(doc)) return;
    observedDocs.add(doc);
    const activity = e => {
      if (e.isTrusted && !manuallyPaused) lastActivity = Date.now();
    };
    for (const type of ['pointerdown','pointermove','keydown','wheel','touchstart']) doc.addEventListener(type, activity, {capture:true, passive:true});
  }
  function attachMedia(next) {
    if (media === next?.v) return;
    mediaListenerAbort?.abort();
    media = next?.v || null;
    mediaDoc = next?.doc || document;
    lastPosition = NaN;
    lastProgressAt = Date.now();
    wasPaused = true;
    if (!media) return;
    const ctrl = new AbortController();
    mediaListenerAbort = ctrl;
    for (const ev of ['play','playing','pause','ended','seeking','seeked','waiting','emptied']) {
      media.addEventListener(ev, () => tick(), { signal: ctrl.signal });
    }
  }
  function settle(now, migakuActive = detectMigaku().active) {
    const dt = now - lastTick;
    lastTick = now;
    // A long suspended timer (sleep/background throttling) never adds unobserved time.
    // Drop the last sampling interval if Migaku is no longer active. A user click,
    // pagehide, editor, or timer tick all pass through this same mandatory gate.
    if (checkRecordConflict() || !migakuActive || dt <= 0 || dt > 3000 || !previousKind || !record) return;
    if (GM_getValue(LEASE, null)?.tab !== TAB) return;
    record[previousKind + '_ms'] += dt;
    record.ended_at = new Date(now).toISOString();
    lastCounted = now;
    dirty = true;
  }
  function tick() {
    const now = Date.now();
    try {
      const next = findMedia();
      migakuStatus = detectMigaku(next?.doc || document);
      settle(now, migakuStatus.active);
      previousKind = null;
      settings = { ...DEFAULTS, ...GM_getValue(SETTINGS, {}) };
      const nextRoute = sourceURL();
      if (nextRoute !== currentRoute) {
        resetVideo();
        currentRoute = nextRoute;
      }

      attachMedia(next);
      const visible = !!media && !!next && isVisible(mediaDoc);
      const ad = isAd();
      const paused = !media || media.paused;
      const ended = media?.ended;
      const src = media?.currentSrc || media?.src || '';
      const currentTitle = titleFor();

      if (media && !ad && src) {
        // A source switch plus a changed episode title can indicate an in-page episode change.
        // Resolution/quality changes alone are not a new session.
        if (source === 'BetterMelon' && armed && previousSrc && src !== previousSrc &&
            previousTitle && currentTitle !== previousTitle && !isGenericTitle(currentTitle)) resetVideo();
        previousSrc = src;
        previousTitle = currentTitle;
      }
      if (record && isGenericTitle(record.title) && !isGenericTitle(currentTitle)) {
        record.title = currentTitle; dirty = true;
      } else if (record && total(record) < 15000 && currentTitle && !isGenericTitle(currentTitle)) {
        if (record.title !== currentTitle) { record.title = currentTitle; dirty = true; }
      }

      if (record && (dayKey(new Date(now)) !== record.day || (lastCounted && now - lastCounted > SESSION_GAP))) {
        finishSession();
      }
      if (ended && armed) {
        lastFinishedMs = record ? total(record) : lastFinishedMs;
        finishSession(); armed = false; manuallyPaused = false; idlePaused = false;
      }
      if (media && !ad && !paused && !ended && migakuStatus.active && !manuallyPaused && visible) {
        if (!armed) { armed = true; lastActivity = now; lastFinishedMs = 0; }
        idlePaused = false;
      }
      if (media && paused && !wasPaused) lastActivity = now;
      wasPaused = paused;
      if (media && Number.isFinite(media.currentTime) && (Number.isNaN(lastPosition) || Math.abs(media.currentTime - lastPosition) > 0.04)) {
        lastPosition = media.currentTime;
        lastProgressAt = now;
      }
      let kind = null;
      if (!media) stateLabel = 'No visible video';
      else if (!migakuStatus.active) stateLabel = 'Migaku inactive — not counted';
      else if (manuallyPaused) stateLabel = recordConflict ? 'Entry changed in another tab — click to start a new session' : 'Tracking paused — click to resume';
      else if (!visible) stateLabel = 'Tab hidden';
      else if (ad) stateLabel = 'Advertisement — not counted';
      else if (!armed || ended) stateLabel = 'Ready — start playback';
      else if (paused) {
        const idle = clamp(Number(settings.studyIdleMinutes) || 5, 1, 30) * 60000;
        if (now - lastActivity > idle) idlePaused = true;
        if (!idlePaused) { kind = 'study'; stateLabel = 'Study pause — tracking'; }
        else stateLabel = 'Idle — click to resume';
      } else if (media.seeking || media.readyState < 2 || now - lastProgressAt > 2000) {
        stateLabel = 'Buffering — not counted';
      } else { kind = 'playback'; stateLabel = 'Playback — tracking'; }

      if (kind && !acquireLease(now)) { kind = null; stateLabel = 'Tracking in another tab'; }
      if (!kind) releaseLease();
      if (kind && !record) {
        newRecord(now);
        lastFinishedMs = 0;
        lastCounted = now;
      }
      previousKind = kind;
      if (kind && record && source==='YouTube' && !youtubeChannelFor(record) && now-lastYouTubeInfoAt>=2500) {
        lastYouTubeInfoAt=now;
        const channel=readYouTubeChannel();
        if(channel&&record.url===currentRoute){record.youtube_channel=channel;dirty=true;historyDirty=true;}
      }
      if (kind && record && source==='BetterMelon' && now-lastEpisodeInfoAt>=5000) {
        lastEpisodeInfoAt=now;
        const info=readBetterMelonDetails(currentTitle);
        // Only store details for the session's episode. Late page hydration is
        // allowed, but a changed episode must never overwrite an older record.
        if (info && currentTitle===record.title) {
          const merged={...(record.episode_info||{}),...Object.fromEntries(Object.entries(info).filter(([,v])=>v))};
          if(JSON.stringify(merged)!==JSON.stringify(record.episode_info)){record.episode_info=merged;dirty=true;historyDirty=true;}
        }
      }

      if (dirty && (now - lastSave >= SAVE_INTERVAL || !kind)) saveRecord();
      updateOverlay(next);
      if (dashboardOpen && now - dashUpdateAt >= 1000) updateDashboard(now);
    } catch (e) {
      previousKind = null;
      migakuStatus = { active: false, reason: 'Detection or player error' };
      stateLabel = 'Storage or player error — see console';
      console.error('[' + APP_NAME + ']', e);
      updateOverlay(null);
    }
  }
  function toggleTracking() {
    // Indirect tab/idle pauses can be resumed with a click without changing the video.
    if (!media) return;
    migakuStatus = detectMigaku();
    settle(Date.now(), migakuStatus.active);
    previousKind = null;
    // The counter is not a bypass for the Migaku requirement.
    if (!migakuStatus.active) { tick(); return; }
    if (manuallyPaused || !armed || !previousKindWasActive()) {
      manuallyPaused = false; recordConflict = false; armed = true; idlePaused = false;
      lastActivity = Date.now(); lastProgressAt = lastActivity;
    } else {
      manuallyPaused = true;
      releaseLease();
      saveRecord(true);
    }
    tick();
  }
  function previousKindWasActive() {
    return stateLabel === 'Playback — tracking' || stateLabel === 'Study pause — tracking';
  }

  // Interface is isolated from the streaming site's CSS and Migaku controls.
  const css = `
    :host { all:initial; color-scheme:dark; font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
    * { box-sizing:border-box; }
    button,input,select { font:inherit; }
    button { cursor:pointer; }
    .counter { pointer-events:auto; position:fixed; z-index:2147483646; display:flex; align-items:center; gap:8px; padding:7px 9px; border:1px solid #ffffff20; border-radius:8px; background:#101215dd; color:#f2f3f5; font-size:13px; line-height:18px; font-weight:650; font-variant-numeric:tabular-nums; box-shadow:0 3px 12px #0004; backdrop-filter:blur(8px); touch-action:none; min-height:31px; user-select:none; white-space:nowrap; }
    .counter[hidden], [hidden] { display:none!important; }
    .dashboard-button { padding:7px 8px; font-size:14px; justify-content:center; }
    .counter:hover { background:#111319f5; border-color:#ffffff46; }
    .counter:not(.running) { color:#a7aab1; }
    .counter svg { width:12px; height:12px; color:#a7aab1; }
    .counter.running svg { color:#70d8a5; }
    .counter .migaku-lock { font-size:11px; font-weight:500; color:#e1b77a; }
    .counter:focus-visible,button:focus-visible,a:focus-visible { outline:2px solid #70d8a5; outline-offset:3px; }
    .backdrop { pointer-events:auto; position:fixed; inset:0; z-index:2147483647; background:#0009; display:flex; align-items:center; justify-content:center; padding:18px; }
    .panel { width:min(660px,100%); max-height:min(92vh,900px); overflow:auto; padding:25px; color:#e9eaf0; background:#141518; border:1px solid #34363d; border-radius:18px; box-shadow:0 30px 100px #000a; font-size:14px; line-height:1.5; scrollbar-color:#484b54 #141518; }
    .head,.row,.actions,.entry-head,.entry-parts { display:flex; align-items:center; gap:10px; }
    .between { justify-content:space-between; }
    .head { margin-bottom:22px; }
    .brand { font-size:13px; letter-spacing:.12em; font-weight:750; }
    .brand span { color:#70d8a5; }
    .muted { color:#a4a7b1; font-size:12px; }
    .hero { text-align:center; padding:7px 0 20px; }
    .hero-label { color:#a4a7b1; font-size:12px; }
    .hero-value { font-size:clamp(30px,6vw,49px); line-height:1.2; font-weight:700; letter-spacing:-.045em; font-variant-numeric:tabular-nums; margin:7px 0; color:#f5f6f8; }
    .track { height:6px; background:#35373e; border-radius:99px; overflow:hidden; }
    .fill { background:#70d8a5; border-radius:99px; height:100%; }
    .progress-meta { display:flex; justify-content:space-between; margin-top:9px; color:#b5b7c1; font-size:12px; }
    .daily-card { background:#202126; border:1px solid #363940; border-radius:12px; padding:13px 15px; margin:0 0 15px; }
    .daily-value { font-size:23px; font-weight:700; letter-spacing:-.035em; font-variant-numeric:tabular-nums; }
    .daily-status { font-size:12px; font-weight:650; text-align:right; color:#b5b7c1; }
    .daily-status.complete { color:#70d8a5; }
    .daily-card .mix { height:7px; margin:8px 0; }
    .daily-parts { gap:12px; flex-wrap:wrap; margin-top:7px; font-size:11px; }
    .stats { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:10px; margin:19px 0; }
    .stat { grid-column:span 2; background:#202126; border:1px solid #2b2d33; padding:12px; border-radius:11px; min-width:0; }
    .stat.wide { grid-column:span 3; }
    .stat .value { font-weight:650; font-size:19px; line-height:1.4; letter-spacing:-.025em; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
    .green { color:#70d8a5; } .amber { color:#e1b77a; }
    h2 { font-size:16px; margin:0; font-weight:650; letter-spacing:-.02em; }
    .section { border-top:1px solid #303238; padding-top:18px; margin-top:20px; }
    .projection { display:grid; grid-template-columns:1fr 1fr; gap:14px; background:#202126; padding:12px 14px; border-radius:11px; }
    .projection strong { display:block; margin-top:3px; font-size:14px; }
    .chart { display:grid; grid-template-columns:repeat(7,1fr); gap:9px; margin-top:15px; height:110px; align-items:end; }
    .bar-col { display:flex; height:100%; flex-direction:column; align-items:center; justify-content:flex-end; gap:5px; min-width:0; font-size:11px; color:#a4a7b1; }
    .bar-area { position:relative; display:flex; align-items:flex-end; justify-content:center; height:68px; width:100%; }
    .bar { display:flex; flex-direction:column-reverse; width:65%; max-width:35px; border-radius:4px 4px 2px 2px; overflow:hidden; }
    .bar .play { background:#70d8a5; }
    .bar .study { background:#e1b77a; }
    .goal-line { position:absolute; height:0; left:0; right:0; border-top:1px dashed #a4a7b1; pointer-events:none; }
    .chart-key { justify-content:center; flex-wrap:wrap; gap:12px; font-size:11px; margin-top:9px; }
    .chart-key .muted { font-size:11px; }
    .history-search { width:100%; }
    .history-controls { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:8px; }
    .history-controls select { flex:1 1 auto; min-width:0; font-size:12px; padding:7px; }
    .history-summary { font-size:12px; color:#a4a7b1; margin-top:8px; }
    .day { display:flex; align-items:center; justify-content:space-between; margin:18px 0 7px; color:#b5b7c1; font-size:12px; font-weight:650; }
    .anime-group { border:1px solid #303238; border-radius:11px; margin:10px 0; background:#1a1b20; }
    .anime-group > summary { padding:12px; color:#e9eaf0; }
    .anime-group > summary:focus-visible { outline:2px solid #70d8a5; outline-offset:2px; border-radius:10px; }
    .group-head { display:inline-flex; align-items:center; gap:8px; width:calc(100% - 20px); }
    .group-summary { margin:6px 0 0 16px; }
    .group-overview { display:flex; gap:10px; align-items:flex-start; margin:7px 0 10px; }
    .group-cover { width:76px; height:106px; flex:none; border-radius:6px; object-fit:cover; background:#303238; }
    .group-info { min-width:0; flex:1; font-size:12px; color:#b5b7c1; line-height:1.45; overflow-wrap:anywhere; }
    .group-info .entry-meta { margin:4px 0; }
    .mal-score { color:#f0e0b0; font-weight:700; font-variant-numeric:tabular-nums; }
    .group-learning { color:#b5d9cb; font-size:11px; margin:5px 0; }
    .mal-link { color:#a9c9ff; text-decoration:none; }
    .mal-link:hover { text-decoration:underline; }
    .mal-retry { margin-left:6px; padding:0; border:0; background:none; color:#a9c9ff; font-size:inherit; text-decoration:underline; }
    .group-body { padding:0 10px 4px; }
    .group-body .entry { background:#202126; }

    .entry { border:1px solid #303238; border-radius:11px; padding:12px; margin-bottom:8px; background:#1a1b20; }
    .entry-title { min-width:0; flex:1; overflow-wrap:anywhere; font-weight:650; line-height:1.35; }
    .entry-time { font-size:17px; font-weight:700; white-space:nowrap; font-variant-numeric:tabular-nums; }
    .entry-meta { font-size:11px; color:#a4a7b1; margin:4px 0 9px; }
    .mix { height:5px; display:flex; background:#32343a; border-radius:99px; overflow:hidden; }
    .mix .play { background:#70d8a5; } .mix .study { background:#e1b77a; }
    .entry-parts { margin-top:7px; font-size:11px; flex-wrap:wrap; gap:9px; }
    .entry-parts .spacer { flex:1; }
    .btn { border:1px solid #44464e; border-radius:7px; background:#22242a; color:#eceef2; padding:7px 11px; font-size:12px; font-weight:600; white-space:nowrap; }
    .btn:hover { background:#34363e; }
    .btn.primary { background:#70d8a5; color:#10241b; border-color:#70d8a5; }
    .btn.primary:hover { background:#8de8b8; }
    .btn.subtle { background:transparent; border-color:transparent; color:#aaaeb9; padding:4px 6px; }
    .btn.subtle:hover { background:#303238; color:#f2f3f5; }
    .btn.danger { color:#f2a2a2; }
    .close { font-size:23px; line-height:1; padding:4px 8px; }
    .actions { flex-wrap:wrap; }
    .empty { margin:14px 0; border:1px dashed #3b3d45; border-radius:10px; padding:17px; color:#a4a7b1; text-align:center; font-size:13px; }
    details { color:#b5b7c1; }
    summary { cursor:pointer; font-weight:650; }
    .setting { display:flex; align-items:center; justify-content:space-between; gap:15px; margin:14px 0; }
    input,select { min-width:0; border:1px solid #454751; border-radius:7px; padding:8px; background:#202126; color:#f3f4f6; }
    input[type=checkbox] { accent-color:#70d8a5; width:18px; height:18px; flex:none; }
    input[type=number] { max-width:100%; }
    .editor { border:1px solid #454751; padding:15px; border-radius:11px; margin-top:10px; background:#1d1e23; }
    .formgrid { display:grid; grid-template-columns:1fr 1fr; gap:11px; margin:12px 0; }
    .formgrid label { display:flex; flex-direction:column; gap:5px; font-size:12px; color:#b5b7c1; min-width:0; }
    .formgrid label.full { grid-column:1/-1; }
    .msg { color:#e1b77a; font-size:12px; margin-top:9px; }
    .note { font-size:11px; color:#a4a7b1; line-height:1.55; margin-top:12px; }
    @media(max-width:480px) { .panel { padding:16px; } .backdrop { padding:8px; } .stats { grid-template-columns:repeat(2,minmax(0,1fr)); } .stat,.stat.wide {grid-column:span 1;} .stat:nth-child(3){grid-column:1/-1;} .stat .value { font-size:17px; } .projection { grid-template-columns:1fr; } .chart { gap:3px; } .entry-time {font-size:15px;} }
  `;
  const host = document.createElement('div');
  host.id = 'immersion-tracker-root';
  // Isolate the UI from page stacking/positioning styles. The host itself is
  // transparent to input; only its actual counter and dashboard are clickable.
  for (const [name, value] of Object.entries({position:'fixed',inset:'0',display:'block',zIndex:'2147483647',pointerEvents:'none'})) {
    host.style.setProperty(name.replace(/[A-Z]/g, x => '-' + x.toLowerCase()), value, 'important');
  }
  host.setAttribute('data-version', VERSION);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style'); style.textContent = css; shadow.append(style);
  const counter = document.createElement('button');
  counter.type = 'button'; counter.className = 'counter'; counter.hidden = true;
  counter.innerHTML = '<span class="clock">00:00:00</span><span class="migaku-lock" hidden>Migaku off</span><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5 13 8 4 13.5Z"/></svg>';
  shadow.append(counter);
  const dashboardButton = document.createElement('button');
  dashboardButton.type = 'button'; dashboardButton.className = 'counter dashboard-button';
  dashboardButton.hidden = true; dashboardButton.textContent = '⋯';
  dashboardButton.title = 'Open Immersion Tracker dashboard';
  dashboardButton.setAttribute('aria-label', 'Open Immersion Tracker dashboard');
  shadow.append(dashboardButton);
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop'; backdrop.hidden = true;
  backdrop.innerHTML = `
    <section class="panel" role="dialog" aria-modal="true" aria-label="Immersion Tracker dashboard">
      <header class="head between"><div class="brand"><span>●</span> IMMERSION TRACKER</div><button class="btn subtle close" id="close" aria-label="Close dashboard">×</button></header>
      <div class="hero"><div class="hero-label">Immersion remaining</div><div class="hero-value" id="remaining">—</div>
        <div class="track"><div class="fill" id="progress" style="width:0%"></div></div>
        <div class="progress-meta"><span id="completed">0s completed</span><span id="percent">0.00%</span></div>
        <div class="muted" id="goal-display" style="margin-top:8px">Goal: —</div>
      </div>
      <div class="daily-card">
        <div class="row between"><strong>Today's immersion</strong><span class="daily-status" id="daily-status">—</span></div>
        <div class="row" style="align-items:baseline;gap:5px"><span class="daily-value" id="today">0s</span><span class="muted" id="daily-target-display"></span></div>
        <div class="mix" id="daily-track" role="progressbar" aria-label="Daily immersion goal" aria-valuemin="0" aria-valuemax="100"><div class="play" id="daily-play-fill"></div><div class="study" id="daily-study-fill"></div></div>
        <div class="row daily-parts"><span class="green" id="today-playback">0s playback</span><span class="amber" id="today-study">0s study</span></div>
      </div>
      <div class="row between" style="padding:8px 0; border-bottom:1px solid #303238;"><span class="muted">Migaku on this page</span><span id="migaku-detection" class="muted" role="status">Checking…</span></div>
      <div class="row between" style="padding:8px 0; border-bottom:1px solid #303238;"><span class="muted">Player</span><span id="player-status" class="muted" role="status">Checking…</span></div>
      <div class="stats">
        <div class="stat"><div class="muted">Current session</div><div class="value green" id="current">00:00:00</div></div>
        <div class="stat"><div class="muted">This week</div><div class="value" id="week">0s</div></div>
        <div class="stat"><div class="muted">Next milestone</div><div class="value" id="milestone">—</div><div class="muted" id="milestone-left"></div></div>
        <div class="stat wide"><div class="muted">Lifetime playback</div><div class="value" id="play-total">0s</div></div>
        <div class="stat wide"><div class="muted">Lifetime paused study</div><div class="value" id="study-total">0s</div></div>
      </div>
      <div class="projection"><div><div class="muted">Rolling daily average</div><strong id="average">—</strong></div><div><div class="muted">Projected completion</div><strong id="projection">—</strong></div></div>
      <div class="section"><div class="row between"><h2>Last 7 days</h2><span class="muted" id="seven-total">0s</span></div>
        <div class="muted" id="weekly-consistency" style="margin-top:4px">0/7 active days</div>
        <div class="chart" id="chart"></div>
        <div class="row chart-key"><span class="green">● Playback</span><span class="amber">● Study</span><span id="chart-target-key" class="muted">– – Daily target</span></div>
      </div>
      <div class="section"><div class="row between"><h2>Session history</h2><button class="btn" id="add">+ Add entry</button></div>
        <div class="editor" id="editor" hidden>
          <h2 id="editor-title">Add immersion</h2>
          <form id="entry-form">
            <div class="formgrid">
              <label class="full">Title<input id="edit-title" maxlength="240" required></label>
              <label>Date<input id="edit-date" type="date" required></label>
              <label>Start time<input id="edit-time" type="time" required></label>
              <label>Playback (minutes)<input id="edit-play" type="number" min="0" max="1440" step="any" required></label>
              <label>Paused study (minutes)<input id="edit-study" type="number" min="0" max="1440" step="any" required></label>
            </div>
            <div class="actions"><button class="btn primary" type="submit">Save entry</button><button type="button" class="btn" id="cancel-edit">Cancel</button></div>
            <div class="msg" id="edit-error" role="status"></div>
          </form>
        </div>
        <input class="history-search" id="history-query" type="search" autocomplete="off" placeholder="Search anime, channels or videos" aria-label="Search session history" style="margin-top:12px">
        <div class="history-controls">
          <select id="history-mode" aria-label="Group sessions"><option value="anime">By anime / channel</option><option value="date">By date</option></select>
          <select id="history-source" aria-label="Filter by source"><option value="all">All sources</option><option value="BetterMelon">BetterMelon</option><option value="YouTube">YouTube</option><option value="Manual">Manual</option></select>
          <select id="history-period" aria-label="Filter by date"><option value="all">All time</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
          <button class="btn subtle" id="history-clear" hidden>Clear</button>
        </div>
        <div class="history-summary" id="history-summary" role="status" hidden></div>
        <div id="history"></div><button class="btn" id="more" hidden>Show more</button>
      </div>
      <div class="section"><details><summary>Settings</summary>
        <div class="setting">
          <label for="goal-hours"><strong>Immersion goal</strong><br><span class="muted">Change your target without resetting recorded time.</span></label>
          <div class="row" style="flex-wrap:wrap;justify-content:flex-end"><input type="number" id="goal-hours" min="1" max="100000" step="1" style="width:100px" aria-label="Immersion goal in hours"><span class="muted">hours</span><button class="btn" id="save-goal">Save</button></div>
        </div>
        <div class="msg" id="goal-status" role="status"></div>
        <div class="setting">
          <label for="daily-minutes"><strong>Daily immersion target</strong><br><span class="muted">Playback + study. Set 0 to disable.</span></label>
          <div class="row" style="flex-wrap:wrap;justify-content:flex-end"><input type="number" id="daily-minutes" min="0" max="1440" step="1" style="width:80px" aria-label="Daily immersion target in minutes"><span class="muted">minutes</span><button class="btn" id="save-daily">Save</button></div>
        </div>
        <div class="msg" id="daily-setting-status" role="status"></div>
        <div class="note">Automatic tracking requires active Migaku video controls on both BetterMelon and YouTube. This requirement cannot be bypassed by clicking the timer.</div>
        <label class="setting"><span>Study pause idle limit<br><span class="muted">Minutes since last interaction while paused.</span></span><input type="number" id="idle-limit" min="1" max="30" step="1" style="width:70px"></label>
        <label class="setting"><span><strong>MyAnimeList artwork and details</strong><br><span class="muted">On by default, via Tenrai. Sends anime titles only and loads MAL cover images. Turn off to stop lookups.</span></span><input type="checkbox" id="mal-metadata"></label>
        <button class="btn" id="reset-position">Reset counter position</button>
      </details></div>
      <div class="section actions"><button class="btn" id="json">Export JSON</button><button class="btn" id="csv">Export CSV</button><button class="btn" id="import">Import JSON</button><input id="import-file" type="file" accept=".json,application/json" hidden></div>
      <div class="msg" id="message" role="status"></div>
      <div class="note">Automatic time is counted only while a video tab is visible and Migaku is active. Playback and engaged study pauses both reduce the countdown to your chosen goal. Click the counter to pause or resume; use the adjacent ⋯ button or right-click to open this dashboard. All records are stored locally in your userscript manager.</div>
    </section>`;
  shadow.append(backdrop);
  const $ = id => shadow.getElementById(id);
  const panel = backdrop.querySelector('.panel');
  const make = (tag, cls, txt) => { const el = document.createElement(tag); if(cls) el.className = cls; if(txt !== undefined) el.textContent = txt; return el; };
  let position = GM_getValue(POSITION, null);
  let drag = null, releaseGuard = null, lastContextAt = -Infinity;
  let editId = null, editFingerprint = null, historyLimit = 30, lastHistorySignature = '', lastFocus = null;
  let historyMode = 'anime', historyQuery='', historySource='all', historyPeriod='all';
  let lastChartSignature='';
  const expandedGroups = new Map(), groupLimits = new Map();
  let editGroup = null;
  function mountHost() {
    // Browsers only render descendants of the fullscreen element while fullscreen.
    const fullscreen = document.fullscreenElement;
    const parent = fullscreen && fullscreen.tagName !== 'VIDEO' && fullscreen.tagName !== 'IFRAME' ? fullscreen : document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }
  function diagnosticText() {
    return APP_NAME + ' v' + VERSION + '\nSite: ' + location.hostname +
      '\nPlayer: ' + (media ? 'found' : 'not found') +
      '\nVideos found: ' + playerScan.videos +
      '\nFrames: ' + playerScan.frames + ' (' + playerScan.inaccessibleFrames + ' inaccessible)' +
      '\nOpen shadow roots inspected: ' + playerScan.shadowRoots +
      '\nMigaku: ' + migakuStatus.reason +
      '\nStatus: ' + stateLabel;
  }
  function updateOverlay(next) {
    mountHost();
    host.setAttribute('data-player', next ? 'found' : 'not-found');
    host.setAttribute('data-migaku', migakuStatus.active ? 'active' : 'not-detected');
    host.setAttribute('data-state', stateLabel);
    const fallback = !next?.r;
    // A missing/unready player should still show a status on a watch page so
    // the user can distinguish detection trouble from a non-running script.
    const r = next?.r || { left:0, top:0, width:innerWidth, height:innerHeight };
    counter.hidden = (fallback && !watchPage()) || document.visibilityState !== 'visible';
    dashboardButton.hidden = counter.hidden;
    if (counter.hidden) return;
    counter.classList.toggle('running', !!previousKind);
    const lock = counter.querySelector('.migaku-lock');
    lock.hidden = !fallback && migakuStatus.active;
    lock.textContent = fallback ? 'No video' : 'Migaku off';
    counter.querySelector('.clock').textContent = clock(record ? total(record) : lastFinishedMs);
    counter.querySelector('path').setAttribute('d', previousKind ? 'M3 3H6V13H3Z M10 3H13V13H10Z' : 'M4 2.5 13 8 4 13.5Z');
    counter.title = diagnosticText() + '\n' + (fallback ? 'Click: dashboard' : 'Click: pause/resume') + ' · Right-click: dashboard · Drag: reposition';
    counter.setAttribute('aria-label', clock(record ? total(record) : lastFinishedMs) + '. ' + stateLabel);
    if (!drag) {
      const w = counter.offsetWidth || 105, h = counter.offsetHeight || 32;
      const left = !fallback && position ? r.left + (r.width - w) * position.x : r.left + r.width - w - 12;
      const top = !fallback && position ? r.top + (r.height - h) * position.y : r.top + 12;
      counter.style.left = clamp(left, 4, Math.max(4, innerWidth - w - 4)) + 'px';
      counter.style.top = clamp(top, 4, Math.max(4, innerHeight - h - 4)) + 'px';
    }
    layoutDashboardButton();
  }
  function layoutDashboardButton() {
    if (counter.hidden) return;
    const left = parseFloat(counter.style.left) || 0, top = parseFloat(counter.style.top) || 0;
    const width = dashboardButton.offsetWidth || 30, gap = 5;
    let x = left - width - gap;
    if (x < 4) x = left + (counter.offsetWidth || 105) + gap;
    dashboardButton.style.left = clamp(x,4,Math.max(4,innerWidth-width-4)) + 'px';
    dashboardButton.style.top = top + 'px';
  }
  function activateCounter() {
    if (!media) { openDashboard(); return; }
    toggleTracking();
  }
  function consume(e) {
    // Prevent native click synthesis/default actions and other site listeners.
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }
  function contextDashboard() {
    const now = Date.now();
    if (now - lastContextAt < 400) return;
    lastContextAt = now;
    openDashboard();
  }
  function moveDrag(e) {
    if (!drag) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if (Math.abs(dx)+Math.abs(dy)>5) drag.moved=true;
    if (!drag.moved) return;
    counter.style.left=clamp(drag.left+dx,4,Math.max(4,innerWidth-counter.offsetWidth-4))+'px';
    counter.style.top=clamp(drag.top+dy,4,Math.max(4,innerHeight-counter.offsetHeight-4))+'px';
    layoutDashboardButton();
  }
  function finishDrag(e, cancelled=false) {
    if (!drag || drag.id !== e.pointerId) return;
    if (!cancelled) moveDrag(e);
    const moved=drag.moved;
    if (moved && media) {
      const r=visibleRect(media), c=counter.getBoundingClientRect();
      if (r) {
        position={x:clamp((c.left-r.left)/Math.max(1,r.width-c.width),0,1),y:clamp((c.top-r.top)/Math.max(1,r.height-c.height),0,1)};
        GM_setValue(POSITION,position);
      }
    }
    drag=null;
    try { if(counter.hasPointerCapture(e.pointerId)) counter.releasePointerCapture(e.pointerId); } catch {}
    releaseGuard={at:Date.now(),x:e.clientX,y:e.clientY};
    if (!cancelled && !moved && e.button===0) activateCounter();
  }
  function counterInput(e) {
    const path=e.composedPath?.() || [];
    const overCounter=!counter.hidden && (path.includes(counter) || e.target===counter);
    const overDashboard=!dashboardButton.hidden && (path.includes(dashboardButton)||e.target===dashboardButton);
    const isDrag=!!drag && (e.pointerId===undefined || e.pointerId===drag.id);
    const type=e.type;
    // Suppress compatibility mouse events after our pointerup, even if the
    // browser retargets them when pointer capture is released outside the UI.
    if(type==='pointerdown' && !overCounter && !overDashboard && !isDrag) releaseGuard=null;
    const afterRelease=!!releaseGuard && Date.now()-releaseGuard.at<600 &&
      ['mouseup','click','dblclick','auxclick'].includes(type) &&
      Math.abs((e.clientX??Infinity)-releaseGuard.x)<8 &&
      Math.abs((e.clientY??Infinity)-releaseGuard.y)<8;
    if(!overCounter && !overDashboard && !isDrag && !afterRelease) return;
    if(overDashboard && !isDrag) {
      if(type==='keydown'||type==='keyup'||type==='keypress'){
        if(!['Enter',' ','Spacebar'].includes(e.key)) return;
        consume(e);
        if(type==='keydown'&&!e.repeat)openDashboard();
        return;
      }
      consume(e);
      if(type==='pointerup' && e.button===0){
        releaseGuard={at:Date.now(),x:e.clientX,y:e.clientY};openDashboard();
      }else if(type==='click'&&!afterRelease){openDashboard();}
      else if(type==='contextmenu'){contextDashboard();}
      return;
    }
    if(type==='keydown'||type==='keyup'||type==='keypress') {
      if(!overCounter || !['Enter',' ','Spacebar'].includes(e.key)) return;
      consume(e);
      if(type==='keydown' && !e.repeat)activateCounter();
      return;
    }
    // At this point only a counter interaction (or its captured drag/release)
    // is blocked: ordinary clicks elsewhere still reach the video as usual.
    consume(e);
    switch(type) {
      case 'pointerdown':
        if(e.button!==0 || e.isPrimary===false || !overCounter) return;
        releaseGuard=null;
        const r=counter.getBoundingClientRect();
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};
        try { counter.setPointerCapture(e.pointerId); } catch {}
        break;
      case 'pointermove':
        if(isDrag) moveDrag(e);
        break;
      case 'pointerup':
        if(isDrag)finishDrag(e);
        else if(overCounter && e.button===2)contextDashboard();
        break;
      case 'pointercancel':
        if(isDrag)finishDrag(e,true);
        break;
      case 'contextmenu':
        if(overCounter)contextDashboard();
        break;
      case 'click':
        // Real pointer clicks were handled exactly once on pointerup.
        // A click without a pointer sequence (e.g. assistive tech) still works.
        if(overCounter && !isDrag && (!releaseGuard || Date.now()-releaseGuard.at>=600))activateCounter();
        break;
    }
  }
  handleCounterInput=counterInput;
  // Non-composed/synthetic target events do not always reach window capture.
  // Route them through the same gate, and contain all other dashboard events at
  // the shadow boundary without interfering with native form controls.
  for(const type of inputEvents){
    counter.addEventListener(type,counterInput,{passive:false});
    dashboardButton.addEventListener(type,counterInput,{passive:false});
    shadow.addEventListener(type,e=>{
      if(e.composedPath?.().includes(backdrop)) e.stopPropagation();
    },{passive:true});
  }

  function openDashboard() {
    lastFocus = document.activeElement;
    dashboardOpen=true;
    backdrop.hidden=false;
    settings={...DEFAULTS,...GM_getValue(SETTINGS,{})};
    $('goal-hours').value=goalHours();
    $('goal-status').textContent='';
    $('daily-minutes').value=dailyTargetMinutes();
    $('daily-setting-status').textContent='';
    $('idle-limit').value=clamp(Number(settings.studyIdleMinutes)||5,1,30);
    $('mal-metadata').checked=settings.malMetadata===true;
    lastHistorySignature=''; historyDirty=true;
    updateDashboard(Date.now());
    $('close').focus();
  }
  function closeDashboard() {
    dashboardOpen=false;
    backdrop.hidden=true;
    $('editor').hidden=true; editId=null; editFingerprint=null; editGroup=null;
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }
  $('close').onclick=closeDashboard;
  backdrop.addEventListener('click',e=>{if(e.target===backdrop)closeDashboard();});
  shadow.addEventListener('keydown',e=>{ if(e.key==='Escape'&&dashboardOpen){e.stopPropagation();closeDashboard();} });
  // Avoid keyboard commands in editors reaching the site's video player.
  shadow.addEventListener('keydown', e => { if(dashboardOpen) e.stopPropagation(); });
  function saveGoal() {
    const value=$('goal-hours').value;
    if(!validGoalHours(value)){
      $('goal-status').textContent='Enter a whole number from 1 to '+MAX_GOAL_HOURS.toLocaleString('en-GB')+' hours.';
      return;
    }
    persistSettings({goalHours:Number(value)});
    $('goal-hours').value=goalHours();
    $('goal-status').textContent='Goal saved. Your immersion history is unchanged.';
    updateDashboard();
  }
  $('save-goal').onclick=saveGoal;
  $('goal-hours').addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();saveGoal();}
  });
  $('goal-hours').oninput=()=>{$('goal-status').textContent='';};
  function saveDailyTarget() {
    const value=$('daily-minutes').value;
    if(!validDailyMinutes(value)){
      set('daily-setting-status','Enter a whole number from 0 to 1,440 minutes.');return;
    }
    persistSettings({dailyTargetMinutes:Number(value)});
    $('daily-minutes').value=dailyTargetMinutes();
    set('daily-setting-status',dailyTargetMinutes()?'Daily target saved.':'Daily target disabled.');
    updateDashboard();
  }
  $('save-daily').onclick=saveDailyTarget;
  $('daily-minutes').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();saveDailyTarget();}});
  $('daily-minutes').oninput=()=>set('daily-setting-status','');
  $('idle-limit').onchange=()=>{
    persistSettings({studyIdleMinutes:clamp(Math.round(Number($('idle-limit').value)||5),1,30)});
    $('idle-limit').value=settings.studyIdleMinutes;
  };
  $('mal-metadata').onchange=()=>{
    persistSettings({malMetadata:$('mal-metadata').checked===true});
    historyDirty=true;renderHistory(records());
  };
  $('reset-position').onclick=()=>{position=null;GM_deleteValue(POSITION);tick();};
  function set(id, value) { $(id).textContent=value; }
  function renderDailyGoal(day) {
    const playback=day?.playback_ms||0,study=day?.study_ms||0,time=playback+study,target=dailyTargetMinutes()*60000;
    set('today',duration(time));
    set('today-playback',duration(playback)+' playback');
    set('today-study',duration(study)+' study');
    set('daily-target-display',target?' / '+duration(target):'');
    const complete=target>0&&time>=target;
    set('daily-status',target?(complete?'Daily target reached':duration(Math.ceil((target-time)/1000)*1000)+' left today'):'Daily target off');
    $('daily-status').classList.toggle('complete',complete);
    const track=$('daily-track');
    track.hidden=!target;
    const fraction=target?clamp(time/target,0,1):0;
    const percent=100*fraction;
    $('daily-play-fill').style.width=(time?percent*playback/time:0)+'%';
    $('daily-study-fill').style.width=(time?percent*study/time:0)+'%';
    track.setAttribute('aria-valuenow',Math.round(percent));
    track.setAttribute('aria-valuetext',target?duration(time)+' of '+duration(target):'Daily target disabled');
  }
  function renderWeekChart(days,today) {
    const target=dailyTargetMinutes()*60000;
    const series=Array.from({length:7},(_,i)=>{
      const key=dayAgo(6-i),d=days.get(key)||{playback_ms:0,study_ms:0};
      return{key,play:d.playback_ms,study:d.study_ms,n:total(d)};
    });
    const active=series.filter(d=>d.n>0).length,hits=target?series.filter(d=>d.n>=target).length:0;
    set('seven-total',duration(series.reduce((n,d)=>n+d.n,0)));
    set('weekly-consistency',active+'/7 active days'+(target?' · '+hits+'/7 daily targets met':''));
    $('chart-target-key').hidden=!target;
    // Avoid replacing an unchanged seven-day chart on every timer tick.
    const signature=JSON.stringify([today,target,series.map(x=>[Math.floor(x.play/1000),Math.floor(x.study/1000)])]);
    if(signature===lastChartSignature)return;
    lastChartSignature=signature;
    const max=Math.max(3600000,target,...series.map(e=>e.n));
    const chart=$('chart');chart.replaceChildren();
    for(const d of series){
      const c=make('div','bar-col'),area=make('div','bar-area'),bar=make('div','bar');
      bar.style.height=(d.n?Math.max(2,d.n/max*68):0)+'px';
      const play=make('div','play'),study=make('div','study');
      play.style.height=(d.n?100*d.play/d.n:0)+'%';study.style.height=(d.n?100*d.study/d.n:0)+'%';
      bar.append(play,study);area.append(bar);
      if(target){const line=make('div','goal-line');line.style.bottom=target/max*68+'px';area.append(line);}
      c.title=dayDate(d.key).toLocaleDateString('en-GB')+' · '+duration(d.play)+' playback · '+duration(d.study)+' study'+(target&&d.n>=target?' · Target reached':'');
      c.setAttribute('role','img');c.setAttribute('aria-label',c.title);
      const label=make('span',target&&d.n>=target?'green':'',shortChartTime(d.n));
      c.append(label,area,make('span',d.key===today?'green':'',d.key===today?'Today':dayDate(d.key).toLocaleDateString('en-GB',{weekday:'short'})));
      chart.append(c);
    }
  }
  function updateDashboard(now=Date.now()) {
    dashUpdateAt=now;
    const detection = $('migaku-detection');
    detection.textContent = migakuStatus.active ? 'Active — ' + migakuStatus.reason : 'Waiting — ' + migakuStatus.reason;
    detection.classList.toggle('green', migakuStatus.active);
    detection.classList.toggle('amber', !migakuStatus.active);
    const player = $('player-status');
    player.textContent = media ? 'Detected — ' + stateLabel : 'Not detected — ' + playerScan.inaccessibleFrames + ' inaccessible frame(s)';
    player.title = diagnosticText();
    const entries=records(), lifetime=sum(entries);
    const today=dayKey(), monday=new Date(), dayTotals=summarizeDays(entries);
    monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
    const mondayKey=dayKey(monday);
    const play=entries.reduce((s,e)=>s+e.playback_ms,0);
    const study=entries.reduce((s,e)=>s+e.study_ms,0);
    const targetHours=goalHours(), target=targetHours*HOUR_MS;
    const remaining=Math.max(0,target-lifetime);
    set('goal-display','Goal: '+targetHours.toLocaleString('en-GB')+'h');
    const remSeconds=Math.ceil(remaining/1000);
    set('remaining', Math.floor(remSeconds/3600).toLocaleString('en-GB')+'h '+pad(Math.floor(remSeconds/60)%60)+'m '+pad(remSeconds%60)+'s');
    set('completed',duration(lifetime)+' completed');
    const p=clamp(lifetime/target*100,0,100);set('percent',p.toFixed(2)+'%');
    $('progress').style.width=p+'%';
    set('current',clock(record?total(record):lastFinishedMs));
    renderDailyGoal(dayTotals.get(today));
    set('week',duration(sum(entries.filter(e=>e.day>=mondayKey&&e.day<=today))));
    set('play-total',duration(play));set('study-total',duration(study));
    // Keep the original 50-hour checkpoints for larger goals; provide smaller
    // milestones for shorter targets, and never show one beyond the goal.
    const milestoneStep=targetHours<50?Math.max(1,Math.ceil(targetHours/5)):targetHours<250?10:50;
    const nextMilestone=Math.min(targetHours,(Math.floor(lifetime/(milestoneStep*HOUR_MS))+1)*milestoneStep);
    set('milestone',remaining===0?'Complete':nextMilestone.toLocaleString('en-GB')+'h');
    set('milestone-left',remaining===0?'':duration(nextMilestone*3600000-lifetime)+' to go');
    const recent=entries.filter(e=>e.day>=dayAgo(29)&&e.day<=today);
    const first=entries.length?entries.reduce((min,e)=>e.day<min?e.day:min,today):null;
    const days=first?Math.min(30,Math.max(1, Math.round((dayDate(today)-dayDate(first))/86400000)+1)):30;
    const average=sum(recent)/days;
    set('average',average>0?duration(average)+'/day':'—');
    const projected=new Date(); const daysToGo=average>0?Math.ceil(remaining/average):Infinity;
    if(Number.isFinite(daysToGo)&&daysToGo<36500)projected.setDate(projected.getDate()+daysToGo);
    set('projection',remaining===0?'Goal reached':average>0&&daysToGo<36500?projected.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'More data needed');
    renderWeekChart(dayTotals,today);
    // Avoid replacing a focused history button while the user is interacting.
    if(settings.malMetadata===true&&now>=malRefreshAt&&document.visibilityState==='visible'){
      malRefreshAt=Infinity;historyDirty=true;
    }
    const signature=entries.map(e=>e.id+':'+Math.floor(total(e)/1000)+':'+e.title+':'+e.day+':'+e.playback_ms+':'+JSON.stringify(e.episode_info||null)+':'+JSON.stringify(e.youtube_channel||null)).join('|')+'#'+historyMode+'#'+historyLimit+'#'+historyQuery+'#'+historySource+'#'+historyPeriod+'#'+today+'#'+settings.malMetadata;
    if(($('editor').hidden && !($('history').contains(shadow.activeElement))) && (historyDirty||signature!==lastHistorySignature) && (historyDirty||now-(updateDashboard.lastHistoryAt||0)>=5000)){
      renderHistory(entries);historyDirty=false;lastHistorySignature=signature;updateDashboard.lastHistoryAt=now;
    }
  }
  function episodeTitle(title) {
    const match = String(title || '').trim().match(/^(.+?)\s+[-–—]\s+Episode\s+(\d+(?:\.\d+)?)\s*$/i);
    return match ? { anime: match[1].trim(), episode: match[2] } : null;
  }
  function betterMelonRouteInfo(url) {
    try {
      const u = new URL(url);
      if (!/(^|\.)bettermelon\.ru$/i.test(u.hostname)) return null;
      const match = u.pathname.match(/^\/watch\/([^/]+)(?:\/([^/]+))?\/?$/i);
      if (!match) return null;
      return { id: match[1], episode: /^\d+(?:\.\d+)?$/.test(match[2] || '') ? match[2] : '' };
    } catch { return null; }
  }
  function historyGroups(entries, liveChannel=null) {
    // A series ID links legacy generic titles to a positively identified anime
    // watched later. This is display-only; saved entries and exports are untouched.
    const known = new Map(), conflicts = new Set();
    for (const e of entries) {
      if (e.source !== 'BetterMelon') continue;
      const parsed = episodeTitle(e.title), route = betterMelonRouteInfo(e.url);
      if (!parsed || !route) continue;
      if (known.has(route.id) && known.get(route.id).toLowerCase() !== parsed.anime.toLowerCase()) conflicts.add(route.id);
      else known.set(route.id, parsed.anime);
    }
    // Legacy YouTube entries can only inherit channel information from a
    // positively identified instance of the same video, never from its title.
    const byVideo=new Map(), channelConflicts=new Set();
    function remember(id,channel){
      if(!id||!channel)return;
      if(byVideo.has(id)&&byVideo.get(id).url!==channel.url)channelConflicts.add(id);
      else if(!byVideo.has(id))byVideo.set(id,channel);
    }
    for(const e of entries)remember(youtubeVideoId(e.url),youtubeChannelFor(e));
    if(liveChannel)remember(liveChannel.videoId,liveChannel.channel);
    const groups = new Map();
    for (const e of entries) {
      let label = e.source || 'Other', key = 'source:' + label, displayTitle = e.title;
      if (e.source === 'BetterMelon') {
        const parsed = episodeTitle(e.title), route = betterMelonRouteInfo(e.url);
        const inferred = route && !conflicts.has(route.id) && known.get(route.id);
        const anime = parsed?.anime || inferred || (!isGenericTitle(e.title) ? e.title : '');
        label = anime || ('Unidentified anime' + (route?.id ? ' (' + route.id + ')' : ''));
        key = anime ? 'anime:' + anime.trim().toLowerCase() : 'unknown:' + (route?.id || '');
        const episode = parsed?.episode || route?.episode;
        if (episode && (parsed || isGenericTitle(e.title))) displayTitle = 'Episode ' + episode;
      }
      let channel=null;
      if(e.source==='YouTube'){
        const id=youtubeVideoId(e.url);
        channel=youtubeChannelFor(e)||(!channelConflicts.has(id)?byVideo.get(id):null);
        label=channel?.name||'YouTube — unidentified channel';
        key=channel?'channel:'+channel.url:'source:youtube-unknown';
      }
      if (!groups.has(key)) groups.set(key, { key, label, entries: [], ...(channel?{channel}:{}) });
      groups.get(key).entries.push({ e, displayTitle });
    }
    return [...groups.values()];
  }

  // Tenrai is a public, unofficial MyAnimeList API with a Jikan-compatible
  // response schema. No account or API token
  // is required. Only an exact title match is accepted; ambiguous results
  // are left blank rather than displaying details for the wrong series.
  function malTitleKey(title) {
    return shortText(title,240).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
  }
  function malCover(raw) {
    try {
      const u=new URL(raw);
      return u.origin==='https://cdn.myanimelist.net' && /^\/images\/anime\//.test(u.pathname) && !u.username && !u.password ? u.origin+u.pathname : '';
    } catch { return ''; }
  }
  function cleanMalInfo(raw) {
    if(!raw || !Number.isSafeInteger(raw.id)||raw.id<1) return null;
    const positiveInt=value=>Number.isSafeInteger(value)&&value>0?value:null;
    const names=value=>Array.isArray(value)?[...new Set(value.map(x=>shortText(x,48)).filter(Boolean))].slice(0,5):[];
    return {
      id:raw.id, title:shortText(raw.title,240), image:malCover(raw.image),
      score:typeof raw.score==='number'&&raw.score>0&&raw.score<=10?raw.score:null,
      scoredBy:positiveInt(raw.scoredBy), type:shortText(raw.type,24),
      year:Number.isSafeInteger(raw.year)&&raw.year>=1900&&raw.year<=2200?raw.year:null,
      episodes:positiveInt(raw.episodes), status:shortText(raw.status,48), duration:shortText(raw.duration,48),
      genres:names(raw.genres), studios:names(raw.studios)
    };
  }
  function matchMalAnime(title, results) {
    const key=malTitleKey(title);
    if(!key || !Array.isArray(results)) return null;
    const matches=results.filter(item=>item && [item.title,item.title_english,item.title_japanese,
      ...(Array.isArray(item.title_synonyms)?item.title_synonyms:[]),
      ...(Array.isArray(item.titles)?item.titles.map(x=>x?.title):[])
    ].some(t=>malTitleKey(t)===key));
    const byId=[...new Map(matches.filter(x=>Number.isSafeInteger(x.mal_id)).map(x=>[x.mal_id,x])).values()];
    // A uniquely matching TV series may be preferred over a same-title OVA.
    const tv=byId.filter(x=>x.type==='TV');
    const hit=byId.length===1?byId[0]:tv.length===1?tv[0]:null;
    if(!hit) return null;
    return cleanMalInfo({id:hit.mal_id,title:hit.title_english||hit.title,image:hit.images?.jpg?.image_url||hit.images?.webp?.image_url,
      score:hit.score,scoredBy:hit.scored_by,type:hit.type,year:hit.year??hit.aired?.prop?.from?.year,
      episodes:hit.episodes,status:hit.status,duration:hit.duration,
      genres:Array.isArray(hit.genres)?hit.genres.map(x=>x?.name):[],
      studios:Array.isArray(hit.studios)?hit.studios.map(x=>x?.name):[]});
  }
  let malBusy=false, nextMalAt=0, malRefreshAt=Infinity;
  function malCacheKey(title) { return MAL_PREFIX+shortText(title,240).normalize('NFKC').toLowerCase(); }
  function cachedMal(title) {
    const record=GM_getValue(malCacheKey(title),null);
    // Reuse verified MAL matches, but never reuse failures from the retired
    // Jikan endpoint or older unknown providers.
    return record && Number.isFinite(record.until) && record.until>Date.now() &&
      (cleanMalInfo(record.info) || (record.provider===MAL_PROVIDER && typeof record.reason==='string')) ? record : null;
  }
  function needsMalLookup(cache) { return !cache || (!!cache.info && cache.detailsVersion!==MAL_DETAILS_VERSION && !cache.reason); }
  function scheduleMalRefresh(at) { malRefreshAt=Math.min(malRefreshAt,at); }
  function malFailureLabel(reason) {
    if(reason==='no-match')return 'MAL: no exact title match';
    if(reason==='rate-limit')return 'MAL: rate limited — retry shortly';
    if(reason==='timeout')return 'MAL: request timed out';
    if(reason==='invalid-response')return 'MAL: invalid API response';
    if(reason==='network')return 'MAL: connection failed';
    if(/^http-\d{3}$/.test(reason))return 'MAL: HTTP '+reason.slice(5);
    return 'MAL: request failed';
  }
  function requestMal(title) {
    if(settings.malMetadata!==true || !dashboardOpen || document.visibilityState!=='visible' ||
       !malTitleKey(title) || typeof GM_xmlhttpRequest!=='function')return;
    const cache=cachedMal(title);
    if(!needsMalLookup(cache))return;
    if(malBusy)return; // completion schedules another render
    const blockedUntil=GM_getValue(MAL_RATE_LIMIT_KEY,0);
    if(Number.isFinite(blockedUntil))nextMalAt=Math.max(nextMalAt,blockedUntil);
    if(Date.now()<nextMalAt){scheduleMalRefresh(nextMalAt);return;}
    malBusy=true;nextMalAt=Date.now()+MAL_REQUEST_GAP;
    const key=malCacheKey(title);
    let completed=false;
    const finish=(info,ttl,reason='')=>{
      if(completed)return;completed=true;malBusy=false;
      // A failed detail refresh must not erase the cover/score already obtained.
      const previous=cleanMalInfo(cache?.info);
      GM_setValue(key,{until:Date.now()+ttl,info:info||previous,reason,provider:MAL_PROVIDER,
        detailsVersion:info?MAL_DETAILS_VERSION:cache?.detailsVersion||0});
      historyDirty=true;
      // Drive subsequent requests and expired failures even when history is static.
      scheduleMalRefresh(Math.max(Date.now(),nextMalAt));
    };
    const fail=reason=>finish(null,MAL_RETRY_TTL,reason);
    try {
      GM_xmlhttpRequest({method:'GET',url:MAL_API+'/anime?q='+encodeURIComponent(title)+'&sfw=true&limit=25',
        anonymous:true,timeout:15000,responseType:'json',headers:{Accept:'application/json'},
        onload:response=>{
          if(response.status===429){
            // Back off the entire queue on rate limiting, not just this anime.
            const retryAfter=String(response.responseHeaders||'').match(/^retry-after:\s*(.+)$/im)?.[1]?.trim();
            let delay=MAL_RATE_LIMIT_TTL;
            if(retryAfter){
              const seconds=Number(retryAfter);
              const ms=Number.isFinite(seconds)?seconds*1000:Date.parse(retryAfter)-Date.now();
              if(Number.isFinite(ms))delay=Math.max(delay,ms);
            }
            nextMalAt=Math.max(nextMalAt,Date.now()+delay);
            GM_setValue(MAL_RATE_LIMIT_KEY,nextMalAt);
            finish(null,delay,'rate-limit');return;
          }
          if(response.status!==200){fail(response.status?'http-'+response.status:'network');return;}
          try{
            // Violentmonkey returns a decoded object when responseType is json;
            // keep compatibility with managers returning JSON text.
            const data=response.response && typeof response.response==='object'
              ? response.response : JSON.parse(response.responseText||response.response||'');
            if(!Array.isArray(data?.data)){fail('invalid-response');return;}
            const info=matchMalAnime(title,data.data);
            finish(info,info?MAL_TTL:MAL_MISS_TTL,info?'':'no-match');
          }catch{fail('invalid-response');}
        },
        onerror:()=>fail('network'),ontimeout:()=>fail('timeout'),onabort:()=>fail('network')
      });
    } catch { fail('network'); }
  }
  function retryMal(title) {
    if(settings.malMetadata!==true || !dashboardOpen || document.visibilityState!=='visible')return;
    const cache=cachedMal(title);
    if(cache?.info&&!cache.reason || cache?.reason==='rate-limit' && Date.now()<nextMalAt)return;
    if(cache?.info)GM_setValue(malCacheKey(title),{...cache,reason:'',detailsVersion:0});
    else if(cache)GM_deleteValue(malCacheKey(title));
    historyDirty=true;renderHistory(records());
  }
  function episodeMetrics(info, full=false) {
    if(!info)return '';
    const parts=[];
    if(info.difficulty)parts.push('Difficulty: '+info.difficulty);
    if(info.words)parts.push(Number(info.words).toLocaleString('en-GB')+' words');
    if(full&&info.uniqueWords)parts.push(Number(info.uniqueWords).toLocaleString('en-GB')+' unique');
    if(full&&info.speechDuration)parts.push(info.speechDuration+' speech');
    if(full&&info.speechSpeed)parts.push('Speech speed '+info.speechSpeed);
    return parts.join(' · ');
  }
  function liveEpisodeDetails() {
    if(source!=='BetterMelon'||!routeAllowed())return null;
    const title=titleFor(), parsed=episodeTitle(title), info=readBetterMelonDetails(title);
    return parsed&&info?{anime:parsed.anime,info,route:betterMelonRouteInfo(sourceURL())}:null;
  }
  function groupOverview(group,live=null) {
    if(!group.key.startsWith('anime:'))return null;
    const episodeIds=new Set(group.entries.map(({e})=>episodeTitle(e.title)?.episode || betterMelonRouteInfo(e.url)?.episode).filter(Boolean));
    const saved=group.entries.map(({e})=>episodeInfoFor(e)).filter(Boolean);
    // Only use live metadata if the open episode is already represented in this
    // group and its identity matches. Display-only; never rewrite historic time.
    const liveMatches=live && live.anime.toLowerCase()===group.label.toLowerCase() &&
      group.entries.some(({e})=>{
        const route=betterMelonRouteInfo(e.url);
        return live.info.episode===(episodeTitle(e.title)?.episode||route?.episode) &&
          (!route?.id||!live.route?.id||route.id===live.route.id);
      });
    const current=liveMatches?cleanEpisodeInfo({...saved.find(x=>x.episode===live.info.episode),
      ...Object.fromEntries(Object.entries(live.info).filter(([,v])=>v))}):null;
    const latest=[current,...saved].filter(Boolean).find(info=>episodeMetrics(info,true));
    const fallback=current?.poster||saved.find(info=>info.poster)?.poster||'';
    const identified=group.entries.some(({e})=>episodeTitle(e.title)?.anime.toLowerCase()===group.label.toLowerCase());
    const enabled=settings.malMetadata===true && identified;
    const cache=enabled?cachedMal(group.label):null;
    const mal=enabled?cleanMalInfo(cache?.info):null;
    if(enabled&&needsMalLookup(cache))requestMal(group.label);
    if(enabled&&cache?.reason)scheduleMalRefresh(cache.until);
    const row=make('div','group-overview'), copy=make('div','group-info');
    const artwork=mal?.image||fallback;
    if(artwork){
      const img=make('img','group-cover');
      img.alt=mal?.image?group.label+' cover':group.label+' episode thumbnail';
      img.loading='lazy';img.referrerPolicy='no-referrer';
      img.onerror=()=>{if(mal?.image&&fallback&&img.src!==fallback){img.src=fallback;return;}img.hidden=true;};
      img.src=artwork;row.append(img);
    }
    if(mal?.score){
      const ratingCount=mal.scoredBy?' · '+mal.scoredBy.toLocaleString('en-GB',{notation:'compact',maximumFractionDigits:1})+' ratings':'';
      const score=make('div','mal-score','MAL rating '+mal.score.toFixed(2)+'/10'+ratingCount);
      if(mal.scoredBy)score.title=mal.scoredBy.toLocaleString('en-GB')+' user ratings';
      copy.append(score);
    }
    if(mal){
      const format=[mal.type,mal.year,mal.status].filter(Boolean).join(' · ');
      const genre=mal.genres.join(' · ');
      const production=[mal.studios.slice(0,2).join(', '),mal.duration].filter(Boolean).join(' · ');
      if(format)copy.append(make('div','entry-meta',format));
      if(genre)copy.append(make('div','entry-meta',genre));
      if(production)copy.append(make('div','entry-meta',production));
    }
    const count=episodeIds.size;
    if(count){
      const progress=count+' '+(count===1?'episode':'episodes')+' tracked';
      copy.append(make('div','entry-meta',progress+(mal?.episodes?' · '+mal.episodes.toLocaleString('en-GB')+' episodes listed':'')));
    }
    if(latest){
      copy.append(make('div','group-learning','Episode '+latest.episode+' · '+episodeMetrics(latest,true)));
    }else if(count){
      copy.append(make('div','entry-meta','BetterMelon learning stats not recorded yet'));
    }
    if(mal){
      const link=make('a','mal-link','MyAnimeList ↗');
      link.href='https://myanimelist.net/anime/'+mal.id;link.target='_blank';link.rel='noopener noreferrer';
      link.onclick=e=>e.stopPropagation();copy.append(link);
    }
    if(enabled&&(!mal||cache?.reason||needsMalLookup(cache))){
      const available=typeof GM_xmlhttpRequest==='function';
      const status=make('div','entry-meta',!available?'MAL: userscript request permission unavailable':
        cache?.reason?malFailureLabel(cache.reason):mal?'MAL: updating details…':Date.now()<nextMalAt&&!malBusy?'MAL: waiting to retry…':'MAL: looking up…');
      if(cache?.reason&&available&&cache.reason!=='rate-limit'){
        const retry=make('button','mal-retry','Retry');
        retry.type='button';
        retry.onclick=e=>{e.preventDefault();e.stopPropagation();retryMal(group.label);};
        status.append(retry);
      }
      copy.append(status);
    }
    if(!row.children.length&&!copy.children.length)return null;
    row.append(copy);return row;
  }
  function renderEntry(e, displayTitle=e.title, showDate=false) {
    const entry=make('article','entry');
    const head=make('div','entry-head');
    head.append(make('div','entry-title',displayTitle),make('span','entry-time',duration(total(e))));
    const time=x=>new Date(x).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    const channel=youtubeChannelFor(e);
    const meta=make('div','entry-meta',e.source+(channel?' · '+channel.name:'')+' · '+(showDate?dayDate(e.day).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})+' · ':'')+time(e.started_at)+'–'+time(e.ended_at)+(record?.id===e.id?' · Current session':''));
    if(e.url)meta.title=e.url;
    const info=episodeInfoFor(e);
    const metrics=episodeMetrics(info,true);
    const learning=info&&(info.name||metrics)?make('div','entry-meta',[info.name,metrics].filter(Boolean).join(' · ')):null;
    const mix=make('div','mix'), play=make('div','play'), study=make('div','study');
    play.style.width=total(e)?100*e.playback_ms/total(e)+'%':'0%';
    study.style.width=total(e)?100*e.study_ms/total(e)+'%':'0%';mix.append(play,study);
    const parts=make('div','entry-parts');
    parts.append(make('span','green',duration(e.playback_ms)+' playback'),make('span','amber',duration(e.study_ms)+' study'),make('span','spacer'));
    const edit=make('button','btn subtle','Edit'), del=make('button','btn subtle danger','Delete');
    edit.type=del.type='button';
    edit.onclick=()=>openEditor(e);
    del.onclick=()=>{
      if(!confirm('Delete this immersion entry? This removes its time from your countdown.'))return;
      if(record?.id===e.id){manuallyPaused=true;finishSession();}
      GM_deleteValue(PREFIX+e.id);historyDirty=true;renderHistory(records());updateDashboard();
    };
    parts.append(edit,del);entry.append(head,meta);if(learning)entry.append(learning);entry.append(mix,parts);return entry;

  }

  function mediaIdentity(e) {
    if(e.source==='BetterMelon'){
      const route=betterMelonRouteInfo(e.url), parsed=episodeTitle(e.title);
      const episode=route?.episode||parsed?.episode;
      if(route?.id&&episode)return 'bm:'+route.id+':'+episode;
      if(parsed)return 'bm-title:'+parsed.anime.toLowerCase()+':'+parsed.episode;
      return 'entry:'+e.id; // Unknown titles must not be combined by guesswork.
    }
    if(e.source==='YouTube'){
      const id=youtubeVideoId(e.url);
      if(id)return 'yt:'+id;
    }
    return 'entry:'+e.id;
  }
  function mergeDailySessions(rows) {
    const buckets=new Map();
    for(const row of rows){
      const key=JSON.stringify([row.e.day,mediaIdentity(row.e)]);
      if(!buckets.has(key))buckets.set(key,{key,day:row.e.day,rows:[],displayTitle:row.displayTitle,playback_ms:0,study_ms:0});
      const bucket=buckets.get(key);
      bucket.rows.push(row);
      bucket.playback_ms+=row.e.playback_ms;
      bucket.study_ms+=row.e.study_ms;
      if(isGenericTitle(bucket.displayTitle)&&!isGenericTitle(row.displayTitle))bucket.displayTitle=row.displayTitle;
    }
    return [...buckets.values()];
  }
  function renderDailySession(bucket,showDate=false) {
    if(bucket.rows.length===1){const {e,displayTitle}=bucket.rows[0];return renderEntry(e,displayTitle,showDate);}
    const entry=make('article','entry merged-entry'), head=make('div','entry-head');
    head.append(make('div','entry-title',bucket.displayTitle),make('span','entry-time',duration(total(bucket))));
    const current=bucket.rows.some(({e})=>record?.id===e.id);
    const date=dayDate(bucket.day).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
    const meta=make('div','entry-meta',(showDate?date+' · ':'')+bucket.rows.length+' sessions'+(current?' · Includes current session':''));
    const info=bucket.rows.map(({e})=>episodeInfoFor(e)).find(Boolean);
    const metrics=episodeMetrics(info);
    if(metrics)meta.textContent+=' · '+metrics;
    const mix=make('div','mix'),play=make('div','play'),study=make('div','study');
    play.style.width=100*bucket.playback_ms/(total(bucket)||1)+'%';
    study.style.width=100*bucket.study_ms/(total(bucket)||1)+'%';
    mix.append(play,study);
    const parts=make('div','entry-parts');
    parts.append(make('span','green',duration(bucket.playback_ms)+' playback'),make('span','amber',duration(bucket.study_ms)+' study'));
    parts.append(make('span','spacer'));
    const edit=make('button','btn subtle','Edit'), del=make('button','btn subtle danger','Delete');
    edit.type=del.type='button';
    edit.onclick=()=>openMergedEditor(bucket);
    del.onclick=()=>{
      if(!confirm('Delete this daily entry? This removes the time from all '+bucket.rows.length+' sessions.'))return;
      const items=loadMergedRecords(bucket);
      if(!items)return;
      for(const e of items)GM_deleteValue(PREFIX+e.id);
      historyDirty=true;renderHistory(records());updateDashboard();
    };
    parts.append(edit,del);
    entry.append(head,meta,mix,parts);return entry;
  }
  // Select complete daily buckets rather than individual records, so the
  // combined row, its duration and its edit/delete scope remain consistent.
  function selectHistory(entries,groups,query,source,period) {
    const normalize=value=>String(value||'').normalize('NFKC').toLowerCase();
    const tokens=normalize(query).trim().split(/\s+/).filter(Boolean);
    const active=tokens.length>0||source!=='all'||period!=='all';
    const daily=mergeDailySessions(entries.map(e=>({e,displayTitle:e.title})));
    if(!active)return {entries,groups,daily,active};
    const labels=new Map();
    for(const group of groups){
      for(const {e,displayTitle} of group.entries)
        labels.set(e.id,[group.label,group.channel?.url,displayTitle]);
    }
    const today=dayKey(),cutoff=period==='today'?today:period==='7'?dayAgo(6):period==='30'?dayAgo(29):null;
    const matching=daily.filter(bucket=>{
      const e=bucket.rows[0].e;
      if(source!=='all'&&e.source!==source)return false;
      if(cutoff&&(bucket.day<cutoff||bucket.day>today))return false;
      const searchable=normalize(bucket.rows.flatMap(({e})=>[e.title,e.source,...(labels.get(e.id)||[])]).join(' '));
      return tokens.every(token=>searchable.includes(token));
    });
    const selected=new Set(matching.flatMap(b=>b.rows.map(({e})=>e.id)));
    return {active,daily:matching,entries:entries.filter(e=>selected.has(e.id)),
      groups:groups.map(g=>({...g,entries:g.entries.filter(({e})=>selected.has(e.id))})).filter(g=>g.entries.length)};
  }
  function renderHistory(entries) {
    const list=$('history');list.replaceChildren();
    const currentChannel=readYouTubeChannel();
    const allGroups=historyGroups(entries,currentChannel?{videoId:youtubeVideoId(sourceURL()),channel:currentChannel}:null);
    const selection=selectHistory(entries,allGroups,historyQuery,historySource,historyPeriod);
    const {groups,daily,active}=selection;
    const hasRecords=entries.length>0;
    entries=selection.entries;
    $('history-clear').hidden=!active;
    $('history-summary').hidden=!active;
    set('history-summary',active?daily.length+' matching daily '+(daily.length===1?'entry':'entries')+' · '+duration(sum(entries)):'');
    if(!entries.length){
      list.append(make('div','empty',hasRecords?'No matching sessions. Try clearing the filters.':'No sessions yet. Start watching to record your first entry.'));
      $('more').hidden=true;return;
    }
    if(historyMode==='date'){
      let lastDay=null;
      for(const bucket of daily.slice(0,historyLimit)){
        if(bucket.day!==lastDay){
          const row=make('div','day');
          row.append(make('span','',bucket.day===dayKey()?'Today, '+dayDate(bucket.day).toLocaleDateString('en-GB',{day:'numeric',month:'long'}):dayDate(bucket.day).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'})),
            make('span','green',duration(sum(entries.filter(x=>x.day===bucket.day)))));
          list.append(row);lastDay=bucket.day;
        }
        list.append(renderDailySession(bucket));
      }
      $('more').hidden=daily.length<=historyLimit;
      $('more').textContent='Show more entries';
      return;
    }
    const live=liveEpisodeDetails();
    for(const [i,group] of groups.slice(0,historyLimit).entries()){
      const details=make('details','anime-group'), summary=make('summary',''), head=make('span','group-head');
      const play=group.entries.reduce((n,{e})=>n+e.playback_ms,0), study=group.entries.reduce((n,{e})=>n+e.study_ms,0);
      head.append(make('span','entry-title',group.label),make('span','entry-time',duration(play+study)));
      const meta=make('div','group-summary');
      meta.append(make('div','entry-meta',group.entries.length+' '+(group.entries.length===1?'session':'sessions')));
      if(group.key.startsWith('channel:')||group.key==='source:youtube-unknown'){
        const videos=new Set(group.entries.map(({e})=>youtubeVideoId(e.url)).filter(Boolean)).size;
        const channelMeta=make('div','entry-meta','YouTube'+(videos?' · '+videos+' '+(videos===1?'video':'videos')+' tracked':''));
        if(group.channel){
          const link=make('a','mal-link','View channel ↗');link.href=group.channel.url;link.target='_blank';link.rel='noopener noreferrer';
          link.onclick=e=>e.stopPropagation();
          channelMeta.append(make('span','',' · '),link);
        }
        meta.append(channelMeta);
      }
      const overview=groupOverview(group,live);if(overview)meta.append(overview);
      const mix=make('div','mix'), p=make('div','play'), q=make('div','study');
      p.style.width=100*play/(play+study||1)+'%';q.style.width=100*study/(play+study||1)+'%';mix.append(p,q);
      const parts=make('div','entry-parts');
      parts.append(make('span','green',duration(play)+' playback'),make('span','amber',duration(study)+' study'));
      meta.append(mix,parts);summary.append(head,meta);
      const body=make('div','group-body');
      let populated=false;
      function populate(){
        body.replaceChildren();
        const limit=groupLimits.get(group.key)||30;
        const daily=mergeDailySessions(group.entries);
        for(const bucket of daily.slice(0,limit))body.append(renderDailySession(bucket,true));
        if(daily.length>limit){
          const older=make('button','btn','Show more entries');older.type='button';
          older.onclick=()=>{groupLimits.set(group.key,limit+30);populate();};
          body.append(older);
        }
        populated=true;
      }
      if(!expandedGroups.has(group.key))expandedGroups.set(group.key,i===0);
      details.open=expandedGroups.get(group.key);
      if(details.open)populate();
      details.ontoggle=()=>{
        if(!details.isConnected)return;
        expandedGroups.set(group.key,details.open);
        if(details.open&&!populated)populate();
      };
      details.append(summary,body);list.append(details);
    }
    $('more').hidden=groups.length<=historyLimit;
    $('more').textContent='Show more groups';
  }
  function changeHistoryFilters(){
    historyQuery=$('history-query').value||'';
    const source=$('history-source').value,period=$('history-period').value;
    historySource=['BetterMelon','YouTube','Manual'].includes(source)?source:'all';
    historyPeriod=['today','7','30'].includes(period)?period:'all';
    historyLimit=30;groupLimits.clear();expandedGroups.clear();
    historyDirty=true;renderHistory(records());
  }
  $('history-query').oninput=changeHistoryFilters;
  $('history-source').onchange=changeHistoryFilters;
  $('history-period').onchange=changeHistoryFilters;
  $('history-clear').onclick=()=>{
    $('history-query').value='';$('history-source').value='all';$('history-period').value='all';
    changeHistoryFilters();
  };
  $('history-mode').onchange=()=>{historyMode=$('history-mode').value;historyLimit=30;renderHistory(records());historyDirty=true;};
  $('more').onclick=()=>{historyLimit+=30;renderHistory(records());historyDirty=true;};
  function loadMergedRecords(bucket){
    const ids=bucket.rows.map(({e})=>e.id);
    if(record&&ids.includes(record.id)){
      manuallyPaused=true;settle(Date.now());previousKind=null;finishSession();
    }
    const items=ids.map(id=>GM_getValue(PREFIX+id,null));
    if(items.some(e=>!e || e.day!==bucket.day || mediaIdentity(e)!==mediaIdentity(bucket.rows[0].e))){
      set('message','This daily entry changed in another tab. Refreshing history.');
      historyDirty=true;updateDashboard();return null;
    }
    return items;
  }
  function openMergedEditor(bucket){
    const items=loadMergedRecords(bucket);
    if(!items)return;
    const first=items.reduce((a,b)=>a.started_at<=b.started_at?a:b);
    const named=items.find(e=>!isGenericTitle(e.title))||first;
    const aggregate={...first,title:named.title,ended_at:items.reduce((last,e)=>e.ended_at>last?e.ended_at:last,first.ended_at),
      playback_ms:items.reduce((n,e)=>n+e.playback_ms,0),study_ms:items.reduce((n,e)=>n+e.study_ms,0)};
    const info=items.map(episodeInfoFor).find(Boolean);
    if(info)aggregate.episode_info=info;
    const channels=[...new Map(items.map(youtubeChannelFor).filter(Boolean).map(x=>[x.url,x])).values()];
    if(channels.length===1)aggregate.youtube_channel=channels[0];
    editGroup={items,aggregate};populateEditor(aggregate);
    $('editor-title').textContent='Edit combined daily entry';
  }
  function openEditor(e=null){
    editGroup=null;
    // Get the newest checkpoint and pause the currently edited session.
    if(e&&record?.id===e.id){
      settle(Date.now());previousKind=null;manuallyPaused=true;releaseLease();saveRecord(true);
      if(record?.id===e.id)e={...record};
      else {set('message','This entry changed in another tab. Refreshing history.');historyDirty=true;updateDashboard();return;}
    }
    if(e){
      const latest=GM_getValue(PREFIX+e.id,null);
      if(!latest){set('message','This entry no longer exists. Refreshing history.');historyDirty=true;updateDashboard();return;}
      e=latest;
    }
    populateEditor(e);
  }
  function populateEditor(e){
    editFingerprint=recordFingerprint(e);
    editId=e?.id||null;
    $('editor-title').textContent=e?'Edit immersion':'Add immersion';
    $('edit-title').value=e?.title||'';
    const start=e?new Date(e.started_at):new Date();
    $('edit-date').value=e?.day||dayKey(start);
    $('edit-time').value=pad(start.getHours())+':'+pad(start.getMinutes());
    $('edit-play').value=e? +(e.playback_ms/60000).toFixed(5):0;
    $('edit-study').value=e? +(e.study_ms/60000).toFixed(5):0;
    $('edit-error').textContent='';$('editor').hidden=false;$('edit-title').focus();
  }
  $('add').onclick=()=>openEditor();
  $('cancel-edit').onclick=()=>{$('editor').hidden=true;editId=null;editFingerprint=null;editGroup=null;historyDirty=true;updateDashboard();};
  $('entry-form').onsubmit=e=>{
    e.preventDefault();
    const title=$('edit-title').value.trim(), date=$('edit-date').value, time=$('edit-time').value;
    const playback_ms=Math.round(Number($('edit-play').value)*60000), study_ms=Math.round(Number($('edit-study').value)*60000);
    const start=new Date(date+'T'+time+':00');
    if(!title||!Number.isFinite(start.getTime())||start.getTime()>Date.now()+60000||!Number.isFinite(playback_ms)||!Number.isFinite(study_ms)||playback_ms<0||study_ms<0||playback_ms+study_ms<=0||playback_ms+study_ms>86400000){
      set('edit-error','Enter a valid date, title and positive duration (up to 24 hours).');return;
    }
    const prior=editGroup?editGroup.aggregate:editId?GM_getValue(PREFIX+editId,null):null;
    const changed=editGroup?editGroup.items.some(e=>recordFingerprint(GM_getValue(PREFIX+e.id,null))!==recordFingerprint(e))
      : editId&&(!prior||recordFingerprint(prior)!==editFingerprint);
    if(changed){
      set('edit-error','This entry changed in another tab. Cancel and reopen it before editing.');return;
    }
    const sameStart=prior&&prior.day===date&&pad(new Date(prior.started_at).getHours())+':'+pad(new Date(prior.started_at).getMinutes())===time;
    const started_at=sameStart?prior.started_at:start.toISOString();
    const unchangedDuration=prior&&Math.abs(total(prior)-playback_ms-study_ms)<2;
    const updated={id:prior?.id||makeId(),title,source:prior?.source||'Manual',url:prior?.url||'',day:date,started_at,
      ended_at:sameStart&&unchangedDuration?prior.ended_at:new Date(new Date(started_at).getTime()+playback_ms+study_ms).toISOString(),playback_ms,study_ms};
    if(prior?.episode_info && prior.title===title)updated.episode_info=prior.episode_info;
    const channel=youtubeChannelFor(prior);
    if(channel)updated.youtube_channel=channel;
    GM_setValue(PREFIX+updated.id,updated);
    if(editGroup)for(const item of editGroup.items)if(item.id!==updated.id)GM_deleteValue(PREFIX+item.id);
    if(record?.id===updated.id){record={...updated};recordCheckpoint=recordFingerprint(updated);dirty=false;lastSave=Date.now();}
    editId=null;editFingerprint=null;editGroup=null;$('editor').hidden=true;historyDirty=true;renderHistory(records());updateDashboard();
  };
  function portable(e){
    const playback_seconds=Math.round(e.playback_ms/1000*1000)/1000,study_seconds=Math.round(e.study_ms/1000*1000)/1000;
    const info=episodeInfoFor(e),channel=youtubeChannelFor(e);
    return {id:e.id,title:e.title,source:e.source,url:e.url,day:e.day,started_at:e.started_at,ended_at:e.ended_at,playback_seconds,study_seconds,total_seconds:Math.round((playback_seconds+study_seconds)*1000)/1000,...(info?{episode_info:info}:{}),...(channel?{youtube_channel:channel}:{})};
  }
  function download(name, data, type){
    const url=URL.createObjectURL(new Blob([data],{type}));
    const a=document.createElement('a');a.href=url;a.download=name;shadow.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $('json').onclick=()=>{
    saveRecord(true);
    download('immersion-tracker-'+dayKey()+'.json',JSON.stringify({schema_version:1,goal_hours:goalHours(),daily_target_minutes:dailyTargetMinutes(),exported_at:new Date().toISOString(),entries:records().map(portable)},null,2),'application/json');
  };
  function csvCell(v){
    let s=String(v??'');
    // Protect spreadsheet applications from interpreting data as formulas.
    if(typeof v==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  $('csv').onclick=()=>{
    saveRecord(true);
    const columns=['id','title','source','url','day','started_at','ended_at','playback_seconds','study_seconds','total_seconds','channel_name','channel_url'];
    const lines=[columns.join(','),...records().map(portable).map(e=>columns.map(k=>csvCell(k==='channel_name'?e.youtube_channel?.name:k==='channel_url'?e.youtube_channel?.url:e[k])).join(','))];
    download('immersion-tracker-'+dayKey()+'.csv','\uFEFF'+lines.join('\r\n'),'text/csv;charset=utf-8');
  };
  $('import').onclick=()=>$('import-file').click();
  $('import-file').onchange=async()=>{
    const file=$('import-file').files[0];$('import-file').value='';
    if(!file)return;
    try{
      if(file.size>25*1024*1024)throw new Error('File is too large.');
      const data=JSON.parse(await file.text());
      if(data.schema_version!==1||!Array.isArray(data.entries)||data.entries.length>100000)throw new Error('Choose a valid Immersion Tracker or legacy Project 1400 JSON export.');
      let added=0,skipped=0;
      const staged=[],seen=new Set();
      for(const e of data.entries){
        const play=e.playback_seconds,study=e.study_seconds,start=new Date(e.started_at),end=new Date(e.ended_at);
        if(typeof e.id!=='string'||!/^[a-z0-9-]{1,100}$/i.test(e.id)||typeof e.title!=='string'||!e.title.trim()||
          !Number.isFinite(play)||!Number.isFinite(study)||play<0||study<0||play+study<=0||play+study>86400||
          !Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<start){
          throw new Error('Invalid session in backup; nothing imported.');
        }
        if(GM_getValue(PREFIX+e.id,null)||record?.id===e.id||seen.has(e.id)){skipped++;continue;}
        let url='';try{const u=new URL(e.url);if(u.protocol==='https:'&&/(^|\.)(youtube\.com|bettermelon\.ru)$/.test(u.hostname))url=u.href.slice(0,1000);}catch{}
        const day=typeof e.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(e.day)&&Number.isFinite(dayDate(e.day).getTime())?e.day:dayKey(start);
        seen.add(e.id);
        const imported={id:e.id,title:e.title.trim().slice(0,240),source:['YouTube','BetterMelon','Manual'].includes(e.source)?e.source:'Manual',url,day,
          started_at:start.toISOString(),ended_at:end.toISOString(),playback_ms:Math.round(play*1000),study_ms:Math.round(study*1000)};
        const info=episodeInfoFor({...imported,episode_info:e.episode_info});
        if(info)imported.episode_info=info;
        const channel=youtubeChannelFor({...imported,youtube_channel:e.youtube_channel});
        if(channel)imported.youtube_channel=channel;
        staged.push(imported);
      }
      for(const e of staged){GM_setValue(PREFIX+e.id,e);added++;}
      const goalNote=validGoalHours(data.goal_hours)&&Number(data.goal_hours)!==goalHours()
        ? ' Backup goal: '+Number(data.goal_hours).toLocaleString('en-GB')+'h (current goal retained).':'';
      const dailyNote=validDailyMinutes(data.daily_target_minutes)&&Number(data.daily_target_minutes)!==dailyTargetMinutes()
        ? ' Backup daily target: '+data.daily_target_minutes+' min (current target retained).':'';
      set('message','Imported '+added+' entries; '+skipped+' duplicates skipped.'+goalNote+dailyNote);historyDirty=true;renderHistory(records());updateDashboard();
    }catch(err){set('message','Import failed: '+err.message);}
  };

  GM_registerMenuCommand(APP_NAME + ' — Dashboard',openDashboard);
  GM_registerMenuCommand(APP_NAME + ' — Pause / resume',toggleTracking);
  GM_registerMenuCommand(APP_NAME + ' — Diagnostics', () => { tick(); alert(diagnosticText()); });
  observeActivity(document);
  document.addEventListener('visibilitychange',()=>{
    tick();saveRecord(true);
  });
  document.addEventListener('fullscreenchange',()=>tick());
  window.addEventListener('resize',()=>tick());
  window.addEventListener('pagehide',()=>{settle(Date.now());previousKind=null;saveRecord(true);releaseLease();});
  window.addEventListener('pageshow',()=>{lastTick=Date.now();previousKind=null;tick();});
  // YouTube SPA navigation is also detected by the URL check in tick().
  document.addEventListener('yt-navigate-finish',()=>tick());
  setInterval(tick,500);
  tick();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, {once:true});
  } else {
    start();
  }
})();

