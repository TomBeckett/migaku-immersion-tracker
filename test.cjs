'use strict';

process.env.TZ = 'UTC';
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, session, sessionStore, attachEpisodeCard, attachYouTubeOwner, plain,
  WATCH_URL, YOUTUBE_URL, SETTINGS_KEY, ENTRY_PREFIX } = require('./test-fixture.cjs');

describe('Immersion timing', () => {
  test('counts actual playback and engaged study time separately', () => {
    // Arrange
    const h = createHarness();

    // Act
    h.play();
    h.advance(20 * 60_000);
    h.pause();
    for (let i = 0; i < 4; i++) {
      h.advance(5 * 60_000);
      if (i !== 3) { h.advance(500); h.api.toggleTracking(); }
    }
    h.api.saveRecord(true);

    // Assert
    const entries = h.api.records();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].playback_ms, 1_200_000);
    assert.ok(Math.abs(entries[0].study_ms - 1_200_000) <= 2000);
    assert.ok(Math.abs(entries[0].playback_ms + entries[0].study_ms - 2_400_000) <= 2000);
  });

  test('stops an inactive study pause and resumes only on interaction', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(2000); h.pause();

    // Act
    h.advance(301_000);
    const atIdle = h.api.state.record.study_ms;
    h.advance(5000);
    const afterIdle = h.api.state.record.study_ms;
    h.api.toggleTracking();
    h.advance(5000);

    // Assert
    assert.equal(afterIdle, atIdle);
    assert.equal(h.api.state.record.study_ms, atIdle + 5000);
  });

  test('independent manual pause does not change the video', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(2000); h.pause(); h.advance(1000);
    const before = h.api.state.record.study_ms;

    // Act
    h.api.toggleTracking(); h.advance(5000);
    const pausedAt = h.api.state.record.study_ms;
    h.api.toggleTracking(); h.advance(5000);

    // Assert
    assert.equal(pausedAt, before);
    assert.equal(h.api.state.record.study_ms, before + 5000);
    assert.equal(h.media.paused, true);
  });

  test('does not track hidden tabs', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000);
    const before = h.api.state.record.playback_ms;

    // Act
    h.document.visibilityState = 'hidden'; h.api.tick(); h.advance(5000);
    const hiddenAt = h.api.state.record.playback_ms;
    h.document.visibilityState = 'visible'; h.api.tick(); h.advance(5000);

    // Assert
    assert.equal(hiddenAt, before);
    assert.equal(h.api.state.record.playback_ms, before + 5000);
  });

  test('does not count buffering', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000);
    const before = h.api.state.record.playback_ms;

    // Act
    h.media.readyState = 1; h.api.tick(); h.advance(5000);
    const stalledAt = h.api.state.record.playback_ms;
    h.media.readyState = 4; h.api.tick(); h.advance(5000);

    // Assert
    assert.equal(stalledAt, before);
    assert.ok(h.api.state.record.playback_ms > before);
  });

  test('finishes on ended video and starts a new session on replay', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000);

    // Act
    h.media.ended = true; h.media.paused = true; h.api.tick();
    const finished = h.api.state;
    h.media.ended = false; h.play(); h.advance(5000);

    // Assert
    assert.equal(finished.record, null);
    assert.ok(finished.lastFinishedMs > 0);
    assert.equal(h.api.records().length, 2);
  });

  test('navigation separates episodes and persistence survives reload', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000);

    // Act
    h.location.pathname = '/watch/123/2';
    h.document.title = 'Example Anime - Episode 2 - BetterMelon';
    h.api.tick(); h.advance(5000); h.api.saveRecord(true);
    const reloaded = createHarness({url:h.location.href,storage:h.storage});

    // Assert
    const entries = reloaded.api.records();
    assert.equal(entries.length, 2);
    assert.equal(entries[0].title, 'Example Anime - Episode 2');
    assert.equal(entries[1].title, 'Example Anime - Episode 1');
  });

  test('midnight splits sessions without losing elapsed time', () => {
    // Arrange
    const h = createHarness({time:'2026-12-29T23:59:58Z'});

    // Act
    h.play(); h.advance(5000); h.api.saveRecord(true);

    // Assert
    const entries = h.api.records();
    assert.deepEqual(plain(entries.map(e=>e.day)), ['2026-12-30','2026-12-29']);
    assert.equal(entries.reduce((n,e)=>n+e.playback_ms+e.study_ms,0),5000);
  });

  test('exports accurate duration fields and formatting', () => {
    // Arrange
    const {api} = createHarness();
    const entry = session('export',{playbackMs:1200000,studyMs:1200000});

    // Act
    const exported = api.portable(entry);

    // Assert
    assert.equal(exported.total_seconds,exported.playback_seconds+exported.study_seconds);
    assert.equal(api.clock(2400000),'00:40:00');
    assert.equal(api.duration(2400000),'40m 00s');
  });
});

