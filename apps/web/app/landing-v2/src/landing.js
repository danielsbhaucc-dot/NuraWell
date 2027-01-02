
window.REAL=["chat", "d-chat", "d-journey", "d-plan", "d-settings", "desktop", "home", "journey", "login", "p-consent", "p-cookies", "p-export", "p-legal", "plan", "reminders"];
window.NW_TIMING={perWord:425,min:4200,trans:1200,hold:3000,type:46};
// three motion levels; the visitor's choice here wins over the system setting:
// full; calm (the system asks for less motion): the story still plays in place, nothing pans, spins or follows the pointer; off (RM, html.rmg)
let MO=null;try{MO=localStorage.getItem('nw-motion');}catch{/* storage blocked: follow the system setting */}
const SYS=matchMedia('(prefers-reduced-motion: reduce)').matches,RM=MO==='off',CALM=SYS&&!MO,STILL=RM||CALM;document.documentElement.classList.toggle('rmg',RM);document.documentElement.classList.toggle('mcalm',CALM);let INTRO=false;try{INTRO=sessionStorage.getItem('nw-intro')===null;sessionStorage.setItem('nw-intro','1');}catch{/* storage blocked: skip the intro */}if(/[?&]intro=1/.test(location.search))INTRO=true;if(RM)INTRO=false;if(INTRO)document.documentElement.classList.add('op');
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const motionLabel=on=>{if(RM)return 'להפעיל אנימציות';return on?'להפעיל את כל האנימציות':'לכבות אנימציות';};
const saveMotion=on=>{try{localStorage.setItem('nw-motion',on?'on':'off');}catch{/* storage blocked: nothing to remember */}location.reload();};
$$('[data-motion]').forEach(btn=>{const top=btn.classList.contains('mo'),on=RM||CALM&&top;btn.textContent=motionLabel(on);btn.hidden=top&&!SYS;btn.addEventListener('click',()=>saveMotion(on));});
const prog=$('#prog'),hdr=$('header.top');
const scrollHooks=[];let ticking=false;
function onScroll(){if(ticking)return;ticking=true;requestAnimationFrame(()=>{ticking=false;const y=scrollY,h=document.documentElement.scrollHeight-innerHeight;prog.style.transform='scaleX('+(h>0?y/h:0)+')';hdr.classList.toggle('on',y>40);for(const f of scrollHooks)f(y)})}
addEventListener('scroll',onScroll,{passive:true});addEventListener('resize',onScroll);
// section progress helper: 0 when top hits viewport top, 1 when bottom hits viewport bottom
function secP(el){const r=el.getBoundingClientRect();return clamp(-r.top/(r.height-innerHeight))}
const revealIo=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');revealIo.unobserve(e.target)}}),{threshold:.18,rootMargin:'0px 0px -8% 0px'});
$$('.rv,.drow,.nol li,.mani li').forEach(el=>revealIo.observe(el));
// voice toggle (view transitions when available)
const vt=$('#vt');if(vt){vt.addEventListener('click',()=>{const box=$('.voices');const go=()=>{const v=box.dataset.v==='1'?'0':'1';box.dataset.v=v;$$('.vo',box).forEach(o=>{const p=$('p',o);p.textContent=v==='1'?p.dataset.b:p.dataset.a;const w=$('.who',o);w.className='who '+(v==='1'?'orb':'bad');w.innerHTML=v==='1'?'<b></b>':'';w.style.setProperty('--o','54px')});vt.textContent=v==='1'?'בחזרה לקול הישן ⇄':'החליפו קול ⇄'};if(document.startViewTransition&&!RM)document.startViewTransition(go);else go()})}
// magnetic buttons
if(!STILL&&matchMedia('(pointer:fine)').matches){$$('.mag').forEach(btn=>{btn.addEventListener('pointermove',ev=>{const box=btn.getBoundingClientRect();btn.style.transform=`translate(${(ev.clientX-box.left-box.width/2)*.25}px,${(ev.clientY-box.top-box.height/2)*.35}px)`;});btn.addEventListener('pointerleave',()=>{btn.style.transform='';});});}
onScroll();
// ===== Almog: a proactive presence (demo only, nothing stored, clearly AI) =====
(()=>{const T={
open:["%G. אני אלמוג, ה־AI של NuraWell. אם משהו פה נוגע בכם, אני כאן.","%G. אני אלמוג, בינה מלאכותית. אפשר לשתוק יחד, זה בסדר.","%G. אני אלמוג, AI. נתחיל מדבר אחד קטן."],
ident:["גם אם זה היה אתמול. אפשר לספר לי.","אף אחד לא רואה אתכם כאן. אפשר לנשום.","זה קרה. עכשיו ממשיכים."],
dict:["איזה מהם אמרתם לעצמכם השבוע?","קראו את זה לאט, כאילו מישהו אומר לכם.","תבחרו משפט אחד ותגידו אותו הערב."],
nd:["פיצה בשישי עם הילדים? תאכלו. ותיהנו.","היום שאחרי הוא היום שבו צריך יד.","מה תאכלו הערב? משם מתחילים."],
tiny:["כוס מים. אני מחכה.","גם צעד אחד ביום רע שווה המון.","בחרו אחד. עכשיו."],
four:["כמה פעמים קמתם? אני מנחש שהפסקתם לספור.","היה לכם קשה. ובכל זאת אתם פה.","קמתם. זה מה שקובע."],
voice:["אני הקול השני. לחצו ותשמעו.","מגיע לכם שידברו אליכם יפה.","תחליפו לו קול."],
feat:["כותבים לי מה שבא. גם שלוש מילים.","אפשר להשתיק אותי בכל רגע, ואני לא נעלב.","ככה זה נראה מבפנים."],
faq:["מה הדבר שהכי מפחיד אתכם בלהתחיל שוב?","אין כאן שאלה מביכה.","יש שאלה? התשובה פה."],
final:["ניפגש בפנים?","אם לא הערב, אז כשתרצו.","כוס מים. מחר בבוקר. אתם בפנים?"],
needs:["איזה מהם הכי חסר לכם?","לבד זה באמת קשה. לכל אחד.","החלק שלי הוא לזכור."],
how:["בצעד השלישי ניפגש.","לאט. אף אחד לא ממהר פה.","חמישה צעדים. הראשון הוא לחיצה."],
fit:["הבגד בארון. לכולם יש אחד כזה.","סמנו רק מה שמרגיש נכון.","תהיו כנים. זה רק ביניכם לביניכם."],
nol:["ביליתם מספיק שנים עם הרשימה הזאת.","אפשר להניח את זה עכשיו.","כל זה נגמר."],
mani:["השנייה היא האהובה עליי.","קראו אותה פעמיים, את השנייה.","באלה אנחנו עומדים."],
week:["מתי בפעם האחרונה מישהו שאל אתכם \"ואיך היה בסוף\"?","אני זוכר בעדינות. ואפשר למחוק, תמיד.","סיפרתם פעם אחת. זה מספיק."],
d60:["אותו מטבח. אתם אחרים.","אף אחד לא יודע איך ייראה היום ה־60. גם אני לא.","היום הראשון הוא היום."],
seed:["גם כשלא רואים כלום, משהו קורה.","לאט זה בסדר.","יום ועוד יום."],
tree:["קחו רגע.","אני פה.","תראו כמה גדל."]};
const H=new Date().getHours();const G=H<5?'לילה טוב':H<12?'בוקר טוב':H<17?'צהריים טובים':H<21?'ערב טוב':'לילה טוב';
const tones=['חבר קרוב','עדין','ישיר'];let tone=0,muted=false,last=0,shown=new Set(),typing=null,hideT=null,cur=null;
const el=document.createElement('div');el.id='al';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
el.innerHTML=`<span class="orb" title="אלמוג (AI)"><b></b></span><div class="msg"><button class="x" aria-label="סגירה">×</button><div class="who">אלמוג <i>· בינה מלאכותית · הדגמה</i></div><div class="tx"></div><div class="tones">${tones.map((t,i)=>`<button data-t="${i}" class="${i?'':'on'}">${t}</button>`).join('')}</div><div class="note">הודעות הדגמה בדף. שום דבר לא נשמר.</div></div>`;
document.body.appendChild(el);const tx=$('.tx',el);
const MOB=()=>innerWidth<821;let sy0=0,alT=0,alF=false;addEventListener('scroll',()=>{clearTimeout(alT);alT=setTimeout(()=>{if(!MOB()&&!alF&&el.classList.contains('talk')&&!el.matches(':hover')&&alCovers()){el.classList.remove('talk');el.classList.add('ping')}},180);if(MOB()&&el.classList.contains('talk')&&Math.abs(scrollY-sy0)>90)el.classList.remove('talk')},{passive:true});
window.__alc=()=>alCovers();function alCovers(){const W=Math.min(340,innerWidth*.3),x1=16+W,y0=innerHeight-16-250;const vh=innerHeight;for(const sec of document.querySelectorAll('main>section,body>section')){const sr=sec.getBoundingClientRect();if(sr.bottom<y0||sr.top>vh)continue;for(const e of sec.querySelectorAll('img,button,a,p,h1,h2,h3,h4,li,span,svg,canvas,video,[class*=tag],[class*=chip]')){const r=e.getBoundingClientRect();if(!r.width||!r.height||r.left>x1||r.right<16||r.top>vh-16||r.bottom<y0)continue;if(r.width*r.height>innerWidth*vh*.25)continue;const cs=getComputedStyle(e);if(cs.visibility==='hidden'||+cs.opacity<.08)continue;if(e.tagName==='SPAN'&&!e.textContent.trim())continue;return true}}return false}
function say(k,force){sy0=scrollY;alF=!!force;el.dataset.f=force?'1':'';(window.__al=window.__al||[]).push(k+(force?'!':''));if(muted&&!force)return;const now=performance.now();if(!force&&(now-last<5500||shown.has(k)))return;shown.add(k);last=now;cur=k;el.classList.add('live');
const s=T[k][tone].replace('%G',G);if((MOB()||alCovers())&&!force){el.classList.add('ping');tx.textContent=s;return}el.classList.remove('ping');el.classList.add('talk');clearInterval(typing);clearTimeout(hideT);
if(RM){tx.textContent=s}else{let i=0;tx.innerHTML='<span class="cur"></span>';typing=setInterval(()=>{i++;tx.innerHTML=s.slice(0,i)+'<span class="cur"></span>';if(i>=s.length){clearInterval(typing);tx.textContent=s}},window.NW_TIMING.type)}
const NT=window.NW_TIMING||{perWord:250,min:2500,hold:1800};hideT=setTimeout(()=>{el.classList.remove('talk');if(!MOB())el.classList.add('nudge')},Math.max(NT.min,s.split(/\s+/).length*NT.perWord)+s.length*(RM?0:window.NW_TIMING.type)+NT.hold+2500)}
$$('.tones button',el).forEach(b=>b.onclick=()=>{tone=+b.dataset.t;$$('.tones button',el).forEach(x=>x.classList.toggle('on',x===b));if(cur)say(cur,true)});
$('.x',el).onclick=()=>{el.classList.remove('talk');if(!MOB())el.classList.add('nudge')};
addEventListener('keydown',e=>{if(e.key==='Escape'&&el.classList.contains('talk')){const f=el.contains(document.activeElement);el.classList.remove('talk');if(f)$('.orb',el).focus()}});
$('.orb',el).onclick=()=>{muted=false;el.classList.remove('nudge');if(el.classList.contains('talk'))el.classList.remove('talk');else say(cur||'open',true)};
el.addEventListener('pointerenter',()=>clearTimeout(hideT));el.addEventListener('pointerleave',()=>{hideT=setTimeout(()=>el.classList.remove('talk'),4000)});
setTimeout(()=>{say('open');},document.documentElement.classList.contains('op')?5000:6000);window.almogSay=say;
const map=[['.ident','ident'],['.dict-s','dict'],['#nd,.ndh','nd'],['.tiny','tiny'],['#fw,#hz,#jr','four'],['#voice','voice'],['#inside','feat'],['#faq','faq'],['.final','final'],['.needs','needs'],['#how','how'],['.fitf,.fita,.fitb,.fitc','fit'],['.nol','nol'],['.mani','mani'],['.gt','tree'],['.sd','seed'],['.wk','week'],['.d60','d60']];
const alDw=new Map();const alVis=t=>{const r=t.getBoundingClientRect();return Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top))/Math.min(innerHeight,r.height||1)};const io3=new IntersectionObserver(es=>es.forEach(e=>{const t=e.target;if(e.isIntersecting){if(!alDw.has(t))alDw.set(t,setTimeout(()=>{alDw.delete(t);if(alVis(t)>=.58)say(t.dataset.al);else{const re=()=>{if(alVis(t)>=.58){removeEventListener('scroll',re);setTimeout(()=>{if(alVis(t)>=.58)say(t.dataset.al)},1200)}};addEventListener('scroll',re,{passive:true})}},1400))}else if(alDw.has(t)){clearTimeout(alDw.get(t));alDw.delete(t)}}),{rootMargin:'-30% 0px -30% 0px'});
map.forEach(([s,k])=>{const t=document.querySelector(s);if(t){t.dataset.al=k;io3.observe(t)}});
window.__almog=say;window.__almogPick=t=>{T.pick=['"'+t+'". יפה. בפנים הייתי שואל אתכם מחר איך היה.','"'+t+'". טוב שבחרתם משהו בשביל עצמכם.','"'+t+'". מחר בבוקר.'];shown.delete('pick');say('pick',true)};})();
// [a..] and [m..] mark the time and the words in colour
const LINE=(()=>{const D=new Date(),H=D.getHours(),T=String(H).padStart(2,'0')+':'+String(D.getMinutes()).padStart(2,'0');return '[a'+T+']. '+(H<5||H>=23?'כולם כבר ישנים, ואתם פה. [mבואו נעבור את זה לאט].':H<8?'היום עוד לא התחיל, וכבר חשבתם על עצמכם. [mזה המון].':H<11?'אתמול נגמר. [mהבוקר הזה עוד שלכם].':H<14?'כבר דאגתם היום לכולם. [mעכשיו תורכם].':H<17?'השעה שבה הכול מרגיש כבד. [mשבו רגע איתי].':H<20?'הערב הארוך מתחיל. [mהפעם יש למי לכתוב].':'הבית נרגע, ורק הראש לא. [mספרו לי איך היה היום].')})();
const LINE_TXT=LINE.replace(/\[[am]|\]/g,''),LINE_HTML=LINE.replace(/\[([am])([^\]]*)\]/g,'<span class="hx-$1">$2</span>');
if(!document.documentElement.classList.contains('op'))$$('[data-pro]').forEach(p=>p.innerHTML=LINE_HTML);
(()=>{const ps=$$('.pick');ps.forEach(p=>{const go=()=>{ps.forEach(x=>x.classList.toggle('on',x===p));const t=p.textContent.trim();$('#pickq').textContent='זה שלכם. גם אם היום היה נורא.';$$('.mystep').forEach(m=>{m.hidden=false;m.textContent='הצעד הראשון שבחרתם: '+t});if(window.__almogPick)window.__almogPick(t);document.documentElement.dataset.seed=1;$$('[data-seedtext]').forEach(x=>x.textContent=t);const sh=$('#seedhint');if(sh)sh.hidden=false};p.addEventListener('click',go);p.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}})})})();
// real screenshots: only files listed at build time are requested (no 404s)
(()=>{const R=window.REAL||[];$$('img[data-real]').forEach(im=>{const n=im.dataset.real;if(!R.includes(n)){im.remove();return}const box=im.closest('.scr,.lscr');im.addEventListener('load',()=>box&&box.classList.add('real'));im.src='/landing-v2/real/'+n+'.webp'})})();
// generic scroll driver: --p progress, --c current index, .on current, .lit reached
// one scene: --p runs from 0 to 1 (by time for data-auto, by scroll otherwise), --c is the current line
const sceneAt=el=>{
if(el.dataset.auto)return RM?1:el._ap||0;
const box=el.getBoundingClientRect();
if(el.dataset.full)return clamp((innerHeight*.55-box.top)/Math.max(1,box.height));
return clamp(-box.top/Math.max(1,box.height-innerHeight));
};
const showLine=(el,items,idx)=>{
el.style.setProperty('--c',idx);el.dataset.c=idx;
items.forEach(item=>{const own=Number(item.dataset.i);item.classList.toggle('on',own===idx);item.classList.toggle('lit',own<=idx);});
const counter=$('[data-count]',el);if(counter)counter.textContent=String(idx+1).padStart(2,'0');
};
const tiltDevice=(dev,amount)=>{dev.style.setProperty('--ry',`${-14+amount*24}deg`);dev.style.setProperty('--rx',`${6-amount*8}deg`);};
const wordsIn=el=>el.textContent.trim().split(/\s+/).filter(Boolean).length;
// how long a timed scene plays: every line gets the time its longest line needs to be read
const sceneMs=(el,lines,items)=>{
const timing=window.NW_TIMING;
if(!lines)return Math.max(Number(el.dataset.auto)||0,wordsIn(el)*timing.perWord+timing.min);
const firstOf=idx=>items.find(item=>Number(item.dataset.i)===idx);
const longest=Math.max(0,...Array.from({length:lines},(_,idx)=>firstOf(idx)).filter(Boolean).map(wordsIn));
return (Math.max(2400,longest*300)+800)*lines;
};
// steady speed with a soft start and end
const easeEnds=pos=>{
const edge=.08,area=2*edge*(1-edge);
if(pos<edge)return Math.max(0,pos)**2/area;
if(pos>1-edge)return 1-(1-Math.min(1,pos))**2/area;
return (pos-edge/2)/(1-edge);
};
// plays while most of the scene is in view, and pauses in place when it leaves
const autoplay=(el,playMs,update)=>{
el.dataset.autoMs=playMs+window.NW_TIMING.hold;
const toProgress=ms=>easeEnds(Math.min(1,ms/playMs));
let playing=false,last=0,elapsed=0,raf=0,delay=0;
const step=now=>{raf=0;if(!playing)return;elapsed+=Math.min(700,now-last);last=now;el._ap=toProgress(elapsed);update();if(elapsed<playMs)raf=requestAnimationFrame(step);};
const start=()=>{delay=0;playing=true;if(raf||elapsed>=playMs)return;last=performance.now();raf=requestAnimationFrame(step);};
const arm=()=>{if(!playing&&!delay)delay=setTimeout(start,250);};
const disarm=()=>{clearTimeout(delay);delay=0;};
const onView=entries=>{const entry=entries[0],shown=Math.max(entry.intersectionRatio,entry.intersectionRect.height/innerHeight);if(shown>=.58){arm();return;}disarm();if(shown<.4)playing=false;};
new IntersectionObserver(onView,{threshold:Array.from({length:21},(_,idx)=>idx/20)}).observe(el);
};
const setupScene=el=>{
const lines=Number(el.dataset.n)||0,items=$$('[data-i]',el),dev=STILL?null:$('.dev',el),countUp=$('[data-countup]',el);let current=-1,inView=true;
const updateLine=amount=>{const idx=Math.min(lines-1,Math.floor(amount*lines*.999));if(idx===current)return;current=idx;showLine(el,items,idx);};
const update=()=>{const amount=sceneAt(el);el.style.setProperty('--p',amount.toFixed(4));if(lines)updateLine(amount);if(countUp)countUp.textContent=Math.max(1,Math.round(1+clamp((amount-.15)/.6)*59));if(dev)tiltDevice(dev,amount);};
const updateInView=()=>{if(inView)update();};
if(el.dataset.auto)autoplay(el,sceneMs(el,lines,items),update);
new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;updateInView();},{rootMargin:'300px 0px'}).observe(el);
scrollHooks.push(updateInView);update();addEventListener('resize',update);
};
$$('[data-prog]').forEach(setupScene);
// in-view once
(()=>{const viewIo=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');viewIo.unobserve(e.target)}}),{threshold:.25});$$('[data-inview]').forEach(s=>RM?s.classList.add('in'):viewIo.observe(s))})();
// Almog typing helper
function typeInto(el,html){if(RM){el.innerHTML=html;return}const tmp=document.createElement('div');tmp.innerHTML=html;const txt=tmp.textContent;clearInterval(el._t);el.textContent='';el.classList.add('typing2');let i=0;el._t=setInterval(()=>{i+=1;el.textContent=txt.slice(0,i);if(i>=txt.length){clearInterval(el._t);el.innerHTML=html;el.classList.remove("typing2")}},28)}
// A: liquid toggle + bubbles FAQ
$$('.goo-tog').forEach(t=>{const bs=$$('button',t),sec=t.closest('section');bs.forEach((b,k)=>b.addEventListener('click',()=>{bs.forEach(x=>x.classList.toggle('on',x===b));t.style.setProperty('--k',k);$$('.pool',sec).forEach((p,j)=>p.classList.toggle('on',j===k))}))});
$$('.bubs').forEach(w=>{const sec=w.closest('section'),q=$('.fqa-ans .q',sec),a=$('.fqa-ans .a',sec),data=$$('[data-a]',sec);const go=b=>{$$('.bub',w).forEach(x=>x.classList.toggle('on',x===b));q.textContent=b.textContent;typeInto(a,data[+b.dataset.q].innerHTML)};$$('.bub',w).forEach(b=>b.addEventListener('click',()=>go(b)));q.textContent=$('.bub',w).textContent;a.innerHTML=data[0].innerHTML});
// B: flip card
$$('.flip-ctl').forEach(c=>{const sec=c.closest('section'),fl=$('.flip',sec),bs=$$('button',c);bs.forEach((b,k)=>b.addEventListener('click',()=>{bs.forEach(x=>x.classList.toggle('on',x===b));fl.classList.toggle('back',k===1)}));if(!STILL&&matchMedia('(pointer:fine)').matches)fl.addEventListener('pointermove',e=>{const box=fl.getBoundingClientRect();fl.style.setProperty('--tx',`${((e.clientY-box.top)/box.height-.5)*-10}deg`);fl.style.setProperty('--ty',`${((e.clientX-box.left)/box.width-.5)*14}deg`)})});
// B/C details FAQ: Almog types
$$('details.fqb,details.fqc').forEach(d=>{const at=$('.at',d),full=at.innerHTML;d.addEventListener('toggle',()=>{if(d.open&&!d.dataset.t){d.dataset.t=1;typeInto(at,full)}})});

// A: aurora mirror
$$('[data-mirror]').forEach(m=>{const sec=m.closest('section'),cs=$$('.mchip',sec),c=$('[data-mcount]',sec),msg=$('[data-mmsg]',sec),res=$('[data-mres]',sec);const M=['עוד לא סימנתם','אחד כבר פגע','אתם לא היחידים','מוכר, נכון?','מוכר מאוד','עוד אחד וזהו','כל השישה'];
cs.forEach(b=>b.addEventListener('click',()=>{b.classList.toggle('on');b.setAttribute('aria-pressed',b.classList.contains('on'));const n=cs.filter(x=>x.classList.contains('on')).length;m.style.setProperty('--f',n/cs.length);if(b.dataset.b){const g=$(`.tbr[data-b="${b.dataset.b}"]`,m);if(g)g.classList.toggle('on',b.classList.contains('on'))}m.classList.toggle('bloom',n>=3);c.textContent=n+'/'+cs.length;msg.textContent=M[n];res.classList.toggle('show',n>=3);}))});
// C: grow a tree
$$('.tree-grid').forEach(g=>{const cs=$$('.tchip',g),t=$('.tree',g),msg=$('[data-tmsg]',g);const M=['העץ מחכה לכם.','ענף ראשון.','זה מתחיל לצמוח.','יש פה עץ.','כמעט פורח.','פורח.'];
cs.forEach(b=>b.addEventListener('click',()=>{b.classList.toggle('on');b.setAttribute('aria-pressed',b.classList.contains('on'));$(`.br[data-b="${b.dataset.b}"]`,t).classList.toggle('on',b.classList.contains('on'));const n=cs.filter(x=>x.classList.contains('on')).length;msg.textContent=M[n];t.classList.toggle('bloom',n>=3)}))});
// perf: adaptive quality + pause offscreen sections
(()=>{const lo=(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=3;if(lo)document.documentElement.classList.add('lo');
const pauseIo=new IntersectionObserver(es=>es.forEach(e=>e.target.classList.toggle('paused',!e.isIntersecting)),{rootMargin:'200px 0px'});$$('main>section,body>section').forEach(s=>pauseIo.observe(s))})();
// dividers between top-level sections (all widths)
(()=>{
const W={hz:['#0a2a3a','#17171b'],sd:['#0a2438',matchMedia('(max-width:820px)').matches?'#0d0805':'#0a2438'],wk:['#080e12','#070e11'],d60:['#1a2142','#1a2142'],gt:['#2a2146','#09110e']};
const wave=(fill,flip)=>{const d=document.createElement('div');d.className='mwave '+(flip?'wdn':'wup');d.setAttribute('aria-hidden','true');d.innerHTML=`<svg viewBox="0 0 400 56" preserveAspectRatio="none" width="100%" height="100%" style="display:block${flip?';transform:scaleY(-1)':''}"><path d="M0 34 C60 6 110 8 170 26 S290 56 400 16 V57 H0Z" fill="${fill}"/><path d="M0 34 C60 6 110 8 170 26 S290 56 400 16" fill="none" stroke="#d68a54" stroke-opacity=".55" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>`;return d};
const S=[...document.querySelectorAll('section')].filter(s=>!s.parentElement.closest('section'));const key=s=>Object.keys(W).find(k=>s.classList.contains(k));
S.forEach((s,i)=>{const k=key(s);if(k){s.before(wave(W[k][0],false));s.after(wave(W[k][1],true));return}if(i===0||s.classList.contains('final')||key(S[i-1]||document.body))return;const d=document.createElement('div');d.className='mdiv';d.setAttribute('aria-hidden','true');s.before(d)});
const D=$$('.mdiv');D.forEach((d,i)=>{const k=D.length>1?i/(D.length-1):1,h=8+k*30,n=1+Math.round(k*3);d.style.setProperty('--k',k.toFixed(2));
const leaves=Array.from({length:n},(_,q)=>{const y=-h*(q+1)/n,r=5+k*4;return `<path d="M0 ${y}q${r} ${-r*1.1} ${r*1.9} ${-r*.5}q${-r*.7} ${r} ${-r*1.9} ${r*.5}zM0 ${y+3}q${-r} ${-r*1.1} ${-r*1.9} ${-r*.5}q${r*.7} ${r} ${r*1.9} ${r*.5}z"/>`}).join('');
d.innerHTML=`<i></i><svg viewBox="0 0 1600 200" preserveAspectRatio="xMidYMax slice"><path class="h1" d="M0 120C130 70 250 60 380 104S620 150 760 92S1010 50 1150 100S1430 130 1600 74V200H0Z"/><path class="h2" d="M0 150C180 108 330 126 500 142S780 96 930 120S1240 168 1370 128S1530 112 1600 124V200H0Z"/><path class="h3" d="M0 176C220 146 420 168 640 158S960 140 1140 160S1450 184 1600 158V200H0Z"/><g transform="translate(800 152) scale(1.7)"><path class="pst" d="M0 0V${-h}"/>${leaves}</g></svg>`})})();
// mobile: tiny-step tap cue until first interaction
(()=>{if(!matchMedia('(max-width:820px)').matches)return;const g=document.querySelector('.steps3');if(!g||!g.querySelector('.pick'))return;const c=document.createElement('div');c.className='pcue';c.innerHTML='בחרו צעד אחד';g.before(c);g.classList.add('hint');const f=document.createElement('span');f.className='tapf';f.setAttribute('aria-hidden','true');f.innerHTML='<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4" fill="currentColor"/><circle cx="12" cy="12" r="10"/></svg>';g.querySelector('.pick').appendChild(f);g.querySelectorAll('.pick').forEach(p=>{p.setAttribute('role','radio');p.setAttribute('aria-checked','false');p.addEventListener('click',()=>{g.classList.remove('hint');g.querySelectorAll('.pick').forEach(x=>x.setAttribute('aria-checked',x===p))})})})();
// mobile: FAQ all closed by default
(()=>{if(!matchMedia('(max-width:820px)').matches)return;document.querySelectorAll('details.fqb[open]').forEach(d=>d.open=false)})();
// dictionary: Almog micro-reaction per card

// inner voice: Almog answers each whisper, one by one, when the section is in view
(()=>{const box=document.querySelector('#voice .voices'),toggle=document.getElementById('vt');if(!box)return;
const answer=whisper=>{const text=whisper.querySelector('p'),who=whisper.querySelector('.who');whisper.classList.add('dis');setTimeout(()=>{text.textContent=text.dataset.b;who.className='who orb';who.innerHTML='<b></b>';who.style.setProperty('--o','46px');whisper.classList.remove('dis');},550);};
const readMs=whisper=>{const timing=window.NW_TIMING;return Math.max(timing.min,whisper.textContent.trim().split(/\s+/).length*timing.perWord)+timing.trans;};
const finish=()=>{box.dataset.v='1';if(toggle)toggle.textContent='בחזרה לקול הישן ⇄';};
const answerAll=()=>{const whispers=[...box.querySelectorAll('.vo')];let delay=1600;whispers.forEach((whisper,idx)=>{setTimeout(()=>{if(box.dataset.v==='1')return;answer(whisper);if(idx===whispers.length-1)finish();},delay);delay+=readMs(whisper);});};
const watcher=new IntersectionObserver(entries=>{if(!entries[0].isIntersecting)return;watcher.disconnect();answerAll();},{threshold:.45});watcher.observe(box);})();

// hero opening: seed drops and sprouts into Almog's orb
(()=>{if(!document.documentElement.classList.contains('op'))return;{const hb=document.createElement('div');hb.className='hi-bloom';hb.setAttribute('aria-hidden','true');const he=document.querySelector('.hero');if(he)he.prepend(hb)}const h=document.querySelector('.hero .pro-card .pro-h');const o=h&&h.querySelector('.orb');if(!o)return;const x=o.offsetLeft+o.offsetWidth/2,y=o.offsetTop+o.offsetHeight/2;const s=document.createElement('i');s.className='hi-seed';s.style.left=(x-4)+'px';s.style.top=(y-4)+'px';const t=document.createElement('i');t.className='hi-stem';t.style.left=(x-1.5)+'px';t.style.top=(y-4)+'px';t.style.height='0px';t.style.top=(y-26)+'px';t.style.height='30px';h.append(s,t);setTimeout(()=>{s.remove();t.remove();document.documentElement.classList.remove('intro')},9000)})();
// tree lines: keep inline RTL order (wrap content so flex doesn't split runs)
document.querySelectorAll('.tl-l').forEach(l=>{if(l.firstElementChild&&l.children.length===1&&l.firstElementChild.className==='tlw')return;const w=document.createElement('span');w.className='tlw';while(l.firstChild)w.appendChild(l.firstChild);l.appendChild(w)});
// accent period on some headlines
(()=>{[...document.querySelectorAll('main h2')].forEach((h,i)=>{if(h.closest('#op'))return;const tw=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);let last=null;while(tw.nextNode())if(tw.currentNode.textContent.trim())last=tw.currentNode;if(!last||!/\.\s*$/.test(last.textContent))return;const t=last.textContent.replace(/\.\s*$/,'');const s=document.createElement('span');s.className='pd';s.textContent='.';last.textContent=t;last.after(s)})})();

// mobile: connect the "broke it" -> "what now" cards with an Almog nudge
(()=>{const vs=document.querySelector('.ident .vs');if(!vs)return;const o=vs.querySelector('.old');if(!o)return;const l=document.createElement('div');l.className='vs-link';l.innerHTML='<span class="orb"><b></b></span><p>עשר דקות. זה כל מה שזה היה.</p>';o.after(l);const io=new IntersectionObserver(es=>{if(es[0].isIntersecting){l.classList.add('in');vs.classList.add('linked');io.disconnect()}},{threshold:.6});io.observe(l)})();
// mobile: keep the header orb clear of the CTA button
(()=>{const al=document.getElementById('al'),b=document.querySelector('header.top .btn');if(!al||!b)return;new ResizeObserver(()=>al.style.setProperty('--ax',b.offsetLeft+b.offsetWidth+'px')).observe(b)})();
// owned code-drawn illustrations in desktop dead zones (decorative)
(()=>{if(!matchMedia('(min-width:1100px)').matches)return;
const S={sprig:'<path d="M60 230 C64 170 58 110 70 40" stroke="url(#ig)" stroke-width="3"/><path d="M66 150c-22-4-36-20-38-38 20 2 34 16 38 38zM68 110c22-6 34-22 34-40-20 4-32 18-34 40zM64 190c-20 0-34-12-38-30 18 0 32 10 38 30zM70 60c-14-10-18-26-14-40 14 8 18 24 14 40z" fill="rgba(127,240,222,.16)" stroke="rgba(230,255,250,.55)" stroke-width="1.2"/>',
glass:'<path d="M40 60h80l-10 150H50z" fill="rgba(158,245,227,.08)" stroke="rgba(230,255,250,.5)" stroke-width="1.6"/><path d="M46 110c18 8 50-8 68 0" stroke="#1fc2b0" stroke-width="2"/><path d="M48 112h64l-6 96H54z" fill="rgba(31,194,176,.14)"/><circle cx="70" cy="150" r="3" fill="rgba(246,242,233,.5)"/><circle cx="88" cy="176" r="2" fill="rgba(246,242,233,.4)"/>',
sun:'<path d="M20 200a90 90 0 0 1 180 0" stroke="url(#ig)" stroke-width="2.4"/><circle cx="110" cy="200" r="34" fill="rgba(243,164,59,.18)" stroke="rgba(243,190,120,.6)" stroke-width="1.4"/><path d="M110 120v-18M60 142l-12-12M160 142l12-12" stroke="rgba(243,190,120,.55)" stroke-width="2" stroke-linecap="round"/>'};
const defs='<defs><linearGradient id="ig" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#d68a54"/><stop offset="1" stop-color="#9ef5e3"/></linearGradient></defs>';
const put=[['.ident','sprig','end'],['.dict-s','glass','start'],['.needs','sun','end'],['.fitf','sun','start'],['.final','sprig','end']];
put.forEach(([q,k,side])=>{const s=document.querySelector(q);if(!s)return;if(getComputedStyle(s).position==='static')s.style.position='relative';const d=document.createElement('div');d.className='illo '+side;d.setAttribute('aria-hidden','true');d.innerHTML=`<svg viewBox="0 0 230 240" fill="none">${defs}${S[k]}</svg>`;s.appendChild(d);new IntersectionObserver((es,o)=>{if(es[0].isIntersecting){d.classList.add('in');o.disconnect()}},{threshold:.2}).observe(d)})})();

// privacy gallery: auto-advance, pausable, swipeable
$$('[data-pgal]').forEach(g=>{const ims=$$('img[data-pg]',g),ds=$$('.pgd button',g);let k=0,hold=false,vis=false;const set=n=>{k=(n+ims.length)%ims.length;ims.forEach((x,i)=>x.classList.toggle('on',i===k));ds.forEach((x,i)=>x.classList.toggle('on',i===k))};
ds.forEach((d,i)=>d.addEventListener('click',e=>{e.stopPropagation();set(i);hold=true;setTimeout(()=>hold=false,8000)}));
g.addEventListener('pointerenter',()=>hold=true);g.addEventListener('pointerleave',()=>hold=false);
let x0=null;g.addEventListener('pointerdown',e=>{x0=e.clientX});g.addEventListener('pointerup',e=>{if(x0!==null&&Math.abs(e.clientX-x0)>30){set(k+(e.clientX<x0?1:-1));hold=true;setTimeout(()=>hold=false,8000)}x0=null});
new IntersectionObserver(es=>{vis=es[0].isIntersecting}).observe(g);setInterval(()=>{if(vis&&!hold&&!document.hidden)set(k+1)},window.NW_TIMING.min+window.NW_TIMING.trans)});

// opening state machine: the sentence is the light -> light drains into a spark -> spark falls as a seed -> sprout grows, blossoms into the orb -> bloom + glass + headline -> planted seed teaser -> calm CTA
(()=>{const R=document.documentElement;if(!R.classList.contains('op'))return;const M=LINE_TXT,MHTML=LINE_HTML;
const o=document.createElement('div');o.id='op';o.setAttribute('aria-hidden','true');
o.innerHTML='<div class="op-dark"></div><div class="op-bloom"></div><div class="op-core"><p class="op-msg"><span class="op-t"></span></p><div class="op-grow"><svg viewBox="0 0 120 170"><ellipse class="gsoil" cx="60" cy="156" rx="34" ry="5" fill="rgba(120,70,30,.85)"/><ellipse class="gseed" cx="60" cy="151" rx="6" ry="4.4" fill="#d68a54" stroke="#f3be78" stroke-width="1"/><path class="gstem" pathLength="1" d="M60 150 C60 125 57 100 61 72 C63 58 60 46 60 34" stroke="#bff3e6" stroke-width="3.2" fill="none" stroke-linecap="round"/><path class="gl g1" d="M60 122c-14-1-22-10-22-19 13 1 21 9 22 19z" fill="rgba(127,240,222,.6)" stroke="#bff3e6" stroke-width=".8"/><path class="gl g2" d="M61 100c14-2 21-11 21-20-13 1-20 9-21 20z" fill="rgba(127,240,222,.6)" stroke="#bff3e6" stroke-width=".8"/><path class="gl g3" d="M60 78c-11-2-17-9-17-16 10 1 16 7 17 16z" fill="rgba(127,240,222,.6)" stroke="#bff3e6" stroke-width=".8"/></svg><span class="orb op-orb"><b></b></span></div></div><i class="op-spark"></i>';
document.body.appendChild(o);
const tEl=o.querySelector('.op-t'),sp=o.querySelector('.op-spark'),core=o.querySelector('.op-core');let i=0,tt;
const MEND=MHTML.replace(/\.(<\/span>)?$/,(m,s)=>(s||'')+'<span class="op-end">.</span>');
const tm=[];let opDead=false;const opWords=M.split(/\s+/).length,opType=Math.round(Math.min(34,Math.max(24,(opWords*250*1.1)/M.length))),opEX=Math.max(0,300+M.length*opType+Math.max(1100,opWords*170)-2300);const opFR=Promise.race([document.fonts?Promise.all([document.fonts.load('400 1em "Secular One"','אבג'),document.fonts.load('400 1em "Secular One"','abc')]):Promise.resolve(),new Promise(r=>setTimeout(r,2500))]).then(()=>{o.classList.add('fready')});window.__opTiming={type:opType,extra:opEX};const at=(ms,f)=>opFR.then(()=>{if(!opDead)tm.push(setTimeout(()=>{if(!opDead)f()},ms+(ms>=2300?opEX:0)))});const st=s=>R.dataset.op=s;st('dark');
at(300,()=>{o.classList.add('glow');tt=setInterval(()=>{tEl.textContent=M.slice(0,++i);if(i>=M.length){clearInterval(tt);tEl.innerHTML=MEND}},opType)});
at(2300,()=>{const e=o.querySelector('.op-end'),r=(e||tEl).getBoundingClientRect(),mr=tEl.getBoundingClientRect();const ex=e?r.left+r.width/2:mr.left,ey=e?r.top+r.height*.72:mr.bottom;
sp.style.left=ex+'px';sp.style.top=ey+'px';for(let k=0;k<8;k++){const d=document.createElement('i');d.className='op-dot';const x=mr.left+Math.random()*mr.width,y=mr.top+Math.random()*mr.height;d.style.left=x+'px';d.style.top=y+'px';d.style.setProperty('--dx',(ex-x)+'px');d.style.setProperty('--dy',(ey-y)+'px');d.style.transitionDelay=(k*.05)+'s';o.appendChild(d)}
o.classList.add('drain');if(e)e.style.opacity=0;requestAnimationFrame(()=>requestAnimationFrame(()=>o.classList.add('gather')))});
at(2700,()=>{const g=o.querySelector('.gseed').getBoundingClientRect();sp.style.setProperty('--fx',(g.left+g.width/2-parseFloat(sp.style.left))+'px');sp.style.setProperty('--fy',(g.top+g.height/2-parseFloat(sp.style.top))+'px');o.classList.add('fall')});
at(2950,()=>o.classList.add('grow'));
at(3400,()=>{st('bloom');$$('[data-pro]').forEach(p=>{p.innerHTML=MHTML})});
at(4200,()=>st('cta'));at(5000,()=>end());
$$('[data-pro]').forEach(p=>p.dataset.opm=M);
const end=()=>{opDead=true;tm.forEach(clearTimeout);clearInterval(tt);$$('[data-pro]').forEach(p=>{p.innerHTML=MHTML});st('done');R.classList.remove('op');R.classList.add('opdone');setTimeout(()=>{o.remove()},900);removeEventListener('wheel',skip);removeEventListener('touchstart',skip);removeEventListener('keydown',skip);removeEventListener('pointerdown',skip)};
const skip=()=>{if(R.dataset.op!=='done')end()};setTimeout(()=>{addEventListener('wheel',skip,{passive:true});addEventListener('touchstart',skip,{passive:true});addEventListener('keydown',skip);addEventListener('pointerdown',skip)},300);window.__opSkip=skip})();
(()=>{const D=new Date(),T=String(D.getHours()).padStart(2,'0')+':'+String(D.getMinutes()).padStart(2,'0');$$('[data-now]').forEach(e=>e.textContent=T)})();

// typographic play with rhythm: underline / gradient / slant / leaf-dot on some headlines (accent period handled above)
(()=>{const leaf='<svg viewBox="0 0 10 10"><path d="M1 9C1 4 4 1 9 1c0 5-3 8-8 8z" fill="#7ff0de"/><path d="M1.5 8.5 7 3" stroke="#0b3a33" stroke-width=".8"/></svg>';
const under='<svg viewBox="0 0 100 12" preserveAspectRatio="none"><path pathLength="1" d="M2 8 C 25 3, 55 11, 98 5"/></svg>';
const lastWord=h=>{const tw=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);let last=null;while(tw.nextNode()){const n=tw.currentNode;if(n.textContent.trim()&&!n.parentElement.closest('.pd,.hx-l,svg'))last=n}return last};
const wrap=(n,first,cls,inner)=>{const t=n.textContent;const m=first?t.match(/^(\s*)(\S+)/):t.match(/(\S+?)([.!?,]?)(\s*)$/);if(!m)return null;const s=document.createElement('span');s.className=cls;
if(first){s.textContent=m[2];n.textContent=t.slice(m[0].length);n.before(document.createTextNode(m[1]),s);s.after(document.createTextNode(' '));if(!/^\s/.test(n.textContent))n.textContent=n.textContent}else{s.textContent=m[1];n.textContent=t.slice(0,t.length-m[0].length);n.after(s);if(m[2]||m[3])s.after(document.createTextNode(m[2]+m[3]))}if(inner)s.insertAdjacentHTML('beforeend',inner);return s};
const hs=[...document.querySelectorAll('main h2')];hs.forEach((h,i)=>{if(h.closest('#op'))return;const plain=!h.querySelector('.grad,.copper,.hx-g,.hx-u,em,b,strong');const k=i%6;const n=lastWord(h);if(!n)return;
if(k===0&&plain){const s=wrap(n,false,'hx-u',under);if(s)new IntersectionObserver((es,o)=>{if(es[0].isIntersecting){s.classList.add('in');o.disconnect()}},{threshold:.6}).observe(s)}
else if(k===2&&plain)wrap(n,false,'hx-g');
else if(k===4&&plain){const tw=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);let f=null;while(tw.nextNode()){if(tw.currentNode.textContent.trim()){f=tw.currentNode;break}}if(f)wrap(f,true,'hx-s')}
else if(k===5){const pd=h.querySelector('.pd');if(pd){pd.className='hx-l';pd.innerHTML=leaf}else if(/\.\s*$/.test(n.textContent)){n.textContent=n.textContent.replace(/\.\s*$/,'');const l=document.createElement('span');l.className='hx-l';l.innerHTML=leaf;n.parentNode.insertBefore(l,n.nextSibling)}}});
// hero: hand-drawn underline under the promise word
const cw=document.querySelector('.hero h1 .kw.copper');if(cw&&!cw.querySelector('svg')){cw.classList.add('hx-u');cw.insertAdjacentHTML('beforeend',under);setTimeout(()=>cw.classList.add('in'),document.documentElement.classList.contains('op')?3200:900)}
const hp=document.querySelector('.hero .hi-punch');if(hp&&!hp.querySelector('.hx-m'))hp.innerHTML=hp.innerHTML.replace('בונים','<span class="hx-a">בונים</span>').replace('כל הדרך','<span class="hx-m">כל הדרך</span>')})();

