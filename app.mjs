import { Chess } from './chess.mjs?v=position-2';
import original from './lines.mjs?v=position-2';
import expanded from './new-lines.mjs?v=position-2';
import deep from './deep-lines.mjs?v=position-2';
import {createBoardArrows,explainMove} from './arrows.mjs?v=position-2';
import catalog from './catalog-data.mjs?v=six-openings-1';
import fieldGuide from './field-guide.mjs?v=six-openings-1';
import {createMoveSound} from './move-sound.mjs?v=position-2';
import {planFor,positionPlan,positionContext} from './opening-plans.mjs?v=six-openings-1';
const recentCourses=new Set(fieldGuide.map(row=>row[0]));
const raw=[...original,...expanded,...deep,...fieldGuide]; // Original line IDs stay stable for saved review progress.
const $=id=>document.getElementById(id);
const allLines=raw.map(([course,color,title,san,note,authoredPly],id)=>{
  const g=new Chess();
  const moves=san.split(' ').map(s=>{
    const pos=g.fen().split(' ').slice(0,4).join(' ');
    const m=g.move(s,{strict:true});
    return {from:m.from,to:m.to,promotion:m.promotion,san:m.san,key:pos+' '+m.from+m.to+(m.promotion||'')};
  });
  return {course,color,title,moves,note,id,authoredPly};
});
// Reuse the setup only when its position and planned move were already taught.
const taught=new Map(), allAsked=new Set(), fullLines=new Set(), drillKeys=new Set();
const lines=allLines.filter(line=>{
  const seen=taught.get(line.course)||new Set();
  taught.set(line.course,seen);
  const decisions=line.moves.flatMap((m,i)=>i%2===(line.color==='w'?0:1)?[i]:[]);
  const firstNew=decisions.find(i=>!seen.has(line.moves[i].key));
  if(firstNew===undefined)return false;
  const fullKey=line.moves.map(m=>m.san).join(' ');
  if(fullLines.has(fullKey))return false;
  const isFirst=seen.size===0;
  line.branchPly=isFirst&&!['Alien Gambit','Martian Gambit'].includes(line.course)?0:
    isFirst?(line.course==='Alien Gambit'?8:10):firstNew;
  if(Number.isInteger(line.authoredPly)){
    // New branches begin at the authored position or just after any overlap,
    // including transpositions from another opening card.
    const lastOverlap=decisions.filter(i=>i>=line.authoredPly&&allAsked.has(line.moves[i].key)).at(-1);
    line.branchPly=Math.max(line.authoredPly,lastOverlap===undefined?0:lastOverlap+2);
  }
  const asked=decisions.filter(i=>i>=line.branchPly);
  if(!asked.length)return false;
  const drillKey=asked.map(i=>line.moves[i].key).join('\n');
  if(drillKeys.has(drillKey))return false;
  fullLines.add(fullKey);drillKeys.add(drillKey);
  asked.forEach(i=>allAsked.add(line.moves[i].key));
  decisions.forEach(i=>seen.add(line.moves[i].key));
  return true;
});
const courses=catalog.map(row=>row[0]);
const groups=new Map(courses.map(name=>[name,lines.filter(l=>l.course===name)]));
const slug=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const meta=new Map(catalog.map(([name,color,kind,san,desc])=>[name,{name,color,kind,san,desc,slug:slug(name)}]));
const courseFromSlug=new Map([...meta.values()].map(row=>[row.slug,row.name]));
const routeFor=name=>'#train='+meta.get(name).slug;
const descriptions={
  learn:'Learn the setup once. Other lines jump straight to a new decision.',
  review:'Practice due lines first. Clean solves move to a longer interval; missed lines come back sooner.',
  drill:'Build a streak by finishing branches without a miss or a hint.',
  timed:'Solve as many branches as you can in one minute. A mistake costs five seconds.'
};
const intervals=[1,2,4,7,14,30,60], storageKey='opening-lab-progress-v1';
let saved={};
try {const v=JSON.parse(localStorage.getItem(storageKey)||'{}');if(v&&typeof v==='object'&&!Array.isArray(v))saved=v;}catch{}
const remember=()=>{try{localStorage.setItem(storageKey,JSON.stringify(saved));}catch{}};
const moveSound=createMoveSound(saved.moveSound!==false);
const syncSoundButton=()=>{
  $('moveSound').textContent=moveSound.enabled?'Sound: on':'Sound: off';
  $('moveSound').setAttribute('aria-pressed',String(moveSound.enabled));
};
$('moveSound').addEventListener('click',()=>{
  moveSound.setEnabled(!moveSound.enabled);saved.moveSound=moveSound.enabled;remember();syncSoundButton();
});
syncSoundButton();
let course=courses.includes(saved.course)?saved.course:courses[0], mode='learn', line, game, flipped, cursor, selected, last, busy, done, errors, aided, solved=0, streak=0, queue=[], deadline=0, timedState='idle', seq=0, tone='', msg='', note='';
const pieceNames={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
const pieceImage=(piece)=>'./pieces/'+piece.color+piece.type+'.svg';
const board=$('board');
const paintArrows=createBoardArrows(board);
const squares=Array.from({length:64},()=>{const b=document.createElement('button');b.type='button';board.append(b);return b;});
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let visual=null,drag=null,suppressClickUntil=0;
let initialPly=0, replaying=false, idea=null, revealed=false, lastPlanKey='', lastPlanText='', lastTurnPlan='';
const playable=()=>!busy&&!done&&game.turn()===line.color&&(mode!=='timed'||timedState==='active');
const at=(square)=>squares.find(s=>s.dataset.square===square);
const best=(key)=>Number(saved[key]?.[course])||0;
const setBest=(key,value)=>{if(value>best(key)){saved[key]={...saved[key],[course]:value};remember();}};
const pool=()=>groups.get(course);
const due=x=>!saved.reviews?.[x.id]||saved.reviews[x.id].due<=Date.now();
const dueCount=()=>pool().filter(due).length;
const shuffle=array=>{const a=[...array];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
for(const c of courses){const o=new Option(c,c);$('course').add(o);}
$('course').value=course;
function say(status,detail='',style=''){msg=status;note=detail;tone=style;}
function choose(first=false){
  const p=pool();
  if(mode==='learn')return first?(p.find(l=>!completed(l))||p[0]):p[(p.indexOf(line)+1)%p.length];
  if(!queue.length){
    if(mode==='review'){
      const available=p.filter(due);
      if(!available.length)return null;
      queue=shuffle(available);
    }else queue=shuffle(p);
    if(queue.length>1&&queue[0]===line)queue.push(queue.shift());
  }
  return queue.shift();
}
function tick(){return timedState==='active'?Math.max(0,Math.ceil((deadline-Date.now())/1000)):timedState==='ended'?0:60;}
function stopTimed(){
  if(timedState!=='active')return;
  timedState='ended';++seq;idea=null;busy=false;selected=null;setBest('timedBest',solved);
  say('Time’s up!',solved+' '+(solved===1?'line':'lines')+' cleared. Best: '+best('timedBest')+'.','good');render();
}
function start(x,{replay=false}={}){
  const orientation=flipped, startPly=initialPly;
  replaying=replay;initialPly=0;revealed=false;lastPlanKey='';lastTurnPlan='';
  ++seq;cancelDrag();visual=null;idea=null;suppressClickUntil=0;line=x||pool()[0];game=new Chess();cursor=0;selected=null;last=null;busy=false;done=!x;
  errors=0;aided=false;flipped=replay?orientation:line.color==='b';
  if(!x){say('You’re caught up.','Use Learn or Streak for more reps. Your scheduled lines will return here.','good');render();return;}
  if(mode==='timed'&&timedState!=='active'){say('Ready for a 60-second round?','Each line starts at its practice position.');render();return;}
  initialPly=replay?startPly:line.branchPly;
  while(cursor<initialPly)playExpected(false);
  if(initialPly>0)say('Your move.','Setup played for you. Find the next move in this branch.');
  else say(line.color==='w'?'Your move.':'Waiting for White…',mode==='learn'?'Use the plan above, or press Hint to reveal the move.':'');
  render();
  return reply();
}
function restart(modeName=mode){
  mode=modeName;solved=0;streak=0;queue=[];deadline=0;timedState='idle';
  start(mode==='timed'?pool()[0]:choose(true));
}
function playExpected(animate=true){
  const m=line.moves[cursor++];
  const input={from:m.from,to:m.to};if(m.promotion)input.promotion=m.promotion;
  const played=game.move(input);last=m;
  if(animate){
    const file=m.from[0],rank=m.from[1];
    const castled=played.isKingsideCastle()||played.isQueensideCastle();
    visual=[{from:m.from,to:m.to},...(castled?[{from:(played.isKingsideCastle()?'h':'a')+rank,to:(played.isKingsideCastle()?'f':'d')+rank}]:[])];
  }
  return played;
}
function reply(){
  if(cursor>=line.moves.length){finish();return;}
  if(game.turn()===line.color){render();return;}
  busy=true;const snap=seq;render();
  window.setTimeout(()=>{
    if(snap!==seq)return;
    if(mode==='timed'&&tick()===0){stopTimed();return;}
    const played=playExpected();
    moveSound.play({capture:Boolean(played.captured),own:false,delay:reduced.matches?0:.145});busy=false;
    if(cursor===line.moves.length){finish();return;}
    say('Your move.',mode==='learn'?'Try the next move in the line.':'');render();
  },mode==='timed'?205:275);
}
function finish(){
  done=true;busy=false;selected=null;if(!replaying)solved++;
  if(!completed(line)){saved.completed={...saved.completed,[line.id]:true};remember();}
  if(mode==='drill'&&!replaying){if(!errors&&!aided)streak++;else streak=0;setBest('streakBest',streak);}
  if(mode==='review'&&!replaying){
    const old=saved.reviews?.[line.id];
    const clean=errors===0&&!aided;
    const level=clean?Math.min((old?.level??-1)+1,intervals.length-1):0;
    const wait=clean?intervals[level]*86400000:10*60000;
    saved.reviews={...saved.reviews,[line.id]:{level:clean?level:-1,due:Date.now()+wait}};remember();
  }
  if(mode==='timed'){
    setBest('timedBest',solved);say('Line cleared.',solved+' this round.','good');const snap=seq;render();
    setTimeout(()=>{if(snap!==seq)return;if(tick()===0)stopTimed();else start(choose());},310);
  }else{
    let title=mode==='drill'&&(errors||aided)?'Line cleared with help.':'Line cleared.';
    const extra=mode==='review'&&!replaying?(errors||aided?' Review again in 10 minutes.':' Scheduled for later.'):'';
    say(title,planFor(course)[1]+extra,'good');render();
  }
}
function coachMove(title,style='',extra='',showAnswer=false){
  const expected=line.moves[cursor];
  if(!expected)return;
  if(style==='bad'&&mode==='timed'){
    deadline-=5000;
    if(tick()===0){stopTimed();return;}
  }
  idea=null;aided=true;revealed=showAnswer;
  if(mode==='drill')streak=0;
  const piece=pieceNames[game.get(expected.from)?.type]||'piece';
  say(title,(showAnswer?'Move your '+piece+' from '+expected.from+' to '+expected.to+' ('+expected.san+').':'Try again using the plan above.')+extra,style);
}
function activate(square,{dropped=false}={}){
  if(busy||done||game.turn()!==line.color||(mode==='timed'&&timedState!=='active'))return;
  if(mode==='timed'&&tick()===0){stopTimed();return;}
  const piece=game.get(square);
  if(selected===square){selected=null;render(square);return;}
  if(piece?.color===line.color){idea=null;selected=square;render(square);return;}
  if(!selected)return;
  const expected=line.moves[cursor];
  const candidate=game.moves({square:selected,verbose:true}).find(m=>m.to===square);
  if(!candidate||expected.from!==selected||expected.to!==square){
    errors++;selected=null;
    coachMove(candidate?'That’s legal, but not this line.':'That move isn’t legal.','bad',mode==='timed'?' Five seconds off.':'');
    render(square);return;
  }
  moveSound.unlock();
  const played=playExpected();revealed=false;
  moveSound.play({capture:Boolean(played.captured),delay:dropped||reduced.matches?0:.145});
  idea=explainMove(game,played);
  if(dropped&&visual?.length)visual.shift();selected=null;
  say('Correct.',game.turn()===line.color?'':'Opponent replying…','good');
  reply();
}
function render(focus){
  const files=flipped?'hgfedcba':'abcdefgh', ranks=flipped?'12345678':'87654321';
  const active=document.activeElement;
  const hasBoardFocus=active?.parentElement===board;
  if(!focus&&hasBoardFocus)focus=active.dataset.square;
  const canPlay=playable();
  const answer=revealed&&canPlay?line.moves[cursor]:null;
  const planKey=canPlay?line.id+':'+cursor:'overview:'+course;
  if(planKey!==lastPlanKey){
    lastPlanKey=planKey;
    if(canPlay){
      const plan=positionPlan(game,line.moves[cursor],course);
      lastPlanText=plan===lastTurnPlan?plan+' '+positionContext(game):plan;
      lastTurnPlan=plan;
    }else lastPlanText=planFor(course)[1];
    $('openingGoal').textContent=lastPlanText;
    $('openingGoalTitle').textContent=canPlay?'What to aim for now':'Opening plan';
  }
  const targets=new Set(selected&&canPlay?game.moves({square:selected,verbose:true}).map(m=>m.to):[]);
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    const square=files[x]+ranks[y];const pc=game.get(square), b=squares[y*8+x];
    b.dataset.square=square;
    b.className='sq'+((x+y)%2?' dark':'')+(last&&(last.from===square||last.to===square)?' last':'')+(selected===square?' selected':'')+(answer&&[answer.from,answer.to].includes(square)?' hint':'')+(canPlay&&pc?.color===line.color?' pickable':'')+(targets.has(square)?' drop-target'+(pc?' capture-target':''):'')+(drag?.ghost&&drag.from===square?' lifted':'');
    b.setAttribute('aria-label',square+(pc?' '+(pc.color==='w'?'White ':'Black ')+pieceNames[pc.type]:' empty'));
    if(selected===square)b.setAttribute('aria-pressed','true');else b.removeAttribute('aria-pressed');
    b.tabIndex=square===(focus||selected||'e4')?0:-1;b.replaceChildren();
    if(pc){
      const p=document.createElement('img');p.className='piece '+pc.color;p.src=pieceImage(pc);p.alt='';p.draggable=false;p.setAttribute('aria-hidden','true');b.append(p);
    }
    if(y===7){const t=document.createElement('span');t.className='coord file';t.textContent=files[x];t.setAttribute('aria-hidden','true');b.append(t);}
    if(x===0){const t=document.createElement('span');t.className='coord rank';t.textContent=ranks[y];t.setAttribute('aria-hidden','true');b.append(t);}
  }
  if(visual){
    const requested=visual;visual=null;
    if(!reduced.matches)for(const {from,to} of requested){
      const a=at(from), b=at(to), piece=b?.querySelector('.piece');
      if(!a||!piece)continue;
      const r=a.getBoundingClientRect(), t=b.getBoundingClientRect(), dx=r.x-t.x, dy=r.y-t.y;
      if(!t.width||!t.height||!piece.animate)continue;
      const anim=piece.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate(0,0)'}],{duration:Math.min(225,125+15*Math.hypot(dx/t.width,dy/t.height)),easing:'cubic-bezier(.18,.7,.3,1)'});
      b.classList.add('travelling');
      anim.onfinish=()=>{if(piece.parentElement===b)b.classList.remove('travelling');};
    }
  }
  if(focus&&hasBoardFocus&&at(focus)!==active)at(focus)?.focus({preventScroll:true});
  const label=(color)=>(color===line.color?'You · ':'')+(color==='w'?'White':'Black');
  const top=flipped?'w':'b', bottom=flipped?'b':'w';
  $('opponent').textContent=label(top);$('sideDot').className='side-dot'+(top==='w'?' white':'');
  $('me').textContent=label(bottom);$('myDot').className='side-dot'+(bottom==='w'?' white':'');
  $('modeChip').textContent=({learn:'Learn',review:'Review',drill:'Streak',timed:'Time trial'})[mode];
  $('lineTitle').textContent=mode==='learn'||(done&&cursor>0&&mode!=='timed')?(done?'Branch complete':'Branch '+(pool().indexOf(line)+1)):course;
  $('lineCount').textContent=mode==='learn'?(pool().indexOf(line)+1)+' / '+pool().length:pool().length+' lines';
  $('progress').style.width=(Math.max(0,cursor-initialPly)/Math.max(1,line.moves.length-initialPly)*100)+'%';
  if($('status').textContent!==msg)$('status').textContent=msg;
  if($('hintText').textContent!==note)$('hintText').textContent=note;
  $('feedbackBox').dataset.tone=tone;
  paintArrows(idea?.arrows??[],flipped);
  const ideaBox=$('moveIdea');
  ideaBox.hidden=!idea;
  if(idea){
    $('moveIdeaTitle').textContent='Why '+idea.san+'?';
    const text=idea.text||'Look at what this move changes: central control, piece activity, or king safety.';
    if($('moveIdeaText').textContent!==text)$('moveIdeaText').textContent=text;
  }
  $('scoreName').textContent=mode==='drill'?'Clean streak':'Lines cleared';$('score').textContent=mode==='drill'?streak:solved;
  $('timerName').textContent=mode==='timed'?'Time left':mode==='drill'?'Best streak':'Due today';
  $('timer').textContent=mode==='timed'?tick()+'s':mode==='drill'?best('streakBest'):dueCount();
  $('modeDesc').textContent=descriptions[mode];
  $('linePickerLabel').hidden=mode!=='learn';
  if(mode==='learn')$('linePicker').value=String(line.id);
  const moves=game.history();const notation=[];
  for(let i=0;i<moves.length;i+=2){const span=document.createElement('span');span.textContent=(i/2+1)+'. '+moves.slice(i,i+2).join(' ');notation.push(span);}
  $('moves').replaceChildren(...notation);
  $('primary').textContent=mode==='timed'?(timedState==='idle'?'Start round':timedState==='ended'?'Play again':'Hint'):(done?'Next line':'Hint');
  $('secondary').textContent=mode==='timed'?'End round':done?'Replay line':'Skip line';
  $('primary').disabled=busy||(mode==='timed'&&timedState==='active'&&done)||(mode==='review'&&done&&!cursor);
  $('secondary').disabled=(mode==='timed'&&timedState!=='active')||(mode==='review'&&done&&!cursor);
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
}
function cancelDrag(){
  const d=drag;drag=null;
  if(!d)return;
  d.ghost?.remove();at(d.from)?.classList.remove('lifted');
  if(board.hasPointerCapture(d.id))board.releasePointerCapture(d.id);
}
function moveGhost(d,x,y){
  d.ghost.style.transform='translate('+(x-d.size/2)+'px,'+(y-d.size/2)+'px)';
}
board.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||!playable()||drag)return;
  const b=e.target.closest('button[data-square]');
  const pc=b&&game.get(b.dataset.square);
  if(pc?.color!==line.color)return;
  drag={id:e.pointerId,from:b.dataset.square,startX:e.clientX,startY:e.clientY,size:b.getBoundingClientRect().width,pc};
});
window.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  if(!drag.ghost){
    if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5)return;
    if(!playable()){cancelDrag();return;}
    board.setPointerCapture(e.pointerId);
    drag.ghost=document.createElement('img');drag.ghost.className='drag-piece';
    drag.ghost.src=pieceImage(drag.pc);drag.ghost.alt='';drag.ghost.setAttribute('aria-hidden','true');
    drag.ghost.style.width=drag.ghost.style.height=drag.size+'px';
    document.body.append(drag.ghost);idea=null;selected=drag.from;render();
  }
  moveGhost(drag,e.clientX,e.clientY);
});
window.addEventListener('pointerup',e=>{
  if(drag?.id!==e.pointerId)return;
  const d=drag;
  const drop=document.elementFromPoint(e.clientX,e.clientY)?.closest('button[data-square]');
  cancelDrag();if(!d.ghost)return;
  suppressClickUntil=performance.now()+100;
  if(drop&&board.contains(drop)&&drop.dataset.square!==d.from){activate(drop.dataset.square,{dropped:true});}
  else render();
});
window.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId){cancelDrag();render();}});
board.addEventListener('click',e=>{const b=e.target.closest('button[data-square]');if(b&&(e.detail===0||performance.now()>=suppressClickUntil))activate(b.dataset.square);});
$('board').addEventListener('keydown',e=>{const b=e.target.closest('button[data-square]');if(!b)return;const idx=[...$('board').children].indexOf(b);const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[e.key];if(!step)return;e.preventDefault();if(step===1&&idx%8===7||step===-1&&idx%8===0)return;const dest=$('board').children[idx+step];if(!dest)return;b.tabIndex=-1;dest.tabIndex=0;dest.focus();});
$('flip').addEventListener('click',()=>{cancelDrag();visual=null;flipped=!flipped;render();});
$('course').addEventListener('change',e=>{setCourse(e.target.value);history.replaceState(null,'',routeFor(course));restart();});
$('linePicker').addEventListener('change',e=>{if(mode==='learn'){const id=Number(e.target.value);const x=pool().find(l=>l.id===id);if(x)start(x);}});
$('modes').addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b&&mode!==b.dataset.mode)restart(b.dataset.mode);});
$('primary').addEventListener('click',()=>{
  if(mode==='timed'&&timedState!=='active'){queue=[];solved=0;deadline=Date.now()+60000;timedState='active';start(choose());return;}
  if(done){start(choose());return;}
  if(busy)return;
  coachMove('Here’s the move.','','',true);render();
});
$('secondary').addEventListener('click',()=>{
  if(mode==='timed'){stopTimed();return;}
  if(done){start(line,{replay:true});return;}
  if(mode==='drill')streak=0;
  start(choose());
});
setInterval(()=>{if(mode==='timed'&&timedState==='active'){if(tick()===0)stopTimed();else $('timer').textContent=tick()+'s';}},200);
const completed=l=>Boolean(saved.completed?.[l.id]||saved.reviews?.[l.id]);
const catalogCards=new Map();
const titleSearch=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/ +/g,' ').trim();
let filter='all', showingTrainer=false, lastOpened=null;
function h(tag,className,text){
  const e=document.createElement(tag);
  if(className)e.className=className;
  if(text!==undefined)e.textContent=text;
  return e;
}
function miniature({san,color}){
  const grid=h('div','mini-board');grid.setAttribute('aria-hidden','true');
  const g=new Chess();let move;
  for(const sanMove of san.split(' '))move=g.move(sanMove,{strict:true});
  const files=color==='w'?'abcdefgh':'hgfedcba',ranks=color==='w'?'87654321':'12345678';
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    const sq=files[x]+ranks[y], piece=g.get(sq);
    const cell=h('span','mini-cell'+((x+y)%2?' mini-dark':'')+([move.from,move.to].includes(sq)?' mini-last':''));
    if(piece){const im=h('img');im.src=pieceImage(piece);im.alt='';im.loading='lazy';im.decoding='async';im.draggable=false;cell.append(im);}
    grid.append(cell);
  }
  return grid;
}
function buildCatalog(){
  const frag=document.createDocumentFragment();
  for(const data of meta.values()){
    const {name,kind,slug,color,desc}=data;
    const featured=name==='Vienna Gambit';
    const side=color==='w'?'White':'Black';
    const card=h('article','course-card'+(featured?' featured':''));
    card.dataset.course=slug;
    const copy=h('div','course-copy');
    const tags=h('div','course-tags');tags.append(h('span',side==='White'?'white-tag':'',side),h('span','',kind));
    if(featured)tags.append(h('span','feature-tag','Featured'));
    if(recentCourses.has(name))tags.append(h('span','feature-tag','New'));
    const heading=h('h2','',name);heading.id='title-'+slug;card.setAttribute('aria-labelledby',heading.id);
    const status=h('span','course-meter-label');
    const bar=h('progress','course-meter');bar.max=groups.get(name).length;bar.setAttribute('aria-label',name+' line progress');
    const link=h('a','course-action');link.href=routeFor(name);
    copy.append(tags,heading,h('p','course-desc',planFor(name)[0]),status,bar,link);
    card.append(miniature(data),copy);frag.append(card);
    let aliases= name==='King’s Indian Defense'?' KID' : name==='Caro-Kann'?' Caro Kann Defense' : name==='Petroff Defense'?' petrov petroff russian' : name==='Ruy Lopez'?' spanish' : name==='Scandinavian Defense'?' scandi mieses kotroc' : name==='Open Games'?' 1.e4 e5' : name==='Queen’s Pawn Repertoire'?' 1.d4' : '';
    catalogCards.set(name,{card,status,bar,link, search:titleSearch(name+' '+kind+' '+side+' '+aliases)});
  }
  $('courseGrid').append(frag);
  $('courseTotal').textContent=courses.length;
  $('lineTotal').textContent=lines.length;
}
function renderCatalog(){
  const query=titleSearch($('librarySearch').value);
  let shown=0;
  for(const [name,item] of catalogCards){
    const data=meta.get(name);
    const visible=(filter==='all'||data.color===filter||data.kind===filter||(filter==='new'&&recentCourses.has(name)))&&query.split(' ').every(word=>item.search.includes(word));
    item.card.hidden=!visible;
    if(!visible)continue;
    shown++;
    const pool=groups.get(name),count=pool.filter(completed).length;
    item.status.textContent=count+' / '+pool.length+' lines completed';
    item.bar.value=count;
    const label=count===0?'Start learning':count===pool.length?'Review lines':'Continue learning';
    item.link.textContent=label;
    item.link.setAttribute('aria-label',label+': '+name);
  }
  $('catalogCount').textContent=shown+' '+(shown===1?'opening':'openings');
  $('noMatches').hidden=shown!==0;
}
function setCourse(name){
  course=name;saved.course=course;remember();
  $('course').value=course;
  $('trainerHeading').textContent=course;
  const [mainIdea,goal]=planFor(course);
  $('trainerDescription').textContent=mainIdea;
  $('openingGoal').textContent=goal;
  $('navTrain').href=routeFor(course);
  const menu=$('linePicker');
  menu.replaceChildren(...pool().map((l,i)=>new Option('Branch '+(i+1),String(l.id))));
}
function route(initial=false){
  const target=location.hash.startsWith('#train=')?courseFromSlug.get(location.hash.slice(7)):null;
  $('libraryView').hidden=Boolean(target);
  $('trainerView').hidden=!target;
  if(target){
    lastOpened=target;
    $('navLibrary').removeAttribute('aria-current');$('navTrain').setAttribute('aria-current','page');
    setCourse(target);restart('learn');
    document.title=target+' · Opening Lab';
    if(!initial){window.scrollTo(0,0);$('trainerHeading').focus({preventScroll:true});}
  }else{
    if(showingTrainer){timedState='idle';++seq;cancelDrag();}
    $('navTrain').removeAttribute('aria-current');$('navLibrary').setAttribute('aria-current','page');
    if(location.hash==='#new-sets'){
      filter='new';$('librarySearch').value='';
      $('filters').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter==='new')));
    }
    renderCatalog();
    document.title='Opening Library · Opening Lab';
    if(!initial){const last=catalogCards.get(lastOpened);if(last&&!last.card.hidden)last.link.focus();else $('libraryHeading').focus();}
  }
  showingTrainer=Boolean(target);
}
$('librarySearch').addEventListener('input',renderCatalog);
$('filters').addEventListener('click',e=>{
  const btn=e.target.closest('button[data-filter]');if(!btn)return;
  filter=btn.dataset.filter;
  if(filter==='new'||location.hash==='#new-sets')history.replaceState(null,'',filter==='new'?'#new-sets':'#openings');
  $('filters').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  renderCatalog();
});
window.addEventListener('hashchange',()=>route());
$('navTrain').href=routeFor(course);
buildCatalog();
route(true);