describe('Migaku and video eligibility', () => {
  for (const mode of ['missing','host-only','hidden','disabled','legacy-off','legacy-loading']) {
    test('fails closed when Migaku is '+mode, () => {
      // Arrange
      const h = createHarness({migaku:mode,storage:sessionStore([],{youtubeAuto:true})});

      // Act
      h.play(); h.api.toggleTracking(); h.advance(5000);

      // Assert
      assert.equal(h.api.state.record,null);
      assert.equal(h.api.state.migakuStatus.active,false);
      assert.match(h.api.state.stateLabel,/Migaku inactive/);
    });
  }

  for (const mode of ['active','legacy','options']) {
    test('accepts active Migaku controls: '+mode, () => {
      // Arrange
      const h = createHarness({migaku:mode});

      // Act
      h.play(); h.advance(5000);

      // Assert
      assert.equal(h.api.state.record.playback_ms,5000);
      assert.equal(h.api.state.migakuStatus.active,true);
    });
  }

  test('disabling Migaku pauses playback and re-enabling resumes', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000);

    // Act
    h.setMigaku('host-only'); h.advance(5000);
    h.api.toggleTracking(); h.advance(5000);
    const inactiveAt=h.api.state.record.playback_ms;
    h.setMigaku('active'); h.api.tick(); h.advance(5000);

    // Assert
    assert.equal(inactiveAt,5000);
    assert.equal(h.api.state.record.playback_ms,10000);
  });

  test('disabling Migaku pauses study and never overrides a manual pause', () => {
    // Arrange
    const h = createHarness();
    h.play(); h.advance(5000); h.pause(); h.advance(5000);

    // Act
    h.setMigaku('missing'); h.advance(5000);
    const inactiveAt=h.api.state.record.study_ms;
    h.setMigaku('active'); h.api.tick(); h.advance(5000);
    h.api.toggleTracking();
    h.setMigaku('missing'); h.advance(1000);
    h.setMigaku('active'); h.api.tick(); h.advance(5000);
    const manuallyPausedAt=h.api.state.record.study_ms;
    h.api.toggleTracking();h.advance(5000);

    // Assert
    assert.equal(inactiveAt,5000);
    assert.equal(manuallyPausedAt,10000);
    assert.equal(h.api.state.record.study_ms,15000);
  });

  test('YouTube requires Migaku and excludes advertisements', () => {
    // Arrange
    const h = createHarness({url:YOUTUBE_URL,migaku:'missing'});

    // Act
    h.play(); h.api.toggleTracking(); h.advance(5000);
    const inactive=h.api.state.record;
    h.setMigaku('active');h.api.tick();h.advance(10000);
    h.setAd(true);h.api.tick();h.advance(5000);

    // Assert
    assert.equal(inactive,null);
    assert.equal(h.api.state.record.playback_ms,10000);
  });

  test('BetterMelon previews are excluded outside watch pages', () => {
    // Arrange
    const h = createHarness({url:'https://bettermelon.ru/'});

    // Act
    h.play(); h.advance(6000);
    const preview=h.api.state.record;
    const hidden=h.api.counter.hidden;
    h.location.pathname='/watch/123/1';h.api.tick();h.advance(6000);

    // Assert
    assert.equal(preview,null);
    assert.equal(hidden,true);
    assert.equal(h.api.state.record.playback_ms,6000);
  });

  test('recognises a watch URL with Migaku adapter and WindowProxy wrapper', () => {
    // Arrange
    const h=createHarness({url:WATCH_URL+'?t=878#mgk=.youtube.com/watch/'});
    h.document.defaultView={getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),frameElement:null};

    // Act
    h.play();h.advance(7000);

    // Assert
    assert.equal(h.api.state.record.playback_ms,7000);
    assert.equal(h.api.counter.hidden,false);
    assert.ok(h.api.state.playerScan.videos>0);
  });

  test('shows a no-video fallback instead of counting an inaccessible iframe', () => {
    // Arrange
    const h=createHarness();

    // Act
    h.setPlayer('none');h.api.tick();h.advance(5000);
    const fallback=h.api.counter.querySelector('.migaku-lock').textContent;
    const hidden=h.api.counter.hidden;
    const diagnostic=h.api.counter.title;
    h.setPlayer('iframe');h.advance(2000);

    // Assert
    assert.equal(fallback,'No video');
    assert.equal(hidden,false);
    assert.match(diagnostic,/Player: not found/);
    assert.equal(h.api.state.playerScan.inaccessibleFrames,1);
    assert.equal(h.api.state.record,null);
  });

  test('tracks open-shadow-root video only while Migaku stays active', () => {
    // Arrange
    const h=createHarness();
    h.setPlayer('shadow');

    // Act
    h.play();h.advance(7000);
    const before=h.api.state.record.playback_ms;
    h.setMigaku('missing');h.advance(5000);

    // Assert
    assert.ok(before>0);
    assert.equal(h.api.state.playerScan.shadowRoots,1);
    assert.equal(h.api.state.record.playback_ms,before);
  });
});

describe('Counter and dashboard interactions', () => {
  test('consumes a full counter gesture exactly once without playing the video', () => {
    // Arrange
    const h=createHarness();
    h.play();h.advance(5000);h.pause();h.advance(1000);

    // Act
    const events=h.click();
    const paused=h.api.state.manuallyPaused;
    const atPause=h.api.state.record.study_ms;
    h.advance(3000);
    const stoppedAt=h.api.state.record.study_ms;
    h.click();h.advance(3000);

    // Assert
    assert.ok(events.every(e=>e.stopped&&e.defaultPrevented));
    assert.equal(paused,true);
    assert.equal(stoppedAt,atPause);
    assert.equal(h.api.state.manuallyPaused,false);
    assert.equal(h.media.paused,true);
    assert.equal(h.api.state.record.study_ms,atPause+3000);
  });

  test('leaves ordinary video clicks alone after counter interaction', () => {
    // Arrange
    const h=createHarness();
    h.play();h.advance(2000);h.click();

    // Act
    const events=h.click('video');

    // Assert
    assert.ok(events.every(e=>!e.stopped));
  });

  test('dragging outside counter captures release, saves position and does not toggle', () => {
    // Arrange
    const h=createHarness();
    h.play();h.advance(2000);

    // Act
    h.dispatch('pointerdown');
    const move=h.dispatch('pointermove','video',{clientX:100,clientY:92});
    const up=h.dispatch('pointerup','video',{clientX:100,clientY:92});
    const click=h.dispatch('click','video',{clientX:100,clientY:92});

    // Assert
    assert.ok([move,up,click].every(e=>e.stopped));
    assert.equal(h.api.state.manuallyPaused,false);
    assert.ok(h.storage.has('p1400.position.v1'));
  });

  test('keyboard activation toggles while Tab remains available', () => {
    // Arrange
    const h=createHarness();
    h.play();h.advance(2000);

    // Act
    const key=h.dispatch('keydown','counter',{key:' ',repeat:false});
    const up=h.dispatch('keyup','counter',{key:' '});
    const tab=h.dispatch('keydown','counter',{key:'Tab'});

    // Assert
    assert.equal(key.stopped,true);
    assert.equal(up.stopped,true);
    assert.equal(tab.stopped,false);
    assert.equal(h.api.state.manuallyPaused,true);
  });

  test('right-click opens the dashboard', () => {
    // Arrange
    const h=createHarness();

    // Act
    const event=h.dispatch('contextmenu','counter',{button:2});

    // Assert
    assert.equal(event.stopped,true);
    assert.equal(h.api.state.dashboardOpen,true);
  });

  test('dashboard button opens without altering the video or timer', () => {
    // Arrange
    const h=createHarness();
    h.play();h.advance(3000);

    // Act
    const events=h.click('dashboard');

    // Assert
    assert.ok(events.every(e=>e.stopped));
    assert.equal(h.api.state.dashboardOpen,true);
    assert.equal(h.api.state.manuallyPaused,false);
    assert.equal(h.media.paused,false);
  });
});

