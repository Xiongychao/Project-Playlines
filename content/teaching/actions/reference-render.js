(() => {
  const PL = window.PL;
  const asPoint = point => PL.unprojectCourtPoint(point, 'half');
  const rim = [12.425, 7.5];

  // The numbered tokens and ball playback use the same court and timeline as Playlines.
  PL.referencePlay = (record, lineup) => {
    let prior = lineup;
    let priorTime = 0;
    let ball = 'o1';
    const frames = record.beats.map((beat, index) => {
      const positions = {...prior, ...beat.positions};
      const players = Object.entries(positions).map(([id, point]) => {
        const [x, y] = asPoint(point);
        return {id, x, y};
      });
      const actions = (beat.routes || []).map(({kind, player, via = [], target}) => {
        const start = kind === 'shot' ? positions[player] : prior[player];
        const end = target ? positions[target] : kind === 'shot' ? rim : positions[player];
        const control = kind !== 'shot' ? {} :
          {control: asPoint([(start[0] + end[0]) / 2, Math.min(start[1], end[1]) - 1.75])};
        return {kind, player, target, ...control, points:[start, ...via, end].map(asPoint)};
      });
      const frame = {
        id: record.id + '-' + (index + 1), title:beat.title, note:beat.note,
        duration:beat.t - priorTime, players, actions, marks:beat.marks, guide:beat.guide,
        ball: Object.hasOwn(beat, 'ball') ? beat.ball : ball,
      };
      prior = positions;
      priorTime = beat.t;
      ball = frame.ball;
      return frame;
    });
    return {id:record.id,title:record.title,court:'half',direction:'right',timeMode:'duration',frames};
  };

  PL.referenceCourt = (frame, options) => {
    const line = ([x1,y1],[x2,y2],attributes) =>
      '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" ' + attributes + '/>';
    const marks = (frame.marks || []).map(({by, against, ends}) => line(...ends,
      'data-reference-screen="' + by + '" data-against="' + against + '" stroke="#59321e" stroke-width=".085" stroke-linecap="round"'));
    const guide = frame.guide?.map(id => frame.players.find(player => player.id === id))
      .map(({x,y}) => PL.projectCourtPoint([x,y]));
    if (guide) marks.unshift(line(...guide, 'data-denial-guide="" stroke="#3c3846" stroke-width=".06" stroke-dasharray=".15 .12"'));
    return PL.court(frame, options).replace('</svg>', marks.join('') + '</svg>');
  };

  PL.reviewCourt = (frame, play, time, roles = [], pixelsPerMeter = 1) => {
    const actions = (frame.actions || []).filter(action =>
      PL.actionKind(action.kind) !== 'screen' && (!roles.length || roles.includes(action.player)));
    const screens = play.screens.filter(({from,to}) => time + 1e-9 >= from && time <= to + 1e-9)
      .map(({by,against,center:[x,y],tangent:[tx,ty]}) => {
        const angle = Math.atan2(ty,tx) * 180/Math.PI;
        return '<rect data-review-screen="" data-screen-by="' + by + '" data-screen-against="' + against +
          '" transform="translate(' + x + ' ' + y + ') rotate(' + angle +
          ')" x="-.43" y="-.09" width=".86" height=".18" rx=".02" fill="#3e2a25" pointer-events="none"/>';
      });
    return PL.court({...frame,actions}, {...play,filter:'all',showBall:true,
      tokenScale:play.id==='AR-01' ? .76 : undefined}, pixelsPerMeter)
      .replaceAll('fill="#b84427"','fill="#a9282f"')
      .replaceAll('fill="#216963"','fill="#235992"')
      .replace(/data-player="([od][1-5])"/g,(attribute,id)=>
        roles.length && !roles.includes(id) ? attribute+' opacity=".27"' : attribute)
      .replace('</svg>',screens.join('') + '</svg>');
  };
})();
