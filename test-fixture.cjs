'use strict';

const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const WATCH_URL = 'https://bettermelon.ru/watch/123/1';
const YOUTUBE_URL = 'https://www.youtube.com/watch?v=test';
const SETTINGS_KEY = 'p1400.settings.v1';
const ENTRY_PREFIX = 'p1400.entry.';

// The userscript must remain directly installable without a build step. Expose
// its closure only inside the VM and intercept downloads in the test harness.
function instrumentScript() {
  const original = fs.readFileSync(path.join(__dirname, 'migaku-immersion-tracker.user.js'), 'utf8');
  const tickMarker = '  setInterval(tick,500);';
  const downloadMarker = '  function download(name, data, type){';
  for (const marker of [tickMarker, downloadMarker]) {
    if (original.split(marker).length !== 2) throw new Error('Userscript test seam changed: ' + marker);
  }
  return original
    .replace(downloadMarker, downloadMarker + 'globalThis.testDownload={name,data,type};return;')
    .replace(tickMarker, `globalThis.testApi = {
      tick, toggleTracking, records, saveRecord, openDashboard, finishSession,
      releaseLease, clock, duration, portable, updateDashboard, goalHours, dailyTargetMinutes,
      titleFor, historyGroups, readYouTubeChannel, youtubeChannelFor, cleanYouTubeChannel, renderHistory, mergeDailySessions, readBetterMelonDetails, episodeInfoFor,
      matchMalAnime, cleanMalInfo, requestMal, cachedMal, openEditor,
      getField: $, getDownload: () => globalThis.testDownload,
      get state() {
        return { previousKind, stateLabel, record, migakuStatus, manuallyPaused,
          armed, lastFinishedMs, playerScan, dashboardOpen };
      },
      get counter() { return counter; },
      get dashboardButton() { return dashboardButton; },
      get settings() { return settings; }
    };`);
}
const script = instrumentScript();

// Minimal DOM double. It models only the surfaces used by this userscript;
// the tests do not claim to exercise real rendering, layout or browser events.
class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.style = { setProperty(key, value) { this[key] = value; } };
    this.hidden = false;
    this.textContent = '';
    this.className = '';
    this.offsetWidth = 110;
    this.offsetHeight = 32;
    this.classList = { toggle() {}, contains: () => true };
    this.attributes = {};
    this.isConnected = true;
  }
  append(...elements) {
    this.children.push(...elements);
    for (const element of elements) element.parentNode = this;
  }
  appendChild(element) { this.append(element); return element; }
  replaceChildren(...elements) {
    for (const child of this.children) child.isConnected = false;
    this.children = [];
    this.append(...elements);
  }
  addEventListener() {}
  querySelector(selector) { return this['q' + selector] ||= new FakeElement(); }
  querySelectorAll() { return []; }
  setAttribute(key, value) { this.attributes[key] = value; }
  getAttribute(key) { return this.attributes[key] ?? null; }
  hasAttribute(key) { return key in this.attributes; }
  getRootNode() { return { host: this.rootHost || null }; }
  getBoundingClientRect() { return { left:30, top:40, width:850, height:480 }; }
  contains() { return false; }
  focus() {}
  attachShadow() {
    const root = new FakeElement();
    const ids = new Map();
    root.getElementById = id => {
      if (!ids.has(id)) {
        const element = new FakeElement();
        if (id === 'editor' || id === 'more') element.hidden = true;
        ids.set(id, element);
      }
      return ids.get(id);
    };
    return root;
  }
}