describe('Storage and goals', () => {
  test('a second tab cannot count while another holds the lease', () => {
    // Arrange
    const h=createHarness();
    h.storage.set('p1400.lease.v1',{tab:'another',until:h.now()+10000});

    // Act
    h.play();h.advance(5000);
    const locked=h.api.state;
    h.advance(10000);

    // Assert
    assert.equal(locked.record,null);
    assert.match(locked.stateLabel,/another tab/);
    assert.ok(h.api.state.record.playback_ms>0);
  });

  for(const mode of ['edited','deleted']){
    test('does not overwrite a checkpoint '+mode+' in another tab', () => {
      // Arrange
      const h=createHarness();
      h.play();h.advance(6000);h.api.saveRecord(true);
      const id=h.api.state.record.id,key=ENTRY_PREFIX+id;
      if(mode==='edited')h.storage.set(key,{...h.storage.get(key),title:'Edited elsewhere',playback_ms:12000});
      else h.storage.delete(key);

      // Act
      h.advance(6000);h.api.saveRecord(true);
      const conflict=h.api.state;
      h.api.toggleTracking();h.advance(2000);

      // Assert
      assert.equal(conflict.record,null);
      assert.match(conflict.stateLabel,/changed in another tab/);
      if(mode==='edited')assert.equal(h.storage.get(key).title,'Edited elsewhere');
      else assert.equal(h.storage.has(key),false);
      assert.notEqual(h.api.state.record.id,id);
    });
  }

  function goalHarness(){
    return createHarness({storage:sessionStore([session('prior',{playbackMs:125*3600000})],{studyIdleMinutes:5})});
  }

  test('retains existing records and default goal after migration', () => {
    // Arrange
    const h=goalHarness();

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(h.api.goalHours(),1400);
    assert.equal(h.field('remaining').textContent,'1,275h 00m 00s');
    assert.equal(h.field('goal-display').textContent,'Goal: 1,400h');
  });

  for(const [target,remaining,percent,milestone] of [
    ['200','75h 00m 00s','62.50%','130h'],
    ['100','0h 00m 00s','100.00%','Complete'],
    ['500','375h 00m 00s','25.00%','150h']
  ]){
    test('recalculates progress when goal becomes '+target+' hours', () => {
      // Arrange
      const h=goalHarness();h.api.openDashboard();

      // Act
      h.saveGoal(target);

      // Assert
      assert.equal(h.api.goalHours(),Number(target));
      assert.equal(h.field('remaining').textContent,remaining);
      assert.equal(h.field('percent').textContent,percent);
      assert.equal(h.field('milestone').textContent,milestone);
      if(target==='100')assert.equal(h.field('projection').textContent,'Goal reached');
    });
  }

  for(const invalid of ['0','-10','abc','1.5','100001','']){
    test('rejects an invalid goal: '+JSON.stringify(invalid), () => {
      // Arrange
      const h=goalHarness();h.api.openDashboard();h.saveGoal('500');

      // Act
      h.saveGoal(invalid);

      // Assert
      assert.equal(h.api.goalHours(),500);
      assert.equal(h.api.records()[0].playback_ms,125*3600000);
    });
  }

  test('goal persists across reload and is included in JSON backups', () => {
    // Arrange
    const h=goalHarness();h.api.openDashboard();

    // Act
    h.saveGoal('500');h.field('json').onclick();
    const exported=h.api.getDownload();
    const reloaded=createHarness({storage:h.storage});reloaded.api.openDashboard();

    // Assert
    assert.equal(h.storage.get(SETTINGS_KEY).goalHours,500);
    assert.equal(reloaded.api.goalHours(),500);
    assert.equal(reloaded.field('remaining').textContent,'375h 00m 00s');
    assert.match(exported.name,/^immersion-tracker-/);
    assert.equal(JSON.parse(exported.data).goal_hours,500);
    assert.equal(JSON.parse(exported.data).schema_version,1);
    assert.equal(JSON.parse(exported.data).entries[0].id,'prior');
  });
});

describe('Anime titles and daily history', () => {
  test('reads the episode card without the timeline tooltip', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h,{tooltip:''});

    // Act
    const title=h.api.titleFor();

    // Assert
    assert.equal(title,'Example Anime - Episode 1');
  });

  test('falls back to the timeline series and episode title', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h,{showCard:false});

    // Act
    const title=h.api.titleFor();

    // Assert
    assert.equal(title,'Example Anime - Episode 1');
  });

  test('ignores an ordinary chapter title', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h,{showCard:false,tooltip:'Pilot'});

    // Act
    const title=h.api.titleFor();

    // Assert
    assert.equal(title,'bettermelon');
  });

  function historyExamples(){
    return [
      session('a'),session('b',{title:'Example Anime - Episode 2',url:'https://bettermelon.ru/watch/123/2',playbackMs:90000}),
      session('c',{title:'bettermelon',url:'https://bettermelon.ru/watch/123/3',playbackMs:30000}),
      session('d',{title:'Other Anime - Episode 1',url:'https://bettermelon.ru/watch/456/1',playbackMs:120000}),
      session('e',{title:'bettermelon',url:'https://bettermelon.ru/watch/789/1',playbackMs:20000}),
      session('f',{title:'Japanese vlog',source:'YouTube',url:YOUTUBE_URL})
    ];
  }

  test('groups anime and matches old generic titles only by known series ID', () => {
    // Arrange
    const h=createHarness();
    const entries=historyExamples();

    // Act
    const groups=h.api.historyGroups(entries);

    // Assert
    assert.deepEqual(plain(groups.map(g=>g.label)),['Example Anime','Other Anime','Unidentified anime (789)','YouTube — unidentified channel']);
    assert.deepEqual(plain(groups[0].entries.map(x=>x.displayTitle)),['Episode 1','Episode 2','Episode 3']);
    assert.equal(entries[2].title,'bettermelon');
  });

  test('anime groups show totals and retain expanded state when refreshed', () => {
    // Arrange
    const entries=historyExamples(),h=createHarness({storage:sessionStore(entries)});

    // Act
    h.api.renderHistory(entries);
    const history=h.field('history'),first=history.children[0];
    const title=first.children[0].children[0].children[0].textContent;
    const total=first.children[0].children[0].children[1].textContent;
    history.children[1].open=true;history.children[1].ontoggle();
    h.api.renderHistory(entries);

    // Assert
    assert.equal(history.children.length,4);
    assert.equal(title,'Example Anime');
    assert.equal(total,'3m 00s');
    assert.equal(history.children[0].children[1].children.length,3);
    assert.equal(history.children[1].children[1].children.length,1);
    assert.equal(history.children[1].open,true);
  });

  test('date view still shows all distinct history entries', () => {
    // Arrange
    const h=createHarness({storage:sessionStore(historyExamples())});
    h.api.openDashboard();

    // Act
    h.field('history-mode').value='date';h.field('history-mode').onchange();

    // Assert
    assert.equal(h.field('history').children.filter(e=>e.className==='entry').length,6);
    assert.equal(h.storage.get(ENTRY_PREFIX+'c').title,'bettermelon');
  });

  function dailyExamples(){
    return [
      session('first',{playbackMs:60000,studyMs:30000}),
      session('second',{playbackMs:90000,studyMs:30000}),
      session('other-episode',{title:'Example Anime - Episode 2',url:'https://bettermelon.ru/watch/123/2'}),
      session('other-day',{day:'2026-12-28'}),
      session('other-series',{title:'Another Anime - Episode 1',url:'https://bettermelon.ru/watch/456/1'})
    ];
  }

  test('merges identical episode and date while retaining other episodes and days', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});

    // Act
    const merged=h.api.mergeDailySessions(entries.map(e=>({e,displayTitle:e.title})));

    // Assert
    assert.equal(merged.length,4);
    assert.equal(merged[0].rows.length,2);
    assert.equal(merged[0].playback_ms,150000);
    assert.equal(merged[0].study_ms,60000);
    assert.equal(h.api.records().length,5);
  });

  test('renders one daily row without an additional nested session list', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});
    h.api.renderHistory(entries);

    // Act
    const merged=h.field('history').children[0].children[1].children[0];

    // Assert
    assert.equal(merged.className,'entry merged-entry');
    assert.equal(merged.children[0].children[1].textContent,'3m 30s');
    assert.equal(merged.children[1].textContent.includes('2 sessions'),true);
    assert.equal(merged.children.some(e=>e.tagName==='DETAILS'),false);
    assert.equal(merged.children[3].children[3].textContent,'Edit');
    assert.equal(merged.children[3].children[4].textContent,'Delete');
  });

  test('date view merges matching sessions without modifying backups', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});
    h.api.openDashboard();

    // Act
    h.field('history-mode').value='date';h.field('history-mode').onchange();
    h.field('json').onclick();
    const rows=h.field('history').children.filter(e=>e.tagName==='ARTICLE');

    // Assert
    assert.equal(rows.length,4);
    assert.equal(rows.filter(e=>e.className==='entry merged-entry').length,1);
    assert.equal(JSON.parse(h.api.getDownload().data).entries.length,5);
  });

  test('editing a daily row saves the combined amount without duplication', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});
    h.api.renderHistory(entries);
    const merged=h.field('history').children[0].children[1].children[0];

    // Act
    merged.children[3].children[3].onclick();
    h.field('edit-play').value=3;
    h.field('entry-form').onsubmit({preventDefault(){}});

    // Assert
    const saved=h.api.records();
    assert.equal(saved.length,4);
    const combined=saved.find(e=>e.id==='first');
    assert.equal(combined.playback_ms,180000);
    assert.equal(combined.study_ms,60000);
    assert.equal(saved.some(e=>e.id==='second'),false);
  });

  test('rejects editing a daily row if a constituent session changed elsewhere', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});
    h.api.renderHistory(entries);
    const merged=h.field('history').children[0].children[1].children[0];
    merged.children[3].children[3].onclick();
    h.storage.set(ENTRY_PREFIX+'second',{...h.storage.get(ENTRY_PREFIX+'second'),playback_ms:92000});

    // Act
    h.field('edit-play').value=3;
    h.field('entry-form').onsubmit({preventDefault(){}});

    // Assert
    assert.equal(h.api.records().length,5);
    assert.equal(h.storage.get(ENTRY_PREFIX+'second').playback_ms,92000);
    assert.match(h.field('edit-error').textContent,/changed in another tab/);
  });

  test('deleting a daily row removes only the matching sessions', () => {
    // Arrange
    const entries=dailyExamples(),h=createHarness({storage:sessionStore(entries)});
    h.api.renderHistory(entries);
    const merged=h.field('history').children[0].children[1].children[0];

    // Act
    merged.children[3].children[4].onclick();

    // Assert
    assert.deepEqual(plain(h.api.records().map(e=>e.id).sort()),['other-day','other-episode','other-series']);
  });

  test('YouTube same-video sessions merge, different videos do not', () => {
    // Arrange
    const h=createHarness();
    const entries=[
      session('a',{source:'YouTube',title:'Vlog',url:YOUTUBE_URL}),
      session('b',{source:'YouTube',title:'Vlog',url:YOUTUBE_URL+'&t=3'}),
      session('c',{source:'YouTube',title:'Vlog',url:'https://www.youtube.com/watch?v=other'})
    ];

    // Act
    const merged=h.api.mergeDailySessions(entries.map(e=>({e,displayTitle:e.title})));

    // Assert
    assert.equal(merged.length,2);
    assert.equal(merged[0].rows.length,2);
  });
});

