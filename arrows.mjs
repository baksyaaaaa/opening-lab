const SVG='http://www.w3.org/2000/svg';
export function createBoardArrows(board){
  const stage=document.createElement('div');
  stage.className='board-stage';
  Object.assign(stage.style,{position:'relative',minWidth:'0',overflow:'clip'});
  board.before(stage);stage.append(board);
  const layer=document.createElementNS(SVG,'svg');
  layer.setAttribute('class','board-arrows');
  layer.setAttribute('viewBox','0 0 8 8');
  layer.setAttribute('aria-hidden','true');
  Object.assign(layer.style,{position:'absolute',inset:'2px',width:'calc(100% - 4px)',height:'calc(100% - 4px)',pointerEvents:'none',overflow:'hidden',zIndex:'7'});
  stage.append(layer);
  const center=(sq,flipped)=>{
    const x=sq.charCodeAt(0)-97, y=8-Number(sq[1]);
    return [(flipped?7-x:x)+.5,(flipped?7-y:y)+.5];
  };
  const el=(tag,attrs)=>{
    const n=document.createElementNS(SVG,tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
    return n;
  };
  return (arrows,flipped)=>{
    layer.replaceChildren();
    for(const arrow of arrows.filter(a=>!a.idea).slice(0,1)){
      const {from,to,bend,idea}=arrow;
      const [x,y]=center(from,flipped),[u,v]=center(to,flipped);
      const dx=u-x,dy=v-y;
      let points=[[x,y]];
      if(bend&&Math.abs(dx)*Math.abs(dy)===2)points.push(Math.abs(dx)>Math.abs(dy)?[u,y]:[x,v]);
      points.push([u,v]);
      const [lx,ly]=points[points.length-2];
      const len=Math.hypot(u-lx,v-ly);
      if(!len)continue;
      const hx=(u-lx)/len,hy=(v-ly)/len;
      const tip=[u-hx*.17,v-hy*.17];
      const base=[tip[0]-hx*.24,tip[1]-hy*.24];
      const [fx,fy]=points[1];
      const first=Math.hypot(fx-x,fy-y);
      points[0]=[x+(fx-x)*.24/first,y+(fy-y)*.24/first];
      const d='M'+points.slice(0,-1).concat([base]).map(p=>p.join(' ')).join(' L');
      const outline=el('path',{d,class:'arrow-outline'});
      const shaft=el('path',{d,class:'arrow-shaft'});
      const head=el('polygon',{points:[tip,[base[0]+hy*.13,base[1]-hx*.13],[base[0]-hy*.13,base[1]+hx*.13]].map(p=>p.join(',')).join(' '),class:'arrow-head'});
      const group=el('g',{class:idea?'arrow-idea':'arrow-played','data-from':from,'data-to':to});
      Object.assign(outline.style,{strokeWidth:'.13',strokeOpacity:'.48'});
      Object.assign(shaft.style,{strokeWidth:'.085',strokeOpacity:'.78'});
      Object.assign(head.style,{strokeWidth:'.026',fillOpacity:'.85'});
      group.append(outline,shaft,head);layer.append(group);
    }
  };
}
const central=new Set(['d4','d5','e4','e5']);
const banks={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const files='abcdefgh';
function squaresFromAttack(game,move){
  const out=[];
  for(const f of files)for(let i=1;i<=8;i++){
    const sq=f+i,p=game.get(sq);
    if(sq===move.to||!game.attackers(sq,move.color).includes(move.to))continue;
    const enemy=p&&p.color!==move.color;
    const score=enemy?(p.type==='k'?100:p.type==='q'?85:p.type==='r'?75:central.has(sq)?60:p.type==='b'||p.type==='n'?55:10):central.has(sq)?30:0;
    if(score)out.push({sq,p:enemy?p:null,score});
  }
  return out.sort((a,b)=>b.score-a.score);
}
export function explainMove(game,m){
  const arrows=[{from:m.from,to:m.to,bend:m.piece==='n'}];
  let text;
  const pushIdea=(target)=>arrows.push({from:m.to,to:target,bend:m.piece==='n',idea:true});
  if(m.isKingsideCastle()||m.isQueensideCastle()){
    const r=m.from[1],k=m.isKingsideCastle();
    arrows.push({from:(k?'h':'a')+r,to:(k?'f':'d')+r,idea:true});
    text='Castling protects the king and brings the rook toward the center.';
  }else if(m.promotion){
    text='The pawn reaches the last rank and becomes a '+banks[m.promotion]+'.';
  }else{
    const top=squaresFromAttack(game,m)[0];
    if(game.isCheckmate())text='The king is in check with no legal escape.';
    else if(game.isCheck()){
      text='Check makes the opponent deal with their king before continuing their plan.';
      if(top?.p?.type==='k')pushIdea(top.sq);
    }else if(m.captured){
      text='This takes the '+banks[m.captured]+' on '+m.to+'.';
      if(top?.p&&top.score>=55){text+=' Your '+banks[m.piece]+' also attacks '+top.sq+'.';pushIdea(top.sq);}
    }else if(top?.p && top.score>=55){
      pushIdea(top.sq);
      text='Your '+banks[m.piece]+' puts pressure on the '+banks[top.p.type]+' on '+top.sq+'.';
    }else if(m.piece==='p'&&central.has(m.to)){
      text='This pawn claims space in the center'+(top&&!top.p?' and controls '+top.sq+'.':'.');
      if(top&&!top.p)pushIdea(top.sq);
    }else if(top&&!top.p){
      pushIdea(top.sq);
      text='Your '+banks[m.piece]+' now controls '+top.sq+', one of the center squares.';
    }else if(['n','b'].includes(m.piece)&&Number(m.from[1])===(m.color==='w'?1:8)){
      text='This develops the '+banks[m.piece]+' off the back rank and gives it more room to work.';
    }else if(m.piece==='p'){
      const f=m.to[0],rank=Number(m.to[1]);
      const adjacent=[files[files.indexOf(f)-1],files[files.indexOf(f)+1]].filter(Boolean).map(k=>k+(rank+(m.color==='w'?1:-1))).filter(sq=>game.attackers(sq,m.color).includes(m.to));
      if(adjacent.length){text='The pawn now guards '+adjacent.join(' and ')+'.';pushIdea(adjacent[0]);}
    }
  }
  return {arrows,text:text||null,san:m.san,from:m.from,to:m.to,piece:banks[m.piece]};
}
