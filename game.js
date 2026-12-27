{
const $=i=>document.getElementById(i);
const R=.155,HL=9.9,HW=4.95,CU=.42,BX=-5.813,DR=1.62,TOP=34; // ball radius, half length, half width, cushion depth, baulk line, D radius, top speed
const JC=.26,JM=.335,KR=.32; // half-openings of the corner and middle pockets, and how round the cushion ends are
const NAME=['white','red','yellow','green','brown','blue','pink','black'],COL=['#fbf5e4','#c50f26','#f7c600','#0c8f48','#7b3d12','#1c5fd6','#f58fb2','#141216'];
const SPOT={2:[BX,DR],3:[BX,-DR],4:[BX,0],5:[0,0],6:[HL/2,0],7:[8.1,0]};
const B=[0,1,1,1,1,1,1,2,3,4,5,6,7].map(v=>({v,x:0,z:0,u:0,w:0,a:0,c:0,s:0,on:1,t:0})) /* position x,z; speed u,w; spin about the x, z and upright axes: a,c,s */;
const cue=B[0],KEY='snooker-two-v1';
let S=null,sound=true;
// two-phone play: D is the shared match, rev only ever goes up, seat is which player this phone is
let code='',online=false,seat=-1,D=null,myView=1,peerOn=false,remote=null,queue=[],plan=null;
let myId='';try{myId=localStorage.getItem('snooker-id')||''}catch{}if(!myId){myId=Math.random().toString(36).slice(2,12);try{localStorage.setItem('snooker-id',myId)}catch{}}
const mine=()=>!online||(seat===S.turn&&!!D?.seats[1]),vw=t=>online?myView:S.view[t];
const fresh=(names,guide)=>({names,guide,score:[0,0],frames:[0,0],turn:0,opener:0,phase:'red',next:2,brk:0,hi:[0,0],hand:true,over:false,view:[1,1]});
const redsLeft=()=>B.filter(b=>b.v===1&&b.on).length;

// ---------- rules ----------
// shot: {first: value of the first ball hit (0 = none), pots: values potted, white: went in-off}
const judge=(s,shot,reds)=>{
 const me=s.turn,opp=1-me,{first,pots,white}=shot,ph=s.phase;let foul=0,why='',pts=0;
 const f=(n,t)=>{if(n>foul){foul=n;why=t}};
 const on=ph==='red'?1:ph==='clear'?s.next:first,base=Math.max(4,on);
 if(!first)f(Math.max(4,ph==='clear'?on:0),'hit nothing');
 else if(ph==='red'&&first!==1)f(Math.max(4,first),`hit the ${NAME[first]} first`);
 else if(ph==='colour'&&first===1)f(4,'hit a red instead of a colour');
 else if(ph==='clear'&&first!==on)f(Math.max(base,first),`hit the ${NAME[first]} first`);
 for(const v of pots)if(v!==on||(ph==='colour'&&v===1))f(Math.max(base,v),`potted the ${NAME[v]}`);
 if(white)f(base,'potted the white');
 const n={...s,score:[...s.score],hi:[...s.hi],hand:!!white};
 const after=()=>{if(ph==='clear')return;n.phase=reds?'red':'clear';n.next=2};
 let msg='',end=false;
 if(foul){n.score[opp]+=foul;n.turn=opp;n.brk=0;after();msg=`Foul: ${s.names[me]} ${why}. ${foul} to ${s.names[opp]}.`;if(ph==='clear'&&s.next===7)end=true}
 else{pts=ph==='red'?pots.length:pots.includes(on)?on:0;
  if(pts){n.score[me]+=pts;n.brk+=pts;n.hi[me]=Math.max(n.hi[me],n.brk);msg=ph==='red'&&pts>1?`${pts} reds down.`:`${NAME[on][0].toUpperCase()+NAME[on].slice(1)} potted, ${pts} point${pts>1?'s':''}.`;
   if(ph==='red')n.phase='colour';else if(ph==='colour')after();else if(s.next===7)end=true;else n.next=s.next+1}
  else{n.turn=opp;n.brk=0;after();msg='No pot.'}}
 // colours come back unless legally potted in the final clearance
 const back=pots.filter(v=>v>1&&!(ph==='clear'&&!foul&&v===on));
 let tie=false;if(end&&n.score[0]===n.score[1]){tie=true;end=false;n.phase='clear';n.next=7;n.hand=true;n.brk=0;msg='Scores level. The black goes back for a decider.'}
 return{n,msg,foul,pts,back,end,tie}};

// ---------- table physics ----------
const PK=[];for(const s of[-1,1]){for(const x of[-1,1])PK.push([x*(HL+.12),s*(HW+.12),.38]);PK.push([0,s*(HW+.26),.36])}
// rounded cushion ends beside each pocket: a ball can rattle off these
const KN=[];for(const x of[-1,1])for(const z of[-1,1])KN.push([x*(JM+KR),z*(HW+KR)],[x*(HL-JC-KR),z*(HW+KR)],[x*(HL+KR),z*(HW-JC-KR)]);
let live=false,shot=null,spin=0,side=0,noises=[],hit0=null,clock=0;
const hear=(k,v,b)=>noises.push([k,v,b.x,b.z,clock]);
const still=b=>{b.u=b.w=b.a=b.c=b.s=0};
const snap=()=>B.map(b=>[+b.x.toFixed(5),+b.z.toFixed(5),b.on?1:0]),lay=b=>b.forEach((q,i)=>{const o=B[i];o.x=q[0];o.z=q[1];still(o);if(q[2]||o.on)o.t=0;o.on=q[2]});
const SLIDE=10,ROLL=1.1,TWIST=12.8;
// h: speed along x and z, then top/back spin and side spin from -1 to 1
const strikeCue=h=>{const v=Math.sqrt(h.u*h.u+h.w*h.w),k=1.4/R;cue.u=h.u;cue.w=h.w;cue.a=k*h.s*h.w;cue.c=-k*h.s*h.u;cue.s=k*h.e*v};
const rail=(b,ax,sg)=>{ // ax 0: end cushion, 1: side cushion; sg: which one
 const n=(ax?b.w:b.u)*sg;if(n<=0)return;const e=Math.max(.6,.86-.009*n),J=1+e;
 // grip between ball and cushion turns side spin into a change of angle
 const slip=ax?b.u+b.s*sg*R:b.w-b.s*sg*R,lim=.18*J*n,j=-Math.max(-lim,Math.min(lim,slip*2/7));
 if(ax){b.w=-e*n*sg;b.u+=j;b.s+=2.5*sg*j/R;b.a*=-.17;b.c*=.8}else{b.u=-e*n*sg;b.w+=j;b.s-=2.5*sg*j/R;b.c*=-.17;b.a*=.8}
 if(n>.35)hear('rail',n/26,b)};
const pocket=(b,p)=>{b.on=0;b.t=1;b.pk=p;hear('pot',Math.min(1,.3+Math.sqrt(b.u*b.u+b.w*b.w)/20),b);still(b);if(b===cue)shot.white=true;else shot.pots.push(b.v)};
const step=d=>{let mv=false;clock+=d;
 for(const b of B){if(!b.on)continue;
  if(b.u||b.w||b.a||b.c){
   // speed of the point touching the cloth: zero when the ball is truly rolling
   const sx=b.u+R*b.c,sz=b.w-R*b.a,sl=Math.sqrt(sx*sx+sz*sz);
   if(sl>3.5*SLIDE*d){const k=SLIDE*d/sl;b.u-=sx*k;b.w-=sz*k;b.c-=2.5*sx*k/R;b.a+=2.5*sz*k/R}
   else{b.u-=sx*2/7;b.w-=sz*2/7;const v=Math.sqrt(b.u*b.u+b.w*b.w),n=v-ROLL*d;if(n<.02){b.u=b.w=0}else{b.u*=n/v;b.w*=n/v}b.a=b.w/R;b.c=-b.u/R}
   b.x+=b.u*d;b.z+=b.w*d;if(b.u||b.w||b.a||b.c)mv=true}
  if(b.s){const k=TWIST*d;b.s=Math.abs(b.s)<=k?0:b.s-Math.sign(b.s)*k}
  const X=Math.abs(b.x),Z=Math.abs(b.z);if(X<HL-R-.4&&Z<HW-R)continue;
  let gone=false;for(const p of PK){const x=b.x-p[0],z=b.z-p[1];if(x*x+z*z<p[2]*p[2]){pocket(b,p);gone=true;break}}
  if(!gone&&(X>HL+.3||Z>HW+.3)){pocket(b,PK.reduce((m,p)=>{const f=q=>(b.x-q[0])**2+(b.z-q[1])**2;return f(p)<f(m)?p:m}));gone=true}
  if(gone)continue;
  if(X>HL-R&&Z<HW-JC-KR){const g=Math.sign(b.x);b.x=g*(HL-R);rail(b,0,g)}
  if(Z>HW-R&&X>JM+KR&&X<HL-JC-KR){const g=Math.sign(b.z);b.z=g*(HW-R);rail(b,1,g)}
  for(const k of KN){const x=b.x-k[0],z=b.z-k[1],q=x*x+z*z,m=R+KR;if(q>=m*m||!q)continue;const l=Math.sqrt(q),nx=x/l,nz=z/l,v=b.u*nx+b.w*nz;b.x=k[0]+nx*m;b.z=k[1]+nz*m;if(v<0){b.u-=1.72*v*nx;b.w-=1.72*v*nz;b.a*=.4;b.c*=.4;if(v<-.5)hear('jaw',-v/22,b)}}}
 for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j];if(!a.on||!b.on||!(a.u||a.w||b.u||b.w))continue;let x=b.x-a.x,z=b.z-a.z;if(x>2*R||x<-2*R||z>2*R||z<-2*R)continue;const q=Math.sqrt(x*x+z*z);if(q>=2*R||!q)continue;
  // step back to the instant they touched, so thin and full hits leave at the true angle
  const ru=b.u-a.u,rw=b.w-a.w,pv=x*ru+z*rw,vv=ru*ru+rw*rw;let t=0;if(pv<0&&vv>.01){t=(pv+Math.sqrt(pv*pv+vv*(4*R*R-q*q)))/vv;if(t>d)t=d;a.x-=a.u*t;a.z-=a.w*t;b.x-=b.u*t;b.z-=b.w*t;x=b.x-a.x;z=b.z-a.z}
  const l=Math.sqrt(x*x+z*z);x/=l;z/=l;const o=Math.max(0,2*R-l)/2;a.x-=x*o;a.z-=z*o;b.x+=x*o;b.z+=z*o;const c=(a.u-b.u)*x+(a.w-b.w)*z;
  // the balls swap speed but keep their spin, which is what makes the white follow through or screw back
  if(c>0){if(a===cue&&!shot.first)shot.first=b.v;const k=c*.98;a.u-=k*x;a.w-=k*z;b.u+=k*x;b.w+=k*z;if(t){a.x+=a.u*t;a.z+=a.w*t;b.x+=b.u*t;b.z+=b.w*t}mv=true;if(c>.08)hear('ball',c/24,b)}}
 return mv};
// matches saved on the first, smaller table are moved across to this one
const widen=b=>{const n=b.map((q,i)=>B[i].v>1&&q[2]?[...SPOT[B[i].v],1]:[+(q[0]*HL/6*.96).toFixed(5),+(q[1]*HW/3*.96).toFixed(5),q[2]?1:0]);return n};
const freeAt=(x,z,me)=>B.every(b=>b===me||!b.on||Math.hypot(b.x-x,b.z-z)>=2*R+.004);
const respot=v=>{const b=B.find(q=>q.v===v);b.on=0;let p=null;for(const w of[v,7,6,5,4,3,2])if(freeAt(...SPOT[w],b)){p=SPOT[w];break}
 if(!p){let x=SPOT[v][0];while(x<HL-R&&!freeAt(x,SPOT[v][1],b))x+=.03;if(x>=HL-R){x=SPOT[v][0];while(!freeAt(x,SPOT[v][1],b))x-=.03}p=[x,SPOT[v][1]]}
 b.x=p[0];b.z=p[1];still(b);b.t=0;b.on=1};
const inD=(x,z)=>{x=Math.min(x,BX);const dx=x-BX,q=Math.hypot(dx,z);return q>DR?[BX+dx/q*DR,z/q*DR]:[x,z]};
const placeWhite=()=>{cue.on=1;cue.t=0;still(cue);for(const p of[[BX-.2,.81],[BX-.3,.6],[BX-.3,-.6],[BX-1,0],[BX-.6,0],[BX-.1,-.81]])if(freeAt(...p,cue)){[cue.x,cue.z]=p;return}
 for(let x=0;x<1.6;x+=.1)for(let z=-1.5;z<=1.5;z+=.1){const p=inD(BX-x,z);if(freeAt(...p,cue)){[cue.x,cue.z]=p;return}}};
const rack=()=>{let k=1;for(let r=0;r<3;r++)for(let j=0;j<=r;j++){const b=B[k++];b.x=+(SPOT[6][0]+2*R+.03+r*R*1.75).toFixed(5);b.z=+((j-r/2)*R*2.02).toFixed(5)}
 B.forEach(b=>{b.on=1;b.t=0;still(b);if(b.v>1)[b.x,b.z]=SPOT[b.v]});placeWhite()};
const simulate=()=>{let n=0;while(step(1/300)&&n++<15000);};