describe('YouTube channel history', () => {
  const japanese={name:'Japanese Vlogs',url:'https://www.youtube.com/@japanesevlogs'};
  const walking={name:'Walking Tours',url:'https://www.youtube.com/@walkingtours'};
  const video=(id,channel,extra={})=>session(id,{source:'YouTube',title:'Vlog '+id,
    url:'https://www.youtube.com/watch?v='+id,youtubeChannel:channel,...extra});

  test('captures the channel from the current watch container and includes it in backups', () => {
    // Arrange
    const h=createHarness({url:YOUTUBE_URL});
    attachYouTubeOwner(h);

    // Act
    h.play();h.advance(5000);h.api.saveRecord(true);
    const record=h.api.records()[0];

    // Assert
    assert.deepEqual(plain(record.youtube_channel),japanese);
    assert.deepEqual(plain(h.api.portable(record).youtube_channel),japanese);
  });

  test('captures the owner after delayed page hydration', () => {
    // Arrange
    const h=createHarness({url:YOUTUBE_URL});
    h.play();h.advance(1000);

    // Act
    attachYouTubeOwner(h);
    h.advance(5000);h.api.saveRecord(true);

    // Assert
    assert.deepEqual(plain(h.api.records()[0].youtube_channel),japanese);
  });

  test('does not capture stale owner metadata from the previous SPA video', () => {
    // Arrange
    const h=createHarness({url:YOUTUBE_URL});
    attachYouTubeOwner(h,{videoId:'previous',name:'Previous Channel',href:'/@previous'});

    // Act
    h.play();h.advance(5000);h.api.saveRecord(true);

    // Assert
    assert.equal(h.api.readYouTubeChannel(),null);
    assert.equal(h.api.records()[0].youtube_channel,undefined);
  });

  test('captures an owner from the active matching Shorts renderer', () => {
    // Arrange
    const h=createHarness({url:'https://www.youtube.com/shorts/short123'});
    attachYouTubeOwner(h,{shorts:true});

    // Act
    h.play();h.advance(5000);h.api.saveRecord(true);

    // Assert
    assert.deepEqual(plain(h.api.records()[0].youtube_channel),japanese);
  });

  test('groups by channel and keeps distinct videos and merged daily time', () => {
    // Arrange
    const entries=[
      video('a',japanese),video('a2',japanese,{url:'https://www.youtube.com/watch?v=a'}),
      video('b',japanese),video('c',walking),video('d',null)
    ];
    const h=createHarness({storage:sessionStore(entries)});

    // Act
    const groups=h.api.historyGroups(h.api.records());
    const daily=h.api.mergeDailySessions(groups[0].entries);

    // Assert
    assert.deepEqual(plain(groups.map(g=>g.label)),['Japanese Vlogs','Walking Tours','YouTube — unidentified channel']);
    assert.equal(groups[0].entries.length,3);
    assert.equal(daily.length,2);
    assert.equal(daily[0].playback_ms,120000);
  });

  test('matches old channel-less sessions using the exact video ID only', () => {
    // Arrange
    const entries=[video('a',japanese),video('b',null,{url:'https://m.youtube.com/watch?v=a'}),
      video('c',null,{title:'Vlog a'})];
    const h=createHarness({storage:sessionStore(entries)});
    const before=JSON.stringify(h.api.records());

    // Act
    const groups=h.api.historyGroups(h.api.records());

    // Assert
    assert.equal(groups.length,2);
    assert.equal(groups[0].entries.length,2);
    assert.equal(groups[1].label,'YouTube — unidentified channel');
    assert.equal(JSON.stringify(h.api.records()),before);
  });

  test('separates different channel URLs with the same display name', () => {
    // Arrange
    const entries=[video('a',japanese),video('b',{...walking,name:japanese.name})];
    const h=createHarness();

    // Act
    const groups=h.api.historyGroups(entries);

    // Assert
    assert.equal(groups.length,2);
    assert.notEqual(groups[0].key,groups[1].key);
  });

  test('does not guess a channel when stored video associations conflict', () => {
    // Arrange
    const entries=[video('a',japanese),video('b',walking,{url:'https://www.youtube.com/watch?v=a'}),
      video('c',null,{url:'https://www.youtube.com/watch?v=a'})];
    const h=createHarness();

    // Act
    const groups=h.api.historyGroups(entries);

    // Assert
    assert.equal(groups.length,3);
    assert.equal(groups[2].label,'YouTube — unidentified channel');
  });

  test('normalises handles and rejects unsafe imported channel links', () => {
    // Arrange
    const h=createHarness();
    const external={name:'Not YouTube',url:'https://evil.example/@walkingtours'};
    const nonChannel={name:'Video',url:'https://www.youtube.com/watch?v=other'};

    // Act
    const normalized=h.api.cleanYouTubeChannel({name:japanese.name,url:'https://m.youtube.com/@JapaneseVlogs?feature=shared'});
    const rejected=h.api.cleanYouTubeChannel(external);
    const rejectedVideo=h.api.cleanYouTubeChannel(nonChannel);

    // Assert
    assert.deepEqual(plain(normalized),japanese);
    assert.equal(rejected,null);
    assert.equal(rejectedVideo,null);
  });

  test('shows the actual channel and count of tracked videos in the dashboard', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([video('a',japanese),video('b',japanese)])});

    // Act
    h.api.openDashboard();
    const header=h.field('history').children[0].children[0];
    const groupMeta=header.children[1].children[1];

    // Assert
    assert.equal(header.children[0].children[0].textContent,japanese.name);
    assert.equal(groupMeta.textContent,'YouTube · 2 videos tracked');
    assert.equal(groupMeta.children[1].href,japanese.url);
  });

  test('matches a revisited video with an old entry without changing the recorded time', () => {
    // Arrange
    const h=createHarness({url:YOUTUBE_URL,storage:sessionStore([video('a',null,{url:YOUTUBE_URL})])});
    attachYouTubeOwner(h);
    const before=JSON.stringify(h.api.records());

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(h.field('history').children[0].children[0].children[0].children[0].textContent,japanese.name);
    assert.equal(JSON.stringify(h.api.records()),before);
  });

  test('preserves channel metadata when editing a combined daily row', () => {
    // Arrange
    const entries=[video('first',null),video('second',japanese,{url:'https://www.youtube.com/watch?v=first',
      start:'2026-12-29T09:05:00Z',end:'2026-12-29T09:06:00Z'})];
    const h=createHarness({storage:sessionStore(entries)});
    h.api.openDashboard();
    const row=h.field('history').children[0].children[1].children[0];

    // Act
    row.children[3].children[3].onclick();
    h.field('edit-play').value=3;
    h.field('entry-form').onsubmit({preventDefault(){}});

    // Assert
    assert.equal(h.api.records().length,1);
    assert.equal(h.api.records()[0].playback_ms,180000);
    assert.deepEqual(plain(h.api.records()[0].youtube_channel),japanese);
  });

  test('imports valid channel metadata and ignores an invalid external channel URL', async () => {
    // Arrange
    const h=createHarness();
    const valid=h.api.portable(video('valid',japanese));
    const invalid={...h.api.portable(video('invalid',null)),youtube_channel:{name:'Bad',url:'https://evil.example/channel'}};
    const data=JSON.stringify({schema_version:1,entries:[valid,invalid]});
    h.field('import-file').files=[{size:data.length,text:async()=>data}];

    // Act
    await h.field('import-file').onchange();

    // Assert
    assert.equal(h.api.records().length,2);
    assert.deepEqual(plain(h.api.records().find(e=>e.id==='valid').youtube_channel),japanese);
    assert.equal(h.api.records().find(e=>e.id==='invalid').youtube_channel,undefined);
  });

  test('exports channel name and URL in CSV', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([video('a',japanese)])});

    // Act
    h.field('csv').onclick();
    const csv=h.api.getDownload().data;

    // Assert
    assert.match(csv,/channel_name,channel_url/);
    assert.ok(csv.includes('"Japanese Vlogs","https://www.youtube.com/@japanesevlogs"'));
  });
});

