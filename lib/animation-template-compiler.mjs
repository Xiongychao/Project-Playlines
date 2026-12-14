import { animationVersion, projectCourtPoint, unprojectCourtPoint } from './timeline-core.mjs';

const roster = ['o1','o2','o3','o4','o5','d1','d2','d3','d4','d5'];
const roleFields = ['player','target','defender','from','receiver','intendedTarget','by','against','beneficiary','passer','opponent'];
const issue = (code,message,actors=[]) => ({rule:'R01',code,severity:'error',message,actors});
const snapshot = value => JSON.parse(JSON.stringify(value));

function mapRoles(requested = {}) {
  const reserved = new Set();
  const map = {};
  for (const [source,target] of Object.entries(requested)) {
    if (!roster.includes(source) || !roster.includes(target) || source[0]!==target[0] || reserved.has(target)) return null;
    reserved.add(target);
    map[source]=target;
  }
  for (const source of roster) {
    if (map[source]) continue;
    const target = reserved.has(source) ? roster.find(id=>id[0]===source[0] && !reserved.has(id)) : source;
    if (!target) return null;
    reserved.add(target);
    map[source]=target;
  }
  return map;
}

function transformRoles(operation, assign) {
  const mapped = {...operation};
  for (const key of roleFields) if (assign[operation[key]]) mapped[key]=assign[operation[key]];
  return mapped;
}

function transformAction(action, assign, transformPoint) {
  const converted = transformRoles(action,assign);
  for (const key of ['points','after','via']) if (Array.isArray(converted[key])) converted[key]=converted[key].map(transformPoint);
  for (const key of ['at','control']) if (Array.isArray(converted[key])) converted[key]=transformPoint(converted[key]);
  return converted;
}

function remapText(value, assign) {
  return typeof value==='string' ? value.replace(/(进攻|防守|红|蓝|攻|守)\s*([1-5])|(?<!\d)([1-5])(?=\s*号)/g,
    (match,team,number,implicit)=>{
      const side=['防守','蓝','守'].includes(team)?'d':'o';
      const id=assign[side+(number || implicit)];
      return id ? match.replace(/[1-5]/,id.slice(1)) : match;
    }) : value;
}

export function compileActionTemplate(template, options = {}) {
  const play = template?.play;
  if (!play?.frames?.length || play.animationVersion!==animationVersion) {
    return {ok:false,issues:[issue('template.version','找不到此动作版本。请选择同版系统动作或另起新回合。')]};
  }
  if (!['left','right'].includes(options.direction) || options.court!=='half' || play.court!=='half') {
    return {ok:false,issues:[issue('template.court','该素材使用半场。请选择半场攻筐方向，或另起半场回合。')]};
  }
  const assign = mapRoles(options.roles);
  if (!assign) return {ok:false,issues:[issue('template.roles','动作角色必须同队且一一对应，请重新指定。')]};
  const reflected = play.direction!==options.direction;
  const point = (coords) => {
    if (!reflected) return coords;
    const [x,y]=projectCourtPoint(coords,'half');
    return unprojectCourtPoint([14-x,15-y],'half');
  };
  const cloned = snapshot(play);
  const frames = cloned.frames.map(frame=>({
    ...frame,title:remapText(frame.title,assign),note:remapText(frame.note,assign),ball:assign[frame.ball] || frame.ball,
    players:frame.players.map(player=>{
      const [x,y]=point([player.x,player.y]);
      return {...player,id:assign[player.id],x,y};
    }),
    actions:frame.actions.map(action=>transformAction(action,assign,point)),
    ...(frame.motionActions&&{motionActions:frame.motionActions.map(action=>transformAction(action,assign,point))}),
    ...(frame.ballAction&&{ballAction:transformAction(frame.ballAction,assign,point)}),
    ...(frame.ballEvent&&{ballEvent:transformAction(frame.ballEvent,assign,point)}),
    ...(frame.reviewStarts&&{reviewStarts:Object.fromEntries(Object.entries(frame.reviewStarts).map(([id,t])=>[assign[id],t]))})
  }));
  const screens = (cloned.screens || []).map(source=>{
    const screen=transformRoles(source,assign);
    if (!reflected) return screen;
    const [x,y]=screen.center;
    return {...screen,center:[14-x,15-y],tangent:screen.tangent.map(axis=>-axis)};
  });
  const first = frames[0];
  const start = options.startFrame;
  const hasOpening = start?.players?.some(player=>player.placed!==false);
  if (hasOpening && start.ball!==first.ball) {
    return {ok:false,issues:[issue('template.possession','当前帧球权无法接续这个动作。请补传、调整映射或另起回合。',[start.ball,first.ball].filter(Boolean))]};
  }
  if (hasOpening) {
    const mismatched=first.players.filter(player=>{
      const existing=start.players.find(({id})=>id===player.id);
      if (!existing || existing.placed===false) return true;
      const a=projectCourtPoint([player.x,player.y]);
      const b=projectCourtPoint([existing.x,existing.y]);
      return Math.hypot(a[0]-b[0],a[1]-b[1])>.02;
    }).map(({id})=>id);
    if (mismatched.length) {
      return {ok:false,issues:[issue('template.disconnected','前一帧与模板开场站位不相接。请先补位、改映射或另起回合。',mismatched)]};
    }
  }
  return {ok:true,roles:assign,play:{...cloned,title:remapText(cloned.title,assign),description:remapText(cloned.description,assign),
    direction:options.direction,frames,screens}};
}
