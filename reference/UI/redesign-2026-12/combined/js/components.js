{
const {$,$$,esc,chat,ANS,by,passage}=GA;
const L=[['compare','Compare','compare','Two notes speak to the same question. The points they share sit where the two panes overlap; choose one to see what each note says about it.'],
 ['path','Reading path','path','The reader wants to know what to read and in what order. Each step gives a reason, the overlap shows the words that link it to the last one, and ticking a note off keeps count of the time left.'],
 ['timeline','Timeline','timeline','The question is about change. Notes sit at their true dates, with a line from each button back to its day. One note was never dated, so it stays off the line and says so.'],
 ['passage','Passage','enough','One sentence in a note already answers it. The quote can be opened up to show what surrounds it, and it links to the exact place in the note.'],
 ['map','Map','map','The answer is how several notes fit together. Press the words in an overlap to read the sentence that makes the link.'],
 ['steps','Steps','steps','A note describes a process. Step through it with the buttons, the numbers or the arrow keys.'],
 ['plain','No component','terminal','Most questions only need a few sentences. Nothing is added, and the notes used still overlap the answer.']];
$('.jump').innerHTML=L.map(([id,t])=>`<a href="#${id}">${t}</a>`).join('');
// what the model would return: ids only, never the words themselves
const ref=(id,t)=>{const p=passage(id,t);return `${by[id].slug}#${p.sid}/${ASK.P.filter(x=>x.n===id&&x.sec===p.sec).findIndex(x=>x.t===p.t)+1}`};
const wire=a=>JSON.stringify({text:'…',components:a.parts.map(p=>{const s=id=>by[id].slug;
  if(p.use==='compare')return{use:'compare',notes:p.notes.map(s),points:p.on.map(o=>({about:o.about,passages:o.say.map((t,i)=>ref(p.notes[i],t))}))};
  if(p.use==='path')return{use:'path',notes:p.notes.map(([id,why])=>({note:s(id),why}))};
  if(p.use==='timeline')return{use:'timeline',passages:p.notes.map(([id,t])=>ref(id,t))};
  if(p.use==='passage')return{use:'passage',passage:ref(p.note,p.say),sentence:1+(passage(p.note,p.say).t.slice(0,passage(p.note,p.say).t.indexOf(p.say)).match(/[.!?]\s/g)||[]).length};
  if(p.use==='map')return{use:'map',notes:p.notes.map(s)};return{use:'steps',list:`${s(p.note)}#${p.sec}`}}),sources:GA.usedBy(a).map(([id,x])=>`${by[id].slug}#${x}`)},null,2);
$('#specs').innerHTML=L.map(([id,t,k,d])=>`<section class="spec" id="${id}"><h2>${t}</h2><p>${d}</p><div class="duo bleed"><div data-k="${k}"></div></div><details class="wire"><summary>What the model would send</summary><pre tabindex="0">${esc(wire(ANS[k]))}</pre></details></section>`).join('');
$$('[data-k]').forEach(e=>chat(e,{bare:true,duo:true,first:e.dataset.k}));
{const {notes,newest,PARTS,g,num}=GA,box=$('#map');box.insertAdjacentHTML('beforeend',`<h3 class="pick-h">Lay out any two to five notes</h3><p style="max-width:46em;margin-bottom:14px">The layout comes from the links between the notes you pick, so a new note needs no design work. Notes that don’t link stay apart.</p><div class="choose" role="group" aria-label="Notes to lay out">${newest.map(id=>`<label style="${g(id)}"><input type="checkbox" value="${id}" ${['ter','int','per','loo'].includes(id)?'checked':''}><i></i>${esc(by[id].title)}</label>`).join('')}</div><div class="chat" style="--out:0px"><div class="scroll-in" style="padding-top:8px"><div class="parts" id="any"></div></div></div>`);
 const cs=$$('.choose input',box),show=()=>{const ids=cs.filter(c=>c.checked).map(c=>c.value);cs.forEach(c=>c.disabled=c.checked?ids.length<=2:ids.length>=5);const p=PARTS.map({notes:ids}),a=$('#any');a.innerHTML=p.html;p.wire(a.firstElementChild)};cs.forEach(c=>c.addEventListener('change',show));show()}
if(location.hash)document.fonts.ready.then(()=>$(location.hash)?.scrollIntoView());
}