describe('Episode learning metadata and MyAnimeList artwork', () => {
  test('extracts and persists difficulty and word/speech statistics', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h);
 
    // Act
    const info=h.api.readBetterMelonDetails('Example Anime - Episode 1');
    h.play();h.advance(5000);h.api.saveRecord(true);
    const record=h.api.records()[0];

    // Assert
    assert.equal(info.name,'Pilot');
    assert.equal(info.difficulty,'Easy');
    assert.equal(info.words,'1522');
    assert.equal(info.uniqueWords,'588');
    assert.equal(info.speechDuration,'13min');
    assert.equal(info.speechSpeed,'333');
    assert.equal(new URL(info.poster).hostname,'bettermelon.ru');
    assert.equal(new URL(info.poster).searchParams.get('w'),'384');
    assert.equal(record.episode_info.difficulty,'Easy');
    assert.equal(h.api.portable(record).episode_info.words,'1522');
  });

  test('does not associate the episode card with a different anime', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h);

    // Act
    const info=h.api.readBetterMelonDetails('Other Anime - Episode 1');

    // Assert
    assert.equal(info,null);
  });

  const hit={
    mal_id:10,title:'Example Anime',type:'TV',score:8.2,
    images:{jpg:{image_url:'https://cdn.myanimelist.net/images/anime/123/456.jpg'}}
  };

  test('accepts a unique exact MAL title match and rejects ambiguous or partial results', () => {
    // Arrange
    const {api}=createHarness();

    // Act
    const exact=api.matchMalAnime('EXAMPLE ANIME',[hit,{mal_id:20,title:'Example Anime: The Movie',type:'Movie'}]);
    const partial=api.matchMalAnime('Example An',[hit]);
    const ambiguous=api.matchMalAnime('Example Anime',[hit,{...hit,mal_id:11}]);

    // Assert
    assert.equal(exact.id,10);
    assert.equal(exact.score,8.2);
    assert.equal(partial,null);
    assert.equal(ambiguous,null);
  });

  test('matches a Tenrai response using its English or Japanese title aliases', () => {
    // Arrange
    const {api}=createHarness();
    const anime={...hit,title:'Example Anime',title_english:'Example Show',
      title_japanese:'例のアニメ',titles:[{type:'English',title:'Example Show'},{type:'Japanese',title:'例のアニメ'}]};

    // Act
    const english=api.matchMalAnime('Example Show',[anime]);
    const japanese=api.matchMalAnime('例のアニメ',[anime]);

    // Assert
    assert.equal(english.id,hit.mal_id);
    assert.equal(japanese.id,hit.mal_id);
    assert.equal(english.score,hit.score);
    assert.equal(japanese.image,hit.images.jpg.image_url);
  });

  test('renders MAL format, release year, genres, studio, runtime and episode totals', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a'),session('b')])});
    const requests=[];h.setMalRequest(o=>requests.push(o));
    const detailed={...hit,score:8.27,scored_by:12000,year:2020,status:'Finished Airing',
      episodes:12,duration:'24 min. per ep.',genres:[{name:'Comedy'},{name:'Slice of Life'}],
      studios:[{name:'Example Studio'}]};

    // Act
    h.api.openDashboard();
    requests[0].onload({status:200,response:{data:[detailed]}});
    h.api.renderHistory(h.api.records());
    const info=h.field('history').children[0].children[0].children[1].children[1].children[1];
    const lines=info.children.map(x=>x.textContent);

    // Assert
    assert.ok(lines.some(line=>/^MAL rating 8\.27\/10 · 12k ratings$/i.test(line)));
    assert.ok(lines.includes('TV · 2020 · Finished Airing'));
    assert.ok(lines.includes('Comedy · Slice of Life'));
    assert.ok(lines.includes('Example Studio · 24 min. per ep.'));
    assert.ok(lines.includes('1 episode tracked · 12 episodes listed'));
    assert.equal(h.api.cachedMal('Example Anime').detailsVersion,2);
  });

  test('upgrades cached cover and score and does not repeatedly request incomplete metadata', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    h.storage.set('p1400.mal.v1.example anime',{until:h.now()+86400000,info:{id:10,title:hit.title,
      image:hit.images.jpg.image_url,score:8.2},provider:'tenrai',reason:''});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();
    const oldOverview=h.field('history').children[0].children[0].children[1].children[1];
    requests[0].onload({status:200,response:{data:[hit]}});
    h.advance(5000);

    // Assert
    assert.equal(oldOverview.children[0].src,hit.images.jpg.image_url);
    assert.equal(requests.length,1);
    assert.equal(h.api.cachedMal('Example Anime').detailsVersion,2);
    assert.equal(h.api.cachedMal('Example Anime').info.episodes,null);
  });

  test('keeps cached artwork and rating if the richer metadata refresh fails', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    h.storage.set('p1400.mal.v1.example anime',{until:h.now()+86400000,info:{id:10,title:hit.title,
      image:hit.images.jpg.image_url,score:8.2},provider:'tenrai',reason:''});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();
    requests[0].ontimeout();
    h.advance(2500);
    const overview=h.field('history').children[0].children[0].children[1].children[1];

    // Assert
    assert.equal(requests.length,1);
    assert.equal(overview.children[0].src,hit.images.jpg.image_url);
    assert.match(overview.children[1].children[0].textContent,/MAL rating 8.20/);
    assert.equal(h.api.cachedMal('Example Anime').reason,'timeout');
  });

  test('shows learning details from the open matching episode even for an old session', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')],{malMetadata:false})});
    attachEpisodeCard(h);
    const before=JSON.stringify(h.api.records());

    // Act
    h.api.openDashboard();
    const overview=h.field('history').children[0].children[0].children[1].children[1];
    const info=overview.children[1].children.map(x=>x.textContent);

    // Assert
    assert.ok(info.some(x=>x.includes('Difficulty: Easy')&&x.includes('1,522 words')&&x.includes('588 unique')&&x.includes('13min speech')));
    assert.equal(JSON.stringify(h.api.records()),before);
  });

  test('does not display live learning details for another series', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a',{title:'Other Anime - Episode 1',
      url:'https://bettermelon.ru/watch/456/1'})],{malMetadata:false})});
    attachEpisodeCard(h);

    // Act
    h.api.openDashboard();
    const overview=h.field('history').children[0].children[0].children[1].children[1];
    const info=overview.children[0].children.map(x=>x.textContent);

    // Assert
    assert.ok(info.includes('BetterMelon learning stats not recorded yet'));
    assert.ok(info.every(x=>!x.includes('Difficulty: Easy')));
  });

  test('rejects arbitrary imported image URLs', () => {
    // Arrange
    const {api}=createHarness();
    const entry=session('a',{episodeInfo:{episode:'1',name:'Pilot',poster:'https://evil.example/track.jpg'}});

    // Act
    const local=api.episodeInfoFor(entry);
    const external=api.cleanMalInfo({id:10,image:'https://evil.example/track.jpg'});

    // Assert
    assert.equal(local.poster,'');
    assert.equal(external.image,'');
  });

  test('a MAL lookup failure is cached instead of retrying continuously', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')],{malMetadata:true})});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();
    requests[0].onload({status:429,responseText:''});
    h.api.renderHistory(h.api.records());

    // Assert
    assert.equal(requests.length,1);
    assert.equal(h.api.cachedMal('Example Anime').info,null);
    assert.ok(h.api.cachedMal('Example Anime').until>h.now());
    assert.equal(h.api.cachedMal('Example Anime').reason,'rate-limit');
    assert.equal(h.api.cachedMal('Example Anime').provider,'tenrai');
  });

  test('never submits unidentified series titles to the MAL service', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a',{title:'bettermelon'})],{malMetadata:true})});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(requests.length,0);
  });

  test('MAL lookup is enabled by default, anonymous, cached and falls back to episode artwork', () => {
    // Arrange
    const h=createHarness();attachEpisodeCard(h);
    h.play();h.advance(5000);h.api.saveRecord(true);
    const requests=[];h.setMalRequest(options=>requests.push(options));
    h.api.openDashboard();

    // Act
    const enabled=h.field('mal-metadata').checked;
    const request=requests[0],url=new URL(request.url);
    request.onload({status:200,response:{data:[hit]}});
    h.api.renderHistory(h.api.records());
    const overview=h.field('history').children[0].children[0].children[1].children[1];
    const cached=h.api.cachedMal('Example Anime');
    h.field('mal-metadata').checked=false;h.field('mal-metadata').onchange();
    const fallback=h.field('history').children[0].children[0].children[1].children[1].children[0];

    // Assert
    assert.equal(enabled,true);
    assert.equal(requests.length,1);
    assert.equal(url.origin,'https://api.tenrai.org');
    assert.equal(url.pathname,'/v1/anime');
    assert.equal(url.searchParams.get('q'),'Example Anime');
    assert.deepEqual([...url.searchParams.keys()],['q','sfw','limit']);
    assert.equal(request.anonymous,true);
    assert.equal(request.responseType,'json');
    assert.equal(cached.info.id,10);
    assert.equal(overview.children[0].src,hit.images.jpg.image_url);
    assert.match(overview.children[1].children[0].textContent,/MAL rating 8.2/);
    assert.match(fallback.src,/bettermelon\.ru/);
  });

  test('respects a stored MAL opt-out', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')],{malMetadata:false,goalHours:900})});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(h.field('mal-metadata').checked,false);
    assert.equal(h.api.goalHours(),900);
    assert.equal(requests.length,0);
  });

  test('discards retired Jikan failures while retaining successful cached lookups', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    const expires=h.now()+86400000;
    h.storage.set('p1400.mal.v1.example anime',{until:expires,info:null,reason:'timeout'});
    h.storage.set('p1400.mal.rate-limit-until',expires);
    h.storage.set('p1400.mal.v1.other anime',{until:expires,info:{id:20,title:'Other Anime'}});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(requests.length,1);
    assert.equal(new URL(requests[0].url).origin,'https://api.tenrai.org');
    assert.equal(h.api.cachedMal('Example Anime'),null);
    assert.equal(h.api.cachedMal('Other Anime').info.id,20);
  });

  test('accepts JSON text from a userscript manager', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    const requests=[];h.setMalRequest(o=>requests.push(o));

    // Act
    h.api.openDashboard();
    requests[0].onload({status:200,responseText:JSON.stringify({data:[hit]})});

    // Assert
    assert.equal(h.api.cachedMal('Example Anime').info.id,10);
  });

  test('distinguishes invalid JSON, unmatched title, HTTP error, timeout and connection failure', () => {
    // Arrange
    const cases=[
      ['invalid-response',o=>o.onload({status:200,response:{error:'Unexpected response'}})],
      ['no-match',o=>o.onload({status:200,response:{data:[]}})],
      ['http-503',o=>o.onload({status:503})],
      ['timeout',o=>o.ontimeout()],
      ['network',o=>o.onerror()]
    ];

    for(const [reason,complete] of cases){
      const h=createHarness({storage:sessionStore([session('a')])});
      const requests=[];h.setMalRequest(o=>requests.push(o));

      // Act
      h.api.openDashboard();
      complete(requests[0]);

      // Assert
      assert.equal(h.api.cachedMal('Example Anime').reason,reason);
      assert.equal(h.api.cachedMal('Example Anime').info,null);
      assert.equal(h.api.cachedMal('Example Anime').until-h.now(),reason==='no-match'?86400000:300000);
    }
  });

  test('shows a specific error and retries a failed lookup from the row', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    const requests=[];h.setMalRequest(o=>requests.push(o));
    h.api.openDashboard();
    requests[0].ontimeout();
    h.advance(2500);
    const groupInfo=h.field('history').children[0].children[0].children[1].children[1].children[0];
    const status=groupInfo.children.at(-1);
    const retry=status.children[0];

    // Act
    retry.onclick({preventDefault(){},stopPropagation(){}});
    requests[1].onload({status:200,response:{data:[hit]}});

    // Assert
    assert.equal(status.textContent,'MAL: request timed out');
    assert.equal(retry.textContent,'Retry');
    assert.equal(requests.length,2);
    assert.equal(h.api.cachedMal('Example Anime').info.id,10);
  });

  test('retries a transient error automatically after expiry with static history', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('a')])});
    const requests=[];h.setMalRequest(o=>requests.push(o));
    h.api.openDashboard();

    // Act
    requests[0].onerror();
    h.advance(299000);
    const beforeExpiry=requests.length;
    h.advance(2000);

    // Assert
    assert.equal(beforeExpiry,1);
    assert.equal(requests.length,2);
  });

  test('rate limits the entire queue and honours Retry-After across tabs', () => {
    // Arrange
    const storage=sessionStore([session('a'),session('b',{title:'Other Anime - Episode 1',url:'https://bettermelon.ru/watch/456/1'})]);
    const h=createHarness({storage});
    const requests=[];h.setMalRequest(o=>requests.push(o));
    h.api.openDashboard();
    requests[0].onload({status:429,responseHeaders:'Retry-After: 90\r\n'});

    // Act
    h.advance(10000);
    const another=createHarness({storage});
    const others=[];another.setMalRequest(o=>others.push(o));
    another.api.openDashboard();
    h.advance(79000);
    const beforeExpiry=requests.length;
    h.advance(2000);

    // Assert
    assert.equal(beforeExpiry,1);
    assert.equal(others.length,0);
    assert.equal(requests.length,2);
  });
});

