{
const {notes,links}=window.ATLAS,ANS=window.ANSWERS,by=Object.fromEntries(notes.map(n=>[n.id,n])),bySlug=Object.fromEntries(notes.map(n=>[n.slug,n]));
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
// the site's twelve categories share four colours, so a note in any of them has one from the start
const topics={architecture:'Architecture',backend:'Backend',databases:'Databases',tooling:'Tooling',engineering:'Engineering',frontend:'Frontend',process:'Process',leadership:'Leadership',career:'Career',devops:'DevOps',security:'Security',testing:'Testing'};
const colour={backend:'architecture',databases:'architecture',engineering:'tooling',frontend:'tooling',leadership:'process',career:'process',security:'devops',testing:'devops'},tint=c=>`var(--${colour[c]||c})`;
const num=['no','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'],Num=n=>num[n][0].toUpperCase()+num[n].slice(1);
for(let i=num.length;i<999;i++)num.push(String(i));
const g=id=>`--g:${tint(by[id].cat)}`;
const when=n=>n.date||'No date recorded';
const linksOf=id=>links.filter(l=>l.from===id||l.to===id),other=(l,id)=>l.from===id?l.to:l.from;
const between=(a,b)=>links.find(l=>(l.from===a&&l.to===b)||(l.from===b&&l.to===a));
const newest=[...notes].sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)).map(n=>n.id);
const orders=a=>a.length<2?[a]:a.flatMap((x,i)=>orders([...a.slice(0,i),...a.slice(i+1)]).map(p=>[x,...p]));
/* the way a set of notes link, matched to the layout prepared for that shape */
const cache={};
function layoutFor(ids){const n=ids.length,P=[];for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)P.push([i,j]);let best='',o=null;
  for(const p of orders([...ids.keys()])){const k=n+':'+P.map(([i,j])=>between(ids[p[i]],ids[p[j]])?1:0).join('');if(k>best){best=k;o=p}}
  const E=P.filter((_,i)=>best[2+i]==='1'),back=ids.map((_,i)=>o.indexOf(i)),turn=L=>({rows:L.rows,r:back.map(i=>L.r[i]),t:back.map(i=>L.t[i]),w:L.w});
  return{key:best,pairs:E.map(([a,b])=>[o[a],o[b]]),wide:turn(MAP_LAYOUTS.wide[best]),narrow:turn(MAP_LAYOUTS.narrow[best])}}
/* a map holds five notes at most, so a larger answer keeps the five that link the most */
const mapSet=ids=>ids.length<=5?ids:[...ids].sort((a,b)=>ids.filter(x=>between(b,x)).length-ids.filter(x=>between(a,x)).length).slice(0,5);
/* put notes in an order where neighbours link as often as possible, newest first; `cut` is where a new column starts */
function chain(ids,cut=0){const [first,...rest]=ids;let best=ids,score=-1;for(const p of orders(rest)){const a=[first,...p];let c=0;for(let i=1;i<a.length;i++)if(i!==cut&&between(a[i-1],a[i]))c+=10;if(c>score){score=c;best=a}}return best}
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const href=(id,sec,q)=>`note.html?n=${by[id].slug}${q?`&q=${encodeURIComponent(q)}`:''}${sec?`#${by[id].slug}--${sec}`:''}`;
const secName=(id,sec)=>{const s=by[id].secs.find(s=>s.id===sec);return s?s.t||'Opening':''};
const passage=(id,t)=>{const p=window.ASK.P.find(p=>p.n===id&&p.t.includes(t));if(!p){console.error('Quote not found in',id,':',t);return{n:id,t,sec:'',id:''}}return{...p,sid:(p.id||'').split('--')[1]||'start'}};
const sentence=l=>`${esc(l.a)} <strong>${esc(l.word)}</strong>${esc(l.z.match(/^[^.]*\./)[0])}`;
const andList=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];

/* left and right arrows move through a row of buttons and choose as they go */
function row(btns,choose){btns.forEach((b,i)=>{b.addEventListener('click',()=>choose(i));b.addEventListener('keydown',e=>{const d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!d)return;e.preventDefault();const j=(i+d+btns.length)%btns.length;btns[j].focus();choose(j)})})}
const press=(btns,i)=>btns.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));