// dictionary v3: one featured 'rewrite' card + selectable rail; Almog's orb edits each phrase
(()=>{const src=document.querySelector('.dict-s .dict');if(!src)return;const rows=[...src.querySelectorAll('.drow')].map(r=>{const n=r.querySelector('.n').cloneNode(true);const sm=n.querySelector('small');const sub=sm?sm.textContent:'';if(sm)sm.remove();return{o:r.querySelector('.o').textContent.trim(),n:n.textContent.trim().replace(/\.$/,''),sub}});
const w=document.createElement('div');w.className='dx';w.innerHTML='<div class="dx-stage" aria-live="polite"><div class="dx-card"><span class="dx-k">לעצמכם אמרתם</span><div class="dx-old"><span class="dx-ot"></span><svg class="dx-pen" viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M4 18 C 60 8, 110 24, 160 14 S 250 10, 296 16"/></svg><span class="orb dx-orb" aria-hidden="true"><b></b></span></div><span class="dx-k dx-k2">לחבר הייתם עונים</span><div class="dx-new"><span class="dx-nt"></span><span class="pd">.</span></div><p class="dx-sub"></p></div></div><div class="dx-rail" role="tablist" aria-label="מילון"></div>';
src.after(w);src.hidden=true;const ot=w.querySelector('.dx-ot'),nt=w.querySelector('.dx-nt'),sub=w.querySelector('.dx-sub'),card=w.querySelector('.dx-card'),rail=w.querySelector('.dx-rail');
const bs=rows.map((r,k)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.innerHTML='<s>'+r.o+'</s>';b.addEventListener('click',()=>{show(k);hold=true;clearTimeout(ht);ht=setTimeout(()=>hold=false,9000)});rail.appendChild(b);return b});
let cur=-1,hold=false,vis=false,ht;const show=k=>{cur=(k+rows.length)%rows.length;const r=rows[cur];bs.forEach((b,i)=>{b.classList.toggle('on',i===cur);b.setAttribute('aria-selected',i===cur)});card.classList.remove('w');void card.offsetWidth;ot.textContent=r.o;nt.textContent=r.n;sub.textContent=r.sub;card.classList.add('w')};
show(0);w.addEventListener('pointerenter',()=>hold=true);w.addEventListener('pointerleave',()=>hold=false);w.addEventListener('focusin',()=>hold=true);w.addEventListener('focusout',()=>hold=false);
let x0=null;const st=w.querySelector('.dx-stage');st.addEventListener('pointerdown',e=>x0=e.clientX);st.addEventListener('pointerup',e=>{if(x0!==null&&Math.abs(e.clientX-x0)>36){show(cur+(e.clientX>x0?1:-1));hold=true;clearTimeout(ht);ht=setTimeout(()=>hold=false,9000)}x0=null});
new IntersectionObserver(es=>{vis=es[0].isIntersecting;if(vis&&!w.dataset.s){w.dataset.s=1;show(0)}},{threshold:.35}).observe(w);setInterval(()=>{if(vis&&!hold&&!document.hidden)show(cur+1)},window.NW_TIMING.min+window.NW_TIMING.trans+1200)})();

