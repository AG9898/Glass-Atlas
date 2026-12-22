// Search over every paragraph of the seven notes. This part is real.
{
const {notes}=window.ATLAS,by=Object.fromEntries(notes.map(n=>[n.id,n]));
// passages: every paragraph of every note, with the section it sits in
// Search. Every passage is scored on its own words, its section heading and its note's title, then lifted by how much its whole note is about the question.
const stop=new Set('a about an and any are as at be been but by can could did do does either else for from get give go goes going had has have he her here him his how i if in instead into is it its just keep like make me more most much my no not note notes of on one or our over own say says should so some still such tell than that the their them then there these they thing things think this those to too up us use used uses using was we were what when where which while who why will with would yet you your'.split(' '));
const same={doc:'document',docs:'document',md:'markdown',repo:'repository',repos:'repository',llm:'model',llms:'model',tui:'terminal',cli:'terminal',ui:'interface',env:'environment',config:'configuration',setup:'configuration',cost:'price',costs:'price',cheap:'price',pay:'price',expensive:'price'};
const stem=w=>{w=same[w]||w;if(w.length<4)return w;
  w=w.replace(/ies$/,'y').replace(/([^su])s$/,'$1');
  const cut=w.replace(/(ing|ed)$/,'');if(cut!==w&&cut.length>2&&/[aeiouy]/.test(cut))w=cut.length===3&&/[^aeiou][aeiou][^aeiouwxy]$/.test(cut)?cut+'e':cut.length>3?cut.replace(/([^aeiouls])\1$/,'$1'):cut;
  const root=w.replace(/(isation|ization|ations?|ators?|ate|ion|ive|ness|ly|er|al|ic)$/,'');if(root.length>3)w=root;
  return w.length>4?w.replace(/e$/,'').replace(/y$/,'i'):w};
const words=s=>(s.toLowerCase().replace(/[’']/g,'').match(/[a-z0-9]+/g)||[]).filter(w=>!stop.has(w)&&w.length>1).map(stem);
const P=[];
for(const n of notes){const d=new DOMParser().parseFromString(n.body.replace(/<br\s*\/?>/g,' '),'text/html');let sec=null,id='';
  for(const e of d.body.querySelectorAll('h2,p,li')){if(e.tagName==='H2'){sec=e.textContent;id=e.id;continue}
    const t=e.textContent.replace(/\s+/g,' ').trim();if(t.length>24)P.push({n:n.id,sec,id,t,w:words(t),h:words(sec||'')})}}
const count=(l,w)=>l.reduce((s,x)=>s+(x===w),0);
const N=notes.map(n=>{const own=P.filter(p=>p.n===n.id);return{id:n.id,title:words(n.title+' '+n.tags.join(' ')),take:words(n.take),w:own.flatMap(p=>p.w.concat(p.h))}}),noteOf=Object.fromEntries(N.map(n=>[n.id,n]));
const df={};for(const p of P)for(const w of new Set(p.w.concat(p.h)))df[w]=(df[w]||0)+1;
const idf=w=>Math.log(1+(P.length-(df[w]||0)+.5)/((df[w]||0)+.5));
const avg=P.reduce((s,p)=>s+p.w.length,0)/P.length;
function search(q,k=4){const Q=[...new Set(words(q))],all=Q.reduce((s,w)=>s+idf(w),0);if(!Q.length)return[];
  // how much each note is about the question: share of its words, plus its title and takeaway
  const about={};for(const n of N)about[n.id]=Q.reduce((s,w)=>{const f=count(n.w,w)/n.w.length*400;return s+idf(w)/all*(f/(f+1.5)+(n.title.includes(w)?.6:0)+(n.take.includes(w)?.3:0))},0);
  const r=P.map(p=>{let s=0,got=0;for(const w of Q){const f=count(p.w,w)+(p.h.includes(w)?.8:0);if(f){got+=idf(w);s+=idf(w)*f*2.2/(f+1.2*(.35+.65*Math.max(p.w.length,8)/avg))}else if(noteOf[p.n].title.includes(w))got+=idf(w)*.5}
    const cover=got/all;return{...p,cover,s:s*(.3+.7*cover)*(.45+about[p.n])}}).filter(p=>p.s>2.2&&p.cover>=.4).sort((a,b)=>b.s-a.s);
  const seen={},out=[];for(const p of r){if(p.s<r[0].s*.3)break;seen[p.n]=(seen[p.n]||0)+1;if(seen[p.n]<=2)out.push(p);if(out.length===k)break}return out}
const find=(id,t)=>P.find(p=>p.n===id&&p.t.includes(t));
window.ASK={search,find,words,P,by};
}