describe('Daily target and consistency', () => {
  function saveDaily(h,value){
    h.field('daily-minutes').value=value;
    h.field('save-daily').onclick();
  }

  test('defaults to 60 minutes and counts playback plus study for today only', () => {
    // Arrange
    const entries=[session('today',{playbackMs:1200000,studyMs:1200000}),
      session('yesterday',{day:'2026-12-28',playbackMs:3600000})];
    const h=createHarness({storage:sessionStore(entries)});

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(h.api.dailyTargetMinutes(),60);
    assert.equal(h.field('today').textContent,'40m 00s');
    assert.equal(h.field('daily-target-display').textContent,' / 1h 00m');
    assert.equal(h.field('daily-status').textContent,'20m 00s left today');
    assert.equal(h.field('today-playback').textContent,'20m 00s playback');
    assert.equal(h.field('today-study').textContent,'20m 00s study');
    assert.equal(h.field('daily-track').getAttribute('aria-valuenow'),67);
    assert.equal(h.api.records().length,2);
  });

  test('persists a changed daily target independently of the lifetime goal and sessions', () => {
    // Arrange
    const entries=[session('previous')];
    const h=createHarness({storage:sessionStore(entries,{goalHours:500})});
    h.api.openDashboard();

    // Act
    saveDaily(h,'90');
    h.field('json').onclick();
    const backup=JSON.parse(h.api.getDownload().data);
    const reloaded=createHarness({storage:h.storage});

    // Assert
    assert.equal(h.storage.get(SETTINGS_KEY).dailyTargetMinutes,90);
    assert.equal(reloaded.api.dailyTargetMinutes(),90);
    assert.equal(reloaded.api.goalHours(),500);
    assert.equal(backup.daily_target_minutes,90);
    assert.deepEqual(plain(h.api.records()),entries);
  });

  test('keeps current targets when importing a backup with different settings', async () => {
    // Arrange
    const h=createHarness({storage:sessionStore([],{goalHours:500,dailyTargetMinutes:45})});
    h.api.openDashboard();
    const data=JSON.stringify({schema_version:1,goal_hours:1400,daily_target_minutes:90,entries:[]});
    h.field('import-file').files=[{size:data.length,text:async()=>data}];

    // Act
    await h.field('import-file').onchange();

    // Assert
    assert.equal(h.api.goalHours(),500);
    assert.equal(h.api.dailyTargetMinutes(),45);
    assert.match(h.field('message').textContent,/Backup daily target: 90 min \(current target retained\)/);
  });

  test('disables daily targets without hiding recorded time or active days', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('today')])});
    h.api.openDashboard();

    // Act
    saveDaily(h,'0');

    // Assert
    assert.equal(h.api.dailyTargetMinutes(),0);
    assert.equal(h.field('daily-track').hidden,true);
    assert.equal(h.field('chart-target-key').hidden,true);
    assert.equal(h.field('daily-status').textContent,'Daily target off');
    assert.equal(h.field('today').textContent,'1m 00s');
    assert.equal(h.field('weekly-consistency').textContent,'1/7 active days');
    assert.equal(h.field('chart').children[6].children[1].children.length,1);
  });

  for(const invalid of ['','-1','1.5','1441','abc']){
    test('rejects an invalid daily target: '+JSON.stringify(invalid), () => {
      // Arrange
      const h=createHarness();h.api.openDashboard();saveDaily(h,'45');

      // Act
      saveDaily(h,invalid);

      // Assert
      assert.equal(h.api.dailyTargetMinutes(),45);
      assert.match(h.field('daily-setting-status').textContent,/Enter a whole number/);
    });
  }

  test('caps a completed daily progress bar while retaining the actual total', () => {
    // Arrange
    const h=createHarness({storage:sessionStore([session('today',{playbackMs:3600000,studyMs:1800000})])});

    // Act
    h.api.openDashboard();

    // Assert
    assert.equal(h.field('today').textContent,'1h 30m');
    assert.equal(h.field('daily-status').textContent,'Daily target reached');
    assert.equal(h.field('daily-track').getAttribute('aria-valuenow'),100);
    const totalWidth=parseFloat(h.field('daily-play-fill').style.width)+parseFloat(h.field('daily-study-fill').style.width);
    assert.ok(Math.abs(totalWidth-100)<0.00001);
  });

  test('shows the seven-day window, stacked activity and targets met', () => {
    // Arrange
    const entries=[
      session('outside',{day:'2026-12-22',playbackMs:3600000}),
      session('oldest',{day:'2026-12-23',playbackMs:1800000,studyMs:1800000}),
      session('partial',{day:'2026-12-28',playbackMs:1200000}),
      session('today',{playbackMs:3600000})
    ];
    const h=createHarness({storage:sessionStore(entries)});

    // Act
    h.api.openDashboard();
    const columns=h.field('chart').children;
    const firstBar=columns[0].children[1].children[0];

    // Assert
    assert.equal(h.field('seven-total').textContent,'2h 20m');
    assert.equal(h.field('weekly-consistency').textContent,'3/7 active days · 2/7 daily targets met');
    assert.equal(columns.length,7);
    assert.equal(firstBar.children[0].style.height,'50%');
    assert.equal(firstBar.children[1].style.height,'50%');
    assert.equal(columns[1].children[1].children[0].style.height,'0px');
    assert.match(columns[0].getAttribute('aria-label'),/Target reached/);
    assert.equal(columns[6].children[2].textContent,'Today');
  });

  test('resets the daily display at midnight without changing past records', () => {
    // Arrange
    const entries=[session('previous',{playbackMs:3600000})];
    const h=createHarness({time:'2026-12-29T23:59:59Z',storage:sessionStore(entries)});
    h.api.openDashboard();

    // Act
    h.advance(2000);h.api.updateDashboard();

    // Assert
    assert.equal(h.field('today').textContent,'0s');
    assert.equal(h.field('daily-status').textContent,'1h 00m left today');
    assert.equal(h.field('weekly-consistency').textContent,'1/7 active days · 1/7 daily targets met');
    assert.deepEqual(plain(h.api.records()),entries);
  });
});