/* ---------- the six components. Each takes the data the model sends, and returns html plus wiring ---------- */
const PARTS={
 compare(d){const [a,b]=d.notes,l=between(a,b);
  const side=(id,k)=>`<div class="side-pane ${k} glass" style="${g(id)}"><h4>${esc(by[id].title)}</h4><blockquote></blockquote><p class="meta"><a></a></p></div>`;
  return{html:`<div class="cmp c-vs">${side(a,'a')}<div class="c-mid" role="group" aria-label="What to compare">${d.on.map(o=>`<button type="button">${esc(o.about)}</button>`).join('')}</div>${side(b,'b')}</div>`,
   wire(el){const bs=$$('.c-mid button',el),panes=[$('.a',el),$('.b',el)];const set=i=>{press(bs,i);panes.forEach((p,k)=>{const id=d.notes[k],t=d.on[i].say[k],s=passage(id,t);$('blockquote',p).textContent=t;const x=$('.meta a',p);x.textContent=s.sec||'Opening';x.href=href(id,s.sid,t)})};
    // hold the tallest pair, so switching never moves the page
    const hold=()=>{if(!el.isConnected||!el.offsetWidth)return;const q=panes.map(p=>$('blockquote',p));q.forEach((x,k)=>{x.style.minHeight='';let h=0;const now=x.textContent;d.on.forEach(o=>{x.textContent=o.say[k];h=Math.max(h,x.offsetHeight)});x.textContent=now;x.style.minHeight=h+'px'})};
    row(bs,set);set(0);hold();document.fonts.ready.then(hold);new ResizeObserver(()=>{if(el._w!==el.offsetWidth){el._w=el.offsetWidth;hold()}}).observe(el)}}},

 path(d){const total=d.notes.reduce((s,[id])=>s+by[id].mins,0);
  return{html:`<div class="cmp c-path"><ol>${d.notes.map(([id,why],i)=>{const n=by[id],l=i&&between(d.notes[i-1][0],id);return `<li class="glass" style="${g(id)}">${l?`<p class="w">${esc(l.word)}</p>`:''}<input type="checkbox" aria-label="I have read ${esc(n.title)}" data-m="${n.mins}"><div><h4><a href="${href(id)}">${esc(n.title)}</a><small>${n.mins} minutes</small></h4><p>${esc(why)}</p></div></li>`}).join('')}</ol><p class="left" role="status"></p></div>`,
   wire(el){const c=$$('input',el),say=()=>{const left=c.filter(x=>!x.checked).reduce((s,x)=>s+ +x.dataset.m,0),n=c.find(x=>!x.checked);$('.left',el).textContent=left===total?`${total} minutes in all. Tick a note off once you have read it.`:left?`${left} minutes left. Next: ${n.getAttribute('aria-label').replace('I have read ','')}.`:'That is the whole path.'};c.forEach(x=>x.addEventListener('change',say));say()}}},

 timeline(d){const at=d.notes.filter(([id])=>by[id].date).map(([id,t])=>({id,t,d:Date.parse(by[id].date+' UTC')})).sort((a,b)=>a.d-b.d),none=d.notes.filter(([id])=>!by[id].date).map(([id,t])=>({id,t})),all=[...at,...none],a0=at[0].d,a1=at[at.length-1].d;
  const short=id=>by[id].date.replace(/, \d+/,'').replace(/^(\w{3})\w*/,'$1');
  return{html:`<div class="cmp c-time"><div class="line"><div class="axis"></div><svg aria-hidden="true"></svg>${at.map(()=>'<i class="tick"></i>').join('')}<div role="group" aria-label="Notes by date">${at.map(x=>`<button type="button" class="stop" style="${g(x.id)}" aria-label="${by[x.id].date}: ${esc(by[x.id].title)}">${short(x.id)}</button>`).join('')}</div></div>
    ${none.map(x=>`<button type="button" class="nodate"><b>${esc(by[x.id].title)}</b><span>has no date, so it isn’t on the line</span></button>`).join('')}
    <div class="view glass" aria-live="polite"></div></div>`,
   wire(el){const bs=[...$$('.stop',el),...$$('.nodate',el)],v=$('.view',el);let cur=0;
    const set=i=>{cur=i;press(bs,i);const {id,t}=all[i],n=by[id],s=passage(id,t);v.style=g(id);v.innerHTML=`<p class="meta">${n.date||'No date recorded. The June 8 note already links to it.'}</p><blockquote>${esc(t)}</blockquote><p class="meta">In <a href="${href(id,s.sid,t)}">${esc(n.title)}</a></p><div class="acts"><button type="button" class="sq" data-d="-1">Earlier</button><button type="button" class="sq" data-d="1">Later</button></div>`;
     $$('.sq',v).forEach(b=>{const j=i+ +b.dataset.d;const off=i>=at.length||j<0||j>=at.length;if(off){b.remove();return}b.addEventListener('click',()=>{set(j);($(`[data-d="${b.dataset.d}"]`,v)||$('.sq',v)).focus({preventScroll:true})})});if(!$('.sq',v))$('.acts',v).remove()};
    // true dates on the axis, buttons nudged apart far enough to press
    const lay=()=>{const W=$('.line',el).offsetWidth;if(!W)return;const p=at.map(x=>(x.d-a0)/(a1-a0)*(W-44)+22),q=[...p],min=47;for(let i=1;i<q.length;i++)q[i]=Math.max(q[i],q[i-1]+min);q[q.length-1]=Math.min(q[q.length-1],W-22);for(let i=q.length-2;i>=0;i--)q[i]=Math.min(q[i],q[i+1]-min);
     $$('.tick',el).forEach((t,i)=>t.style.left=p[i]-1+'px');$$('.stop',el).forEach((t,i)=>t.style.left=q[i]+'px');$('svg',el).innerHTML=p.map((x,i)=>`<path d="M${x} 36L${q[i]} 50"/>`).join('')};
    row(bs,set);set(0);lay();new ResizeObserver(lay).observe($('.line',el))}}},

 passage(d){const p=passage(d.note,d.say),all=window.ASK.P.filter(x=>x.n===d.note&&x.sec===p.sec),i=all.findIndex(x=>x.t===p.t),k=p.t.indexOf(d.say),pre=[all[i-1]?.t,p.t.slice(0,k).trim()].filter(Boolean),post=[p.t.slice(k+d.say.length).trim(),all[i+1]?.t].filter(Boolean);
  return{html:`<div class="cmp c-pass"><div class="pane glass" style="${g(d.note)}">${pre.map(t=>`<p class="around pre" hidden>${esc(t)}</p>`).join('')}<blockquote>${esc(d.say)}</blockquote>${post.map(t=>`<p class="around post" hidden>${esc(t)}</p>`).join('')}
    <p class="meta">${esc(by[d.note].title)}, in “${esc(p.sec||'Opening')}”</p><div class="acts"><a class="pill" href="${href(d.note,p.sid,d.say)}">Read it in place</a>${pre.length+post.length?'<button type="button" class="pill" aria-expanded="false">Show what’s around it</button>':''}</div></div></div>`,
   wire(el){const b=$('button',el);b?.addEventListener('click',()=>{const o=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',o);b.textContent=o?'Just the quote':'Show what’s around it';$$('.around',el).forEach(x=>x.hidden=!o)})}}},

 map(d){// any two to five notes: the way they link picks a prepared layout, so nothing here is placed by hand
  const ids=mapSet(d.notes),K=layoutFor(ids),ls=links.filter((l,i)=>ids.includes(l.from)&&ids.includes(l.to)&&links.findIndex(m=>(m.from===l.from&&m.to===l.to)||(m.from===l.to&&m.to===l.from))===i);
  const at=(b,C,p)=>b?`--${p}x:${b[0]/C*100}%;--${p}y:${b[1]*22}px;--${p}w:${b[2]/C*100}%;--${p}h:${b[3]*22}px;`:`--${p}v:none;`;
  const pos=(kind,i)=>at(K.wide[kind][i],10,'w')+at(K.narrow[kind][i],6,'n'),word=l=>K.pairs.findIndex(([a,b])=>(ids[a]===l.from&&ids[b]===l.to)||(ids[a]===l.to&&ids[b]===l.from));
  const btn=(l,cls,st='')=>`<button type="button" class="${cls}" data-l="${ls.indexOf(l)}" style="${st}" aria-label="${esc(by[l.from].title)} links to ${esc(by[l.to].title)}: ${esc(l.word)}"><span>${esc(l.word)}</span></button>`;
  const extra=k=>ls.filter(l=>!K[k].w[word(l)]),more=k=>extra(k).length?`<div class="more ${k}"><span>Also linked</span>${extra(k).map(l=>btn(l,'x')).join('')}</div>`:'',left=d.notes.filter(x=>!ids.includes(x));
  return{html:`<div class="cmp c-map"><div class="field-map" style="--wr:${K.wide.rows*22}px;--nr:${K.narrow.rows*22}px">${ids.map((id,i)=>`<div class="n glass" data-id="${id}" style="${g(id)};${pos('r',i)}"></div>`).join('')}${ids.map((id,i)=>`<a class="lab" data-id="${id}" href="${href(id)}" style="${pos('t',i)}"><span>${esc(by[id].title)}</span></a>`).join('')}<div role="group" aria-label="Words that link these notes">${ls.map(l=>btn(l,'w',pos('w',word(l)))).join('')}</div></div>${more('wide')}${more('narrow')}${left.length?`<p class="meta">Not shown: ${andList(left.map(x=>`<a href="${href(x)}">${esc(by[x].title)}</a>`))}.</p>`:''}${ls.length?'<div class="view" aria-live="polite"></div>':''}</div>`,
   wire(el){const bs=$$('.w',el),all=$$('[data-l]',el),set=i=>{all.forEach(b=>b.setAttribute('aria-pressed',+b.dataset.l===i));const l=ls[i],s=passage(l.from,l.word);$('.view',el).innerHTML=`<blockquote>${sentence(l)}</blockquote><p class="meta">In <a href="${href(l.from,s.sid,l.word)}">${esc(by[l.from].title)}</a>, linking to <a href="${href(l.to)}">${esc(by[l.to].title)}</a></p>`};
    row(bs,set);$$('.x',el).forEach(b=>b.addEventListener('click',()=>set(+b.dataset.l)));const own=l=>l.word!==by[l.to].title,mine=ls.findIndex(l=>own(l)&&(l.from===d.notes[0]||l.to===d.notes[0]));if(ls.length)set(mine>=0?mine:Math.max(0,ls.findIndex(own)));
    // long titles and link words shrink a little to stay inside their own clear space
    const fit=()=>$$('.lab,.w',el).forEach(b=>{if(!b.offsetWidth)return;b.style.fontSize='';let f=parseFloat(getComputedStyle(b).fontSize);const t=b.firstElementChild,cs=getComputedStyle(b),h=b.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom),w=b.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);while(f>12.5&&(t.offsetHeight>h||t.scrollWidth>w+1))b.style.fontSize=(f-=.5)+'px'});
    fit();document.fonts.ready.then(fit);new ResizeObserver(()=>{if(el._w!==el.offsetWidth){el._w=el.offsetWidth;fit()}}).observe(el)}}},

 steps(d){const L=d.list,cap=s=>s; // the author's own wording and case
  return{html:`<div class="cmp c-steps" style="${g(d.note)}"><div class="bars" role="group" aria-label="Steps">${L.map((s,i)=>`<button type="button" aria-label="Step ${i+1}: ${esc(s)}">${i+1}</button>`).join('')}</div><div class="pane glass"><div aria-live="polite"><p class="dim"></p><p class="big"></p><p class="then"></p></div><div class="acts"><button type="button" class="sq" data-n>Next</button><button type="button" class="sq" data-b>Back</button></div></div></div>`,
   wire(el){const bs=$$('.bars button',el),back=$('[data-b]',el),next=$('[data-n]',el);let c=0;const set=i=>{c=i;press(bs,i);bs.forEach((b,j)=>b.classList.toggle('done',j<i));$('.dim',el).textContent=`Step ${i+1} of ${L.length}${d.split?`. ${i<d.split[0]?d.split[1]:d.split[2]}`:''}`;$('.big',el).textContent=cap(L[i]);$('.then',el).textContent=d.then?.[i+1]||'';back.disabled=!i;back.style.visibility=i?'':'hidden';next.textContent=i<L.length-1?'Next':d.loops?'Take the next task':'Start over'};
    row(bs,set);back.addEventListener('click',()=>{set(c-1);if(!c)next.focus()});next.addEventListener('click',()=>set((c+1)%L.length));set(0)}}}
};

/* ---------- the chat ---------- */
const usedBy=a=>a.used==='parts'?a.parts[0].notes.map(([id,t])=>[id,passage(id,t).sid]):a.used||[];
const src=([id,sec])=>`<li class="src glass" style="${g(id)}"><a class="in" href="${href(id,sec)}"><b>${esc(secName(id,sec))}</b></a><a class="out" href="${href(id)}">${esc(by[id].title)}<span>${when(by[id])}</span></a></li>`;
const from=(u,h)=>u.length?`<p class="from-h">${h}</p><ul class="from ${u.length>5?'many':''}" aria-label="${h}">${u.map(src).join('')}</ul>`:'';
const norm=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const hits=ps=>`<ul class="hits">${ps.map(p=>`<li class="glass" style="${g(p.n)}"><blockquote>${esc(p.t.length>260?p.t.slice(0,p.t.lastIndexOf(' ',250))+' …':p.t)}</blockquote><p><a href="${href(p.n,(p.id||'').split('--')[1]||'start',p.t.slice(0,60))}">${esc(by[p.n].title)}</a></p></li>`).join('')}</ul>`;

function body(x){ // one exchange, in whichever state it is
  const a=x.a||{},top=`${x.kick?`<p class="kicker">${esc(x.kick)}</p>`:''}<h3 tabindex="-1">${esc(x.q)}</h3>`,u=x.used||[];
  if(x.state==='wait')return `${top}<p class="say">${u.length?`Reading ${num[u.length]} ${u.length>1?'notes':'note'}.`:'Looking through the notes.'}</p><div class="waitbar" aria-hidden="true"><i></i></div>${x.slow?`<p class="say">Still writing. If you would rather not wait, ${u.length>1?'these are the notes':'this is the note'} it is reading.</p><div class="acts"><button type="button" class="pill" data-stop>Stop</button></div>`:''}${from(u,'Reading now')}`;
  if(x.state==='none')return `${top}<p class="say">The notes don’t cover that, so there is no answer to give. Here is what they can speak to.</p><div class="next">${['enough','reach','terminal'].map(k=>`<button type="button" data-ask="${k}">${esc(ANS[k].q)}</button>`).join('')}</div><div class="acts"><a class="pill" href="notes.html">See all ${num[notes.length]} notes</a></div>`;
  if(x.state==='down')return `${top}<p class="say">The model didn’t answer. The search still works, so here is what it found for your question.</p>${hits(x.hits)}<div class="acts"><button type="button" class="pill" data-again>Try again</button></div>${from(u,'Found in')}`;
  if(x.state==='search')return `${top}<p class="say">No model is connected to this mock-up, so it can’t write an answer to a typed question. The search is real, and these passages came closest.</p>${hits(x.hits)}${from(u,'Found in')}`;
  if(x.state==='stopped')return `${top}<p class="say">Stopped. ${u.length>1?'These are the notes':'This is the note'} it was reading.</p><div class="acts"><button type="button" class="pill" data-again>Ask it again</button></div>${from(u,'Found in')}`;
  return `${top}<p class="say">${esc(a.text)}</p><p class="made">Placeholder answer.${a.parts.length?' The quotes, titles and links are real.':''}</p><div class="parts"></div>${from(u,'From these notes')}${a.next?.length?`<div class="next"><span>Ask next</span>${a.next.map(k=>`<button type="button" data-next="${k}">${esc(ANS[k].q)}</button>`).join('')}</div>`:''}`}

// what a question comes back as: a worked example, real search results, or nothing
function resolve(q,k,down){const a=k&&ANS[k],base={q:a?a.q:q,a,key:k};
  if(a&&a.kind!=='none')return{...base,state:down?'down':'done',used:usedBy(a)};if(a)return{...base,state:'none'};
  const ps=window.ASK.search(q,3);return ps.length?{...base,state:'search',hits:ps,used:[...new Map(ps.map(p=>[p.n,[p.n,(p.id||'').split('--')[1]||'start']])).values()]}:{...base,state:'none'}}
const keyFor=q=>Object.keys(ANS).find(k=>norm(ANS[k].q)===norm(q));
const parts=(x,r)=>{if(x.state==='done')x.a.parts.forEach(p=>{const c=PARTS[p.use](p),h=document.createElement('div');h.innerHTML=c.html;const e=h.firstElementChild;$('.parts',r).append(e);c.wire(e)})};
// the conversation follows the reader to the full chat, for this visit only
const talk={get(){try{return JSON.parse(sessionStorage.getItem('ga-talk'))||[]}catch{return[]}},set(a){try{sessionStorage.setItem('ga-talk',JSON.stringify(a.map(x=>x.key?{k:x.key}:{q:x.q})))}catch{}}};

function chat(el,opt={}){
  const id='q'+Math.random().toString(36).slice(2,7);
  el.classList.add('chat');
  el.innerHTML=`<div class="scroll-in">${opt.top||''}${opt.bare?'':`<form><h2 class="${opt.quiet?'sr':'ask-h'}"><label for="${id}">${opt.label||'Ask the notes'}</label></h2><div class="field"><input id="${id}" type="text" autocomplete="off" placeholder="${opt.hint||'Your question'}"><button>Ask</button></div></form>`}
    ${opt.note?`<p class="made">${opt.note}</p>`:''}${opt.tries?`<div class="tries" role="group" aria-label="Questions to try">${opt.tries.map(k=>`<button type="button" data-try="${k}">${esc(ANS[k].q)}</button>`).join('')}</div>`:''}<div class="now"></div><div class="past" hidden></div>${opt.full?'<p class="full"><a href="ask.html">Open the full chat</a></p>':''}<p class="sr" role="status"></p></div>`;
  const now=$('.now',el),past=$('.past',el),inp=$('input',el),status=$('[role=status]',el),box=$('.scroll-in',el);let cur=null,hist=[],t=[];
  const light=u=>opt.onUsed?.(u);
  function draw(x,enter){const had=now.contains(document.activeElement);cur=x;now.innerHTML=`<div class="ans ${enter?'enter':''}">${body(x)}</div>`;
    parts(x,now);
    const f=$('.from',now);if(f&&opt.duo){const need=()=>{const a=$('.ans',now);if(a&&f.isConnected)a.style.setProperty('--need',f.offsetHeight+70+'px')};need();document.fonts.ready.then(need)}
    if(had)$('h3',now).focus({preventScroll:true}); // redrawing must not drop the reader's place
    light(x.used||[]);past.hidden=!hist.length;
    past.innerHTML=hist.map((h,i)=>`<details data-i="${i}"><summary><span>${esc(h.q)}</span></summary><p class="say">${esc(h.a?.text||'No answer was given.')}</p><p class="was">${h.used?.length?`From ${andList(h.used.map(([n])=>`<a href="${href(n)}">${esc(by[n].title)}</a>`))}. `:''}<button type="button" data-back="${i}"><u>Bring this answer back</u></button></p></details>`).join('')}
  const stop=()=>{t.forEach(clearTimeout);t=[]};
  function ask(q,o={}){stop();const k=o.key||Object.keys(ANS).find(k=>norm(ANS[k].q)===norm(q)),a=k&&ANS[k];q=a?a.q:q;
    if(o.follow&&cur&&cur.state==='done'){hist.unshift(cur)}else if(!o.follow&&!o.keep)hist=[];
    const kick=hist.length?'Follow-up':'',end={...resolve(q,k,o.down),kick},base={q,a,key:k,kick};
    if(o.now){draw(end);return}
    $$('[data-try]',el).forEach(b=>b.setAttribute('aria-pressed',b.dataset.try===k));
    draw({...base,state:'wait'});box.scrollTo?.({top:0});status.textContent='Looking through the notes.';
    t.push(setTimeout(()=>{if(end.used){draw({...base,state:'wait',used:end.used},true);status.textContent=`Reading ${num[end.used.length]} notes.`}},420));
    t.push(setTimeout(()=>{draw(end,true);if(opt.full)talk.set([...hist].reverse().concat(end));status.textContent=end.state==='done'?`Answer ready. From ${andList(end.used.map(([n])=>by[n].title))}.`:end.state==='none'?'The notes do not cover that.':'Passages found.'},end.used?o.slow||1700:900));
    if(o.slow)t.push(setTimeout(()=>draw({...base,state:'wait',used:end.used,slow:true}),2600))}
  el.addEventListener('submit',e=>{e.preventDefault();const v=inp.value.trim();if(!v)return inp.focus();ask(v,{follow:!!cur&&cur.state==='done'&&!opt.example});opt.example=false;inp.value=''});
  el.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
    if(d.try){opt.example=false;ask('',{key:d.try})}
    else if(d.next){opt.example=false;ask('',{key:d.next,follow:true});$('h3',now).focus({preventScroll:true});$('h3',now).scrollIntoView({block:'nearest'})}
    else if(d.ask){ask('',{key:d.ask});$('h3',now).focus({preventScroll:true})}
    else if('again' in d)ask(cur.q,{key:cur.key,keep:true});
    else if('stop' in d){stop();draw({...cur,state:'stopped'})}
    else if(d.back){const [h]=hist.splice(+d.back,1);if(cur.state==='done')hist.unshift(cur);draw({...h,kick:''},true);$('h3',now).focus({preventScroll:true})}});
  if(opt.first){if(opt.tries)$$('[data-try]',el).forEach(b=>b.setAttribute('aria-pressed',b.dataset.try===opt.first));ask('',{key:opt.first,now:true});if(opt.example){cur.kick='An example';draw(cur)}}
  return{ask,set:(x,h=[])=>{stop();hist=h;draw(x)}}}

/* ---------- shared pieces ---------- */
const lead=(id,tag,btn)=>{const n=by[id],L=linksOf(id);return `<div class="hero"><div class="lead glass ${L.length?'':'alone'}" style="${g(id)}"><${tag}>${tag==='h1'?esc(n.title):`<a href="${href(id)}" style="text-decoration:none">${esc(n.title)}</a>`}</${tag}><p class="take">${esc(n.take)}</p><p class="facts"><span>${when(n)}</span><span>${n.mins} minute read</span><a href="notes.html?topic=${n.cat}">${topics[n.cat]}</a></p>${btn?`<a class="btn" href="${href(id)}">Read the latest note</a>`:''}</div>
  ${L.length?`<ul class="hang" aria-label="Linked notes">${L.slice(0,3).map(l=>{const o=other(l,id);return `<li class="glass" style="${g(o)}"><p class="w">${esc(l.word)}</p><a href="${href(o)}">${esc(by[o].title)}</a></li>`}).join('')}</ul>`:''}</div>`};
const pairs=id=>{const L=linksOf(id);return L.length?`<h2 class="sec-h">Where this note meets ${L.length>1?'others':'another'}</h2><ul class="pairs">${L.map(l=>{const o=by[other(l,id)];return `<li><div class="pa glass" style="${g(id)}">${l.from===id?'This note says':esc(o.title)+' says'}</div><div class="pb glass" style="${g(o.id)}"><p class="q"><span>${sentence(l)}</span></p><h3><a href="${href(o.id)}">${esc(o.title)}</a></h3><p class="take">${esc(o.take)}</p></div></li>`}).join('')}</ul>`:`<h2 class="sec-h">This note stands alone</h2><p class="lede" style="margin-top:0">No other note links with it yet. The latest is <a href="${href(newest[0])}">${esc(by[newest[0]].title)}</a></p>`};

/* ---------- frame ---------- */
const here=document.body.dataset.page||'';
const nav=(p,t,h)=>`<a href="${h}" ${here===p?'aria-current="page"':''}>${t}</a>`;
$('header.top').innerHTML=`<a class="brand" href="index.html"><i></i>Glass Atlas</a><nav aria-label="Main">${nav('home','Home','index.html')}${nav('ask','Ask','ask.html')}${nav('notes','Notes','notes.html')}</nav><button type="button" class="theme"></button>`;
if($('footer.foot'))$('footer.foot').innerHTML=`<span>Design mock-up. Chat answers are placeholders.</span><a href="components.html">Answer components</a><a href="states.html">Chat states</a>`;
{const root=document.documentElement,b=$('.theme'),dark=()=>root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches,say=()=>b.textContent=dark()?'Light':'Dark';
 say();b.addEventListener('click',()=>{root.dataset.theme=dark()?'light':'dark';try{localStorage.setItem('ga-theme',root.dataset.theme)}catch{}say()});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',say)}

window.GA={body,parts,resolve,keyFor,talk,chain,layoutFor,tint,andList,notes,links,by,bySlug,topics,num,Num,g,when,linksOf,other,between,newest,calm,href,passage,sentence,esc,$,$$,chat,lead,pairs,usedBy,src,PARTS,ANS};
}
