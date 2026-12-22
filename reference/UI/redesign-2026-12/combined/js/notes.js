{
const {$,$$,notes,links,by,tint,topics,num,Num,g,when,linksOf,other,newest,href,esc,calm}=GA,P=ASK.P;
const f={q:'',topic:new URLSearchParams(location.search).get('topic')||'',sort:'new'};const tag=new URLSearchParams(location.search).get('q');if(tag)f.q=tag;
if(!topics[f.topic])f.topic='';
$('#topics').insertAdjacentHTML('beforeend',[['','All'],...Object.entries(topics).filter(([k])=>notes.some(n=>n.cat===k))].map(([k,v])=>`<label class="topic"><input type="radio" name="topic" value="${k}" ${f.topic===k?'checked':''}><span>${k?`<i style="--g:${tint(k)}"></i>`:''}<b>${v}</b> <em>${k?notes.filter(n=>n.cat===k).length:notes.length}</em></span></label>`).join(''));
$('#find').value=f.q;
// the note's pane, as tall as it is long, with the notes it links with laid over its edges
function pic(id){const n=by[id],L=linksOf(id),h=Math.round(66+n.words/2036*62),y=(176-h)/2;
  const at=[[132,y-16,92,h*.5],[16,y+h-26,86,46],[118,y+h-34,82,50],[8,y-12,64,40]];
  return `<a class="pic" href="${href(id)}" tabindex="-1" aria-hidden="true"><i class="glass" style="${g(id)};left:36px;top:${y}px;width:140px;height:${h}px"></i>${L.slice(0,4).map((l,i)=>`<i class="glass" style="${g(other(l,id))};left:${at[i][0]}px;top:${at[i][1]}px;width:${at[i][2]}px;height:${at[i][3]}px"></i>`).join('')}</a>`}
const inbound=id=>links.filter(l=>l.to===id).length;
const best=(id,Q)=>{let b='',n=0;for(const p of P)if(p.n===id)for(const s of p.t.match(/[^.!?]+[.!?]*/g)||[]){const k=Q.filter(q=>s.toLowerCase().includes(q)).length;if(k>n){n=k;b=s.trim()}}return b};
const lit=(s,Q)=>{let t=esc(s);if(!Q.length)return t;return t.replace(new RegExp('('+Q.map(q=>esc(q).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')(?![^&<]*;)','ig'),'<mark>$1</mark>')};
const text=Object.fromEntries(notes.map(n=>[n.id,(n.title+' '+n.take+' '+n.tags.join(' ')+' '+P.filter(p=>p.n===n.id).map(p=>(p.sec||'')+' '+p.t).join(' ')).toLowerCase()]));
const seen=calm()||!window.IntersectionObserver?null:new IntersectionObserver(E=>E.forEach(e=>{if(e.isIntersecting){e.target.classList.remove('apart');seen.unobserve(e.target)}}),{threshold:.6});let first=true;
const meet=()=>{if(seen&&first)$$('.pic').forEach(p=>{p.classList.add('apart');seen.observe(p)});first=false};
function draw(){const Q=f.q.toLowerCase().trim().split(/\s+/).filter(Boolean);let r=newest.map(i=>by[i]);
  if(f.sort==='old')r=[...r.filter(n=>n.date).reverse(),...r.filter(n=>!n.date)];if(f.sort==='cited')r.sort((a,b)=>inbound(b.id)-inbound(a.id));
  r=r.filter(n=>(!f.topic||n.cat===f.topic)&&Q.every(q=>text[n.id].includes(q)));
  $('#count').textContent=`${Num(r.length)} ${r.length===1?'note':'notes'}${Q.length?` with “${f.q.trim()}”`:''}${f.topic?` in ${topics[f.topic]}`:''}`;
  $('#list').innerHTML=r.map(n=>{const k=linksOf(n.id).length,hit=Q.length&&!Q.every(q=>(n.title+n.take).toLowerCase().includes(q))?best(n.id,Q):'';
   return `<li>${pic(n.id)}<div><h2><a href="${href(n.id)}">${lit(n.title,Q)}</a></h2><p class="take">${lit(n.take,Q)}</p>${hit?`<p class="hit">${lit(hit,Q)}</p>`:''}<p class="facts"><span>${when(n)}</span><span>${n.mins} minute read</span><span>${topics[n.cat]}</span><span>${k?`Meets ${num[k]} ${k===1?'other note':'others'}`:'Stands alone'}</span></p></div></li>`}).join('')||`<li class="none"><p>No note ${f.topic?`in ${topics[f.topic]} `:''}has “${esc(f.q.trim())}” in it.</p><button type="button" class="btn">Show all ${num[notes.length]} notes</button></li>`;
  meet();$('.none button')?.addEventListener('click',()=>{f.q=f.topic='';$('#find').value='';$('input[value=""]').checked=true;draw();$('#find').focus()})}
$('#find').addEventListener('input',e=>{f.q=e.target.value;draw()});$('#sort').addEventListener('change',e=>{f.sort=e.target.value;draw()});
$$('[name=topic]').forEach(i=>i.addEventListener('change',()=>{f.topic=i.value;draw()}));draw();
}