function createHarness({
  url = WATCH_URL,
  storage = new Map(),
  migaku = 'active',
  time = '2026-12-29T09:00:00Z'
} = {}) {
  const windowListeners = new Map();
  const location = new URL(url);
  let now = Date.parse(time);
  let migakuMode = migaku;
  let playerMode = 'top';
  let ad = false;

  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const media = Object.assign(new FakeElement('video'), {
    paused:true, ended:false, currentTime:0, readyState:4, seeking:false,
    currentSrc:'blob:fixture', closest:() => null
  });
  const document = Object.assign(new FakeElement('document'), {
    title: location.hostname.includes('youtube') ? 'Japanese vlog - YouTube' : 'Example Anime - Episode 1 - BetterMelon',
    visibilityState:'visible', documentElement:new FakeElement('html'),
    activeElement:new FakeElement(), fullscreenElement:null,
    createElement: tag => new FakeElement(tag)
  });
  const shadowPlayer = new FakeElement('media-player');
  shadowPlayer.shadowRoot = {
    host:shadowPlayer, querySelectorAll: q => q === 'video' && playerMode === 'shadow' ? [media] : []
  };
  const inaccessibleFrame = new FakeElement('iframe');
  inaccessibleFrame.contentDocument = null;
  document.querySelectorAll = q => {
    if (q === 'video' && playerMode === 'top') return [media];
    if (q === 'iframe' && playerMode === 'iframe') return [inaccessibleFrame];
    if (q === '*' && playerMode === 'shadow') return [shadowPlayer];
    return [];
  };
  document.querySelector = q => q.includes('ad-showing') && ad ? new FakeElement() : null;

  const host = new FakeElement();
  const control = new FakeElement();
  const options = new FakeElement();
  const enable = new FakeElement('button');
  const legacy = new FakeElement('span');
  const loader = new FakeElement();
  for (const el of [host, control, options, enable, legacy, loader]) el.ownerDocument = document;
  for (const el of [control, options, enable]) el.rootHost = host;
  control.textContent = 'Generate subtitles';
  enable.textContent = 'Enable Migaku';
  enable.setAttribute('aria-label', 'Enable Migaku');
  host.shadowRoot = {
    querySelectorAll(q) {
      if (q.startsWith('button')) return migakuMode === 'disabled' ? [enable] : [];
      if (q.startsWith('.ToolbarVideoOptions')) return migakuMode === 'options' ? [options] : [];
      if (q === '.Toolbar__control__item' && ['active','hidden','disabled'].includes(migakuMode)) return [control];
      return [];
    }
  };
  document.getElementById = id => {
    host.hidden = migakuMode === 'hidden';
    if (id === 'MigakuShadowDom') {
      return ['missing','legacy','legacy-off','legacy-loading'].includes(migakuMode) ? null : host;
    }
    if (id === 'migaku-toolbar-lsp-selected' && migakuMode.startsWith('legacy')) {
      legacy.setAttribute('data-lang', migakuMode === 'legacy-off' ? 'disabled' : 'ja');
      return legacy;
    }
    return id === 'migaku-toolbar-loading' && migakuMode === 'legacy-loading' ? loader : null;
  };

  const sandbox = {
    document, location, URL, URLSearchParams, Date:FakeDate, console,
    innerWidth:1200, innerHeight:800, AbortController, Blob,
    GM_getValue:(key, fallback) => storage.has(key) ? structuredClone(storage.get(key)) : fallback,
    GM_setValue:(key, value) => storage.set(key, structuredClone(value)),
    GM_deleteValue:key => storage.delete(key),
    GM_listValues:() => [...storage.keys()],
    GM_registerMenuCommand() {}, setInterval() {}, setTimeout() {},
    addEventListener(type, fn, options) {
      const listeners = windowListeners.get(type) || [];
      listeners.push({ fn, options });
      windowListeners.set(type, listeners);
    },
    confirm:() => true, crypto:webcrypto,
    getComputedStyle:() => ({display:'block',visibility:'visible'})
  };
  sandbox.window = sandbox;
  document.defaultView = sandbox;
  media.ownerDocument = document;
  vm.createContext(sandbox);
  vm.runInContext('document.defaultView=window', sandbox);
  vm.runInContext(script, sandbox);
  const api = sandbox.testApi;

  function advance(ms) {
    for (let elapsed = 0; elapsed < ms; elapsed += 500) {
      now += 500;
      if (!media.paused && !media.ended && !media.seeking && media.readyState >= 2) media.currentTime += 0.5;
      api.tick();
    }
  }
  function dispatch(type, target = 'counter', extra = {}) {
    const targetElement = target === 'dashboard' ? api.dashboardButton : target === 'counter' ? api.counter : media;
    const event = {
      type, button:0, pointerId:1, isPrimary:true, clientX:50, clientY:60, detail:1,
      cancelable:true, defaultPrevented:false, stopped:false,
      composedPath: () => [targetElement, document],
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
      ...extra
    };
    for (const listener of windowListeners.get(type) || []) {
      if (event.stopped) break;
      listener.fn(event);
    }
    return event;
  }
  return {
    api, media, document, storage, location, advance, dispatch,
    now: () => now,
    setMigaku: value => { migakuMode = value; },
    setPlayer: value => { playerMode = value; },
    setAd: value => { ad = value; },
    setMalRequest: fn => { sandbox.GM_xmlhttpRequest = fn; },
    play() { media.paused = false; api.tick(); },
    pause() { media.paused = true; api.tick(); },
    click(target = 'counter') {
      return ['pointerdown','mousedown','pointerup','mouseup','click'].map(type => dispatch(type, target));
    },
    field: id => api.getField(id),
    saveGoal(value) {
      api.getField('goal-hours').value = value;
      api.getField('save-goal').onclick();
    }
  };
}