// ---------- scene ----------
const TAU=Math.PI*2,wrap=a=>((a+Math.PI)%TAU+TAU)%TAU-Math.PI;
// The game is always landscape. On an upright phone #app is turned a quarter, so touches are turned back here.
const SHARP=[1.6,1.3,1.05,.85,.7];let gfx=0;try{gfx=localStorage.getItem('snooker-gfx')==='1'?1:0}catch{}
let turned=false;const app=$('app'),L=e=>turned?[e.clientY,document.body.clientWidth-e.clientX]:[e.clientX,e.clientY];
const orient=()=>{const w=document.body.clientWidth,h=document.body.clientHeight;turned=h>w&&matchMedia('(pointer:coarse)').matches;document.body.classList.toggle('turn',turned);app.style.width=turned?h+'px':'';app.style.height=turned?w+'px':''};orient();
// walking round the table: yaw and height angle, distance, and the point being looked at
const eye={on:false,y:0,p:.4,d:6,x:0,z:0};
const cv=$('cv');const PACE=1.15;let tiltUp=.3,zoom=1,held=null,ang=0,power=0,view=null;
let R3=null;try{R3=new THREE.WebGLRenderer({canvas:cv,alpha:false,antialias:true,powerPreference:'high-performance'})}catch{}
if(R3)view=(()=>{
const T=THREE,lin=h=>new T.Color(h).convertSRGBToLinear();
R3.outputEncoding=T.sRGBEncoding;R3.toneMapping=T.ACESFilmicToneMapping;R3.toneMappingExposure=.92;;R3.shadowMap.enabled=true;R3.shadowMap.type=T.PCFShadowMap;R3.shadowMap.autoUpdate=false;
const sc=new T.Scene();sc.background=lin('#2a1d18');const cam=new T.PerspectiveCamera(26,1,.15,220);
// what the polished surfaces reflect: a dark lounge, three long lamps over the table and the glow of the cloth
{const e=new T.Scene();e.background=lin('#1a090c');const box=(w,h,d,x,y,z,c)=>{const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshBasicMaterial({color:c}));m.position.set(x,y,z);e.add(m)};
for(const x of[-5.2,0,5.2])box(3.7,.1,1.5,x,6,0,new T.Color(17,15.4,12.4));
for(let i=0;i<8;i++){const a=i/8*6.283;box(.5,1.1,.5,Math.cos(a)*13,2.6,Math.sin(a)*13,new T.Color(3.4,2,1))}
box(60,5,.2,0,-1,-15,lin('#2b120c'));box(60,5,.2,0,-1,15,lin('#2b120c'));box(.2,5,60,-15,-1,0,lin('#2b120c'));box(.2,5,60,15,-1,0,lin('#2b120c'));
const f=new T.Mesh(new T.CircleGeometry(14,40),new T.MeshBasicMaterial({color:lin('#0c6a41')}));f.rotation.x=-Math.PI/2;f.position.y=-1.4;e.add(f);sc.environment=new T.PMREMGenerator(R3).fromScene(e,.006).texture}
const small=Math.min(innerWidth,innerHeight)<620,lamp=new T.SpotLight(0xfff0da,1.85,60,.6,.9,0);lamp.position.set(1,22,-1.6);lamp.castShadow=true;lamp.shadow.mapSize.set(1024,1024);lamp.shadow.radius=4;lamp.shadow.camera.near=15;lamp.shadow.camera.far=32;lamp.shadow.bias=-.0004;sc.add(lamp,new T.HemisphereLight(0xfff3e0,0x7a5638,.55));
const add=(g,m,x,y,z,sh)=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);o.receiveShadow=true;o.castShadow=!!sh;sc.add(o);return o};
const tex=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=4;return t};
const I=HL+CU,J=HW+CU,cloth=tex(2048,1024,(g,w,h)=>{const X=x=>(x+I)/(2*I)*w,Z=z=>(z+J)/(2*J)*h,k=w/(2*I);g.fillStyle='#0f7a43';g.fillRect(0,0,w,h);
// woven baize with a nap running up the table
for(let i=0;i<150000;i++){g.fillStyle=i&1?'#ffffff0d':'#00000012';g.fillRect(Math.random()*w,Math.random()*h,2+Math.random()*5,1)}
for(let i=0;i<70;i++){const x=Math.random()*w,y=Math.random()*h,q=g.createRadialGradient(x,y,0,x,y,160);q.addColorStop(0,i&1?'#ffffff04':'#00000006');q.addColorStop(1,'#0000');g.fillStyle=q;g.fillRect(x-160,y-160,320,320)}
// three pools of lamplight, falling away towards the cushions
g.globalCompositeOperation='multiply';{const q=g.createRadialGradient(w/2,h/2,h*.25,w/2,h/2,w*.6);q.addColorStop(0,'#ffffff');q.addColorStop(.6,'#e9efe9');q.addColorStop(1,'#b4c2b8');g.fillStyle=q;g.fillRect(0,0,w,h)}
g.globalCompositeOperation='screen';for(const x of[.2,.5,.8]){const q=g.createRadialGradient(x*w,h/2,0,x*w,h/2,h*.62);q.addColorStop(0,'#1d4a2c60');q.addColorStop(1,'#0000');g.fillStyle=q;g.fillRect(0,0,w,h)}
g.globalCompositeOperation='source-over';g.strokeStyle='#f4f1e2b8';g.lineWidth=.045*k;g.beginPath();g.moveTo(X(BX),Z(-HW));g.lineTo(X(BX),Z(HW));g.stroke();g.beginPath();g.arc(X(BX),Z(0),DR*k,Math.PI/2,Math.PI*1.5);g.stroke();
g.fillStyle='#06351fcc';for(const v in SPOT){g.beginPath();g.arc(X(SPOT[v][0]),Z(SPOT[v][1]),.055*k,0,7);g.fill()}});
add(new T.PlaneGeometry(2*I,2*J),new T.MeshLambertMaterial({map:cloth,color:new T.Color(1.75,1.62,1.5)}),0,0,0).rotation.x=-Math.PI/2;
// flat shapes are drawn in x,z and turned to lie on the table; top is their height
const slab=(shape,depth,bevel,mat,top)=>{const m=add(new T.ExtrudeGeometry(shape,{depth:depth-2*bevel,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:18}),mat,0,top-bevel,0,1);m.rotation.x=Math.PI/2;return m};
const cush=new T.MeshLambertMaterial({color:lin('#158049')}),poly=p=>{const s=new T.Shape();p.forEach((q,i)=>i?s.lineTo(...q):s.moveTo(...q));s.closePath();return s},bv=.05;
// the ends of each cushion curve round into the pocket, on the same circles the balls bounce off
const bend=(x,z,a,b)=>Array.from({length:9},(_,i)=>{const t=(a+(b-a)*i/8)*Math.PI/180;return[x+Math.cos(t)*(KR-bv),z+Math.sin(t)*(KR-bv)]});
for(const s of[-1,1]){for(const x of[-1,1])slab(poly([...bend(HL-JC-KR,HW+KR,-90,0),[HL-JC-bv,J+.02],[JM+bv,J+.02],...bend(JM+KR,HW+KR,180,270)].map(p=>[p[0]*x,p[1]*s])),.33,bv,cush,.33);
 const e=bend(HL+KR,HW-JC-KR,180,90);slab(poly([...e,[I+.02,HW-JC-bv],[I+.02,JC+bv-HW],...e.map(p=>[p[0],-p[1]]).reverse()].map(p=>[p[0]*s,p[1]])),.33,bv,cush,.33)}
// each pocket is a hole cut into the frame: centre, radius and the arc that bites into the wood
const HO=[],rc=.48,rm=.43,dc=Math.sqrt(rc*rc-.3*.3),t1=Math.atan2(.3,dc),t2=Math.atan2(.16,Math.sqrt(rm*rm-.16*.16)),PI=Math.PI,cx=HL+.12,cz=HW+.12;
HO.push([cx,-cz,rc,-PI+t1,PI/2-t1],[cx,cz,rc,-PI/2+t1,PI-t1],[0,HW+.26,rm,t2,PI-t2],[-cx,cz,rc,t1,PI*1.5-t1],[-cx,-cz,rc,PI/2+t1,2*PI-t1],[0,-HW-.26,rm,PI+t2,2*PI-t2]);
const grain=tex(2048,512,(g,w,h)=>{g.fillStyle='#4b190b';g.fillRect(0,0,w,h);const wave=(y,s)=>{g.beginPath();g.moveTo(0,y);g.bezierCurveTo(w*.3,y+s,w*.6,y-s,w,y);g.stroke()};
for(let i=0;i<60;i++){g.strokeStyle=i%2?'#23080340':'#8a3a1a30';g.lineWidth=10+Math.random()*26;wave(Math.random()*h,Math.random()*30-15)}
for(let i=0;i<1500;i++){g.strokeStyle=i%3?'#1605024a':'#b4622f30';g.lineWidth=.4+Math.random()*1.5;wave(Math.random()*h,Math.random()*24-12)}
g.fillStyle='#0e030170';for(let i=0;i<9000;i++)g.fillRect(Math.random()*w,Math.random()*h,4+Math.random()*16,1)});grain.wrapS=grain.wrapT=T.RepeatWrapping;grain.repeat.set(.12,.45);
const OX=I+.78,OZ=J+.78,wood=new T.MeshStandardMaterial({map:grain,roughness:.3,envMapIntensity:.3});
{const o=new T.Shape(),k=.55;o.moveTo(-OX+k,-OZ);o.lineTo(OX-k,-OZ);o.quadraticCurveTo(OX,-OZ,OX,-OZ+k);o.lineTo(OX,OZ-k);o.quadraticCurveTo(OX,OZ,OX-k,OZ);o.lineTo(-OX+k,OZ);o.quadraticCurveTo(-OX,OZ,-OX,OZ-k);o.lineTo(-OX,-OZ+k);o.quadraticCurveTo(-OX,-OZ,-OX+k,-OZ);
const i=new T.Path();for(const q of HO)i.absarc(q[0],q[1],q[2],q[3],q[4],false);i.closePath();o.holes.push(i);slab(o,.9,.06,wood,.42)}
const dark=new T.MeshStandardMaterial({color:lin('#120805'),roughness:.9,side:T.DoubleSide,envMapIntensity:.15}),brass=new T.MeshStandardMaterial({color:lin('#d3a04a'),metalness:1,roughness:.28}),hole=new T.MeshBasicMaterial({toneMapped:false,map:tex(128,128,(g,w,h)=>{const q=g.createRadialGradient(64,64,8,64,64,64);q.addColorStop(0,'#1c120c');q.addColorStop(1,'#050202');g.fillStyle=q;g.fillRect(0,0,w,h);g.strokeStyle='#a58a5e42';g.lineWidth=1.5;for(let i=-128;i<256;i+=13){g.beginPath();g.moveTo(i,0);g.lineTo(i+128,128);g.moveTo(i+128,0);g.lineTo(i,128);g.stroke()}})}),hide=new T.MeshStandardMaterial({color:lin('#2a120a'),roughness:.55,envMapIntensity:.5});
// a fine brass line let into the frame
{const X=I+.56,Z=J+.56;for(const s of[-1,1]){add(new T.BoxGeometry(2*X+.035,.012,.035),brass,0,.422,s*Z);add(new T.BoxGeometry(.035,.012,2*Z),brass,s*X,.422,0)}}
for(const q of HO){const len=q[4]-q[3];add(new T.CircleGeometry(q[2]-.05,44),hole,q[0],.008,q[1]).rotation.x=-PI/2;
 add(new T.CylinderGeometry(q[2]-.02,q[2]-.02,.42,40,1,true,PI/2-q[4],len),dark,q[0],.2,q[1]);
 const g=new T.Group(),m=new T.Mesh(new T.TorusGeometry(q[2]+.03,.055,10,44,len),brass);m.rotation.z=q[3];const pad=new T.Mesh(new T.TorusGeometry(q[2]-.035,.06,10,44,len),hide);pad.rotation.z=q[3];pad.position.z=.05;g.add(m,pad);g.rotation.x=PI/2;g.position.set(q[0],.45,q[1]);sc.add(g)}
// tan leather covers wrap each pocket, over the top and down the outside of the frame
const tan=new T.MeshLambertMaterial({color:lin('#a87f50')});{const arc=(q,a,b)=>Array.from({length:17},(_,i)=>{const t=a+(b-a)*i/16;return[q[0]+Math.cos(t)*q[2],q[1]+Math.sin(t)*q[2]]}),k=.55,e=.06,w=.72,
 round=Array.from({length:9},(_,i)=>{const t=i/8*PI/2;return[OX+e-k+Math.cos(t)*k,OZ+e-k+Math.sin(t)*k]}),corner=[[cx-w,OZ+e],[cx-w,J+.03],...arc([cx,cz,rc+.02],PI-t1,-PI/2+t1),[I+.03,cz-w],[OX+e,cz-w],...round];
 for(const x of[-1,1])for(const z of[-1,1])slab(poly(corner.map(p=>[p[0]*x,p[1]*z])),1.06,.05,tan,.455);
 const mid=[[w-.06,OZ+e],[w-.06,J+.03],...arc([0,HW+.26,rm+.02],t2,PI-t2),[.06-w,J+.03],[.06-w,OZ+e]];for(const z of[-1,1])slab(poly(mid.map(p=>[p[0],p[1]*z])),1.06,.05,tan,.455)}
