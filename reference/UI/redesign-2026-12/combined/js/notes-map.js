// Notes as a map: one note and the notes it links with, in the same panes the chat uses. Choosing a note moves the map to it.
{
const {$,$$,notes,by,g,href,when,linksOf,other,newest,num,esc,calm,PARTS}=GA,L=$('#as-list'),M=$('#as-map');
const near=id=>[...new Set(linksOf(id).map(l=>other(l,id)))].sort((a,b)=>newest.indexOf(a)-newest.indexOf(b)),most=[...newest].sort((a,b)=>near(b).length-near(a).length)[0];
let at=null;
const sw=`<div class="views" role="group" aria-label="Show notes as"><button type="button" data-v="list">List</button><button type="button" data-v="map">Map</button></div>`;
$('.side h1',L).insertAdjacentHTML('afterend',sw);
M.innerHTML=`<div class="index"><div class="side"><h1>Notes</h1>${sw}<p class="count" style="min-height:0;padding:0 0 6px">Start from any note</p><ul class="from-any">${newest.map(id=>`<li><button type="button" data-at="${id}"><i class="glass" style="${g(id)}"></i><span>${esc(by[id].title)}</span></button></li>`).join('')}</ul></div>
 <div class="roam"><div class="here"></div><div class="onpage parts"></div></div></div>`;
const box=$('.onpage',M),info=$('.here',M);
function go(id,focus){const old=Object.fromEntries($$('[data-id]',box).filter(e=>e.offsetWidth).map(e=>[(e.matches('.n')?'n':'t')+e.dataset.id,e.getBoundingClientRect()]));at=id;
  const n=by[id],k=near(id),ids=[id,...k.slice(0,4)];
  $$('[data-at]',M).forEach(b=>b.setAttribute('aria-pressed',b.dataset.at===id));
  info.innerHTML=`<h2 tabindex="-1">${esc(n.title)}</h2><p class="take">${esc(n.take)}</p><p class="facts"><span>${when(n)}</span><span>${n.mins} minute read</span><span>${k.length?`Meets ${num[k.length]} ${k.length===1?'other note':'others'}`:'Stands alone'}</span></p><a class="btn" href="${href(id)}">Read this note</a>`;
  if(!k.length){box.innerHTML=`<div class="alone-pane glass" data-id="${id}" style="${g(id)}"><p>No other note links with this one yet.</p></div>`}
  else{const p=PARTS.map({notes:ids});box.innerHTML=p.html;p.wire(box.firstElementChild);$$('.lab',box).forEach(a=>{if(a.dataset.id===id)a.classList.add('is-here')})
   if(k.length>4)box.insertAdjacentHTML('beforeend',`<p class="meta" style="margin-top:12px">Also linked: ${k.slice(4).map(x=>`<button type="button" class="to" data-at="${x}">${esc(by[x].title)}</button>`).join(', ')}</p>`)}
  // panes that stay glide to their new place, new ones open where they stand
  if(!calm()&&Object.keys(old).length)$$('[data-id]',box).forEach(e=>{const t=e.matches('.n'),o=old[(t?'n':'t')+e.dataset.id],r=e.getBoundingClientRect(),opt={duration:520,easing:'cubic-bezier(.2,.8,.2,1)',fill:'backwards'};if(!r.width)return;
    if(o)e.animate([{transform:`translate(${o.left-r.left}px,${o.top-r.top}px)${t?` scale(${o.width/r.width},${o.height/r.height})`:''}`,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],opt);else e.animate([{opacity:0},{opacity:1}],{...opt,delay:180})}),$$('.w',box).forEach(e=>e.animate([{opacity:0},{opacity:0,offset:.6},{opacity:1}],{duration:650}));
  if(focus)$('h2',info).focus({preventScroll:true})}
const show=(v,push)=>{const map=v==='map';L.hidden=map;M.hidden=!map;$$('.views button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===v));if(map&&!at)go(most);if(push){history.replaceState(null,'',map?'#map':location.pathname+location.search);$(`${map?'#as-map':'#as-list'} [data-v=${v}]`).focus()}};
addEventListener('click',e=>{const v=e.target.closest('[data-v]'),b=e.target.closest('#as-map [data-at]'),a=e.target.closest('#as-map .lab');if(v)show(v.dataset.v,true);else if(b)go(b.dataset.at,!b.closest('.from-any'));else if(a&&!e.metaKey&&!e.ctrlKey){e.preventDefault();a.dataset.id===at?location.assign(a.href):go(a.dataset.id,true)}});
addEventListener('hashchange',()=>show(location.hash==='#map'?'map':'list'));show(location.hash==='#map'?'map':'list');
}
