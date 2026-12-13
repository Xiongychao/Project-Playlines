import assert from 'node:assert/strict';
import test from 'node:test';
import { animationVersion, createTimeline, projectCourtPoint, unprojectCourtPoint } from '../lib/timeline-core.mjs';

const frame = (id, values = {}) => ({ id,players:[],actions:[],...values });
const modern = (frames, timeMode = 'auto') => ({ animationVersion, court:'half',direction:'right',timeMode,frames });

test('versioned automatic, explicit and shot-clock modes keep distinct time sources', () => {
  const five = Array.from({length:5},(_,i)=>frame(`f${i}`));
  assert.deepEqual(createTimeline(modern(five)).times,[0,2,4,6,8]);
  assert.deepEqual(createTimeline(modern([frame('f0')])).times,[0]);
  assert.deepEqual(createTimeline({ frames:five }).times,[0,1,2,3,4]);
  const weighted = [frame('f0'),frame('f1',{weight:1}),frame('f2',{weight:2}),frame('f3',{weight:1})];
  assert.deepEqual(createTimeline(modern(weighted)).times,[0,2,6,8]);
  const timed = [frame('f0'),frame('f1',{duration:3.2}),frame('f2',{duration:8.8})];
  assert.deepEqual(createTimeline(modern(timed,'duration')).times,[0,3.2,12]);
  const clocks = [frame('f0',{clock:24}),frame('f1',{clock:23}),frame('f2'),frame('f3',{clock:19})];
  const timeline = createTimeline(modern(clocks,'clock'));
  assert.deepEqual(timeline.times,[0,1,3,5]);
  assert.deepEqual(timeline.times.map(timeline.clockAt),[24,23,21,19]);
  assert.equal(clocks[2].clock,undefined);
});

test('actual movement respects actor cue and explicit waypoint even while the route is hidden', () => {
  const origin = [3,3];
  const via = [5,3];
  const finish = [5,5];
  const start = unprojectCourtPoint(origin);
  const end = unprojectCourtPoint(finish);
  const draw = (point, id) => ({ id,x:point[0],y:point[1] });
  const squad = [frame('f0',{players:[draw(start,'d1')]}),frame('f1',{
    players:[draw(end,'d1')],reviewStarts:{d1:.25},
    actions:[{ kind:'defend',player:'d1',hidden:true,points:[start,unprojectCourtPoint(via),end] }],
  })];
  const timeline = createTimeline(modern(squad));
  const cue = timeline.at(1.999).frame;
  assert.equal(cue.actions.length,0);
  const position = ({frame}) => {
    const player = frame.players[0];
    return projectCourtPoint([player.x,player.y]).map(value=>Number(value.toFixed(8)));
  };
  assert.deepEqual(position(timeline.at(1.999)),origin);
  assert.deepEqual(position(timeline.at(5)),via);
  assert.deepEqual(position(timeline.at(8)),finish);
  assert.equal(timeline.at(5).frame.actions[0].hidden,true);
});

test('explicit regular pass phases remove the old ring on release and attach the new ring only at contact', () => {
  const from = unprojectCourtPoint([4,5]);
  const to = unprojectCourtPoint([8,6]);
  const players = [{id:'o1',x:from[0],y:from[1]},{id:'o2',x:to[0],y:to[1]}];
  const timeline = createTimeline(modern([frame('f0',{players,ball:'o1'}),frame('f1',{
    players,ball:'o2',
    ballEvent:{kind:'pass',from:'o1',target:'o2',release:.25,contact:.75},
    actions:[{kind:'pass',player:'o1',target:'o2',points:[from,to]}],
  })]));
  assert.equal(timeline.at(1.999).frame.ball,'o1');
  assert.equal(timeline.at(2).frame.ball,null);
  assert.deepEqual(timeline.at(2).frame.flying,from);
  assert.ok(timeline.at(5.999).frame.flying);
  assert.equal(timeline.at(6).frame.ball,'o2');
  assert.equal(timeline.at(6).frame.flying,null);
  assert.equal(timeline.at(8).frame.ball,'o2');
});
