import { compileActionTemplate } from './animation-template-compiler.mjs';
import { projectCourtPoint } from './timeline-core.mjs';

function matchingFrame(a,b,court) {
  if (a.ball!==b.ball || a.players.length!==b.players.length) return false;
  return a.players.every(({id,x,y})=>{
    const target=b.players.find(player=>player.id===id);
    if (!target) return false;
    const [ax,ay]=projectCourtPoint([x,y],court);
    const [bx,by]=projectCourtPoint([target.x,target.y],court);
    return Math.hypot(ax-bx,ay-by)<=.02;
  });
}

function fail(message, index, issue) {
  const error=new Error(message);
  error.issue={
    rule:issue?.rule || 'R09', code:issue?.code || 'template.boundary',severity:'error',
    branch:'main', message, actors:issue?.actors || [],path:`subactions[${index}]`
  };
  throw error;
}

export function expandGenerationTemplates(draft, references, templates, locked = 0) {
  if (references==null || (Array.isArray(references) && !references.length)) return draft;
  if (!Array.isArray(references) || references.length>6) fail('每个决策过渡最多引用一个已发布动作，单轮至多六项。',0);
  const compiled=new Map();
  for (const [index,request] of references.entries()) {
    const { templateId, templateVersion, from, to, after, roles = [] }=request || {};
    const template=templates?.find(item=>item.id===templateId && item.templateVersion===templateVersion);
    const roleMap=Array.isArray(roles) && roles.every(role=>role && typeof role.from==='string' && typeof role.to==='string')
      ? Object.fromEntries(roles.map(role=>[role.from,role.to])) : null;
    if (!template || !Number.isInteger(from) || !Number.isInteger(to) || from<0 || to<=from ||
        to>=template.play.frames.length || !Number.isInteger(after) || after<Math.max(0,locked-1) ||
        after>=draft.frames.length-1 || compiled.has(after) || !roleMap || roles.length!==Object.keys(roleMap).length) {
      fail('动作版本、裁剪范围、角色或目标过渡无效。',index);
    }
    const begin=template.play.frames[from].t, end=template.play.frames[to].t;
    const part={...template,play:{ ...template.play,frames:template.play.frames.slice(from,to+1),
      screens:(template.play.screens ?? []).filter(screen=>screen.from>=begin && screen.to<=end) }};
    if (template.play.screens?.some(screen=>screen.from<end && screen.to>begin && (screen.from<begin || screen.to>end))) {
      fail('动作范围请包含完整的掩护建立和解除。',index);
    }
    const first=draft.frames[after], last=draft.frames[after+1];
    const result=compileActionTemplate(part,{court:draft.court,direction:draft.direction,roles:roleMap,startFrame:first});
    if (!result.ok) fail(result.issues[0].message,index,result.issues[0]);
    if (!matchingFrame(result.play.frames.at(-1),last,draft.court)) fail('所选动作的末态站位或球权与下一决策帧不相接。',index);
    if (last.actions.length) fail('引用的子动作负责整个过渡。下一决策帧请只提供末态，避免重复写球权动作。',index);
    const maximum=25;
    const frames=result.play.frames.slice(1).map((frame,step,all)=>{
      const parent=last.id;
      const id=step===all.length-1?parent:`${parent}-sub-${step+1}`;
      const previous=step===0?first.id:`${parent}-sub-${step}`;
      const weight=frame.duration/(end-begin)*(last.weight || 1);
      const actions=frame.actions.map((action,number)=>({...action,id:`${id}-a${number+1}`,fromFrameId:previous,toFrameId:id,
        label:action.label || frame.title}));
      return {...frame,id,weight,actions,parentFrameId:parent,decision:step===all.length-1,
        decisionT:last.decisionT ?? last.t,templateStep:{id:templateId,version:templateVersion,step:from+step+1,position:(frame.t-begin)/(end-begin)}};
    });
    if (frames.length + draft.frames.length>maximum) fail('展开后超过 25 个关键节点，请分段或选择其他锚点。',index);
    const screens=result.play.screens.map(screen=>({...screen,id:`${last.id}-${screen.id}`,
      from:(screen.from-begin)/(end-begin),to:(screen.to-begin)/(end-begin)
    }));
    compiled.set(after,{frames,template,begin,end,roles:result.roles,screens});
  }
  const total=draft.frames.length+[...compiled.values()].reduce((sum,item)=>sum+item.frames.length-1,0);
  if (total>25) fail('所有子动作展开后超过 25 个节点。请分段。',references.length-1);
  const frames=draft.frames.flatMap((frame,index)=>compiled.get(index-1)?.frames || (index<locked?[frame]:[{...frame,decision:true}]));
  return {...draft,frames,decisionFrameIds:frames.filter(frame=>frame.decision!==false).map(frame=>frame.id),
    templateRefs:[...(draft.templateRefs ?? []), ...[...compiled].map(([index,{template,roles,begin,end,screens}])=>({
      id:template.id,version:template.templateVersion,roles,after:draft.frames[index].id,
      before:draft.frames[index+1].id,begin,end,screens
    }))]};
}