// the room: floor, legs and lamps, seen from the player's side of the table
const room=new T.Group();sc.add(room);
// floor and walls are painted small on purpose: soft focus keeps your eye on the table
const glow=(g,x,y,r,c)=>{const q=g.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,c);q.addColorStop(1,'#0000');g.fillStyle=q;g.fillRect(x-r,y-r,2*r,2*r)};
const FL=-5,fade=[];{const RX=74,RZ=58,RH=24,cg=(h,k)=>{const c=new T.Color(h);c.multiplyScalar(k);return c.convertSRGBToLinear()};
const wall=tex(1024,384,(g,w,h)=>{const Y=y=>h-y*h;let q=g.createLinearGradient(0,0,0,h);q.addColorStop(0,'#2a1a18');q.addColorStop(1,'#59382a');g.fillStyle=q;g.fillRect(0,0,w,h);
 // slatted timber between tall windows with the town lit up outside
 for(let x=0;x<w;x+=8){g.fillStyle=x/8&1?'#6d4430':'#4a2c20';g.fillRect(x,Y(.8),7,h*.8)}
 for(let i=0;i<4;i++){const x=w*(i+.5)/4,W=150,y0=Y(.74),H=h*.56;g.fillStyle='#1d1210';g.fillRect(x-W/2-7,y0-7,W+14,H+14);q=g.createLinearGradient(0,y0,0,y0+H);q.addColorStop(0,'#2b2440');q.addColorStop(.6,'#7a4658');q.addColorStop(1,'#d98a5c');g.fillStyle=q;g.fillRect(x-W/2,y0,W,H);
  g.save();g.beginPath();g.rect(x-W/2,y0,W,H);g.clip();for(let j=0;j<9;j++){const bw=14+Math.random()*22,bh=H*(.2+Math.random()*.4);g.fillStyle=`rgb(${48+j*3},${32+j*2},52)`;g.fillRect(x-W/2+j*17,y0+H-bh,bw,bh)}
  g.globalCompositeOperation='lighter';for(let j=0;j<46;j++)glow(g,x-W/2+Math.random()*W,y0+H*(.35+Math.random()*.65),3+Math.random()*9,['#ffcf8a99','#ff9f6a88','#fff0c899'][j%3]);g.restore();
  g.fillStyle='#1d1210';g.fillRect(x-2,y0,4,H);g.fillRect(x-W/2,y0+H*.3,W,4)}
 g.fillStyle='#2b1a14';g.fillRect(0,Y(.05),w,h*.05);g.globalCompositeOperation='lighter';for(let i=0;i<=4;i++){const x=w*i/4;glow(g,x,Y(.5),110,'#e08a3c70');glow(g,x,Y(.55),34,'#ffd08cc0');g.fillStyle='#ffe9c0';g.fillRect(x-5,Y(.6),10,h*.09)}});
const plank=tex(1024,1024,(g,w,h)=>{const n=8,H=h/n;for(let j=0;j<n;j++){let x=-Math.random()*400;while(x<w){const L=380+Math.random()*260,c=Math.random();g.fillStyle=`rgb(${168+c*28|0},${124+c*24|0},${84+c*20|0})`;g.fillRect(x,j*H,L,H);for(let i=0;i<16;i++){g.strokeStyle=i%2?'#5a341818':'#fff0d014';g.lineWidth=1+Math.random()*2;const y=j*H+Math.random()*H;g.beginPath();g.moveTo(x,y);g.lineTo(x+L,y+Math.random()*8-4);g.stroke()}g.fillStyle='#4a2c1890';g.fillRect(x,j*H,2.5,H);x+=L}g.fillStyle='#4a2c1890';g.fillRect(0,j*H,w,2.5)}});plank.wrapS=plank.wrapT=T.RepeatWrapping;plank.repeat.set(RX/14,RZ/14);plank.anisotropy=2;wall.anisotropy=1;
// light pool and the shadow under the table, laid over the planks in the same pass
const shade=tex(512,400,(g,w,h)=>{let q=g.createRadialGradient(w/2,h/2,20,w/2,h/2,w*.5);q.addColorStop(0,'#fff3e2');q.addColorStop(.5,'#d9bfa4');q.addColorStop(1,'#6e5444');g.fillStyle=q;g.fillRect(0,0,w,h);g.fillStyle='#0a050412';for(let i=0;i<34;i++){const x=(HL+4.2-i*.16)/RX*w,y=(HW+4.2-i*.16)/RZ*h,k=18;g.beginPath();g.moveTo(w/2-x+k,h/2-y);g.lineTo(w/2+x-k,h/2-y);g.quadraticCurveTo(w/2+x,h/2-y,w/2+x,h/2-y+k);g.lineTo(w/2+x,h/2+y-k);g.quadraticCurveTo(w/2+x,h/2+y,w/2+x-k,h/2+y);g.lineTo(w/2-x+k,h/2+y);g.quadraticCurveTo(w/2-x,h/2+y,w/2-x,h/2+y-k);g.lineTo(w/2-x,h/2-y+k);g.quadraticCurveTo(w/2-x,h/2-y,w/2-x+k,h/2-y);g.fill()}});
{const f=new T.PlaneGeometry(RX,RZ);f.setAttribute('uv2',f.attributes.uv);const p=new T.Mesh(f,new T.MeshBasicMaterial({map:plank,lightMap:shade,lightMapIntensity:1,toneMapped:false}));p.rotation.x=-Math.PI/2;p.position.y=FL;room.add(p)}
for(const[w,x,z,ry]of[[RX,0,-RZ/2,0],[RX,0,RZ/2,Math.PI],[RZ,-RX/2,0,Math.PI/2],[RZ,RX/2,0,-Math.PI/2]]){const m=new T.Mesh(new T.PlaneGeometry(w,RH),new T.MeshBasicMaterial({map:wall,toneMapped:false}));m.position.set(x,FL+RH/2,z);m.rotation.y=ry;room.add(m)}
// sofas, tables and pillars as one mesh, shaded by hand from above
{const V=[],K=[],N=[];const box=(x,y,z,w,h,d,c)=>{const b=new T.BoxGeometry(w,h,d).toNonIndexed(),p=b.attributes.position,m=b.attributes.normal;for(let i=0;i<p.count;i++){V.push(p.getX(i)+x,p.getY(i)+y+FL,p.getZ(i)+z);const k=(m.getY(i)>.5?1.35:m.getY(i)<-.5?.3:Math.abs(m.getX(i))>.5?.72:.9)*(p.getY(i)>0?1:.62),q=cg(c,k);K.push(q.r,q.g,q.b)}b.dispose()};
 const sofa=(x,z,L,side,c)=>{const o=side?(a,y,b,w,h,d,k)=>box(x+b*side,y,z+a,d,h,w,k):(a,y,b,w,h,d,k)=>box(x+a,y,z+b*Math.sign(z)*1,w,h,d,k);o(0,1,.05,L-1.8,1.6,4.1,c);o(0,2.3,1.75,L-1.8,3.2,1.1,c);for(const e of[-1,1])o(e*(L/2-.5),1.45,0,1.1,2.5,4.6,c);for(let i=0,n=Math.round(L/3.6);i<n;i++)o((i-(n-1)/2)*(L-2.4)/n,2,-.3,(L-2.6)/n-.12,.55,3.4,c)};
 const red='#8e3b34',tanC='#a8764a',dk='#4a2e22';
 for(const x of[-20,0,20])for(const z of[-1,1])sofa(x,z*22.5,11,0,x?red:tanC);for(const z of[-10,10])for(const x of[-1,1])sofa(x*30,z,10,x,z>0?red:tanC);
 for(const x of[-10,10])for(const z of[-1,1]){box(x,1.7,z*22.5,3,.3,3,dk);box(x,.8,z*22.5,.7,1.6,.7,dk);box(x,2.35,z*22.5,.5,1,.5,'#ffd9a0')}
 for(const x of[-1,1])for(const z of[-1,1]){box(x*28,12,z*21.5,3.2,24,3.2,'#6b4636');box(x*28,1,z*21.5,3.8,2,3.8,dk)}
 const put=(b,x,y,z,c,lit=1)=>{b=b.index?b.toNonIndexed():b;b.computeVertexNormals();const p=b.attributes.position,m=b.attributes.normal;for(let i=0;i<p.count;i++){V.push(p.getX(i)+x,p.getY(i)+y+FL,p.getZ(i)+z);const q=cg(c,lit>1?1:.72+.5*m.getY(i)+.12*m.getX(i));K.push(q.r,q.g,q.b)}b.dispose()};
 // potted plants in the corners, paper lanterns, two televisions and a dartboard
 for(const x of[-1,1])for(const z of[-1,1]){const X=x*32.5,Z=z*17;put(new T.CylinderGeometry(1.5,1.1,2.6,12),X,1.3,Z,'#c9694a');for(let i=0;i<9;i++){const a=i*2.4,h=3.4+(i%3)*1.5,w=1.5-(i%3)*.3;put(new T.IcosahedronGeometry(w,1),X+Math.cos(a)*1.3,h,Z+Math.sin(a)*1.3,i&1?'#4f8f4a':'#3b7540')}}
 for(const[x,z]of[[-33,-25],[33,-25],[-33,25],[33,25]]){put(new T.CylinderGeometry(1.1,1.1,2.4,10),x,14,z,'#ffd98f',2);put(new T.CylinderGeometry(.06,.06,8,5),x,19,z,'#2a1a14')}
 for(const x of[-1,1]){box(x*36.6,11.5,0,.5,5.4,9.4,'#16181f');box(x*36.3,11.5,0,.3,4.6,8.6,'#2f8f5a');box(x*36.1,12.2,-1.5,.2,.5,3,'#f3f4f6');box(x*36.1,11,1.6,.2,.5,2,'#d8173f')}
 for(const[r,c]of[[2,'#1b1b1f'],[1.6,'#efe4c8'],[1.15,'#c92a3b'],[.75,'#efe4c8'],[.3,'#1e8a4c']])put(new T.CylinderGeometry(r,r,.3,20).rotateX(Math.PI/2),18.5,11,-28.7+(2-r)*.12,c);
 const f=new T.BufferGeometry();f.setAttribute('position',new T.Float32BufferAttribute(V,3));f.setAttribute('color',new T.Float32BufferAttribute(K,3));room.add(new T.Mesh(f,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false})))}
// under the frame: a deep apron with a carved band and mouldings, on eight turned legs
const carve=tex(256,64,(g,w,h)=>{g.fillStyle='#3a1409';g.fillRect(0,0,w,h);for(let x=0;x<w;x+=32){const q=g.createRadialGradient(x+13,h*.36,1,x+16,h/2,17);q.addColorStop(0,'#b46a3e');q.addColorStop(.7,'#5a2210');q.addColorStop(1,'#210a04');g.fillStyle=q;g.beginPath();g.ellipse(x+16,h/2,13,24,0,0,7);g.fill()}});carve.wrapS=T.RepeatWrapping;carve.repeat.set(26,1);
const band=(w,h,d,y,m)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),m);o.position.y=y;room.add(o)};
band(2*OX-.5,.62,2*OZ-.5,-.78,new T.MeshLambertMaterial({map:carve,color:new T.Color(1.7,1.6,1.5)}));band(2*OX-.2,.16,2*OZ-.2,-.52,wood);band(2*OX-.3,.2,2*OZ-.3,-1.16,wood);
const prof=[[.3,-5],[.62,-5],[.66,-4.75],[.5,-4.55],[.42,-4.4],[.55,-4.1],[.74,-3.6],[.78,-3.2],[.66,-2.8],[.44,-2.5],[.4,-2.38],[.62,-2.3],[.64,-2.14],[.46,-2.05],[.7,-1.8],[.76,-1.5],[.76,-1.2]].map(q=>new T.Vector2(...q)),leg=new T.LatheGeometry(prof,22),legM=new T.MeshLambertMaterial({color:lin('#451a0c')});
for(const x of[-1,-.34,.34,1])for(const z of[-1,1]){const l=new T.Mesh(leg,legM);l.position.set(x*(OX-1.1),0,z*(OZ-1.1));room.add(l)}}
const lamps=new T.Group(),beams=[];sc.add(lamps);const shadeM=new T.MeshStandardMaterial({color:lin('#0b4a30'),roughness:.2,side:T.DoubleSide,transparent:true}),glowM=new T.MeshBasicMaterial({color:0xfff0cc,transparent:true,toneMapped:false}),rodM=new T.MeshStandardMaterial({color:lin('#d9a441'),metalness:1,roughness:.25,transparent:true});
// light in the air under each lamp: strongest at the shade, soft at the edges
const beamM=new T.ShaderMaterial({uniforms:{k:{value:0}},vertexShader:'varying vec3 n,v;varying float h;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-p.xyz);h=uv.y;gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 n,v;varying float h;uniform float k;void main(){float e=pow(abs(dot(normalize(n),normalize(v))),3.);gl_FragColor=vec4(vec3(1.,.88,.68)*e*h*h*k,1.);}',blending:T.AdditiveBlending,transparent:true,depthWrite:false,side:T.DoubleSide});
{const pts=[[.16,1.02],[.3,.98],[.42,.82],[.7,.5],[1.02,.2],[1.16,.02],[1.18,0]].map(q=>new T.Vector2(...q)),dome=new T.LatheGeometry(pts,44);
for(const x of[-6,0,6]){const put=(g,m,y)=>{const o=new T.Mesh(g,m);o.position.set(x,y,0);lamps.add(o);return o};put(dome,shadeM,7);put(new T.CircleGeometry(1.1,40),glowM,7.05).rotation.x=Math.PI/2;put(new T.TorusGeometry(1.18,.035,8,48),rodM,7).rotation.x=Math.PI/2;put(new T.SphereGeometry(.17,16,12),rodM,8.05);put(new T.CylinderGeometry(.03,.03,10,8),rodM,13);beams.push(put(new T.CylinderGeometry(1.1,3.6,6.6,40,1,true),beamM,3.7))}
const rail=new T.Mesh(new T.CylinderGeometry(.05,.05,14,12),rodM);rail.rotation.z=Math.PI/2;rail.position.y=9.6;lamps.add(rail)}
// soft contact shadows, so the balls sit on the cloth
const blob=tex(128,128,(g,w,h)=>{const q=g.createRadialGradient(64,64,4,64,64,62);q.addColorStop(0,'#000000d8');q.addColorStop(.35,'#00000080');q.addColorStop(1,'#00000000');g.fillStyle=q;g.fillRect(0,0,w,h)}),blobM=new T.MeshBasicMaterial({map:blob,transparent:true,depthWrite:false,toneMapped:false});
{const by=new Map();sc.updateMatrixWorld(true);for(const root of[sc,room])for(const o of[...root.children]){const m=o.isMesh?[o]:o.isGroup&&o!==room&&o!==lamps&&o.children.length&&o.children.every(c=>c.isMesh)?o.children:null;if(!m||m.some(c=>c.material.isShaderMaterial||c.material.isMeshBasicMaterial))continue;
  for(const c of m){const k=c.material.uuid;(by.get(k)||by.set(k,{mat:c.material,list:[]}).get(k)).list.push(c)}o.parent.remove(o)}
 for(const{mat,list}of by.values()){const P=[],N=[],U=[];for(const c of list){const g=c.geometry.index?c.geometry.toNonIndexed():c.geometry.clone();g.applyMatrix4(c.matrixWorld);const p=g.attributes.position.array,q=g.attributes.normal.array,u=g.attributes.uv.array;for(let i=0;i<p.length;i++){P.push(p[i]);N.push(q[i])}for(let i=0;i<u.length;i++)U.push(u[i]);g.dispose()}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('normal',new T.Float32BufferAttribute(N,3));g.setAttribute('uv',new T.Float32BufferAttribute(U,2));const m=new T.Mesh(g,mat);m.receiveShadow=true;m.castShadow=mat===cush;m.matrixAutoUpdate=false;sc.add(m)}}
