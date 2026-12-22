// The full chat: oldest first, the question box at the bottom, and each answer's notes beside it.
{
const {$,$$,esc,ANS,by,num,notes,body,parts,resolve,keyFor,talk,andList,calm}=GA,el=$('#talk');
const starts=[['terminal','A short answer'],['compare','Two notes side by side'],['path','A reading order'],['map','How the notes link'],['timeline','Notes by date'],['steps','One step at a time']];
el.innerHTML=`<div class="thread"></div><div class="dock"><form><label class="sr" for="q">Ask the notes anything</label><div class="field"><input id="q" type="text" autocomplete="off" placeholder="Ask the notes anything"><button>Ask</button></div><button type="button" class="again">New conversation</button></form><p class="sr" role="status"></p></div>`;
const T=$('.thread',el),inp=$('#q'),status=$('[role=status]',el);let turns=[],timers=[];
const save=()=>talk.set(turns.map(t=>t.x).filter(x=>x.state==='done'||x.state==='search'||x.state==='none'));
function draw(t,enter){const had=t.el.contains(document.activeElement);t.el.innerHTML=`<div class="ans ${enter?'enter':''}">${body(t.x)}</div>`;parts(t.x,t.el);
  const f=$('.from',t.el);if(f){const need=()=>f.isConnected&&$('.ans',t.el).style.setProperty('--need',f.offsetHeight+30+'px');need();document.fonts.ready.then(need)}if(had)$('h3',t.el).focus({preventScroll:true})}
function add(x){if(!turns.length)T.innerHTML='';el.classList.remove('fresh');const s=document.createElement('section');s.className='turn';T.append(s);const t={x,el:s};turns.push(t);return t}
const show=t=>scrollTo({top:t.el.getBoundingClientRect().top+scrollY-20,behavior:calm()?'auto':'smooth'});
function run(t,end){timers.forEach(clearTimeout);const base={q:end.q,a:end.a,key:end.key};t.x={...base,state:'wait'};draw(t);show(t);status.textContent='Looking through the notes.';
  timers=[setTimeout(()=>{if(end.used){t.x={...base,state:'wait',used:end.used};draw(t,true)}},420),setTimeout(()=>{t.x=end;draw(t,true);show(t);save();status.textContent=end.state==='done'?`Answer ready. From ${andList(end.used.map(([n])=>by[n].title))}.`:end.state==='none'?'The notes do not cover that.':'Passages found.'},end.used?1700:900)]}
function ask(q,k){k=k||keyFor(q);const last=turns[turns.length-1];if(last?.x.state==='wait'){last.x={...last.x,state:'stopped',used:last.x.used||[]};draw(last)}run(add(null),resolve(q,k))}
function fresh(){timers.forEach(clearTimeout);turns=[];talk.set([]);el.classList.add('fresh');
  T.innerHTML=`<div class="open"><h1>What do you want to know?</h1><p>Answers come from the ${num[notes.length]} notes on this site, and always show which ones they used.</p><div class="starts">${starts.map(([k,t])=>`<button type="button" data-go="${k}">${esc(ANS[k].q)}<span>${t}</span></button>`).join('')}</div></div>`}
$('form',el).addEventListener('submit',e=>{e.preventDefault();const v=inp.value.trim();if(!v)return inp.focus();inp.value='';ask(v)});
$('.again',el).addEventListener('click',()=>{fresh();scrollTo(0,0);inp.focus({preventScroll:true})});
T.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset,t=turns.find(t=>t.el.contains(b)),k=d.go||d.next||d.ask;
  if(k)ask('',k);else if('again' in d)run(t,resolve(t.x.q,t.x.key));else if('stop' in d){timers.forEach(clearTimeout);t.x={...t.x,state:'stopped'};draw(t)}});
// a conversation started on another page carries on here
const kept=talk.get();if(kept.length){kept.forEach(({k,q})=>{if(k&&!ANS[k])return;const t=add(resolve(q,k));draw(t)});document.fonts.ready.then(()=>scrollTo(0,turns[turns.length-1].el.getBoundingClientRect().top+scrollY-20))}else fresh();
}
