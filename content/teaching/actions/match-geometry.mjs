// Use original Playlines percentages. Corrections live only in the review copy.
// Each entry is [first frame, last frame, role, x, y] (zero-based, inclusive).
const spots = {
  'nba-spurs-horns-backdoor': [
    [0,10,'o4',86,10],[0,10,'d4',85,17],[0,4,'d2',87,85],[5,5,'d2',79,84],
    [0,0,'o3',58,66],[0,0,'d3',65,63],[1,1,'o3',69,53],[1,1,'d3',76,54],
    [2,10,'o3',80,34],[2,6,'d3',81,41],[7,10,'d3',82,41],
    [0,0,'o5',58,34],[0,0,'d5',65,37],[1,1,'o5',46,40],[1,1,'d5',54,42],
    [2,2,'o5',33,45],[2,2,'d5',42,46],[3,3,'o5',42,76],
  ],
  'nba-suns-spain-roll': [
    [0,6,'d3',86,16],[0,10,'d4',86,85],[0,0,'o1',23,51],[0,0,'d1',30,51],[0,0,'d2',71,63],
    [1,2,'o1',23,51],[1,2,'d1',30,51],[1,1,'d2',71,64],[2,2,'d2',66,64],
    [2,3,'o5',31,58],[3,3,'o1',28,68],[3,3,'d1',25,61],
    [3,3,'d2',63,67],[4,4,'d2',60,66],[4,4,'o5',38,48],
    [4,4,'d5',44,54],[5,6,'o2',51,54],[5,5,'d5',44,54],
    [5,5,'d1',40,63],[6,6,'d1',40,60],[6,6,'d5',47,49],[6,8,'d2',55,69],
    [7,10,'o2',33,71],[7,7,'d1',39,63.8],[8,10,'d1',39,68],[7,7,'d5',56,49],
    [8,8,'d5',64,49.5],[9,9,'d5',70,50],
  ],
  'nba-warriors-high-post-split': [
    [0,0,'d2',35,49],[1,1,'d2',36,50],[2,2,'d2',40,53],[3,3,'d2',42,51],[3,3,'d1',46,66],
    [4,4,'d1',45,73],[4,4,'d2',50,60],[4,4,'o1',38,72],
    [5,5,'o2',61,63],[5,5,'d2',54,62],
    [6,7,'d5',65,48],
  ],
  'nba-raptors-box-and-one': [
    [1,1,'d1',33,46],[2,2,'d1',33,48],[3,4,'d1',34,55],
    [6,7,'d5',79,83],[8,8,'d5',78,66],[10,10,'d1',44.2,22.3],
  ],
  'nba-lakers-scram-switch': [
    [0,10,'d2',86,85],[0,10,'d3',85,18],[0,0,'o5',49,53],[0,2,'d5',58,54],[6,6,'d4',47,44],[2,2,'d1',22,56],
    [5,6,'d1',42,56],[10,10,'d4',28.5,46],
  ],
  'wnba-hedge-low-help': [
    [0,10,'d3',77,79],[0,0,'d4',59,60],[2,2,'d1',47,26],[3,3,'d1',40,34],
    [5,5,'o4',48,65],[6,6,'o4',44,65],[7,7,'o4',39,63],
    [6,6,'d1',53,52],[7,11,'d1',54,52],[9,9,'d5',76,47],
    [9,9,'d4',56,60],[10,11,'d4',44,62],[10,10,'d5',78,54],[11,11,'d5',84,52],
  ],
  'cba-post-double': [
    [0,3,'d3',45,25],[0,0,'d4',78,30],[1,1,'d4',76,32],[0,1,'d5',80.5,59],[3,3,'d4',71,36],
  ],
  'cba-two-three-zone': [[4,6,'d2',45,78],[7,7,'d3',77,18],[9,9,'d5',72,61],[10,10,'o5',83,65],[10,10,'d5',77,61]],
};
// These paths use court metres.
const metres = {
  roll: [
    [3,3,'d4',8.14,9.74],[6,6,'d4',10.1,8.45],[4,6,'d1',8.15,10.50],
    [4,4,'d5',11.4,5.76],[5,5,'d5',11.59,6.61],[6,6,'d5',11.91,6.92],
  ],
  'CT-11': [
    [3,5,'d1',7.94,7.3],[2,2,'d2',7.91,8.63],[3,3,'d2',8.02,8.9],
    [4,4,'d2',7,10.5],[5,5,'d2',6.55,11.2],
  ],
};
const metreBends = {
  roll: {'4:d1':[[6.36,11.08],[7.4,11.42]],'4:d4':[[8.15,9.27]],'4:d5':[]},
  'CT-11': {
    '2:d1':[[4.89,10.7],[4.9,9.55],[5.22,8.65]],
    '3:d1':[[6.35,8.15],[7.25,8.19],[7.84,7.90]],
  },
};
const shotControls = {
  roll:[12.66,9.2],
};
const bends = {
  'nba-spurs-horns-backdoor': {'1:o3':[],'1:d3':[],'3:o5':[[37,52],[39,64]]},
  'nba-suns-spain-roll': {
    '3:d1':[[25,53],[24,57]], '3:o1':[[20,57],[22,63]],
    '6:d5':[[44,50]],'7:o2':[[44.5,63],[42,70]],
  },
  'nba-warriors-high-post-split': {'4:o2':[[41,60],[46,64]]},
  'nba-lakers-scram-switch': {'2:d1':[[25,49]],'3:d1':[[22,63],[32,65]],'5:d5':[[37,64]],'7:d1':[[35,55],[34,46],[43,36]]},
  'wnba-hedge-low-help': {'3:d1':[[42,27],[40,30]],'8:o4':[],'10:d4':[[52,64]]},
};

