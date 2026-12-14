import assert from 'node:assert/strict';
import test from 'node:test';
import { groundClaims } from '../lib/agent-claims.mjs';
import { searchKnowledge } from '../lib/agent-knowledge.mjs';

const current = (text,id='u') => ({role:'user',text,id});
const run = (text,claims,extra={},ctx={}) => groundClaims({operation:'create',claims,...extra},
  {messages:[current(text)],...ctx});
const hold = (quote,player='o4') => ({quote,value:{kind:'hold',actors:{player}}});
const screen = (quote,by=['o3','o5'],target='o1') => ({quote,value:{kind:'screen',actors:{by,for:target}}});
const shot = (quote,player='o1',finish) => ({quote,value:{kind:'shot',actors:{player},...(finish ? {finish} : {})}});
const gap = (quote,participants=['o3','o5','o1']) => ({quote,value:{relation:'gap_then_close',participants}});
const constraints = (result,field) => result.args.constraints.filter(c=>c.field===field).map(c=>c.value);

for (const [name,phrases] of [
  ['原话',['画一个电梯门战术','4号位持球','3、5号位给1号位挡拆掩护','1号位接球三分']],
  ['中文数字',['电梯掩护','四号控球','三和五号给一号掩护','一号接了直接扔三分']],
  ['并列简写',['电梯门','4持球','3、5给1挡','1接球三分']],
  ['全角与倒序',['Elevator doors','４ 号拿球','５、３号给１号掩护','１号接球投３分']],
  ['无术语',['1 号从两人之间穿过，两人再合拢','老四拿球','老三老五给老一掩护','老一接了就投三分']]
]) test('HX-02 · '+name,()=>{
  const [term,h,s,f]=phrases;
  const text='🏀 '+(name.includes('倒序') ? [f,s,term,h] : phrases).join('，');
  const result=run(text,[hold(h),screen(s),shot(f)]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(result.args.unresolved,[]);
  assert.deepEqual(constraints(result,'opening_ball'),['o4']);
  assert.deepEqual(constraints(result,'geometry'),['电梯门']);
  assert.deepEqual(result.claims.filter(c=>c.value.relation).map(c=>c.value.relation).sort(),['catch_and_shoot','gap_then_close']);
  assert.equal(result.claims.find(c=>c.value.kind==='shot').value.finish,'three');
  for (const c of result.claims) for (const {start,end,quote} of [c.source,...c.bindings.map(b=>b.source)])
    assert.equal(text.slice(start,end),quote);
});

test('每个动作引文绑定同队同号的实际片段，拒绝三分中的三、过期消息和复用错误位置',()=>{
  assert.equal(run('蓝三给红一掩护',[screen('蓝三给红一掩护',['o3'])]).code,'CLAIM_BINDING');
  assert.equal(run('一号接球三分',[shot('三分','o3')]).code,'CLAIM_BINDING');
  assert.equal(run('1号在弱侧，1号接球投三分',[{...shot('1号'),source:{quote:'1号'}}]).code,'AMBIGUOUS_QUOTE');
  const s={...shot('1号接球投三分'),bindings:[{role:'player',player:'o1',source:{quote:'1号',occurrence:2}}]};
  assert.equal(run('1号在弱侧，1号接球投三分',[s]).ok,true);
  s.bindings[0].source.occurrence=1;
  assert.equal(run('1号在弱侧，1号接球投三分',[s]).code,'CLAIM_BINDING');
  assert.equal(run('',[{...shot('1号'),source:{quote:'1号',messageId:'old'}}],{},
    {messages:[current('1号','old'),current('改成2号投篮')]}).code,'STALE_QUOTE');
});

test('HX-02 · 禁投与接投分开登记，三分和底角不得被改成上篮',()=>{
  const text='别让 1 号投，给底角 2 号三分';
  const claims=[{...shot('别让 1 号投'),force:'must_not'},shot('给底角 2 号三分','o2')];
  const result=run(text,claims);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.reviewNeeded,true);
  assert.deepEqual(constraints(result,'forbidden_action'),[{kind:'shot',player:'o1'}]);
  assert.deepEqual(constraints(result,'required_action'),[{kind:'shot',player:'o2',finish:'three'}]);
  assert.deepEqual(constraints(result,'geometry'),['底角']);
  assert.equal(run(text,[claims[0],shot('给底角 2 号三分','o2','layup')]).code,'INTENT_FINISH');
  assert.equal(run(text,[claims[1]]).code,'INTENT_FINISH');
});