const geo=new T.SphereGeometry(R,30,20);for(const b of B){b.m=add(geo,new T.MeshStandardMaterial({color:lin(COL[b.v]),roughness:.07,envMapIntensity:b.v===7?1:1.15}),0,R,0,1);b.h=new T.Mesh(new T.PlaneGeometry(R*3.3,R*3.3),blobM);b.h.rotation.x=-Math.PI/2;b.h.position.y=.014;sc.add(b.h)}
// red dots on the white, so you can see it slide, roll and spin
const dots=tex(512,256,(g,w,h)=>{g.fillStyle=COL[0];g.fillRect(0,0,w,h);g.fillStyle='#c81a30';for(let i=0;i<4;i++){g.beginPath();g.arc(w*(i+.5)/4,h/2,13,0,7);g.fill()}g.fillRect(0,0,w,13);g.fillRect(0,h-13,w,13)});
cue.m.material.color.set(0xffffff);cue.m.material.map=dots;
const wv=new T.Vector3(),wq=new T.Quaternion();
const flat=(g,o)=>{const m=new T.Mesh(g,new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:o,depthWrite:false}));m.rotation.x=-Math.PI/2;const h=new T.Group();h.add(m);h.position.y=.025;sc.add(h);return h};
const bar=()=>flat(new T.PlaneGeometry(1,.045).translate(.5,0,0),.85),L1=bar(),L2=bar(),L3=bar(),ring=flat(new T.RingGeometry(R*.82,R,40),.9);L3.children[0].material.opacity=.4;
const line=(h,x,z,a,l)=>{h.visible=l>.02;h.position.set(x,.025,z);h.rotation.y=-a;h.scale.x=Math.max(.02,l)};
const stick=new T.Group(),tilt=new T.Group();stick.add(tilt);sc.add(stick);tilt.rotation.z=-.17;
const part=(r1,r2,l,x,col)=>{r1*=.78;r2*=.78;const m=new T.Mesh(new T.CylinderGeometry(r1,r2,l,20),new T.MeshStandardMaterial({color:lin(col),roughness:col==='#c99a45'?.25:.32,metalness:col==='#c99a45'?1:0}));m.rotation.z=-Math.PI/2;m.position.x=x-l/2;m.castShadow=true;tilt.add(m)};
part(.04,.04,.05,0,'#2f7fc0');part(.043,.043,.05,-.05,'#c99a45');part(.043,.08,4.9,-.1,'#e0b06a');part(.081,.083,.07,-5,'#c99a45');part(.083,.092,.5,-5.07,'#120807');part(.0925,.093,.05,-5.57,'#c99a45');part(.093,.115,2,-5.62,'#3a120c');part(.116,.116,.08,-7.62,'#0c0605');
const look=(aiming,pull,full)=>{stick.visible=aiming;for(const o of[L1,L2,L3,ring])o.visible=false;if(!aiming)return;
 const dx=Math.cos(ang),dz=Math.sin(ang);stick.position.set(cue.x,R,cue.z);stick.rotation.y=-ang;
 // near a cushion the butt has to lift over the rail, as a player would
 const back=Math.min(dx?(dx>0?cue.x+HL:cue.x-HL)/dx:99,dz?(dz>0?cue.z+HW:cue.z-HW)/dz:99),room=Math.max(0,back-.32),el=Math.min(.36,Math.max(.17,Math.atan(.335/(room+.001)))),up=el>.17?Math.min(.2,Math.max(0,.335-Math.tan(el)*room)):0;
 tilt.rotation.z=-el;tilt.position.set(-(R+.1+pull),.03+up+Math.max(0,pull)*Math.tan(el),0);
 let t=1e9,hit=null;for(const b of B){if(b===cue||!b.on)continue;const x=b.x-cue.x,z=b.z-cue.z,p=x*dx+z*dz,q=x*x+z*z-p*p;if(p<=0||q>=4*R*R)continue;const k=p-Math.sqrt(4*R*R-q);if(k<t){t=Math.max(0,k);hit=b}}
 for(const[p,v,m]of[[cue.x,dx,HL-R],[cue.z,dz,HW-R]])if(Math.abs(v)>1e-6){const k=(Math.sign(v)*m-p)/v;if(k<t){t=k;hit=null}}
 if(!full){line(L1,cue.x+dx*R,cue.z+dz*R,ang,Math.min(1.8,t-R));return}
 const gx=cue.x+dx*t,gz=cue.z+dz*t;line(L1,cue.x+dx*R,cue.z+dz*R,ang,t-2*R);ring.visible=true;ring.position.set(gx,.025,gz);
 if(hit){const ox=(hit.x-gx)/(2*R),oz=(hit.z-gz)/(2*R),cs=dx*ox+dz*oz;line(L2,hit.x+ox*R,hit.z+oz*R,Math.atan2(oz,ox),.5+2.6*cs);const px=dx-cs*ox,pz=dz-cs*oz,pl=Math.hypot(px,pz);if(pl>.08)line(L3,gx+px/pl*R,gz+pz/pl*R,Math.atan2(pz,px),1.5*pl)}};
let W=0,H=0,top=null;
let sharp=SHARP[0],rich=gfx===1;const fit=force=>{const st=$('stage'),w=st.clientWidth,h=st.clientHeight;if(!w||!h||(w===W&&h===H&&!force))return;W=w;H=h;const dpr=rich?Math.min(devicePixelRatio||1,2):Math.min(devicePixelRatio||1,sharp,Math.sqrt(1.15e6*(sharp/SHARP[0])**2/(W*H)));R3.setPixelRatio(dpr);R3.setSize(W,H,false);if(rich)post.size(Math.round(W*dpr),Math.round(H*dpr));
 // Top view: the whole table, frame and all, inside the space that the side controls and the scoreboard leave free.
 const bar=$('bar').offsetHeight,hd=$('menu').parentElement,x0=hd.offsetLeft+hd.offsetWidth+8,x1=$('pow').offsetLeft-8,y0=5,y1=H-bar-3,iw=x1-x0,ih=y1-y0,D=40,pos=new T.Vector3(),v=new T.Vector3();cam.clearViewOffset();cam.fov=26;cam.aspect=1;cam.near=1;cam.updateProjectionMatrix();
 let f=0,hi=0,lo=0,best=1;const see=up=>{pos.set(0,Math.sin(up)*D,Math.cos(up)*D);cam.position.copy(pos);cam.up.set(0,1,0);cam.lookAt(0,0,0);cam.updateMatrixWorld();let w=0,a=-9,b=9;for(const x of[-1,1])for(const z of[-1,1])for(const y of[.47,-1.26]){v.set(x*(OX+.07),y,z*(OZ+.07)).project(cam);w=Math.max(w,Math.abs(v.x));a=Math.max(a,v.y);b=Math.min(b,v.y)}hi=a;lo=b;return Math.min(iw/w,ih/((a-b)/2))};
 for(let up=.72;up<1.3;up+=.02){const k=see(up);if(k>f){f=k;best=up}}f=see(best);
 top={pos:pos.clone(),at:new T.Vector3(),fov:2*Math.atan(Math.tan(13*Math.PI/180)*H/f)*180/Math.PI,sx:W/2-(x0+x1)/2,sy:H/2-(y0+ih/2)-(hi+lo)/4*f,px:W/2-(x0+x1)/2,py:bar*.5};if(C.m<0)C.m=-1;kick()};
// C is the smoothed camera: m blends from overhead (0) to behind the cue (1), w pulls back while balls run
const E={k:0,x:0,z:0,y:0,p:.4,d:6,r:5},C={q:1,m:-1,x:0,z:0,a:0,e:.35,w:0},calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const film=(d,o)=>{if(!top)return false;const snap=C.m<0||calm,k=(v,rate)=>snap?1:1-Math.exp(-d*rate),turn=wrap(o.a-C.a);
 let far=0;const go=(n,to,rate)=>{const x=(to-C[n])*k(0,rate);far=Math.max(far,Math.abs(to-C[n]-x));C[n]+=x};
 go('m',o.m,4.5);go('x',o.x,o.fast?34:5);go('z',o.z,o.fast?34:5);go('e',o.e,14);go('w',o.w,3);go('q',zoom,12);const t=turn*k(0,o.fast?34:5.5);far=Math.max(far,Math.abs(turn-t));C.a=wrap(C.a+t);
 const s=C.m*C.m*(3-2*C.m),dx=Math.cos(C.a),dz=Math.sin(C.a),q=W/H,rise=.17+C.e*.95+C.w*.1,far0=(8.6+C.e*8)*C.q+C.w*2.6,back=Math.cos(rise)*far0,h=Math.sin(rise)*far0,ah=1.1+C.q*.9,pf=Math.max(36,Math.min(66,2*Math.atan(.7/q)*180/Math.PI));
 const P=new T.Vector3(C.x-dx*back,0,C.z-dz*back),A=new T.Vector3(C.x+dx*ah,R,C.z+dz*ah);P.y=Math.max(R+h,Math.abs(P.x)>HL||Math.abs(P.z)>HW?1.05:.4);P.lerpVectors(top.pos,P,s);A.lerpVectors(top.at,A,s);
 let fov=top.fov+(pf-top.fov)*s,ox=top.sx+(top.px-top.sx)*s,oy=top.sy+(top.py-top.sy)*s;
 // walking round the table
 const see=(n,to,rate)=>{const x=(to-E[n])*k(0,rate);far=Math.max(far,Math.abs(to-E[n]-x));E[n]+=x};see('k',eye.on?1:0,E.r);if(eye.on){for(const n of['x','z','p','d'])see(n,eye[n],12);const y=wrap(eye.y-E.y)*k(0,14);far=Math.max(far,Math.abs(wrap(eye.y-E.y)-y));E.y=wrap(E.y+y)}else if(E.k<.03)E.r=5;
 const l=E.k*E.k*(3-2*E.k);if(l>.0005){const c=Math.cos(E.p)*E.d,x=Math.max(-33,Math.min(33,E.x-Math.cos(E.y)*c)),z=Math.max(-25,Math.min(25,E.z-Math.sin(E.y)*c)),off=Math.abs(x)>HL||Math.abs(z)>HW;
  P.lerp(new T.Vector3(x,Math.max(off?.8:.32,R+Math.sin(E.p)*E.d),z),l);A.lerp(new T.Vector3(E.x,R*.8,E.z),l);fov+=(pf*1.05-fov)*l;ox*=1-l;oy+=(top.py-oy)*l}
 cam.position.copy(P);cam.up.set(0,1,0);cam.lookAt(A);cam.fov=fov;cam.aspect=W/H;cam.near=Math.max(.3,(P.y-9)*.6);cam.setViewOffset(W,H,ox,oy,W,H);cam.updateMatrixWorld();
 // the lamps would block a view from above
 const up=Math.max(0,Math.min(1,(6.4-P.y)/1.6));lamps.visible=up>.02;beams.forEach(b=>b.visible=rich);for(const m of[shadeM,glowM,rodM])m.opacity=up;beamM.uniforms.k.value=.16*up;
 // where the far edge of the table ends on screen, so the room behind it can fall out of focus
 {let y=-1;for(const x of[-1,1])for(const z of[-1,1]){const v=new T.Vector3(x*OX,.42,z*OZ).applyMatrix4(cam.matrixWorldInverse);if(v.z<-.2){v.applyMatrix4(cam.projectionMatrix);y=Math.max(y,v.y)}}post.edge=(y+1)/2}
 return far>.0008};
// finishing pass: soft glow round the lamps and highlights, the room out of focus, crisper table, and a gentle vignette
const post=(()=>{if(!R3.capabilities.isWebGL2)return{edge:1,size(){},draw(){R3.render(sc,cam)}};
 const quad=new T.Mesh(new T.PlaneGeometry(2,2)),qs=new T.Scene(),qc=new T.OrthographicCamera(-1,1,1,-1,0,1),opt={minFilter:T.LinearFilter,magFilter:T.LinearFilter,format:T.RGBAFormat,depthBuffer:false};quad.frustumCulled=false;qs.add(quad);
 const main=new T.WebGLMultisampleRenderTarget(4,4,{...opt,depthBuffer:true,stencilBuffer:true}),a=new T.WebGLRenderTarget(4,4,opt),b=new T.WebGLRenderTarget(4,4,opt);main.texture.encoding=T.sRGBEncoding;main.samples=4;
 const mk=(u,f)=>new T.ShaderMaterial({uniforms:u,depthTest:false,depthWrite:false,toneMapped:false,vertexShader:'varying vec2 q;void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'varying vec2 q;'+f});
 const blur=mk({t:{value:null},s:{value:new T.Vector2()}},'uniform sampler2D t;uniform vec2 s;void main(){vec4 c=texture2D(t,q)*.196;c+=(texture2D(t,q+s*1.41)+texture2D(t,q-s*1.41))*.297;c+=(texture2D(t,q+s*3.29)+texture2D(t,q-s*3.29))*.094;c+=(texture2D(t,q+s*5.2)+texture2D(t,q-s*5.2))*.011;gl_FragColor=c;}');
 const end=mk({t:{value:null},g:{value:null},p:{value:new T.Vector2()},e:{value:1}},`uniform sampler2D t,g;uniform vec2 p;uniform float e;float n(vec2 v){return fract(sin(dot(v,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec3 c=texture2D(t,q).rgb,m=(texture2D(t,q+vec2(p.x,0.)).rgb+texture2D(t,q-vec2(p.x,0.)).rgb+texture2D(t,q+vec2(0.,p.y)).rgb+texture2D(t,q-vec2(0.,p.y)).rgb)*.25,w=texture2D(g,q).rgb;
c+=(c-m)*.45;c=mix(c,w,smoothstep(e+.004,e+.09,q.y)*.92);c+=max(w-.62,0.)*vec3(.75,.66,.5);
c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.02);c=mix(c,c*c*(3.-2.*c),.32);vec2 v=(q-vec2(.5,.52))*vec2(1.,.9);c*=1.-smoothstep(.18,.85,dot(v,v)*2.)*.6;gl_FragColor=vec4(c+(n(q*917.)-.5)/200.,1.);}`);
 const pass=(m,to)=>{quad.material=m;R3.setRenderTarget(to);R3.render(qs,qc)};
 return{edge:1,size(w,h){main.setSize(w,h);const x=Math.max(2,w>>2),y=Math.max(2,h>>2);a.setSize(x,y);b.setSize(x,y);end.uniforms.p.value.set(1/w,1/h)},
 draw(){if(!rich){R3.setRenderTarget(null);R3.render(sc,cam);return}
  R3.setRenderTarget(main);R3.render(sc,cam);let from=main.texture;for(const k of[1,1.8]){blur.uniforms.t.value=from;blur.uniforms.s.value.set(k/a.width,0);pass(blur,a);blur.uniforms.t.value=a.texture;blur.uniforms.s.value.set(0,k/a.height);pass(blur,b);from=b.texture}
  end.uniforms.t.value=main.texture;end.uniforms.g.value=b.texture;end.uniforms.e.value=this.edge;pass(end,null)}}})();
const ray=new T.Raycaster(),pl=new T.Plane(new T.Vector3(0,1,0),-R),pt=new T.Vector3();
const right=new T.Vector3();
let lastSh='';const setSharp=v=>{sharp=v;fit(true)};
const view={sharp:()=>sharp,setSharp,rich:v=>{rich=v;fit(true);kick()},intro:()=>{if(calm)return;Object.assign(E,{k:1,x:0,z:0,y:ang+2.5,p:.42,d:19,r:1.5});C.m=1;kick()},from:()=>({k:E.k,m:C.m,a:C.a}),fit,look,film,size:(x,z)=>{right.setFromMatrixColumn(cam.matrixWorld,0);const a=view.screen(x,z),b=view.screen(x+right.x*R,z+right.z*R);return Math.hypot(a[0]-b[0],a[1]-b[1])},at:e=>{const p=L(e);ray.setFromCamera({x:p[0]/W*2-1,y:1-p[1]/H*2},cam);return ray.ray.intersectPlane(pl,pt)&&{x:pt.x,z:pt.z}},
 screen:(x,z)=>{const v=new T.Vector3(x,R,z).project(cam);return v.z>1?[-9999,-9999]:[(v.x+1)/2*W,(1-v.y)/2*H]},
 draw:d=>{let busy=false;for(const b of B){if(b.on){b.m.visible=b.h.visible=true;const X=mid<1&&b.px!==undefined&&Math.abs(b.x-b.px)<.3?b.px+(b.x-b.px)*mid:b.x,Z=mid<1&&b.pz!==undefined&&Math.abs(b.z-b.pz)<.3?b.pz+(b.z-b.pz)*mid:b.z;b.m.position.set(X,R,Z);b.h.position.set(X,.014,Z);if(b===cue){wv.set(b.a,b.s,b.c);const w=wv.length();if(w>.01)b.m.quaternion.premultiply(wq.setFromAxisAngle(wv.divideScalar(w),w*d*PACE))}}else if(b.t>0){b.h.visible=false;b.t-=d*3.6;const k=1-Math.max(0,b.t),q=Math.min(1,k*2);b.m.position.set(b.x+(b.pk[0]-b.x)*q,R-k*k*1.1,b.z+(b.pk[1]-b.z)*q);b.m.visible=b.t>0;busy=true}else b.m.visible=b.h.visible=false}
 // shadows are only redrawn when a ball or the cue has moved, not when just the camera moves
 let k=stick.visible?ang.toFixed(4)+tilt.position.x.toFixed(3)+cue.x.toFixed(4)+cue.z.toFixed(4):'';for(const b of B)k+=b.on?(b.m.position.x+b.m.position.z*31).toFixed(4):b.t>0?b.t.toFixed(3):'-';if(k!==lastSh){lastSh=k;R3.shadowMap.needsUpdate=true}
 post.draw();return busy}};return view})();