function session(id, {
  title = 'Example Anime - Episode 1', source = 'BetterMelon', url = WATCH_URL,
  day = '2026-12-29', start = day+'T09:00:00Z', end = day+'T09:05:00Z',
  playbackMs = 60000, studyMs = 0, episodeInfo, youtubeChannel
} = {}) {
  return { id, title, source, url, day, started_at:start, ended_at:end,
    playback_ms:playbackMs, study_ms:studyMs, ...(episodeInfo ? {episode_info:episodeInfo} : {}), ...(youtubeChannel ? {youtube_channel:youtubeChannel} : {}) };
}
function sessionStore(entries, settings) {
  return new Map([
    ...(settings ? [[SETTINGS_KEY, settings]] : []),
    ...entries.map(entry => [ENTRY_PREFIX + entry.id, entry])
  ]);
}

// Attach small synthetic nodes shaped like BetterMelon's watch-page DOM.
function attachEpisodeCard(harness, {
  title = 'Example Anime', heading = '1. Pilot', showCard = true,
  tooltip = 'Example Anime - Episode 1', poster = true,
  metrics = [
    ['Difficulty','Easy'], ['Word count','1,522'], ['Unique words 364 once','588'],
    ['Speech duration','13min'], ['Speech speed','333']
  ]
} = {}) {
  const { document } = harness;
  document.title = 'bettermelon';
  const baseAll = document.querySelectorAll, baseOne = document.querySelector;
  const rows = metrics.map(([label,value]) => ({
    children: [{tagName:'SPAN',textContent:label}, {tagName:'SPAN',textContent:value}]
  }));
  const card = {
    querySelector: () => ({getAttribute: () => title}),
    childNodes: [{nodeType:3,textContent:heading}],
    closest: () => ({querySelectorAll: () => rows})
  };
  const thumbnail = '/_next/image?url=https%3A%2F%2Fmedia.kitsu.app%2Fepisodes%2Fthumbnails%2F123%2Foriginal.jpg&w=3840&q=75';
  document.querySelectorAll = q => {
    if (q === '[data-slot="card-header"] [data-slot="card-title"]') return showCard ? [card] : [];
    if (q === '[data-media-player] .vds-slider-chapter-title') return tooltip ? [{textContent:tooltip}] : [];
    return baseAll(q);
  };
  document.querySelector = q => q === '[data-media-player] img.vds-poster'
    ? (poster ? {getAttribute:() => thumbnail} : null) : baseOne(q);
}

// Watch/Shorts DOM double exposing the active video ID and its owner link.
function attachYouTubeOwner(harness, {
  videoId=harness.location.searchParams.get('v')||harness.location.pathname.split('/').at(-1),
  name='Japanese Vlogs', href='/@JapaneseVlogs', shorts=false
}={}) {
  const {document}=harness;
  const baseAll=document.querySelectorAll;
  const root={
    getAttribute:key=>key==='video-id'?videoId:null,
    querySelectorAll:()=>[{textContent:name,getAttribute:key=>key==='href'?href:null}]
  };
  document.querySelectorAll=q=>q===(shorts?'ytd-reel-video-renderer[is-active], ytm-reel-item-renderer[is-active]':
    'ytd-watch-flexy, ytm-watch, ytm-watch-page')?[root]:baseAll(q);
}
const plain = value => JSON.parse(JSON.stringify(value));
module.exports = { createHarness, session, sessionStore, attachEpisodeCard, attachYouTubeOwner, plain, WATCH_URL, YOUTUBE_URL, SETTINGS_KEY, ENTRY_PREFIX };