test('HX-02 · 共同掩护不自动等同于穿门，明确禁用只登记禁止关系',()=>{
  const s='3、5给1做双掩护', f='1号投篮';
  const result=run('不要电梯门，'+s+'，'+f,[screen(s),shot(f)]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(constraints(result,'geometry'),['forbid_gap_then_close']);
  assert.deepEqual(constraints(run(s+'，'+f,[screen(s),shot(f)]),'geometry'),[]);
  assert.equal(run('不要电梯门，'+s+'，'+f,[screen(s),shot(f),gap('电梯门')]).code,'CLAIM_NEGATION');
});

test('HX-04 · 只缺终结时保留开场与字面角色，答复可复用当前问题的已知受益人',()=>{
  const original='4号拿球，3、5给1掩护，1号从两人之间穿出后合拢';
  const first=run(original,[hold('4号拿球'),screen('3、5给1掩护')]);
  assert.equal(first.ok,true);
  assert.deepEqual(first.args.unresolved.map(b=>b.field),['finish']);
  const requirements={openingBall:'o4',requiredActions:constraints(first,'required_action'),evidence:first.args.constraints};
  const pending={field:'finish',requirements};
  for (const answer of ['老一接了就投三分','接了就扔个三分']) {
    const result=run('',[shot(answer)],{},{pending,messages:[current(original),current(answer,'answer')]});
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.deepEqual(result.args.unresolved,[]);
    assert.deepEqual(constraints(result,'required_action'),[{kind:'shot',player:'o1',finish:'three'}]);
    assert.equal(result.claims[0].bindings[0].source.messageId,answer.startsWith('老一')?'answer':'u');
    assert.equal(run(answer,[shot(answer)]).ok,answer.startsWith('老一'));
  }
});

test('HX-04 · 只有明示委托才允许选择，明确更正撤销旧片段，互斥选项只问接球人',()=>{
  assert.equal(run('四号，不对，五号接球三分',[shot('五号接球三分','o5')]).spans[0].status,'retired');
  assert.equal(run('四号，不对，五号接球三分',[shot('四号','o4')]).ok,false);
  const choice=run('4号或者5号接球',[]);
  assert.deepEqual(choice.args.unresolved.map(b=>b.field),['receiver']);
  assert.equal(run('终结你来定',[{...shot('终结你来定','o5'),force:'delegated'}]).ok,true);
  assert.equal(run('5号三分',[{...shot('5号三分','o5'),force:'delegated'}]).code,'CLAIM_DELEGATION');
});

test('接球人的答复可以带跑位和终结。旧选项不能继续作为未解决的冲突',()=>{
  const pending={field:'receiver',kind:'conflict',choices:['4 号','5 号']};
  const unresolved=[{kind:'conflict',field:'receiver',detail:'选谁？',alternatives:pending.choices}];
  for(const [text,id,finish] of [['选5号顺下接球上篮。','o5','layup'],['就让老四外弹接了投三分','o4','three'],['５号位切进来接球上篮','o5','layup']]){
    const result=run(text,[shot(text,id,finish)],{unresolved},{pending});
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.equal(result.receiverAnswer,id);
    assert.deepEqual(result.args.unresolved,[]);
    assert.equal(run(text,[],{unresolved},{pending}).code,'INTENT_FINISH');
  }
  for(const text of ['4号或者5号接球','别给5号','5号接球吗？','5号还是4号','选5号做掩护','5号接球，你来定','5号先别接球']){
    const result=run(text,[],{unresolved},{pending});
    assert.ok(!result.receiverAnswer,text);
    assert.ok(result.args?.unresolved.some(x=>x.field==='receiver'),text);
  }
});

test('HX-07 · 只返回可追溯的知识语义，队内术语不猜含义，动作已说明时不重问',()=>{
  const result=searchKnowledge({term:' Elevator Doors '});
  const card=result.matches[0];
  assert.equal(card.review,'approved');
  assert.deepEqual(card.requires,['off_ball','cross_between','close_after_clear']);
  assert.ok(card.source && card.version);
  assert.ok(!/frames|positions|trajectory|[od][1-5]/u.test(JSON.stringify(card)));
  card.requires.push('bad');
  assert.equal(searchKnowledge({term:'电梯门'}).matches[0].requires.length,3);
  assert.equal(searchKnowledge({term:'西班牙挡拆'}).matches[0].term,'西班牙挡拆');
  assert.deepEqual(searchKnowledge({term:'海鸥'}).matches,[]);
  const unknown='来个我们队的“海鸥”，4号拿球，1号接球投';
  const claims=[hold('4号拿球'),shot('1号接球投')];
  assert.deepEqual(run(unknown,claims).args.unresolved.map(b=>b.field),['action']);
  assert.deepEqual(run(unknown+'，3、5给1掩护',claims.concat(screen('3、5给1掩护'))).args.unresolved,[]);
});

test('五条实测指令及 F1 的原话解析，包含省略主语和顺下归属',()=>{
  const act=(quote,kind,player)=>({quote,value:{kind,actors:{player}}});
  const pass=(quote,from,to)=>({quote,value:{kind:'pass',actors:{from,to}}});
  const samples=[
    ['画一个电梯门战术，4号位持球，3、5号位给1号位挡拆掩护，1号位接球三分',
      [hold('4号位持球'),screen('3、5号位给1号位挡拆掩护'),shot('1号位接球三分','o1','three')]],
    ['半场高位挡拆，1号持球，5号给1号掩护，1号借掩护突破后传给顺下的5号上篮。',
      [{quote:'半场',value:{court:'half'}},hold('1号持球','o1'),screen('5号给1号掩护',['o5']),act('1号借掩护突破','dribble','o1'),
        pass('传给顺下的5号','o1','o5'),act('顺下的5号','roll','o5'),shot('5号上篮','o5','layup')]],
    ['攻左篮，2号持球，4号给2号掩护，2号运球借过，4号外弹，2号传给4号投三分。',
      [{quote:'攻左篮',value:{direction:'left'}},hold('2号持球','o2'),screen('4号给2号掩护',['o4'],'o2'),act('2号运球借过','dribble','o2'),
        act('4号外弹','pop','o4'),pass('2号传给4号','o2','o4'),shot('4号投三分','o4','three')]],
    ['画一个传切配合，1号持球传给3号，1号空切篮下，3号回传给1号上篮。',
      [hold('1号持球','o1'),pass('1号持球传给3号','o1','o3'),act('1号空切篮下','cut','o1'),pass('3号回传给1号','o3','o1'),shot('1号上篮','o1','layup')]],
    ['3号持球突破到禁区，分给外线的2号接球投三分。',
      [hold('3号持球','o3'),act('3号持球突破到禁区','dribble','o3'),pass('分给外线的2号','o3','o2'),shot('2号接球投三分','o2','three')]],
    ['排一个半场高位挡拆，5 号给 1 号掩护。1 号往右突破，自己别投，传给顺下的 5 号上篮。',
      [{quote:'半场',value:{court:'half'}},screen('5 号给 1 号掩护',['o5']),act('1 号往右突破','dribble','o1'),
        {...shot('自己别投'),force:'must_not'},pass('传给顺下的 5 号上篮','o1','o5'),act('顺下的 5 号','roll','o5'),shot('5 号上篮','o5','layup')]]
  ];
  for (const [text,claims] of samples) {
    const result=run(text,claims);
    assert.equal(result.ok,true,text+JSON.stringify(result));
    assert.deepEqual(result.args.unresolved,[]);
    for (const claim of result.claims) assert.equal(claim.bindings.length, Object.values(claim.value.actors || {}).flat().length || claim.value.participants?.length || 0);
  }
});

test('队内术语先查已审知识，实际无匹配后只问一个动作问题',()=>{
  const text='来个我们队的“海鸥”，4号拿球，1号接球投';
  const claims=[hold('4号拿球'),shot('1号接球投')];
  const checkedTerms = new Set();
  const first = run(text,claims,{},{checkedTerms});
  assert.equal(first.code,'UNKNOWN_TERM');
  assert.equal(first.term,'海鸥');
  checkedTerms.add(first.term);
  const repeated = run(text,claims,{},{checkedTerms});
  assert.equal(repeated.ok,true);
  assert.deepEqual(repeated.args.unresolved.map(i=>i.field),['action']);
  assert.deepEqual(constraints(repeated,'opening_ball'),['o4']);
});

test('“让”字前后的跑动人与掩护人不互换，代词沿用穿出人，攻左篮并不指定场型',()=>{
  const text='攻左篮，老四在外围拿着球，老三老五先分开让一号从俩人中间钻过去，等他跑出来再关门，老四给他，接了就投个三分。';
  const result=run(text,[
    {quote:'攻左篮',value:{court:'half'}},hold('老四在外围拿着球'),
    {quote:'让一号从俩人中间钻过去',value:{kind:'cut',actors:{player:'o1'}}},
    {quote:'老三老五先分开让一号从俩人中间钻过去，等他跑出来再关门',value:{kind:'screen',actors:{player:'o3',by:['o3','o5'],for:'o1',against:[]}}},
    {quote:'老四给他',value:{kind:'pass',actors:{player:'o4',to:'o1'}}},
    {quote:'接了就投个三分',value:{kind:'receive',actors:{player:'o1'}}},shot('接了就投个三分','o1','three')
  ]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(constraints(result,'court'),[]);
  assert.deepEqual(constraints(result,'direction'),['left']);
  assert.deepEqual(result.claims.find(c=>c.value.relation==='gap_then_close').value.participants,['o3','o5','o1']);
  assert.deepEqual(result.claims.find(c=>c.value.kind==='pass').value.actors,{from:'o4',to:'o1'});
  assert.deepEqual(result.args.unresolved,[]);
  const short='画一个电梯门吧。4号在高位拿球，3号和5号让1号从中间穿过去再合上。';
  const questioned=run(short,[hold('4号在高位拿球'),screen('3号和5号让1号从中间穿过去再合上')]);
  assert.equal(questioned.ok,true);
  assert.deepEqual(questioned.args.unresolved.map(b=>b.field),['finish']);
});

test('突破方向和攻筐方向分别记录，未限定终结方式的禁投覆盖任何出手',()=>{
  const result=run('攻左篮，1号往右突破，自己别投，传给5号上篮。',[
    {quote:'1号往右突破',value:{kind:'dribble',actors:{player:'o1'},direction:'right'}},
    {...shot('自己别投','o1','three'),force:'must_not'},
    {quote:'传给5号上篮',value:{kind:'pass',actors:{player:'o1',to:'o5'}}},shot('5号上篮','o5','layup')
  ]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(constraints(result,'direction'),['left']);
  assert.deepEqual(constraints(result,'geometry'),['o1往右突破']);
  assert.deepEqual(constraints(result,'forbidden_action'),[{kind:'shot',player:'o1'}]);
  assert.deepEqual(constraints(result,'required_action')[0],{kind:'dribble',player:'o1'});
});

test('只对相同演员语义的角色别名自动归一，矛盾传球人仍拒绝',()=>{
  const text='1号持球传给3号';
  const holder={...hold(text,'o1'),bindings:[{role:'handler',player:'o1',source:{quote:text}}]};
  const pass={quote:text,value:{kind:'pass',actors:{player:'o1',to:'o3'}}};
  const result=run(text,[holder,pass]);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(constraints(result,'opening_ball'),['o1']);
  assert.equal(result.claims[0].bindings[0].role,'player');
  pass.value.actors.from='o2';
  assert.equal(run(text,[holder,pass]).ok,false);
});

test('独立的关门从句可以复用刚才穿越的两位队友，不能换成不相干的持球人',()=>{
  const text='攻左篮，老四在外围拿着球，老三老五先分开让一号从俩人中间钻过去，等他跑出来再关门，老四给他，接了就投个三分。';
  const claims=[
    {quote:'攻左篮',value:{direction:'left'}},hold('老四在外围拿着球'),
    {quote:'老三老五先分开让一号从俩人中间钻过去',value:{kind:'cross_between',actors:{player:'o1',by:['o3','o5']}}},
    screen('等他跑出来再关门'),
    {quote:'老四给他',value:{kind:'pass',actors:{from:'o4',to:'o1'}}},
    shot('接了就投个三分','o1','three')
  ];
  const ok=run(text,claims);
  assert.ok(ok.ok,JSON.stringify(ok));
  assert.deepEqual(ok.claims[3].bindings.map(b=>b.source.quote),['老三','老五','一号']);
  assert.deepEqual(ok.args.unresolved,[]);
  const wrong=structuredClone(claims);
  wrong[3].value.actors.by[0]='o4';
  assert.equal(run(text,wrong).ok,false);
});

test('同一句明确持球突破，可从运球人补回开场持球证据，动作行上的外线归接球人',()=>{
  const text='3号持球突破到禁区，分给外线的2号接球投三分。';
  const claims=[
    {quote:'3号持球突破到禁区',value:{kind:'dribble',actors:{player:'o3'}}},
    {quote:'分给外线的2号接球投三分',value:{kind:'pass',actors:{from:'o3',to:'o2'},zone:'perimeter'}},
    shot('2号接球投三分','o2','three')
  ];
  const ok=run(text,claims);
  assert.ok(ok.ok,JSON.stringify(ok));
  assert.equal(ok.claims.find(c=>c.value.kind==='hold').source.quote,'3号持球突破到禁区');
  assert.deepEqual(ok.claims.find(c=>c.value.zone).value,{zone:'perimeter',player:'o2'});
  assert.deepEqual(constraints(ok,'opening_ball'),['o3']);
  assert.equal(run(text,[hold('3号持球突破到禁区','o2'),...claims]).ok,false);
  assert.equal(run(text,claims.slice(1)).ok,false);
});