// ---------- sound ----------
// Every sound is built from how the real thing rings: a list of [pitch, loudness, ring time], plus a little noise at the moment of contact.
let ac=null,mix=null,bank=null,rollGain=null;
const nap=()=>new Promise(r=>setTimeout(r,12));
const bake=async()=>{const sr=ac.sampleRate,buf=(sec,f)=>{const b=ac.createBuffer(1,Math.ceil(sec*sr),sr),d=b.getChannelData(0);f(d);let m=0;for(const x of d)m=Math.max(m,Math.abs(x));if(m)for(let i=0;i<d.length;i++)d[i]*=.92/m;return b};
 const ring=(d,at,amp,modes,wob=0)=>{const i0=Math.floor(at*sr);for(const[f,a,t]of modes){const w=f*(1+(Math.random()-.5)*wob),p=Math.random()*.6;for(let i=i0,n=Math.min(d.length,i0+t*9*sr);i<n;i++){const s=(i-i0)/sr;d[i]+=amp*a*Math.sin(6.28318*w*s+p)*Math.exp(-s/t)}}};
 // noise with the highs rolled off above cut (Hz)
 const hiss=(d,at,amp,len,cut)=>{const i0=Math.floor(at*sr),k=1-Math.exp(-6.28318*cut/sr);let y=0,z=0;for(let i=i0,n=Math.min(d.length,i0+len*9*sr);i<n;i++){y+=k*(Math.random()*2-1-y);z+=k*(y-z);d[i]+=amp*z*Math.exp(-(i-i0)/sr/len)/Math.sqrt(k)}};
 const soften=(d,ms)=>{const n=ms*sr/1000;for(let i=0;i<n;i++)d[i]*=i/n};
 const many=async(n,f)=>{const a=[];for(let i=0;i<n;i++){a.push(f());await nap()}return a};
 const todo={
 // hard resin balls: a bright, very short clack with a small body under it
 ball:()=>many(5,()=>buf(.09,d=>{ring(d,0,1,[[1180,.22,.0065],[2420,.5,.0052],[3650,.95,.0042],[5250,.8,.0031],[7400,.45,.0022],[10300,.22,.0015]],.07);ring(d,0,.3,[[520,1,.009]],.1);hiss(d,0,.35,.0007,9000);soften(d,.12)})),
 // rubber cushion on a slate bed: a soft, low thud with no ring
 rail:()=>many(4,()=>buf(.32,d=>{ring(d,0,1,[[105,.55,.05],[190,.65,.036],[335,.8,.025],[520,.7,.016],[810,.42,.01],[1240,.15,.006]],.08);hiss(d,0,.55,.009,900);soften(d,1.1)})),
 // the hard wooden edge of a pocket
 jaw:()=>many(3,()=>buf(.24,d=>{ring(d,0,1,[[130,.6,.034],[310,.7,.02],[560,.6,.013],[930,.38,.009],[1510,.2,.005]],.08);hiss(d,0,.4,.004,1800);soften(d,.5)})),
 // leather tip, then the wood of the cue
 tip:()=>many(3,()=>buf(.16,d=>{ring(d,0,1,[[390,.55,.018],[760,.5,.011],[1290,.55,.006],[2150,.4,.0036],[3300,.18,.002]],.06);hiss(d,0,.6,.002,3200);soften(d,.35)})),
 // drops into leather, knocks the back of the pocket, then settles in the net
 pot:()=>many(3,()=>buf(1,d=>{const a=.085+Math.random()*.03,b=a+.1+Math.random()*.04;ring(d,0,1,[[115,.6,.055],[205,.7,.04],[360,.8,.027],[610,.55,.015],[980,.25,.009]],.1);hiss(d,0,.6,.014,700);
  ring(d,a,.42,[[210,.8,.026],[480,.6,.014],[1040,.3,.006]],.12);ring(d,b,.22,[[240,.8,.022],[560,.5,.011]],.12);hiss(d,.05,.12,.09,420);soften(d,1)})),
 roll:()=>[buf(2,d=>{hiss(d,0,1,1e6,330);const n=Math.floor(.25*sr),L=d.length;for(let i=0;i<n;i++){const k=i/n;d[i]=d[i]*Math.sqrt(k)+d[L-n+i]*Math.sqrt(1-k)}})]};
 bank={};for(const k in todo){bank[k]=await todo[k]();await nap()}
 // master volume, a gentle limiter and the echo of a quiet panelled room
 const lim=ac.createDynamicsCompressor();lim.threshold.value=-9;lim.ratio.value=5;lim.attack.value=.002;lim.release.value=.12;lim.connect(ac.destination);
 const mx=ac.createGain();mx.connect(lim);const ir=ac.createBuffer(2,Math.floor(.75*sr),sr);for(let c=0;c<2;c++){const d=ir.getChannelData(c);let y=0;for(let i=0;i<d.length;i++){const s=i/sr;y+=.32*(Math.random()*2-1-y);d[i]=s<.009?0:y*Math.exp(-s/.13)}}
 const con=ac.createConvolver(),wet=ac.createGain();con.buffer=ir;wet.gain.value=.2;mx.connect(con).connect(wet).connect(lim);
 rollGain=ac.createGain();rollGain.gain.value=0;const rs=ac.createBufferSource();rs.buffer=bank.roll[0];rs.loop=true;rs.loopEnd=1.75;rs.connect(rollGain).connect(mx);rs.start();mix=mx};
const wake=()=>{if(!sound)return;try{if(!ac){ac=new(window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});bake()}if(ac.state!=='running')ac.resume()}catch{}};
const LOUD={ball:[1.15,.72],rail:[1.25,.85],jaw:[1.1,.8],tip:[.7,.9],pot:[.95,.6]};
const ding=(k,v,x,z,when)=>{const set=bank[k],s=ac.createBufferSource(),g=ac.createGain(),f=ac.createBiquadFilter(),q=Math.min(1,Math.max(0,v));s.buffer=set[Math.floor(Math.random()*set.length)];s.playbackRate.value=.95+Math.random()*.1;
 // a soft touch is duller as well as quieter, like the real thing
 f.type='lowpass';f.frequency.value=k==='ball'?1900+15000*Math.pow(q,.55):k==='tip'?1500+7000*q:k==='jaw'?900+4500*q:700+3000*Math.sqrt(q);
 g.gain.value=Math.min(1,LOUD[k][0]*Math.pow(q,LOUD[k][1]));let o=s.connect(f).connect(g);
 if(ac.createStereoPanner&&view){const p=ac.createStereoPanner(),c=view.screen(x,z)[0]/app.clientWidth*2-1;p.pan.value=Math.max(-.7,Math.min(.7,c*.7))||0;o=o.connect(p)}
 o.connect(mix);s.start(ac.currentTime+when)};
const play=c0=>{const list=noises;noises=[];if(!ac||!sound||!mix||ac.state!=='running')return;
 let sum=0;if(live)for(const b of B)if(b.on)sum+=Math.sqrt(b.u*b.u+b.w*b.w);rollGain.gain.setTargetAtTime(Math.min(.085,sum*.0026),ac.currentTime,.05);
 list.sort((a,b)=>b[1]-a[1]).slice(0,9).forEach(n=>ding(n[0],n[1],n[2],n[3],Math.max(0,Math.min(.06,(n[4]-c0)/PACE))))};

// ---------- screen ----------
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify({v:2,aimSp,S,sound,code,b:B.map(b=>[b.x,b.z,b.on]),online,D,myView}))}catch{}};
const paint=()=>{['p1','p2'].forEach((id,i)=>{const e=$(id);e.classList.toggle('on',S.turn===i&&!S.over);e.querySelector('b').textContent=S.names[i];const dot=online&&i!==seat;e.querySelector('b').classList.toggle('dot',dot);e.querySelector('b').classList.toggle('off',dot&&!peerOn);e.querySelector('b').title=dot?peerOn?'Online now':'Not here right now':'';e.querySelector('output').textContent=S.score[i];
  const f=online?D?.seats[i]?.flag||(i===seat?myFlag():''):S.flags?.[i];const k=(f||'')+S.names[i][0];const h=e.querySelector('.fl');if(h.dataset.k!==k){h.dataset.k=k;h.innerHTML=flagArt(f,S.names[i])}});
 // under the player at the table: the shot timer. Under the other: what is on, or the break so far
 $(S.turn?'s2':'s1').append($('shot'));$(S.turn?'s1':'s2').append($('info'));
 const on=S.phase==='red'?[1]:S.phase==='colour'?[2,3,4,5,6,7]:[S.next],vis=S.vis||[],dots=a=>`<span class="balls">${a.map(v=>`<i style="--c:${COL[v]}"></i>`).join('')}</span>`;
 $('info').innerHTML=S.brk?`Break ${S.brk} ${dots(vis.slice(-7))}`:`${S.phase==='red'?'On red':S.phase==='colour'?'Any colour':`On ${NAME[S.next]}`} ${dots(on)}`;
 $('fr').textContent=`Frames ${S.frames[0]} - ${S.frames[1]}`;const lead=S.score[0]-S.score[1];$('bar').setAttribute('aria-label',`${S.names[0]} ${S.score[0]}, ${S.names[1]} ${S.score[1]}. ${lead?S.names[lead>0?0:1]+' leads by '+Math.abs(lead):'Level'}`);ticks();
 $('cam').hidden=S.over||!view;$('cam').lastElementChild.textContent=vw(S.turn)?'Top view':'Cue view';const off=live||S.over||!mine();$('cam').disabled=live||S.over;$('look').hidden=!view;$('pow').setAttribute('aria-disabled',off);$('spin').disabled=off};