describe('History search and filters', () => {
  function examples(){
    return [
      session('named',{title:'Example Anime - Episode 1',playbackMs:120000}),
      session('generic',{title:'bettermelon',playbackMs:60000}),
      session('old',{day:'2026-12-20'}),
      session('video',{title:'Tokyo walk',source:'YouTube',url:'https://www.youtube.com/watch?v=tokyo',youtubeChannel:{name:'Japanese Vlogs',url:'https://www.youtube.com/@JapaneseVlogs'}}),
      session('manual',{title:'Speaking practice',source:'Manual',url:'',day:'2026-12-28'})
    ];
  }
  function filter(h,{query='',source='all',period='all'}={}){
    h.field('history-query').value=query;
    h.field('history-source').value=source;
    h.field('history-period').value=period;
    h.field('history-query').oninput();
  }

  test('matches anime titles and includes complete merged daily rows', () => {
    // Arrange
    const entries=examples(),h=createHarness({storage:sessionStore(entries)});
    h.api.openDashboard();

    // Act
    filter(h,{query:'EXAMPLE episode 1',period:'today'});
    const group=h.field('history').children[0];
    const row=group.children[1].children[0];

    // Assert
    assert.equal(h.field('history-summary').textContent,'1 matching daily entry · 3m 00s');
    assert.equal(h.field('history').children.length,1);
    assert.equal(row.className,'entry merged-entry');
    assert.equal(row.children[0].children[1].textContent,'3m 00s');
    assert.match(row.children[1].textContent,/2 sessions/);
    assert.equal(h.api.records().length,5);
  });

  test('matches YouTube channel names and video titles in either grouping mode', () => {
    // Arrange
    const h=createHarness({storage:sessionStore(examples())});
    h.api.openDashboard();

    // Act
    filter(h,{query:'Japanese Vlogs Tokyo',source:'YouTube'});
    const group=h.field('history').children[0];
    h.field('history-mode').value='date';h.field('history-mode').onchange();

    // Assert
    assert.equal(group.children[0].children[0].children[0].textContent,'Japanese Vlogs');
    assert.equal(h.field('history-summary').textContent,'1 matching daily entry · 1m 00s');
    assert.equal(h.field('history').children.filter(r=>r.tagName==='ARTICLE').length,1);
    assert.equal(h.field('history').children[1].children[0].children[0].textContent,'Tokyo walk');
  });

  test('combines date and source filters without changing dashboard totals or exports', () => {
    // Arrange
    const h=createHarness({storage:sessionStore(examples())});
    h.api.openDashboard();
    const lifetime=h.field('completed').textContent;

    // Act
    filter(h,{source:'BetterMelon',period:'7'});
    h.api.updateDashboard();
    h.field('json').onclick();

    // Assert
    assert.equal(h.field('history-summary').textContent,'1 matching daily entry · 3m 00s');
    assert.equal(h.field('completed').textContent,lifetime);
    assert.equal(JSON.parse(h.api.getDownload().data).entries.length,5);
    assert.equal(h.field('history-clear').hidden,false);
  });

  test('clearing filters restores all entries after an empty result', () => {
    // Arrange
    const h=createHarness({storage:sessionStore(examples())});
    h.api.openDashboard();

    // Act
    filter(h,{query:'not present',period:'30'});
    const empty=h.field('history').children[0].textContent;
    h.field('history-clear').onclick();

    // Assert
    assert.match(empty,/No matching sessions/);
    assert.equal(h.field('history-summary').hidden,true);
    assert.equal(h.field('history-clear').hidden,true);
    assert.equal(h.field('history-query').value,'');
    assert.equal(h.field('history-period').value,'all');
    assert.equal(h.field('history-source').value,'all');
    assert.equal(h.field('history').children.length,3);
  });
});
