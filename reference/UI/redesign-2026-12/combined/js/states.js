{
const {$,$$,chat,ANS,usedBy,passage}=GA;
const L=[['waiting','Waiting','The search finishes long before the model does, so the notes slide in first and give you something to read. After a few seconds the pane says it is still working and offers a way out.'],
 ['uncovered','Not covered by the notes','No pane overlaps, because no note was used. It says so plainly and points to questions the notes can answer.'],
 ['unavailable','Model unavailable','The search still worked, so the matching passages stand in for the answer.'],
 ['follow-up','A follow\u2011up question','The newest answer stays at the top, right under the field. Earlier ones fold up beneath it and can be brought back.']];
$('.jump').innerHTML=L.map(([id,t])=>`<a href="#${id}">${t}</a>`).join('');
$('#specs').innerHTML=L.map(([id,t,d])=>`<section class="spec" id="${id}"><h2>${t}</h2><p>${d}</p>${id==='waiting'?'<p><button type="button" class="btn" id="play">Play it from the start</button></p>':''}<div class="duo bleed"><div id="c-${id}"></div></div></section>`).join('');
const mk=id=>chat($('#c-'+id),{duo:true,label:'Ask the notes anything'}),X=(k,s,o={})=>({q:ANS[k].q,key:k,a:ANS[k],state:s,used:usedBy(ANS[k]),...o});
const w=mk('waiting');w.set(X('reach','wait',{slow:true}));$('#play').addEventListener('click',()=>w.ask('',{key:'reach',slow:5600}));
mk('uncovered').set({q:ANS.k8s.q,key:'k8s',a:null,state:'none',used:[]});
mk('unavailable').set(X('reach','down',{hits:[passage('int','The prompt tells the agent'),passage('per','the agent gets exactly the reach')]}));
mk('follow-up').set(X('packet','done',{kick:'Follow-up'}),[X('enough','done')]);
if(location.hash)document.fonts.ready.then(()=>$(location.hash)?.scrollIntoView());
}