;(()=>{const go=()=>document.querySelectorAll('h1 .pd,h2 .pd,.hi-punch .pd').forEach(p=>{if(p.parentElement.classList.contains('nw')||p.closest('.nw'))return;const ci=p.parentElement;if(ci.tagName==='I'&&ci.style.getPropertyValue('--j')){const g=[ci];let x=ci.previousElementSibling;while(x&&x.tagName==='I'&&x.textContent.trim()){g.unshift(x);x=x.previousElementSibling}const w=document.createElement('span');w.className='nw';ci.before(w);g.forEach(e=>w.appendChild(e));return}const w=document.createElement('span');w.className='nw';let v=p.previousSibling;while(v&&v.nodeType===3&&!v.textContent.trim()){const x=v.previousSibling;v.remove();v=x}if(!v)return;if(v.nodeType===3){const m=/(\S+)\s*$/.exec(v.textContent);if(!m)return;v.textContent=v.textContent.slice(0,m.index);w.textContent=m[1]}else{v.after(w);w.appendChild(v)}if(v.nodeType===3)p.before(w);w.appendChild(p)});go();setTimeout(go,60);setTimeout(go,400);addEventListener('load',()=>{go();setTimeout(go,300)});let q=0;new MutationObserver(()=>{if(q)return;q=requestAnimationFrame(()=>{q=0;go()})}).observe(document.querySelector('main')||document.body,{subtree:true,childList:true})})();
;(()=>{const stg=s=>s&&s.tagName==='SECTION'?(s.querySelector(':scope>.st,:scope>[class*="-st"],:scope>[class*="-stage"]')||s.firstElementChild):null;const bg=e=>{const c=e&&getComputedStyle(e).backgroundColor;return c&&c!=='rgba(0, 0, 0, 0)'?c:null};const L=[];
document.querySelectorAll('.mwave').forEach(w=>{if(!w.isConnected)return;const up=w.classList.contains('wup');const sec=up?w.nextElementSibling:w.previousElementSibling;const st=stg(sec);if(!st)return;
if(up){const pw=w.previousElementSibling;if(pw&&pw.classList.contains('mwave')&&pw.classList.contains('wdn')){const ps=stg(pw.previousElementSibling);pw.remove();w.classList.add('wjoin');L.push({w,st,back:ps})}else L.push({w,st})}else L.push({w,st})});
const paint=()=>L.forEach(o=>{const f=bg(o.st);if(f)o.w.querySelector('path').setAttribute('fill',f);if(o.back){const b=bg(o.back);if(b)o.w.style.background=b}});paint();setTimeout(paint,800);
const hz=L.filter(o=>o.st.closest('.hz'));hz.forEach(o=>o.st.addEventListener('transitionend',()=>{const f=bg(o.st);if(f)o.w.querySelector('path').setAttribute('fill',f)}));if(hz.length){let t=0;addEventListener('scroll',()=>{if(t)return;t=requestAnimationFrame(()=>{t=0;hz.forEach(o=>{const r=o.w.getBoundingClientRect();if(r.bottom>-200&&r.top<innerHeight+200){const f=bg(o.st);if(f)o.w.querySelector('path').setAttribute('fill',f)}})})},{passive:true})}})();
;(()=>{const c=document.querySelector('.nd .carou');if(!c)return;const fit=()=>{let m=0;c.querySelectorAll('.cc').forEach(x=>{m=Math.max(m,x.offsetHeight)});if(m)c.style.setProperty('--ch',(m+24)+'px')};fit();addEventListener('resize',fit);document.fonts&&document.fonts.ready.then(fit);setTimeout(fit,1200)})();
;(()=>{if(!matchMedia('(min-width:821px)').matches||!('IntersectionObserver' in window))return;const io=new IntersectionObserver(es=>es.forEach(e=>e.target.classList.toggle('nw-off',!e.isIntersecting)),{rootMargin:'15% 0px'});document.querySelectorAll('main>section,body>section').forEach(s=>{if(!s.classList.contains('hero'))io.observe(s)})})();
;setInterval(()=>{const a=document.getElementById('al');if(!a||innerWidth<821||!a.classList.contains('talk')||a.matches(':hover')||a.dataset.f==='1')return;if(window.__alc&&__alc()){a.classList.remove('talk');a.classList.add('ping')}},700);
;document.querySelectorAll('.gt .gbr').forEach((g,i)=>g.style.setProperty('--k',i));
// r8 mobile seed stage: crop the empty sky so the plant fills the stage
;(()=>{const v=document.querySelector('.sd-svg');if(!v)return;const mq=matchMedia('(max-width:820px)');const f=()=>v.setAttribute('viewBox',mq.matches?'50 150 300 650':'0 0 400 820');f();mq.addEventListener&&mq.addEventListener('change',f)})();
// r8 mini-game your-plant: plant a seed, make 3 small choices about yourself, get your own tree. localStorage only, nothing is sent anywhere.
;(()=>{const K='nw-plant-v1';
let st={};try{st=JSON.parse(localStorage.getItem(K)||'{}')||{}}catch(e){}
const save=()=>{try{localStorage.setItem(K,JSON.stringify(st))}catch(e){}};
const H={sweet:['מתוק בערב','#ff9a76','גם הערב הזה יעבור. ומותר שיהיה בו משהו מתוק.'],screen:['נשנוש מול מסך','#7fc8f0','סוף סוף רגע לעצמכם, והיד כבר בשקית. מוכר.'],skip:['דילוג על ארוחות','#e8c66a','דאגתם לכולם ושכחתם לאכול. ואז בא הרעב.']};
const S={tmrw:['מחר ממשיכים','#9ff0c0','מחר. ואנחנו איתכם.'],one:['זה רק יום אחד','#c9a7ff','יום אחד. עבר.'],learn:['מה למדתי מזה?','#ffd27a','תראו באיזו עדינות שאלתם את זה.']};
const W={perfect:'בול בזמן. תראו איך הוא נמתח.',early:'קצת מוקדם. הוא שתה הכול בכל זאת.',late:'באתם. זה מה שהוא היה צריך.'};
const plant=(o,big)=>{const h=o.habit&&H[o.habit],sl=o.slip&&S[o.slip],wa=o.water,g=o.seed;let v='<svg viewBox="0 0 160 200" aria-hidden="true" class="yp-svg">';
v+='<ellipse cx="80" cy="186" rx="'+(big?62:46)+'" ry="8" fill="rgba(120,70,30,.85)"/>';
if(!g)return v+'<ellipse class="yp-seed" cx="80" cy="180" rx="8" ry="6" fill="#d68a54" stroke="#f3be78"/></svg>';
const top=big?30:(h?(sl?52:78):110);v+='<path class="yp-n" d="M80 182 C80 150 76 '+(top+40)+' 80 '+top+'" stroke="#bff3e6" stroke-width="'+(big?6:4)+'" fill="none" stroke-linecap="round"/>';
if(h)v+='<path class="yp-n yp-l" d="M79 132 C58 120 46 126 40 136 C54 144 70 142 79 132Z" fill="'+h[1]+'" opacity=".9"/>';
if(sl)v+='<path class="yp-n" d="M80 110 C96 100 108 96 118 84" stroke="#bff3e6" stroke-width="3" fill="none" stroke-linecap="round"/><path class="yp-n yp-l" d="M118 84 C128 70 140 70 146 72 C142 86 130 92 118 84Z" fill="'+sl[1]+'"/>';
if(wa)v+='<g class="yp-n"><circle cx="80" cy="'+top+'" r="'+(big?14:9)+'" fill="#7ff0de" opacity=".85"/><circle cx="80" cy="'+top+'" r="'+(big?26:16)+'" fill="none" stroke="#7ff0de" stroke-opacity=".35"/></g>';
if(big){const c=[h?h[1]:'#ff9a76',sl?sl[1]:'#9ff0c0','#e8c66a','#7fc8f0'];v+='<path d="M80 70 C60 60 50 44 46 30 M80 60 C100 52 112 40 116 26 M80 96 C60 92 40 80 30 66" stroke="#bff3e6" stroke-width="3" fill="none" stroke-linecap="round"/>';[[46,30],[116,26],[30,66],[124,62],[62,22],[98,16],[40,100],[132,100]].forEach(([x,y],i)=>{v+='<circle class="yp-n" style="--d:'+(i*.08)+'s" cx="'+x+'" cy="'+y+'" r="'+(9+i%3*3)+'" fill="'+c[i%4]+'" opacity=".85"/>'})}
return v+'</svg>'};
const card=(id,q,body)=>{const d=document.createElement('section');d.className='sec ypsec';d.innerHTML='<div class="wrap"><div class="yp" data-g="'+id+'"><div class="yp-p"></div><div class="yp-b"><p class="yp-q">'+q+'</p><div class="yp-c">'+body+'</div><p class="yp-al" aria-live="polite"><span class="orb" style="--o:22px"><b></b></span><span class="yp-at"></span></p><button type="button" class="yp-x">דלגו</button></div></div></div>';return d};
const after=(q,el)=>{const a=document.querySelector(q);if(a){a.after(el);return el}};
const C=[];const add=(q,id,qq,body)=>{const e=after(q,card(id,qq,body));if(e)C.push(e.querySelector('.yp'))};
add('section.ident','seed','<b>לפני שממשיכים,</b> שתלו כאן משהו קטן שלכם. הוא יגדל איתכם עד סוף הדף.','<button type="button" class="yp-o" data-v="1">לשתול את הזרע שלי</button><button type="button" class="yp-off">בלי משחק, תודה</button>');
add('section.tiny','habit','מתי הכי קשה לכם?',Object.entries(H).map(([k,v])=>'<button type="button" class="yp-o" data-v="'+k+'" style="--c:'+v[1]+'">'+v[0]+'</button>').join(''));
add('#voice','slip','מה הייתם רוצים לשמוע אחרי ערב כזה?',Object.entries(S).map(([k,v])=>'<button type="button" class="yp-o" data-v="'+k+'" style="--c:'+v[1]+'">'+v[0]+'</button>').join(''));
add('#how','water','הוא צמא. השקו כשהטיפה מגיעה לאור.','<div class="yp-tr" aria-hidden="true"><i class="yp-z"></i><i class="yp-dr"></i></div><button type="button" class="yp-o" data-v="w">להשקות</button>');
const fin=document.createElement('div');fin.className='ypf';fin.innerHTML='<div class="yp-p"></div><h3 class="ypf-h">העץ שלכם</h3><p class="ypf-t"></p><a class="btn mag ypf-cta" href="/register">בואו נגדל אותו באמת ←</a><button type="button" class="yp-re">לשתול מחדש</button>';
const fw=document.querySelector('section.final .wrap');if(fw)(fw.querySelector('h2')||fw.firstChild).before(fin);
const sum=()=>{const h=st.habit&&H[st.habit],sl=st.slip&&S[st.slip];if(st.off||!(st.seed||h||sl||st.water))return 'העץ הזה מחכה לכם. כל ענף בו יהיה יום שלא ויתרתם בו.';
let t='צמח מהזרע ששתלתם.';if(h)t+=' הענף של "'+h[0]+'" הוא חלק ממנו, כמו שהוא חלק מכם.';if(sl)t+=' ואחרי ערב קשה תגידו: "'+sl[0]+'".';if(st.water)t+=st.water==='perfect'?' השקיתם בדיוק בזמן.':' והשקיתם.';return t};
const paint=(fresh)=>{C.forEach(c=>{const id=c.dataset.g,v=st[id];c.querySelector('.yp-p').innerHTML=plant(st,false);c.classList.toggle('done',!!v||!!st['x_'+id]);c.classList.toggle('fresh',fresh===id);
c.querySelectorAll('.yp-o').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.v===String(v)||(id==='water'&&!!v)))});
const at=c.querySelector('.yp-at');at.textContent=!v?'':id==='seed'?'הוא באדמה. הוא שלכם.':id==='habit'?H[v][2]:id==='slip'?S[v][2]:W[v]});
document.documentElement.classList.toggle('yp-skip',!!st.off);fin.querySelector('.yp-p').innerHTML=plant(Object.assign({seed:1,habit:st.habit,slip:st.slip,water:st.water||(st.off?0:'perfect')},st.off?{}:{}),true);fin.querySelector('.ypf-t').textContent=sum()};
const pick=(id,v)=>{if(id!=='seed'&&!st.seed)st.seed=1;st[id]=v;delete st['x_'+id];save();paint(id)};
// water timing: drop moves along a track only while the card is on screen
let ph=0,raf=0,t0=0;const wc=C.find(c=>c.dataset.g==='water');const dr=wc&&wc.querySelector('.yp-dr');
const loop=t=>{if(!t0)t0=t;ph=((t-t0)/1700)%2;const x=ph<1?ph:2-ph;dr.style.transform='translateX('+(-x*100)+'%)';dr.dataset.x=x.toFixed(2);raf=requestAnimationFrame(loop)};
if(wc&&!RM&&'IntersectionObserver' in window)new IntersectionObserver(es=>{if(es[0].isIntersecting&&!raf&&!st.water){t0=0;raf=requestAnimationFrame(loop)}else if(!es[0].isIntersecting&&raf){cancelAnimationFrame(raf);raf=0}}).observe(wc);
C.forEach(c=>c.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const id=c.dataset.g;
if(b.classList.contains('yp-off')){st={off:1};save();paint();return}
if(b.classList.contains('yp-x')){st['x_'+id]=1;save();paint();return}
if(!b.classList.contains('yp-o'))return;
if(id==='water'){let v='perfect';if(!RM&&dr){const x=ph<1?ph:2-ph;v=x<.38?'early':x>.62?'late':'perfect'}if(raf){cancelAnimationFrame(raf);raf=0}pick(id,v)}else pick(id,id==='seed'?1:b.dataset.v)}));
fin.querySelector('.yp-re').addEventListener('click',()=>{st={};save();paint();const f=C[0];if(f)f.scrollIntoView({behavior:RM?'auto':'smooth',block:'center'})});
{const fs=document.querySelector('section.final');if(fs&&'IntersectionObserver' in window)new IntersectionObserver(es=>{if(es[0].isIntersecting)fs.classList.add('ypv')},{threshold:.2}).observe(fs);else if(fs)fs.classList.add('ypv')}
paint();window.__game=()=>JSON.parse(JSON.stringify(st))})();
// r7 cookie notice: same key/version/legal copy as the site CookieNotice; mounted only after the intro ends or is skipped
;(()=>{const KEY='nurawell-cookie-notice',VER='2026-10-20';const seen=()=>{try{return localStorage.getItem(KEY)===VER}catch(e){return false}};if(seen())return;

const R=document.documentElement;const mount=()=>{if(seen()||document.querySelector('.cn-banner'))return;const b=document.createElement('div');b.className='cn-root cn-banner nwc';b.setAttribute('role','region');b.setAttribute('aria-label','הודעה על עוגיות');b.dir='rtl';
b.innerHTML='<span class="nwc-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg></span><p class="nwc-t"><b>רק עוגיות חיוניות.</b> בלי מעקב ובלי פרסום, רק מה שצריך כדי שהחשבון יישאר מחובר ומוגן. <a href="/cookies">פרטים</a></p><button type="button" class="nwc-ok">הבנתי, תודה</button>';
document.body.appendChild(b);R.classList.add('cnb');const sync=()=>R.style.setProperty('--cnb-h',Math.ceil(b.getBoundingClientRect().height+24)+'px');sync();if(window.ResizeObserver)new ResizeObserver(sync).observe(b);
b.querySelector('button').onclick=()=>{try{localStorage.setItem(KEY,VER)}catch(e){}b.classList.add('out');R.classList.remove('cnb');R.style.removeProperty('--cnb-h');setTimeout(()=>b.remove(),300)}};
const wait=()=>{if(R.classList.contains('op')){setTimeout(wait,400);return}{let d=0;const go=()=>{if(d)return;d=1;removeEventListener('scroll',sc);setTimeout(mount,600)},sc=()=>{if(scrollY>innerHeight*.6)go()};addEventListener('scroll',sc,{passive:true});setTimeout(go,20000)}};wait()})();