export function adjust(original, PL) {
  const play = structuredClone(original);
  const {id,frames}=play;
  // The roll and catch were split from the same stored node. Keep the
  // helper's two positions independent even when the ball target holds.
  if(id==='roll') frames[4].players=structuredClone(frames[4].players);
  const pos = (i,role)=>frames[i].players.find(p=>p.id===role);
  const point = (i,role)=>[pos(i,role).x,pos(i,role).y];
  const convert = xy=>PL.unprojectCourtPoint(xy,play.court);
  const fixes = [...(spots[id]||[]), ...(metres[id]||[]).map(([a,b,r,x,y])=>[a,b,r,...convert([x,y])])];
  if(id==='nba-lakers-scram-switch') frames[7].duration=1;
  for (const [start,end,role,x,y] of fixes) {
    for (let i=start;i<=end;i++) Object.assign(pos(i,role),{x,y});
  }
  // Endpoints and arrows must use the corrected paths, including passes and shots.
  for(const [i,frame] of frames.entries()){
    if(!i) continue;
    const actions = frame.actions.filter(a=>a.kind!=='screen');
    for(const {id:role} of frame.players){
      const from=point(i-1,role), to=point(i,role);
      const line=actions.find(a=>a.player===role&&!PL.isBallRouteAction(a));
      if(line||from[0]!==to[0]||from[1]!==to[1]){
        const key=i+':'+role;
        const via=metreBends[id]?.[key]?.map(convert) ?? bends[id]?.[key] ?? line?.points.slice(1,-1) ?? [];
        const points=[from,...via,to];
        if (line) line.points=points;
        else actions.push({player:role,kind: role[0]==='d'?'defend':frame.ball===role?'dribble':'run',points});
      }
    }
    for(const action of actions.filter(PL.isBallRouteAction)){
      const isPass=action.kind==='pass';
      if (!isPass && shotControls[id]) action.control=convert(shotControls[id]);
      action.points=isPass?[point(i-1,action.player),point(i,action.target)]:
        [point(i,action.player),PL.fibaHoop(play.court,play.direction)];
    }
    frame.actions=actions.filter(a=>PL.isBallRouteAction(a) ||
      a.points?.some(([x,y])=>x!==a.points[0][0]||y!==a.points[0][1]));
  }
  return play;
}