// frame clock and 30 second shot timer. The timer is only a nudge: nothing happens at zero.
let turn0=Date.now(),froze=0;const spent=()=>live||strike>0||S.over?froze:Math.min(120,(Date.now()-turn0)/1000),newTurn=()=>{turn0=Date.now();froze=0};
const ticks=()=>{if(!S)return;const el=spent(),t=Math.floor((S.time||0)+el),m=Math.floor(t/60),left=Math.max(0,30-Math.floor(el)),e=$('shot');$('clk').textContent=`${m}:${String(t%60).padStart(2,'0')}`;e.firstElementChild.textContent=String(left).padStart(2,'0');e.style.setProperty('--w',left/30);e.style.setProperty('--k',left>10?'#23a559':left>5?'#eda51c':'#e0203f')};
setInterval(()=>{if(S&&!document.hidden&&$('setup').hidden)ticks()},1000);
// flags are small drawings, because many computers cannot show flag emoji
const FL=(()=>{const R=(x,y,w,h,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`,v=(a,b,c)=>R(0,0,10,20,a)+R(10,0,10,20,b)+R(20,0,10,20,c),h=(a,b,c)=>R(0,0,30,6.7,a)+R(0,6.7,30,6.7,b)+R(0,13.4,30,6.6,c),O=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`,star=(x,y,r,c)=>`<path fill="${c}" d="M${Array.from({length:10},(_,i)=>{const a=-Math.PI/2+i*Math.PI/5,q=i&1?r*.4:r;return(x+Math.cos(a)*q).toFixed(1)+' '+(y+Math.sin(a)*q).toFixed(1)}).join('L')}z"/>`;
 return{pk:['Pakistan',R(0,0,30,20,'#0b6b38')+R(0,0,7.5,20,'#fff')+O(18.5,10,5.6,'#fff')+O(20.2,8.7,4.9,'#0b6b38')+star(21.6,7.2,2.2,'#fff')],in:['India',h('#f79633','#fff','#128a3a')+`<circle cx="15" cy="10" r="2.5" fill="none" stroke="#1b2f8a"/>`],bd:['Bangladesh',R(0,0,30,20,'#0c6a4e')+O(13.5,10,6,'#ee2f42')],lk:['Sri Lanka',R(0,0,30,20,'#f7b718')+R(1.5,1.5,4,17,'#0d5a4a')+R(5.5,1.5,4,17,'#e0702a')+R(11,1.5,17.5,17,'#8a1a35')+O(19.7,10,3.4,'#f7b718')],eng:['England',R(0,0,30,20,'#fff')+R(12.5,0,5,20,'#d5152f')+R(0,7.5,30,5,'#d5152f')],sco:['Scotland',R(0,0,30,20,'#1a5fb4')+'<path d="M0 0L30 20M30 0L0 20" stroke="#fff" stroke-width="4"/>'],ie:['Ireland',v('#169b62','#fff','#ff883e')],ca:['Canada',R(0,0,30,20,'#fff')+R(0,0,7.5,20,'#d8202f')+R(22.5,0,7.5,20,'#d8202f')+'<path fill="#d8202f" d="M15 3.500l1.500 3 1.700-.8-.6 4 2.700-1.500-.3 1.500 1.500.6-3.300 2.600.4 1.300-3.200-.5V17h-.8v-3.300l-3.200.5.4-1.300-3.300-2.600 1.500-.6-.3-1.500 2.700 1.500-.6-4 1.700.8z"/>'],ae:['UAE',h('#0b7a3b','#fff','#111')+R(0,0,8,20,'#e0182d')],sa:['Saudi Arabia',R(0,0,30,20,'#0b6b38')+R(6,6,18,3.2,'#fff')+R(8,12.500,14,1.300,'#fff')],tr:['Turkey',R(0,0,30,20,'#e0182d')+O(11,10,5,'#fff')+O(12.5,10,4,'#e0182d')+star(18,10,2.6,'#fff')],cn:['China',R(0,0,30,20,'#de2415')+star(6,6,3.6,'#ffde1f')+star(12,3,1.2,'#ffde1f')+star(14,5.500,1.2,'#ffde1f')+star(14,8.500,1.2,'#ffde1f')+star(12,11,1.2,'#ffde1f')],th:['Thailand',R(0,0,30,20,'#d8202f')+R(0,3.3,30,13.4,'#fff')+R(0,6.7,30,6.6,'#28336e')],de:['Germany',h('#111','#dd1f26','#ffce1f')],fr:['France',v('#22409a','#fff','#e8323f')],it:['Italy',v('#0b8c45','#fff','#cf2b37')]}})();
const flagArt=(f,name)=>`<svg viewBox="0 0 30 20" role="img" aria-label="${FL[f]?FL[f][0]:'No flag'}">${FL[f]?FL[f][1]:`<rect width="30" height="20" fill="#d8173f"/><text x="15" y="15" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">${String(name||'P')[0].toUpperCase().replace(/[<&]/g,'')}</text>`}</svg>`;
const myFlag=()=>$('fm').value;
{let d='';try{d=localStorage.getItem('snooker-flag')??({'Asia/Karachi':'pk','Asia/Kolkata':'in','Asia/Calcutta':'in','Asia/Dhaka':'bd','Asia/Colombo':'lk','America/Toronto':'ca','Asia/Dubai':'ae','Asia/Riyadh':'sa','Europe/Istanbul':'tr'}[Intl.DateTimeFormat().resolvedOptions().timeZone]||'')}catch{}
 for(const id of['fm','f1','f2']){const e=$(id);e.innerHTML='<option value="">No flag</option>'+Object.entries(FL).sort((a,b)=>a[1][0]<b[1][0]?-1:1).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('');e.value=FL[d]?d:'';e.onchange=()=>{if(id!=='f2')try{localStorage.setItem('snooker-flag',e.value)}catch{}}}}
const remaining=()=>S.phase==='clear'?[2,3,4,5,6,7].filter(v=>v>=S.next).reduce((a,b)=>a+b,0):redsLeft()*8+27+(S.phase==='colour'?7:0);
const setEye=o=>{if(o&&!eye.on&&view){const f=view.from(),low=f.m>.5;Object.assign(eye,low?{y:f.a,p:.3+tiltUp*.6,d:4.6,x:cue.x,z:cue.z}:{y:-Math.PI/2,p:1.05,d:17,x:0,z:0})}eye.on=!!o&&!!view;$('look').setAttribute('aria-pressed',eye.on);$('look').lastElementChild.textContent=eye.on?'Back':'Look';$('tip').hidden=!eye.on;$('say').hidden=eye.on;kick()};
const setSpin=(s,e=0)=>{const l=Math.max(1,Math.sqrt(s*s+e*e));s/=l;e/=l;spin=Math.abs(s)<.1?0:s;side=Math.abs(e)<.1?0:e;$('spin').firstElementChild.style.transform=`translate(${side*19}px,${-spin*19}px)`;$('ball').firstElementChild.style.transform=`translate(${side*38}px,${-spin*38}px)`};
const openSpin=o=>{$('spinbox').hidden=!o;$('spin').setAttribute('aria-expanded',o)};
let tt=0;const toast=(big,sub)=>{const e=$('toast');e.textContent='';const b=document.createElement('b');b.textContent=big;e.append(b);if(sub)e.append(sub);e.classList.add('go');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('go'),1900)};
const setPower=p=>{power=Math.max(0,Math.min(1,p));const e=$('pow'),h=e.clientHeight,y=power*h*.6;e.style.setProperty('--h',h+'px');e.firstElementChild.style.height=(power?y+40:0)+'px';e.querySelector('b').style.transform=`translateY(${y}px)`;e.querySelector('span').textContent=power?Math.round(power*100)+'%':'Pull';e.setAttribute('aria-valuenow',Math.round(power*100));kick()};
const firstHit=a=>{const dx=Math.cos(a),dz=Math.sin(a);let t=1e9,h=null;for(const b of B){if(b===cue||!b.on)continue;const x=b.x-cue.x,z=b.z-cue.z,p=x*dx+z*dz,q=x*x+z*z-p*p;if(p>0&&q<4*R*R){const k=p-Math.sqrt(4*R*R-q);if(k<t){t=k;h=b}}}return h};
const aimBest=()=>{const l=B.filter(b=>b!==cue&&b.on&&(S.phase==='red'?b.v===1:S.phase==='colour'?b.v>1:b.v===S.next)).sort((a,b)=>Math.hypot(a.x-cue.x,a.z-cue.z)-Math.hypot(b.x-cue.x,b.z-cue.z)),c=l.find(b=>l.includes(firstHit(Math.atan2(b.z-cue.z,b.x-cue.x))))||l[0];if(c)ang=Math.atan2(c.z-cue.z,c.x-cue.x)};
const win=(n,w)=>{n.over=true;n.frames[w]++;n.won=w};
const showEnd=why=>{const w=S.won??0;$('dt').textContent=`${S.names[w]} wins the frame`;$('dinfo').textContent=`${why?why+' ':''}Score ${S.score[0]} to ${S.score[1]}. Frames: ${S.names[0]} ${S.frames[0]}, ${S.names[1]} ${S.frames[1]}. Best breaks this match: ${S.hi[0]} and ${S.hi[1]}.`;$('done').hidden=false};
const resolve=h=>{const keep=B.map(b=>({...b}));shot={first:0,pots:[],white:false};strikeCue(h);simulate();
 const r=judge(S,shot,redsLeft()),n=r.n;n.time=Math.round((S.time||0)+spent());n.vis=n.turn===S.turn&&!r.foul&&!r.end?[...(S.vis||[]),...shot.pots]:[];n.frames=[...n.frames];r.back.sort((a,b)=>b-a).forEach(respot);if(r.tie){respot(7);n.turn=Math.random()<.5?0:1}if(n.hand)placeWhite();if(r.end)win(n,n.score[0]>n.score[1]?0:1);
 const out={S:n,b:snap(),msg:r.msg,foul:r.foul,tie:r.tie,was:S.turn};keep.forEach((k,i)=>Object.assign(B[i],k));noises=[];return out};
const settle=()=>{const r=plan;plan=null;S=r.S;newTurn();lay(r.b);live=false;shot=null;setSpin(0);setPower(0);aimBest();if(mine()&&eye.on)setEye(false);
 $('say').textContent=r.msg+(online&&!S.over?mine()?' Your turn.':` Waiting for ${S.names[S.turn]}.`:'')+(S.hand&&!S.over&&mine()?` ${online?'Drag':S.names[S.turn]+', drag'} the white inside the D.`:'');
 if(S.over)showEnd(r.msg);else if(S.turn!==r.was||r.tie)toast(online?mine()?'Your turn':`${S.names[S.turn]} to play`:`${S.names[S.turn]} to play`,r.foul?`Foul, ${r.foul} points`:r.tie?'Black ball decider':'');
 if(online&&mine()&&!S.over&&S.turn!==r.was)try{navigator.vibrate?.([30,60,30])}catch{}
 paint();save();kick();badge();if(queue.length)setTimeout(next2,300)};
const badge=()=>{document.title=online&&S&&!S.over&&mine()?'Your turn, Snooker for two':'Snooker for two'};
const speed=p=>.9+(TOP-.9)*Math.pow(p,1.9);
let lkOn=false,mid=1,beat60=16.7,glide=0,began=0,rp=0,sentAim=0,lastAim='';
let strike=0,go=0,last=0,acc=0,raf=0;
// Frame rate watch. If drawing is slow the picture gets a little softer, in steps, until play is smooth.
let run=0,avg=0,lvl=0,was=0,done=false;try{lvl=Math.max(0,Math.min(SHARP.length-1,+localStorage.getItem('snooker-lvl2')||0))}catch{}
const keepLvl=()=>{try{localStorage.setItem('snooker-lvl2',lvl)}catch{}};
let gaps=[],good=0,since=0;const bad=new Set();
const watch60=gap=>{if(!view||done||document.hidden)return;const now=performance.now();if(!since)since=now;if(gap>1500){gaps=[];return}if(now-since<2500||++run<6)return;gaps.push(gap);if(gaps.length<(gap>70?9:30))return;
 // the middle value, so one long frame while something loads does not count
 const ms=gaps.sort((a,b)=>a-b)[gaps.length>>1];gaps=[];
 if(was&&ms>was*.93){done=true;if(ms<40&&lvl){lvl--;view.setSharp(SHARP[lvl]);keepLvl()}return} // not the drawing that is slow, so give the sharpness back
 was=0;if(ms<17.8&&lvl&&!gfx&&!bad.has(lvl-1)){if(++good>5){good=0;lvl--;view.setSharp(SHARP[lvl]);keepLvl()}return}good=0;
 if(ms<23)return;if(gfx){gfx=0;gfxText();try{localStorage.setItem('snooker-gfx',0)}catch{}view.rich(false);was=ms;return}if(lvl<SHARP.length-1){was=ms;bad.add(lvl);lvl++;view.setSharp(SHARP[lvl]);keepLvl()}else done=true};
const loop=t=>{raf=0;const gap=t-last;watch60(gap);if(gap>4&&gap<60)beat60+=(gap-beat60)*.08;const d=Math.min(.06,(Math.abs(gap-beat60)<beat60*.4?beat60:gap)/1000||.016);last=t;let again=false;if(!live)mid=1;
 if(glide&&eye.on&&!lkOn){eye.y=wrap(eye.y+glide*d);glide*=Math.exp(-d*4.2);if(Math.abs(glide)<.02)glide=0;else again=true}
 if(strike>0){strike-=d;again=true;if(strike<=0){strikeCue(hit0);clock=0;hear('tip',.15+go*.85,cue);shot={first:0,pots:[],white:false};live=true;acc=0;began=0;paint()}}
 let mv=false;const c0=began=live?clock:0;if(live){acc+=d*PACE;mv=true;while(acc>1/300&&mv){acc-=1/300;for(const b of B){b.px=b.x;b.pz=b.z}mv=step(1/300)}mid=mv?Math.min(1,acc*300):1;}
 play(c0);
 let cams=false;if(view){const from=live||strike>0?held:g&&g.move?g.from:null,moving=view.film(d,{m:S&&!S.over?vw(live||strike>0?held.t:S.turn):0,x:from?from.x:cue.x,z:from?from.z:cue.z,a:from?from.a:ang,e:tiltUp,w:live?1:0,fast:!!g&&!g.move});
 const aiming=!!S&&!live&&!S.over;view.look(aiming,strike>0?Math.max(0,strike/.11)*(.25+go*1.5)-.08:(mine()?power:rp)*1.5+((mine()?power:rp)?.1:0),!!S&&S.guide[S.turn]); const busy=view.draw(d);if(busy)again=true;if(moving)cams=true}
 if(live&&!mv&&!again)settle();else if(live)again=true;
 if(online&&code&&can()){const a=JSON.stringify([D.rev,+ang.toFixed(4),+cue.x.toFixed(3),+cue.z.toFixed(3),+power.toFixed(2)]);if(a!==lastAim){if(t-sentAim>300){sentAim=t;lastAim=a;beat()}else again=true}}
 if(again||cams)kick()};
let inLoop=false;const kick=()=>{if(raf)return;const on=inLoop;raf=requestAnimationFrame(t=>{if(!on&&t-last>200){last=t-16;run=0;gaps=[]}inLoop=true;try{loop(t)}finally{inLoop=false}})};
const swing=()=>{froze=spent();held={x:cue.x,z:cue.z,a:ang,t:S.turn};S.hand=false;strike=.11;openSpin(false);$('say').textContent='';setPower(0);if(mine())setEye(false);$('pow').setAttribute('aria-disabled','true');$('spin').disabled=true;kick()};
const shoot=()=>{if(!can()||power<.03){setPower(0);return}
 go=+power.toFixed(4);ang=+ang.toFixed(6);spin=+spin.toFixed(3);side=+side.toFixed(3);lay(snap());{const v=speed(go);hit0={u:+(Math.cos(ang)*v).toFixed(6),w:+(Math.sin(ang)*v).toFixed(6),s:spin,e:side}}const before=snap();S.hand=false;plan=resolve(hit0);
 if(online)commit(plan.S,plan.b,{b:before,a:ang,p:go,...hit0,msg:plan.msg,foul:plan.foul,tie:plan.tie,was:plan.was});
 try{navigator.vibrate?.(12)}catch{}swing()};

