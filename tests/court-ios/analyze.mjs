import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const states = (await readFile(process.argv[2] || new URL('./state.jsonl', import.meta.url),'utf8')).trim().split('\n').map(JSON.parse);
const almost = (one,two,tolerance = .01) => Math.abs(one-two) <= tolerance;
const settings = row => ({branch:row.branch,filter:row.filter,mode:row.mode,speed:row.speed,step:row.step});
const state = row => ({ t:row.time, p:row.portrait, playing:row.playing });
const summary = {};
for (const [testCase, length] of [['court-f1-full-left',28],['court-f1-half-right',14]]) {
  const rows = states.filter(row => row.case===testCase);
  assert.ok(rows.length > 0, testCase+' presence');
  const expected = { branch:'alternate',filter:'defense',mode:'time',speed:'1.5',step:'0.1' };
  for (const row of rows) assert.deepEqual(settings(row),expected, testCase+' settings');
  const orientation = (row, portrait) => row.portrait===portrait && (portrait ? row.viewport[0]<500 : row.viewport[0]>665);
  const trialStart = rows.findIndex(row => row.event?.cmd==='present' && !row.presenting && row.time===2.4);
  assert.ok(trialStart>=0);
  const trial = rows.slice(trialStart);
  const scripted = trial.filter(row => row.event && !row.event.trusted);
  assert.ok(scripted.every(row => row.event.cmd==='play' && row.playing),'Only the explicitly labeled Pause taps are scripted');
  assert.ok(trial.some(row => row.event?.cmd==='next-step' && row.event.trusted));
  assert.ok(trial.some(row => row.event?.cmd==='present' && row.event.trusted && row.presenting),'Exit is a native tap');

  const points = [
    trial.find(row => row.presenting && orientation(row,true) && !row.playing && almost(row.time,2.4)),
    trial.find(row => row.presenting && orientation(row,false) && !row.playing && almost(row.time,2.4)),
    trial.find(row => row.presenting && orientation(row,false) && !row.playing && almost(row.time,2.5)),
    trial.find(row => row.presenting && orientation(row,true) && !row.playing && almost(row.time,2.5)),
    trial.find(row => !row.presenting && orientation(row,true) && !row.playing && almost(row.time,2.5)),
    trial.find(row => !row.presenting && orientation(row,true) && !row.playing && almost(row.time,2.6)),
  ];
  assert.ok(points.every(Boolean), JSON.stringify(trial.map(state)));
  assert.deepEqual(points.slice(0,4).map(row=>row.frame),new Array(4).fill(points[0].frame));
  assert.ok(almost(points[0].bounds.next[1],points[3].bounds.next[1],2),'Portrait primary control returns directly below the court');

  for (const row of points) {
    const sx=Math.hypot(row.matrix[0],row.matrix[1]);
    const sy=Math.hypot(row.matrix[2],row.matrix[3]);
    assert.ok(Math.abs(sx-sy)/Math.max(sx,sy)<.01);
    const ratio = Math.abs((row.field[1][0]-row.field[0][0])/(row.field[1][1]-row.field[0][1]));
    assert.ok(Math.abs(ratio/(length/15)-1)<.01);
    if (!row.presenting) continue;
    const required = ['slider','exit','previous','play','next'];
    for (const name of required) {
      const [x,y,w,h] = row.bounds[name];
      assert.ok(w>=43.8 && h>=43.8, name+' target minimum');
      assert.ok(x>=-1 && y>=-1 && x+w<=row.viewport[2]+1 && y+h<=row.viewport[3]+1,
        testCase+' '+name+' within active Safari viewport '+JSON.stringify(row.viewport));
    }
  }

  const playing = trial.filter(row=>row.presenting && row.playing);
  assert.ok(playing.length >= 3);
  const first = playing.find(row=>orientation(row,true));
  const across = playing.find(row=>row.at>first.at && orientation(row,false));
  const returned = across && playing.find(row=>row.at>across.at && orientation(row,true));
  assert.ok(first && across && returned);
  assert.ok(first.time < across.time && across.time < returned.time);
  const activeElapsed = (returned.at - first.at)/1000;
  const activeIncrement = returned.time - first.time;
  // Safari may briefly suspend display callbacks during a device rotation.
  // Product code advances by each delivered rAF timestamp; log both clocks.
  const final = trial.find(row=>row.at>returned.at && !row.playing);
  const angle = row => ({viewport:row.viewport,field:[row.field[1][0]-row.field[0][0],row.field[1][1]-row.field[0][1]],
    court:row.bounds.court,exit:row.bounds.exit,next:row.bounds.next,slider:row.bounds.slider});
  assert.ok(final && final.time>returned.time && final.time<12);
  const replay = trial.find(row => row.at>final.at && row.event?.cmd==='play' && row.event.trusted);
  const resumed = replay && trial.find(row => row.at>replay.at && row.playing && row.time>final.time);
  assert.ok(resumed,'Native resume progresses after the stable paused state');
  assert.ok(trial.some(row => row.event?.cmd==='play' && row.playing && row.at>=returned.at && row.at<=final.at),'Pause goes through the product control');
  assert.ok(almost(activeIncrement/activeElapsed,1.5,.12),'1.5× clock across native rotation');
  summary[testCase] = {
    settings:expected, paused:points.map(state), active:[first,across,returned,final,resumed].map(state),
    rate:activeIncrement/activeElapsed, activeElapsed, activeIncrement,
    portrait:angle(points[0]), landscape:angle(points[1]), trustedTaps:trial.filter(row=>row.event?.trusted).map(row=>row.event.cmd), scriptedPauseTaps:scripted.length
  };
}
console.log(JSON.stringify(summary,null,2));