requestAnimationFrame(()=>setTimeout(()=>$('.hero').classList.add('go'),50));

// hero air: dust drifting through the light of the open fridge (own code, 2d canvas)
(()=>{const canvas=$('#cx'),ctx=canvas?.getContext('2d'),fridge=$('.frz');if(!ctx||!fridge)return;let width=0,height=0,cx=0,cy=0,radius=1,visible=false,raf=0,last=0,time=0;
const motes=Array.from({length:innerWidth<821?26:54},()=>({angle:Math.random()*6.283,dist:Math.sqrt(Math.random()),size:.8+Math.random()*2,speed:.15+Math.random()*.5,phase:Math.random()*6.283,rise:Math.random()}));
const draw=()=>{ctx.clearRect(0,0,width,height);ctx.fillStyle='#ffe3ae';for(const mote of motes){const px=cx+Math.cos(mote.angle)*mote.dist*radius+Math.sin(time*mote.speed+mote.phase)*16,py=cy+(((mote.rise-time*mote.speed*.018)%1+1)%1-.5)*radius*1.3,glow=1-Math.min(1,Math.hypot(px-cx,(py-cy)*.9)/radius);if(glow<=0)continue;ctx.globalAlpha=glow*(.35+.45*Math.sin(time*mote.speed*1.7+mote.phase)**2);ctx.beginPath();ctx.arc(px,py,mote.size,0,6.283);ctx.fill();}};
const resize=()=>{const ratio=Math.min(devicePixelRatio||1,1.5),area=canvas.getBoundingClientRect(),box=fridge.getBoundingClientRect();width=area.width;height=area.height;canvas.width=width*ratio;canvas.height=height*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);cx=box.left-area.left+box.width*.5;cy=box.top-area.top+box.height*.55;radius=Math.max(260,box.height*1.05);draw();};
const step=now=>{raf=0;if(!visible||document.hidden)return;time+=Math.min(60,now-last||16)/1000;last=now;draw();raf=requestAnimationFrame(step);};
const wake=()=>{if(!RM&&visible&&!raf&&!document.hidden)raf=requestAnimationFrame(step);};
resize();new ResizeObserver(resize).observe(canvas);new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;wake();}).observe(fridge);document.addEventListener('visibilitychange',wake);})();