// ---------- controls ----------
const can=()=>S&&!live&&!S.over&&strike<=0&&mine();
let g=null,aimSp=1;
const pace=(e,dx)=>{const v=g.v=(g.v||0)*.6+.4*Math.abs(dx)/Math.max(4,e.timeStamp-g.t),q=Math.max(0,Math.min(1,(v-.06)/1.2));return q*q*(3-2*q)}; // 0 = creeping, 1 = quick flick
const gfxText=()=>$('gfx').textContent=`Graphics: ${gfx?'best':'smooth'}`,AIM=[.55,1,1.7],aimText=()=>$('aims').textContent=`Aim speed: ${['slow','normal','fast'][aimSp]}`;
if(view){
const px=(e,b)=>{const p=view.screen(b.x,b.z),q=L(e);return Math.hypot(p[0]-q[0],p[1]-q[1])},fingers=new Map();let lk=null;
const clampEye=()=>{eye.p=Math.max(.04,Math.min(1.48,eye.p));eye.d=Math.max(1.3,Math.min(21,eye.d));eye.x=Math.max(-HL,Math.min(HL,eye.x));eye.z=Math.max(-HW,Math.min(HW,eye.z))};
const zoomTo=v=>{zoom=Math.max(.5,Math.min(1.7,v));kick()};
const spread=()=>{const[a,b]=[...fingers.values()];return{d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,x:(a[0]+b[0])/2,y:(a[1]+b[1])/2}};
const nearest=(e,list,min)=>{const b=list.map(b=>[px(e,b),b]).sort((a,b)=>a[0]-b[0])[0];return b&&b[0]<Math.max(view.size(b[1].x,b[1].z)*1.4,min)?b[1]:null};
cv.addEventListener('pointerdown',e=>{openSpin(false);if(e.button>0||!S)return;wake();glide=0;lkOn=true;try{cv.setPointerCapture(e.pointerId)}catch{}const q=L(e);if(e.isPrimary)fingers.clear();fingers.set(e.pointerId,q);
 // two fingers, or any finger while it is not your shot, walk round the table
 if(fingers.size===2){g=null;const near=!eye.on&&can()&&vw(S.turn);if(!eye.on&&!near)setEye(true);lk={two:spread(),far:true,near};return}
 if(fingers.size>2)return;if(eye.on||!can()){lk={x:q[0],y:q[1],sx:q[0],sy:q[1],far:false};return}
 const p=view.at(e);g={id:e.pointerId,x:q[0],y:q[1],lx:q[0],ly:q[1],t:e.timeStamp,a:p?Math.atan2(p.z-cue.z,p.x-cue.x):0,move:S.hand&&px(e,cue)<Math.max(view.size(cue.x,cue.z)*1.6,40),ox:p?cue.x-p.x:0,oz:p?cue.z-p.z:0,from:{x:cue.x,z:cue.z,a:ang},far:false}});
cv.addEventListener('pointermove',e=>{if(!fingers.has(e.pointerId))return;const q=L(e);fingers.set(e.pointerId,q);
 if(lk){if(lk.two){if(fingers.size<2)return;const n=spread(),o=lk.two;if(lk.near){zoomTo(zoom*o.d/n.d);tiltUp=Math.max(0,Math.min(1,tiltUp+(n.y-o.y)*.003));lk.two=n;return}const k=eye.d*.0016,c=Math.cos(eye.y),s=Math.sin(eye.y),mx=n.x-o.x,my=n.y-o.y;eye.d*=o.d/n.d;eye.x+=(s*mx+c*my)*k;eye.z+=(-c*mx+s*my)*k;lk.two=n}
  else{if(Math.hypot(q[0]-lk.sx,q[1]-lk.sy)>7)lk.far=true;if(!lk.far)return;if(!eye.on)setEye(true);{const v=(q[0]-lk.x)*.0065;eye.y=wrap(eye.y+v);lk.v=(lk.v||0)*.6+.4*v/Math.max(.004,(e.timeStamp-(lk.t||e.timeStamp-16))/1000);lk.t=e.timeStamp}eye.p+=(q[1]-lk.y)*.0055;lk.x=q[0];lk.y=q[1]}clampEye();kick();return}
 if(!g||e.pointerId!==g.id||!can())return;if(Math.hypot(q[0]-g.x,q[1]-g.y)>7)g.far=true;if(!g.far)return;const p=view.at(e);
 if(g.move){if(p){const[x,z]=inD(p.x+g.ox,p.z+g.oz);if(freeAt(x,z,cue)){cue.x=x;cue.z=z}}}
 else if(vw(S.turn)){const dx=q[0]-g.lx,dy=q[1]-g.ly;
  // a drag either turns or changes height, never both, so your aim stays put while you raise your eyes
  if(!g.dir){if(Math.abs(q[1]-g.y)>Math.abs(q[0]-g.x)*1.4)g.dir='up';else g.dir='turn'}
  if(g.dir==='up')tiltUp=Math.max(0,Math.min(1,tiltUp+dy*.0042));else ang=wrap(ang+dx*(.00065+.0044*pace(e,dx))*AIM[aimSp]*Math.min(1,.55+.45*zoom))}
 else if(p){const a=Math.atan2(p.z-cue.z,p.x-cue.x);if(Math.hypot(p.x-cue.x,p.z-cue.z)>R)ang+=wrap(a-g.a)*(.3+.7*pace(e,Math.hypot(q[0]-g.lx,q[1]-g.ly)))*Math.min(1,AIM[aimSp]);g.a=a}
 g.lx=q[0];g.ly=q[1];g.t=e.timeStamp;kick()});
const lift=e=>{fingers.delete(e.pointerId);if(!fingers.size)lkOn=false;if(lk&&!lk.two&&lk.far&&eye.on&&e.type==='pointerup'&&e.timeStamp-lk.t<60)glide=Math.max(-5,Math.min(5,lk.v||0));if(!lk)return false;if(lk.two){const q=[...fingers.values()][0];lk=q&&eye.on?{x:q[0],y:q[1],sx:q[0],sy:q[1],far:true}:null}
 else{if(!lk.far&&eye.on&&e.type==='pointerup'){const b=nearest(e,B.filter(b=>b.on),30);if(b){eye.x=b.x;eye.z=b.z;eye.d=Math.min(eye.d,5);kick()}}lk=null}return true};
cv.addEventListener('pointerup',e=>{if(lift(e)||!g||e.pointerId!==g.id)return;if(!g.far&&!g.move&&can()){const q=nearest(e,B.filter(b=>b!==cue&&b.on),22)||view.at(e);if(q&&Math.hypot(q.x-cue.x,q.z-cue.z)>R)ang=Math.atan2(q.z-cue.z,q.x-cue.x)}
 if(g.move)save();g=null;kick()});
cv.addEventListener('pointercancel',e=>{lift(e);g=null});
cv.addEventListener('wheel',e=>{if(!S)return;e.preventDefault();if(!eye.on&&can()&&vw(S.turn)){zoomTo(zoom*Math.exp(e.deltaY*.0012));return}if(!eye.on)setEye(true);eye.d*=Math.exp(e.deltaY*.0012);clampEye();kick()},{passive:false});
$('look').onclick=()=>{if(S)setEye(!eye.on)};
}else $('say').textContent='This browser cannot draw the 3D table. Try Chrome, Edge or Safari with graphics acceleration on.';
{const p=$('pow');let id=null,y0=0;
p.addEventListener('pointerdown',e=>{if(!can())return;wake();openSpin(false);setEye(false);id=e.pointerId;y0=L(e)[1];try{p.setPointerCapture(id)}catch{}});
p.addEventListener('pointermove',e=>{if(e.pointerId===id)setPower((L(e)[1]-y0-6)/(p.clientHeight*.6))});
p.addEventListener('pointerup',e=>{if(e.pointerId!==id)return;id=null;shoot()});
p.addEventListener('pointercancel',()=>{id=null;setPower(0)});}
const nudge=d=>{if(can()){ang=wrap(ang+d);kick()}};
$('spin').onclick=()=>{if(can())openSpin($('spinbox').hidden)};$('spinok').onclick=()=>openSpin(false);$('nospin').onclick=()=>setSpin(0);
{const p=$('ball');let id=null;const at=e=>{const r=p.getBoundingClientRect(),c=L({clientX:r.left+r.width/2,clientY:r.top+r.height/2}),q=L(e),k=p.clientWidth*.33;setSpin((c[1]-q[1])/k,(q[0]-c[0])/k)};
p.addEventListener('pointerdown',e=>{id=e.pointerId;try{p.setPointerCapture(id)}catch{}at(e)});p.addEventListener('pointermove',e=>{if(e.pointerId===id)at(e)});for(const k of['pointerup','pointercancel'])p.addEventListener(k,()=>{id=null})}
addEventListener('keydown',e=>{if(!can()||document.querySelector('.ov:not([hidden])'))return;const k=e.key,f=e.shiftKey?.0007:.006;
 if(k==='ArrowLeft')nudge(-f);else if(k==='ArrowRight')nudge(f);else if(k==='ArrowDown')setPower(power+.05);else if(k==='ArrowUp')setPower(power-.05);else if(k==='Enter'&&(e.target===$('pow')||e.target===document.body)){wake();shoot()}else return;e.preventDefault()});
const openFrame=()=>{B.forEach(b=>b.t=0);rack();S.score=[0,0];S.turn=S.opener;S.phase='red';S.next=2;S.brk=0;S.vis=[];S.time=0;S.hand=true;S.over=false};
const greet=()=>{newTurn();plan=null;live=false;strike=0;ang=0;aimBest();setEye(false);view?.intro();setSpin(0);setPower(0);$('done').hidden=true;$('say').textContent=online&&!mine()?`${S.names[S.turn]} breaks. You will see their shot here.`:`${online?'You break':S.names[S.turn]+' breaks'}. Drag the white inside the D, then aim.`;toast(online&&mine()?'You break':`${S.names[S.turn]} to break`);paint();save();kick();badge()};
$('start').onclick=()=>{wake();shut();const n=[$('n1').value.trim()||'Player one',$('n2').value.trim()||'Player two'];if(n[0]===n[1])n[1]+=' 2';S=fresh(n,[+$('g1').value,+$('g2').value]);S.flags=[$('f1').value,$('f2').value];$('setup').hidden=true;view?.fit(true);openFrame();greet()};
$('next').onclick=()=>{S.opener=1-S.opener;openFrame();if(online)commit(S,snap());greet()};
const again=()=>{if(S&&!online){$('n1').value=S.names[0];$('n2').value=S.names[1];$('g1').value=S.guide[0];$('g2').value=S.guide[1]}$('pause').hidden=$('done').hidden=true;$('setup').hidden=false;tab(online||!S?2:1);lobby()};
$('fresh').onclick=$('fresh2').onclick=again;
$('menu').onclick=()=>{if(!S||live||strike>0)return;
 $('pinfo').textContent=`${remaining()} points left on the table.`;$('give').textContent=online?'Concede this frame':`${S.names[S.turn]} concedes this frame`;$('give').disabled=!mine()||S.over;$('pause').hidden=false;$('back').focus()};
$('cam').onclick=()=>{if(!S||live||S.over||strike>0)return;setEye(false);if(online)myView=myView?0:1;else S.view[S.turn]=S.view[S.turn]?0:1;paint();save();kick()};
$('back').onclick=()=>$('pause').hidden=true;
const phoneTab=ios=>{$('ha').setAttribute('aria-selected',!ios);$('hi').setAttribute('aria-selected',ios);$('sa').hidden=ios;$('si').hidden=!ios};
$('ha').onclick=()=>phoneTab(false);$('hi').onclick=()=>phoneTab(true);
// Android can install in one tap; elsewhere show the steps
let ask=null;const HS=[...document.querySelectorAll('.hs')],inApp=()=>matchMedia('(display-mode:standalone),(display-mode:fullscreen)').matches||navigator.standalone===true;
const hsPaint=()=>HS.forEach(b=>b.hidden=inApp());hsPaint();
addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask=e});addEventListener('appinstalled',()=>{ask=null;HS.forEach(b=>b.hidden=true)});
$('glink').value=location.href.split('#')[0];
for(const b of HS)b.onclick=async()=>{if(ask){const a=ask;ask=null;a.prompt();try{await a.userChoice}catch{}return}phoneTab(/iPhone|iPad|iPod/.test(navigator.userAgent));$('home').hidden=false;$('hclose').focus({preventScroll:true})};
$('hclose').onclick=()=>$('home').hidden=true;
$('gcopy').onclick=async()=>{const b=$('gcopy'),i=$('glink');try{await navigator.clipboard.writeText(i.value);b.textContent='Link copied'}catch{i.focus();i.select();b.textContent='Press and hold the link to copy'}setTimeout(()=>b.textContent='Copy game link',2500)};
$('give').onclick=()=>{$('pause').hidden=true;if(!can())return;const why=`${S.names[S.turn]} conceded.`;win(S,1-S.turn);if(online)commit(S,snap(),null,why);showEnd(why);paint();save();kick();badge()};
$('gfx').onclick=()=>{gfx=1-gfx;done=false;was=0;run=0;avg=0;gfxText();try{localStorage.setItem('snooker-gfx',gfx)}catch{}view?.rich(!!gfx)};gfxText();if(view&&lvl)view.setSharp(SHARP[lvl]);
$('aims').onclick=()=>{aimSp=(aimSp+1)%3;aimText();if(S)save()};



// ---------- two phones ----------
// Each match is one small record in a Firebase Realtime Database, stored under its code:
//   m/CODE   = {r: revision, d: the match as JSON text, t: server time}
//   l/CODE/a = player one's live aim and "I am here" time, l/CODE/b = player two's
// The database rules only accept a higher revision, so two phones can never overwrite each other's shots.
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',DB=String(window.SNOOKER_DB||'').trim().replace(/\/+$/,''),hasDB=/^https?:\/\/[^/]+$/.test(DB);
let ready=false,failed='',wants=false,writing=false,dirty=false,pend=0,off=0,peerT=0,streams=[],opened=0;
const num=x=>typeof x==='number'&&isFinite(x),okB=b=>Array.isArray(b)&&b.length===B.length&&b.every(q=>Array.isArray(q)&&num(q[0])&&num(q[1])&&Math.abs(q[0])<12&&Math.abs(q[1])<12);
const two=a=>Array.isArray(a)&&a.length===2&&a.every(num);
const clean=d=>{try{d=JSON.parse(JSON.stringify(d));if(!num(d.rev)||!Array.isArray(d.seats)||!d.seats[0])return null;
 d.seats=d.seats.slice(0,2).map(p=>p&&{id:String(p.id).slice(0,20),name:String(p.name||'Player').slice(0,14),guide:p.guide?1:0,flag:/^[a-z]{2,3}$/.test(p.flag)?p.flag:''});d.k=String(d.k||'');
 if(d.seats[1]){const q=d.S;if(!q||!two(q.score)||!two(q.frames)||!two(q.hi)||![0,1].includes(q.turn)||!['red','colour','clear'].includes(q.phase)||!num(q.next)||!num(q.brk)||!okB(d.b))return null;
  q.time=num(q.time)?Math.max(0,Math.min(360000,q.time)):0;q.vis=Array.isArray(q.vis)?q.vis.filter(v=>Number.isInteger(v)&&v>0&&v<8).slice(-20):[];q.names=d.seats.map(p=>p.name);q.guide=d.seats.map(p=>p.guide);q.view=[1,1];if(d.shot&&!(okB(d.shot.b)&&num(d.shot.a)&&num(d.shot.p)&&num(d.shot.s)&&num(d.shot.u)&&num(d.shot.w)&&num(d.shot.e)&&Math.abs(d.shot.u)<45&&Math.abs(d.shot.w)<45))d.shot=null;
  if(d.g!==2){d.b=widen(d.b);d.shot=null;d.g=2}}
 d.msg=String(d.msg||'').slice(0,160);return d}catch{return null}};
const newer=(a,b)=>!b||a.rev>b.rev||(a.rev===b.rev&&a.k<b.k);
// weak mobile signal can leave a request hanging, so give up after a while and let the caller retry
const late=ms=>{const a=new AbortController();setTimeout(()=>a.abort(),ms);return a.signal};
const put=(p,v,keepalive=false)=>fetch(`${DB}/${p}.json`,{method:'PUT',body:JSON.stringify(v),keepalive,signal:late(9000)}),NOW={'.sv':'timestamp'},wait=ms=>new Promise(r=>setTimeout(r,ms));
const unpack=v=>{try{return v&&typeof v.d==='string'?clean(JSON.parse(v.d)):null}catch{return null}};
const noteSync=()=>{const n=$('note'),bad=online&&pend&&Date.now()-pend>2500;n.hidden=!bad;if(bad)n.textContent='No connection. Your shot will be sent when you are back online.'};
// keeps trying until the match record is saved, or the server says someone else got there first
const write=async()=>{if(writing){dirty=true;return}writing=true;pend=pend||Date.now();let back=1000;
 while(D&&code&&online){dirty=false;const d=D,c=code;let q=null;try{q=await put('m/'+c,{r:d.rev,d:JSON.stringify(d),t:NOW})}catch{}
  if(c!==code)break;if(q?.ok){if(D!==d||dirty)continue;break}
  if(q&&(q.status===401||q.status===403)){let now=null;try{now=unpack(await(await fetch(`${DB}/m/${c}.json`,{signal:late(9000)})).json())}catch{}
   if(!now){failed='The match service refused this match. Check the database rules in the README.';lobby();break}
   if(now.rev===d.rev&&now.k===d.k)break;if(now.rev>=d.rev){force(now);break}}
  await wait(back);back=Math.min(15000,back*1.7)}
 writing=false;pend=0;noteSync()};
