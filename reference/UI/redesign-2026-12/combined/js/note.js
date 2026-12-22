{
const {$,$$,by,bySlug,g,href,esc,chat,lead,pairs,usedBy,ANS}=GA,P=new URLSearchParams(location.search),n=bySlug[P.get('n')]||by.int;
document.title=`${n.title}, Glass Atlas`;
const label=s=>s.t||'Opening',toc=`<ol class="toc">${n.secs.map((s,i)=>`<li><a href="#${n.slug}--${s.id}" data-i="${i}">${esc(label(s))}</a></li>`).join('')}</ol>`;
$('#main').innerHTML=`<article class="main-col" style="${g(n.id)}">${lead(n.id,'h1')}
  <div class="read"><nav class="rail" aria-label="Sections"><div class="track" aria-hidden="true"><i></i></div>${toc}</nav>
  <div class="body"><span id="${n.slug}--start"></span>${n.body}<p class="tags">Tagged ${n.tags.map(t=>`<a href="notes.html?q=${encodeURIComponent(t)}">${esc(t)}</a>`).join(', ')}</p></div></div>
  <section class="meets">${pairs(n.id)}</section></article>
  <aside class="aside" aria-label="Ask about this note"><div id="ask"></div></aside>`;
document.body.insertAdjacentHTML('beforeend',`<div class="bar"><button type="button" class="b-ask">Ask about this note</button><button type="button" class="b-sec">Sections</button></div>
  <dialog class="sheet" aria-label="Ask about this note"><div id="ask2"></div></dialog><dialog class="secs" aria-label="Sections"><form method="dialog"><button class="x">Close</button></form>${toc}</dialog>`);
const body=$('.body');
$$('.xref',body).forEach(a=>{const o=a.dataset.to;a.href=href(o);a.style=g(o)});
$$('.copy',body).forEach(b=>b.addEventListener('click',async()=>{const c=b.closest('.code').querySelector('code');let ok=false;try{await navigator.clipboard.writeText(c.textContent);ok=true}catch{const r=document.createRange();r.selectNodeContents(c);getSelection().removeAllRanges();getSelection().addRange(r)}b.textContent=ok?'Copied':'Selected';setTimeout(()=>b.textContent='Copy',1600)}));
// questions that this note helps answer
const own=n.id==='int'?['repair','reach','bottleneck']:Object.keys(ANS).filter(k=>k!=='packet'&&usedBy(ANS[k]).some(([id])=>id===n.id)).sort((a,b)=>usedBy(ANS[a]).length-usedBy(ANS[b]).length).slice(0,3);
const opt={label:'Ask about this note',tries:own,hint:'Your question'};
chat($('#ask'),{...opt,full:true,note:`Answers can draw on all ${GA.num[GA.notes.length]} notes.`});
chat($('#ask2'),{...opt,full:true,quiet:true,top:'<form method="dialog" class="sheet-top"><p>Ask about this note</p><button class="x">Close</button></form>'});
const S=$('.sheet'),T=$('.secs');$('.b-ask').addEventListener('click',()=>S.showModal());$('.b-sec').addEventListener('click',()=>T.showModal());
[S,T].forEach(d=>d.addEventListener('click',e=>{const a=e.target.closest('a');if(e.target===d||(a&&a.pathname===location.pathname&&a.search.split('&')[0]===location.search.split('&')[0]||a?.closest('.toc')))d.close()}));
// where you are
const marks=n.secs.map(s=>document.getElementById(`${n.slug}--${s.id}`)).map((m,i)=>i||m?m:body);let last=-1;
const upd=()=>{const y=innerHeight*.35,r=body.getBoundingClientRect(),tops=marks.map(m=>m?m.getBoundingClientRect().top:1e9);let i=0;tops.forEach((t,k)=>{if(t<=y)i=k});
  // fill the track beside the section list to match the section being read
  const links=$$('.rail .toc a'),a=links[i],box=$('.rail .toc').getBoundingClientRect(),end=i+1<tops.length?tops[i+1]:r.bottom,part=Math.min(1,Math.max(0,(y-tops[i])/Math.max(1,end-tops[i])));
  if(box.height){const b=a.getBoundingClientRect();$('.track').style.setProperty('--read',Math.min(1,(b.top-box.top+b.height*part)/box.height))}
  if(i!==last){last=i;$$('.toc a').forEach(x=>+x.dataset.i===i?x.setAttribute('aria-current','true'):x.removeAttribute('aria-current'))}};
addEventListener('scroll',upd,{passive:true});addEventListener('resize',upd);
// on a phone the linked notes sit inside the title pane, so make room for them
const hang=$('.hang'),room=()=>hang&&hang.parentElement.style.setProperty('--room',hang.offsetHeight+48+'px');room();addEventListener('resize',room);document.fonts.ready.then(room);
// arriving from a quote: mark it and bring it into view
const go=()=>{const q=P.get('q')?.trim();let at=location.hash&&document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if(q){const el=$$('p,li',body).find(e=>e.textContent.replace(/\s+/g,' ').includes(q));if(el){at=el;const w=document.createTreeWalker(el,4),T=[];let s='',x;while(x=w.nextNode()){for(let i=0;i<x.length;i++){const c=/\s/.test(x.data[i])?' ':x.data[i];if(c===' '&&s.endsWith(' '))continue;s+=c;T.push([x,i])}}const i=s.indexOf(q);
    if(i>=0&&window.Highlight&&CSS.highlights){const r=document.createRange();r.setStart(...T[i]);const z=T[i+q.length-1];r.setEnd(z[0],z[1]+1);CSS.highlights.set('found',new Highlight(r))}else el.classList.add('found')}}
  if(at){const y=at.getBoundingClientRect().top+scrollY-(q?innerHeight*.3:24);scrollTo(0,y)}upd()};
document.fonts.ready.then(go);addEventListener('hashchange',upd);upd();
}
// a keyboard way to the ask pane, which otherwise comes after the whole note
{const a=document.createElement('a');a.className='skip';a.href='#ask';a.textContent='Ask about this note';document.querySelector('.skip').after(a);a.addEventListener('click',e=>{e.preventDefault();const i=document.querySelector('#ask input');i.checkVisibility()?i.focus({preventScroll:true}):document.querySelector('.b-ask').click()})}