// 3D scene parallax
(()=>{const sc=$('#scene'),ls=$$('.ly',sc);let tx=0,ty=0,x=0,y=0,sy=0,zz=0;
if(!STILL&&matchMedia('(pointer:fine)').matches)addEventListener('pointermove',e=>{tx=e.clientX/innerWidth-.5;ty=e.clientY/innerHeight-.5},{passive:true});
scrollHooks.push(v=>{sy=v});
function f(){x+=(tx-x)*.06;y+=(ty-y)*.06;const s=Math.min(sy,innerHeight);const tt=performance.now()/1000;
ls.forEach(l=>{const z=+l.dataset.z;const fx=STILL?0:Math.sin(tt*.6+z)*6;l.style.transform=`translate3d(${-x*z*.18}px,${-y*z*.14 - s*z/900*-.6*100/100 + fx}px,${z}px) rotateX(${s/innerHeight*18 + y*-6}deg) rotateY(${x*10}deg)`});
if(!STILL){if(sy<innerHeight*1.1&&!document.hidden)requestAnimationFrame(f);else{zz=1}}}const wk=()=>{if(zz&&sy<innerHeight*1.1&&!document.hidden){zz=0;requestAnimationFrame(f)}};addEventListener('scroll',()=>{sy=scrollY;wk()},{passive:true});document.addEventListener('visibilitychange',wk);f()})();
// split letters
$$('[data-split]').forEach(el=>{const t=el.textContent;el.textContent='';[...t].forEach((c,i)=>{const s=document.createElement('span');s.className='ch'+(c==='.'?' c':'');s.textContent=c===' '?'\u00a0':c;s.style.setProperty('--j',i);el.appendChild(s)})});
(()=>{const s=$('#nd'),l1=$$('.l1 .ch',s),l2=$$('.l2 .ch',s),car=$('#car'),cs=$$('.cc',car);const n=cs.length;
const R=()=>innerWidth<820?190:250;const MOBND=()=>innerWidth<821;const GD=()=>{const h=$('h2',s),cr=$('.carou',s);return Math.max(120,cr.getBoundingClientRect().top+cr.offsetHeight*.5-h.getBoundingClientRect().top-20)};
function lay(rot){const r=R();cs.forEach((c,i)=>{const a=i*360/n+rot;c.style.transform=`rotateY(${a}deg) translateZ(${r}px)`;const k=Math.cos(a*Math.PI/180);c.style.opacity=.25+.75*Math.max(0,k);c.style.filter=`brightness(${.6+.5*Math.max(0,k)})`})}
if(STILL){lay(0);return}
scrollHooks.push(()=>{{const _r=s.getBoundingClientRect();if(_r.bottom<-innerHeight*.5||_r.top>innerHeight*1.5)return}const p=secP(s);
if(MOBND()){const k=clamp((p-.04)/.2),e=1-Math.pow(1-k,3),gd=GD();l1.forEach(c=>{c.style.transform=`translateY(${e*gd}px)`;c.style.opacity=1-e})}else l1.forEach((c,i)=>{const k=clamp((p-.04-i*.012)/.18);c.style.transform=`translateY(${k*k*120}px) rotate(${k*(i%2?40:-30)}deg)`;c.style.opacity=1-k});
l2.forEach((c,i)=>{const k=clamp((p-.12-i*.012)/.16);const e=1-Math.pow(1-k,3);c.style.transform=`translateY(${(1-e)*-90}px) rotateX(${(1-e)*90}deg)`;c.style.opacity=e});
lay(-clamp((p-.3)/.62)*360*(n-1)/n)});lay(0)})();
// horizontal four words
(()=>{const s=$('#hz'),tr=$('#track'),ps=$$('.pn',s),bars=$$('.dots4 b',s),p2=$('.p2',s);const bgs=[[10,42,58],[54,28,48],[10,54,56],[10,42,58]];
if(STILL){const seen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');seen.unobserve(e.target)}}),{threshold:.35});ps.forEach(pn=>seen.observe(pn));return}
scrollHooks.push(()=>{{const _r=s.getBoundingClientRect();if(_r.bottom<-innerHeight*.5||_r.top>innerHeight*1.5)return}const p=secP(s);const k=clamp(p*1.1-.03)*3;tr.style.transform=`translate3d(${k*(s.querySelector('.st')||s).clientWidth}px,0,0)`;
const lo=Math.floor(Math.min(k,2.999)),f=k-lo,a=bgs[lo],b=bgs[lo+1];s.querySelector('.st').style.setProperty('--hb',`rgb(${a.map((v,i)=>Math.round(v+(b[i]-v)*f)).join(',')})`);
ps.forEach((pn,i)=>{const d=clamp(1-Math.abs(k-i)*1.2+.4);pn.style.setProperty('--dw',i<=k?clamp((k-i+.6)/.6):0);$('h3',pn).style.transform=`translateX(${clamp(k-i,-1,1)*-40}px)`;$('.bgn',pn).style.transform=`translateX(${(k-i)*260}px)`});
bars.forEach((bar,i)=>bar.parentElement.style.setProperty('--d',clamp(k-i+1)));
p2.style.setProperty('--ks',1-clamp((k-1.25)/.5))})})();
// tilt on glass cards
if(!STILL&&matchMedia('(pointer:fine)').matches)$$('.feat .glass,.tilt,.vs .glass').forEach(card=>{card.addEventListener('pointermove',ev=>{const box=card.getBoundingClientRect(),dx=(ev.clientX-box.left)/box.width-.5,dy=(ev.clientY-box.top)/box.height-.5;card.style.transform=`perspective(900px) rotateY(${dx*10}deg) rotateX(${-dy*10}deg) translateZ(10px)`;});card.addEventListener('pointerleave',()=>{card.style.transform='';});});

// one month, two ways to count it: n hard days spread evenly over 30
(()=>{const r=$('#calc-n');if(!r)return;const D=$('#calc-d');D.innerHTML='<i></i>'.repeat(30);const days=[...D.children];
const go=()=>{const n=+r.value,hard=new Set(Array.from({length:n},(_,k)=>Math.round((k+1)*31/(n+1))));let run=0,best=0;days.forEach((d,i)=>{const h=hard.has(i+1);run=h?0:run+1;best=Math.max(best,run);d.className=h?'x':''});
$('#calc-v').textContent=n===1?'יום אחד':n===2?'יומיים':n>10?n+' יום':n+' ימים';$('#calc-a').textContent=best;$('#calc-b').textContent=30-n;r.style.setProperty('--v',(n-1)/11)};r.addEventListener('input',go);go()})();