const force=d=>{remote=d;queue=[];const i=d.seats.findIndex(p=>p?.id===myId);if(i<0){out();return}seat=i;D=d;if(d.seats[1])show(d)};
const out=()=>{leave();$('done').hidden=$('pause').hidden=true;$('setup').hidden=false;tab(2);lobby()};
const push=d=>{D=remote=d;write();save()};
const commit=(st,b,sh,msg)=>push({g:2,rev:Math.max(D?.rev||0,remote?.rev||0)+1,k:Math.random().toString(36).slice(2,8),seats:D.seats,S:st,b,shot:sh||null,msg:sh?sh.msg:msg||''});
const leave=()=>{online=false;seat=-1;wants=false;queue=[];peerOn=false;badge()};
const sit=(d,i)=>{online=true;seat=i;wants=false;D=remote=d;const p=d.seats[i];$('me').value=p.name;recall(d);beat();$('setup').hidden=true;view?.fit(true);show(d)};
const me=()=>{const name=$('me').value.trim()||'Player';try{localStorage.setItem('snooker-name',name)}catch{}return{id:myId,name,guide:+$('gm').value,flag:myFlag()}};
const recents=()=>{try{const a=JSON.parse(localStorage.getItem('snooker-recent'));return Array.isArray(a)?a.filter(q=>q&&okCode(q.c)).slice(0,4):[]}catch{return[]}};
const recall=d=>{if(!d?.seats[1])return;try{localStorage.setItem('snooker-recent',JSON.stringify([{c:code,n:d.seats.map(p=>p.name).join(' and ')},...recents().filter(q=>q.c!==code)].slice(0,4)))}catch{}};
const okCode=c=>typeof c==='string'&&/^[A-HJ-NP-Z2-9]{6}$/.test(c),tidy=c=>String(c).toUpperCase().replace(/[^A-Z0-9]/g,'');
const create=async()=>{shut();const p=me();failed='';$('net').textContent='Creating your match…';$('nacts').textContent='';
 for(let n=0;n<4;n++){const c=[...crypto.getRandomValues(new Uint8Array(6))].map(b=>ABC[b&31]).join(''),d={rev:1,k:Math.random().toString(36).slice(2,8),seats:[p,null],S:null,b:null,shot:null,msg:''};let q=null;
  try{q=await put('m/'+c,{r:1,d:JSON.stringify(d),t:NOW})}catch{failed='Could not reach the match service. Check your internet and try again.';break}
  if(q.ok){code=c;online=true;seat=0;D=remote=d;S=null;ready=true;save();stream();lobby();return}
  if(q.status!==401&&q.status!==403){failed='The match service is not answering. Try again in a minute.';break}
  failed='The match service refused this match. Check the database rules in the README.'}
 lobby()};
const enter=c=>{c=tidy(c);failed='';if(!okCode(c)){failed='A match code has 6 letters and numbers, without I, O, 0 or 1.';lobby();return}shut();code=c;ready=false;lobby();stream()};
const join=d=>{const p=me();if(p.name===d.seats[0].name)p.name=(p.name.slice(0,12)+' 2');D=remote=d;online=true;seat=1;wants=false;const seats=[d.seats[0],p];D={...d,seats};recall(D);S=fresh(seats.map(p=>p.name),seats.map(p=>p.guide));openFrame();commit(S,snap());$('setup').hidden=true;view?.fit(true);greet()};
const restart=()=>{const f=D.seats;S=fresh(f.map(p=>p.name),f.map(p=>p.guide));openFrame();commit(S,snap());$('setup').hidden=true;view?.fit(true);greet()};
// show a match as it stands, without replaying anything
const show=d=>{newTurn();plan=null;live=false;strike=0;S=d.S;lay(d.b);B.forEach(b=>{if(!b.on)b.t=0});setSpin(0);setPower(0);rp=0;aimBest();if(S.over)showEnd(d.msg);else $('done').hidden=true;
 $('say').textContent=(d.msg?d.msg+' ':'')+(S.over?'':mine()?`Your turn.${S.hand?' Drag the white inside the D.':''}`:`Waiting for ${S.names[S.turn]}.`);paint();save();kick();badge()};
const take=raw=>{const d=clean(raw);if(!d||!newer(d,remote))return;remote=d;
 if(!online){lobby();return}queue.push(d);next2()};
const next2=()=>{if(live||strike>0||!queue.length)return;const jump=queue.length>1,d=queue.pop();queue=[];const had=D;
 const i=d.seats.findIndex(p=>p?.id===myId);
 if(i<0){out();return}
 if(!d.seats[1]){D=d;return}
 const first=!had?.seats[1];D=d;seat=i;
 if(first){recall(d);beat();$('setup').hidden=true;wants=false;view?.fit(true);S=d.S;lay(d.b);greet();return}
 if(d.shot&&!jump&&d.rev===had.rev+1){$('pause').hidden=$('done').hidden=true;S={...had.S,hand:false};lay(d.shot.b);ang=d.shot.a;go=Math.min(1,Math.max(0,d.shot.p));setSpin(d.shot.s,d.shot.e);hit0={u:d.shot.u,w:d.shot.w,s:d.shot.s,e:d.shot.e};rp=0;plan={S:d.S,b:d.b,msg:d.msg,foul:d.shot.foul|0,tie:!!d.shot.tie,was:d.shot.was|0};swing();return}
 const newFrame=!d.S.over&&!d.S.score[0]&&!d.S.score[1]&&d.S.hand&&!d.shot;if(newFrame){S=d.S;lay(d.b);greet()}else show(d)};
// live aim and presence
let beating=false,again2=false;
const beat=async()=>{if(!online||!code||seat<0||document.hidden)return;if(beating){again2=true;return}beating=true;try{const q=await put(`l/${code}/${'ab'[seat]}`,{t:NOW,a:lastAim||''});if(q.ok){const v=await q.json();if(num(v?.t))off=v.t-Date.now()}}catch{}beating=false;if(again2){again2=false;beat()}};
const here=()=>{const on=online&&peerT>0&&Date.now()+off-peerT<30000;if(on!==peerOn){peerOn=on;if(S&&online)paint()}noteSync()};
const seen=v=>{if(!v||!online)return;peerT=num(v.t)?v.t:0;here();let a=null;try{a=JSON.parse(v.a)}catch{}
 if(Array.isArray(a)&&a.length===5&&a.every(num)&&a[0]===D?.rev&&S&&!live&&strike<=0&&!mine()&&!S.over){ang=a[1];if(S.hand){const w=inD(a[2],a[3]);cue.x=w[0];cue.z=w[1]}rp=Math.max(0,Math.min(1,a[4]));kick()}};
const tab=n=>{$('t2').setAttribute('aria-selected',n===2);$('t1').setAttribute('aria-selected',n===1);$('far').hidden=$('nacts').hidden=n!==2;$('near').hidden=$('oacts').hidden=n!==1};
$('t1').onclick=()=>tab(1);$('t2').onclick=()=>tab(2);
const lobby=()=>{const box=$('nacts'),m=remote,rec=$('recent');box.textContent=rec.textContent='';const add=(t,f,y,to=box)=>{const b=document.createElement('button');b.type='button';b.textContent=t;if(y)b.className='y';b.onclick=()=>{wake();f(b)};to.append(b)};
 const say=t=>$('net').textContent=t,other=()=>{shut();lobby()};
 const waiting=!!(code&&ready&&m&&!m.seats[1]&&m.seats[0].id===myId);$('codebox').hidden=!(code&&m);$('codeb').textContent=code;$('joinrow').hidden=!hasDB||!!code;
 if(!hasDB){say('Two-phone play is not set up yet. Add the database address to config.js (see the README). One phone works now.');return}
 if(!code){say(failed||'Create a match and send your partner the code, or enter theirs.');add('Create match',create,1);for(const q of recents())add(`${q.n}, ${q.c}`,()=>enter(q.c),0,rec);return}
 if(!ready||!m){say(failed||`Looking for match ${code}…`);add('Cancel',other);return}
 if(waiting){online=true;seat=0;D=m;say(`${m.seats[0].name}, send this code to your partner. The match starts when they join.`);add('Send invite',invite,1);add('Cancel',other);return}
 const at=m.seats.findIndex(p=>p?.id===myId);
 if(!m.seats[1]){say(`${m.seats[0].name} is waiting to play. Type your name, then join.`);add(`Join ${m.seats[0].name}`,()=>join(m),1);add('Cancel',other);return}
 if(at>=0){say(`Your match: ${m.S.names[0]} ${m.S.frames[0]}, ${m.S.names[1]} ${m.S.frames[1]} in frames.`);add('Continue match',()=>sit(m,at),1);add('Start again from 0',()=>{online=true;seat=at;D=m;restart()});add('Different match',other);return}
 say(`${m.S.names[0]} and ${m.S.names[1]} are playing this match. If one of them is you on a new phone or in the new app, tap your name.`);
 m.seats.forEach((p,i)=>add(`I am ${p.name}`,()=>{const seats=m.seats.map((q,j)=>j===i?{...q,id:myId}:q);online=true;seat=i;D={...m,seats};commit(m.S,m.b,null,m.msg);sit(D,i)}));add('Different match',other)};
const invite=async b=>{const url=location.href.split('#')[0]+'#'+code,text=`Play snooker with me. Match code: ${code}`;try{if(navigator.share){await navigator.share({title:'Snooker for two',text,url});return}}catch(e){if(e?.name==='AbortError')return}
 try{await navigator.clipboard.writeText(text+' '+url);b.textContent='Invite copied'}catch{b.textContent='Copy the code above'}setTimeout(()=>b.textContent='Send invite',2500)};
$('joinrow').onsubmit=e=>{e.preventDefault();wake();enter($('ci').value)};

// ---------- connection ----------
const hush=()=>{streams.forEach(e=>e.close());streams=[]};
const shut=()=>{hush();if(online)leave();code='';remote=D=null;ready=false;failed='';peerT=0;save()};
// Firebase sends a "put" event with the whole record first, then one for every change
const stream=()=>{hush();if(!code||!hasDB||document.hidden)return;opened=Date.now();const c=code,listen=(p,f)=>{const e=new EventSource(`${DB}/${p}.json`);streams.push(e);
  e.addEventListener('put',q=>{if(c!==code)return;let v;try{v=JSON.parse(q.data)}catch{return}f(v.path,v.data)});
  e.addEventListener('cancel',()=>{if(c===code&&!ready){failed='The match service refused this code. Check the database rules in the README.';lobby()}});
  e.onerror=()=>{if(c!==code)return;if(!ready&&!failed){failed='Cannot reach the match service. Still trying…';lobby()}if(e.readyState===2)setTimeout(()=>{if(streams.includes(e))stream()},3000)}};
 listen('m/'+c,(p,v)=>{if(p!=='/')return;const d=unpack(v);
  if(!d){if(ready)return;const t=c;shut();failed=`There is no match with the code ${t}. Check it with your partner.`;lobby();return}
  const first=!ready;ready=true;failed='';
  if(online&&D&&d.rev===D.rev&&d.k!==D.k){force(d);return} // the server's copy wins a tie
if(first&&online&&D&&D.rev>d.rev){write();return}take(d);if(!online||first)lobby();beat()});
 listen('l/'+c,(p,v)=>{if(!online)return;const k='ab'[1-seat];if(p==='/')seen(v?.[k]);else if(p==='/'+k)seen(v)})};
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(online&&code&&seat>=0)put(`l/${code}/${'ab'[seat]}`,{t:0,a:''},true).catch(()=>{});hush()}else stream()});
addEventListener('online',()=>{stream();if(pend)write()});
setInterval(beat,12000);setInterval(here,3000);
const fromHash=()=>{const c=tidy(location.hash.slice(1));if(!okCode(c))return false;history.replaceState(null,'',location.href.split('#')[0]);if(c===code&&online)return true;$('pause').hidden=$('done').hidden=$('home').hidden=true;$('setup').hidden=false;tab(2);enter(c);return true};
addEventListener('hashchange',fromHash);
$('snd').onclick=()=>{sound=!sound;if(sound)wake();else if(rollGain)rollGain.gain.value=0;$('snd').textContent=`Sound: ${sound?'on':'off'}`;if(S)save()};

for(const id of['say','tip']){const e=$(id);let t=0;const wakeUp=()=>{e.classList.remove('gone');clearTimeout(t);t=setTimeout(()=>e.classList.add('gone'),/Drag/.test(e.textContent)?6500:3800)};new MutationObserver(m=>{if(m.some(q=>q.type==='childList'||q.attributeName==='hidden'))wakeUp()}).observe(e,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['hidden']});wakeUp()}
// hide the browser's own bars where the phone allows it
{const f=$('full'),d=document,el=d.documentElement,can=()=>!!el.requestFullscreen&&d.fullscreenEnabled&&!matchMedia('(display-mode:standalone),(display-mode:fullscreen)').matches,set=()=>f.hidden=!can()||!!d.fullscreenElement;set();f.onclick=()=>el.requestFullscreen({navigationUI:'hide'}).catch(()=>{f.hidden=true});d.addEventListener('fullscreenchange',set)}

// ---------- start, or pick up the saved match ----------
rack();
try{const d=JSON.parse(localStorage.getItem(KEY));if(d){if(d.v!==2&&d.b?.length===B.length)d.b=widen(d.b);if([0,1,2].includes(d.aimSp))aimSp=d.aimSp;aimText();sound=d.sound!==false;$('snd').textContent=`Sound: ${sound?'on':'off'}`}
 const m=d?.online&&okCode(d.code)&&clean(d.D);
 if(m){code=d.code;myView=d.myView??1;const i=m.seats.findIndex(p=>p?.id===myId);if(i>=0){remote=D=m;online=true;seat=i;if(m.seats[1]){$('setup').hidden=true;show(m)}}else code=''}
 else if(d?.S&&!d.online&&d.b?.length===B.length){S=d.S;S.view=S.view||[1,1];lay(d.b);$('setup').hidden=true;aimBest();if(S.over)showEnd('');else $('say').textContent=`Match resumed. ${S.names[S.turn]} to play.`;paint()}
}catch{}
try{$('me').value=$('me').value||localStorage.getItem('snooker-name')||''}catch{}
if(!fromHash()){lobby();stream()}
if(view){view.fit();const ro=new ResizeObserver(()=>{orient();view.fit()});ro.observe(document.body);ro.observe($('stage'));document.addEventListener('visibilitychange',kick);cv.addEventListener('webglcontextlost',e=>e.preventDefault());cv.addEventListener('webglcontextrestored',kick)}
kick();
}
