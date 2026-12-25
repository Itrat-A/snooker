{
const $=i=>document.getElementById(i);
const R=.22,HL=9.9,HW=4.95,CU=.42,BX=-5.813,DR=1.62,TOP=34; // ball radius, half length, half width, cushion depth, baulk line, D radius, top speed
const JC=.52,JM=.46,KR=.14; // half-openings of the corner and middle pockets, and how round the cushion ends are
const NAME=['white','red','yellow','green','brown','blue','pink','black'],COL=['#fbf5e4','#c50f26','#f7c600','#0c8f48','#7b3d12','#1c5fd6','#f58fb2','#141216'];
const SPOT={2:[BX,DR],3:[BX,-DR],4:[BX,0],5:[0,0],6:[HL/2,0],7:[8.1,0]};
const B=[0,1,1,1,1,1,1,2,3,4,5,6,7].map(v=>({v,x:0,z:0,u:0,w:0,a:0,c:0,s:0,on:1,t:0})) /* position x,z; speed u,w; spin about the x, z and upright axes: a,c,s */;
const cue=B[0],KEY='snooker-two-v1';
let S=null,sound=true,left=false;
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
const PK=[];for(const s of[-1,1]){for(const x of[-1,1])PK.push([x*(HL+.12),s*(HW+.12),.46]);PK.push([0,s*(HW+.26),.4])}
// rounded cushion ends beside each pocket: a ball can rattle off these
const KN=[];for(const x of[-1,1])for(const z of[-1,1])KN.push([x*(JM+KR),z*(HW+KR)],[x*(HL-JC-KR),z*(HW+KR)],[x*(HL+KR),z*(HW-JC-KR)]);
let live=false,shot=null,spin=0,side=0,noises=[],hit0=null;
const still=b=>{b.u=b.w=b.a=b.c=b.s=0};
const snap=()=>B.map(b=>[+b.x.toFixed(5),+b.z.toFixed(5),b.on?1:0]),lay=b=>b.forEach((q,i)=>{const o=B[i];o.x=q[0];o.z=q[1];still(o);if(q[2]||o.on)o.t=0;o.on=q[2]});
const SLIDE=10,ROLL=1.1,TWIST=9;
// h: speed along x and z, then top/back spin and side spin from -1 to 1
const strikeCue=h=>{const v=Math.sqrt(h.u*h.u+h.w*h.w),k=1.4/R;cue.u=h.u;cue.w=h.w;cue.a=k*h.s*h.w;cue.c=-k*h.s*h.u;cue.s=k*h.e*v};
const rail=(b,ax,sg)=>{ // ax 0: end cushion, 1: side cushion; sg: which one
 const n=(ax?b.w:b.u)*sg;if(n<=0)return;const e=Math.max(.6,.86-.009*n),J=1+e;
 // grip between ball and cushion turns side spin into a change of angle
 const slip=ax?b.u+b.s*sg*R:b.w-b.s*sg*R,lim=.18*J*n,j=-Math.max(-lim,Math.min(lim,slip*2/7));
 if(ax){b.w=-e*n*sg;b.u+=j;b.s+=2.5*sg*j/R;b.a*=-.17;b.c*=.8}else{b.u=-e*n*sg;b.w+=j;b.s-=2.5*sg*j/R;b.c*=-.17;b.a*=.8}
 if(n>.6)noises.push(['rail',n/26])};
const pocket=(b,p)=>{b.on=0;b.t=1;b.pk=p;still(b);noises.push(['pot',.6]);if(b===cue)shot.white=true;else shot.pots.push(b.v)};
const step=d=>{let mv=false;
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
  for(const k of KN){const x=b.x-k[0],z=b.z-k[1],q=x*x+z*z,m=R+KR;if(q>=m*m||!q)continue;const l=Math.sqrt(q),nx=x/l,nz=z/l,v=b.u*nx+b.w*nz;b.x=k[0]+nx*m;b.z=k[1]+nz*m;if(v<0){b.u-=1.72*v*nx;b.w-=1.72*v*nz;b.a*=.4;b.c*=.4;if(v<-.6)noises.push(['rail',-v/26])}}}
 for(let i=0;i<B.length;i++)for(let j=i+1;j<B.length;j++){const a=B[i],b=B[j];if(!a.on||!b.on)continue;let x=b.x-a.x,z=b.z-a.z;if(x>2*R||x<-2*R||z>2*R||z<-2*R)continue;const q=Math.sqrt(x*x+z*z);if(q>=2*R||!q)continue;
  x/=q;z/=q;const o=(2*R-q)/2;a.x-=x*o;a.z-=z*o;b.x+=x*o;b.z+=z*o;const c=(a.u-b.u)*x+(a.w-b.w)*z;
  // the balls swap speed but keep their spin, which is what makes the white follow through or screw back
  if(c>0){if(a===cue&&!shot.first)shot.first=b.v;const k=c*.98;a.u-=k*x;a.w-=k*z;b.u+=k*x;b.w+=k*z;mv=true;noises.push(['ball',c/24])}}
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
const rack=()=>{let k=1;for(let r=0;r<3;r++)for(let j=0;j<=r;j++){const b=B[k++];b.x=SPOT[6][0]+2*R+.03+r*R*1.75;b.z=(j-r/2)*R*2.02}
 B.forEach(b=>{b.on=1;b.t=0;still(b);if(b.v>1)[b.x,b.z]=SPOT[b.v]});placeWhite()};
const simulate=()=>{let n=0;while(step(1/300)&&n++<15000);};

// ---------- scene ----------
const TAU=Math.PI*2,wrap=a=>((a+Math.PI)%TAU+TAU)%TAU-Math.PI;
const cv=$('cv');const PACE=1.15;let tiltUp=.3,held=null,ang=0,power=0,view=null;
let R3=null;try{R3=new THREE.WebGLRenderer({canvas:cv,alpha:true,antialias:true})}catch{}
if(R3)view=(()=>{
const T=THREE,lin=h=>new T.Color(h).convertSRGBToLinear();
R3.outputEncoding=T.sRGBEncoding;R3.toneMapping=T.ACESFilmicToneMapping;R3.toneMappingExposure=.76;R3.shadowMap.enabled=true;R3.shadowMap.type=T.PCFSoftShadowMap;
const sc=new T.Scene(),cam=new T.PerspectiveCamera(26,1,.1,200);
{const e=new T.Scene();e.background=lin('#3a1420');for(const x of[-5,0,5]){const m=new T.Mesh(new T.BoxGeometry(3,.1,1.6),new T.MeshBasicMaterial({color:new T.Color(9,8.4,7)}));m.position.set(x,6,0);e.add(m)}
const f=new T.Mesh(new T.PlaneGeometry(30,30),new T.MeshBasicMaterial({color:lin('#0a5a38')}));f.rotation.x=-Math.PI/2;f.position.y=-2;e.add(f);sc.environment=new T.PMREMGenerator(R3).fromScene(e,.015).texture}
const small=Math.min(innerWidth,innerHeight)<620,lamp=new T.SpotLight(0xfff1d8,1.75,60,.6,.7,0);lamp.position.set(1,22,-1.6);lamp.castShadow=true;lamp.shadow.mapSize.set(2048,2048);lamp.shadow.radius=4;lamp.shadow.camera.near=15;lamp.shadow.camera.far=32;lamp.shadow.bias=-.0004;sc.add(lamp);
const add=(g,m,x,y,z,sh)=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);o.receiveShadow=true;o.castShadow=!!sh;sc.add(o);return o};
const tex=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.encoding=T.sRGBEncoding;t.anisotropy=8;return t};
const I=HL+CU,J=HW+CU,cloth=tex(2048,1024,(g,w,h)=>{const X=x=>(x+I)/(2*I)*w,Z=z=>(z+J)/(2*J)*h,k=w/(2*I);g.fillStyle='#0b7b48';g.fillRect(0,0,w,h);
// woven baize with a nap running up the table
for(let i=0;i<90000;i++){g.fillStyle=i&1?'#ffffff0d':'#00000012';g.fillRect(Math.random()*w,Math.random()*h,2+Math.random()*5,1)}
for(let i=0;i<70;i++){const x=Math.random()*w,y=Math.random()*h,q=g.createRadialGradient(x,y,0,x,y,160);q.addColorStop(0,i&1?'#ffffff08':'#0000000a');q.addColorStop(1,'#0000');g.fillStyle=q;g.fillRect(x-160,y-160,320,320)}
g.strokeStyle='#ffffffa8';g.lineWidth=.045*k;g.beginPath();g.moveTo(X(BX),Z(-HW));g.lineTo(X(BX),Z(HW));g.stroke();g.beginPath();g.arc(X(BX),Z(0),DR*k,Math.PI/2,Math.PI*1.5);g.stroke();
g.fillStyle='#06351fcc';for(const v in SPOT){g.beginPath();g.arc(X(SPOT[v][0]),Z(SPOT[v][1]),.055*k,0,7);g.fill()}});
add(new T.PlaneGeometry(2*I,2*J),new T.MeshStandardMaterial({map:cloth,roughness:.96,envMapIntensity:.3}),0,0,0).rotation.x=-Math.PI/2;
// flat shapes are drawn in x,z and turned to lie on the table; top is their height
const slab=(shape,depth,bevel,mat,top)=>{const m=add(new T.ExtrudeGeometry(shape,{depth:depth-2*bevel,bevelSize:bevel,bevelThickness:bevel,bevelSegments:4,curveSegments:28}),mat,0,top-bevel,0,1);m.rotation.x=Math.PI/2;return m};
const cush=new T.MeshStandardMaterial({color:lin('#0a7343'),roughness:.92,envMapIntensity:.3}),poly=p=>{const s=new T.Shape();p.forEach((q,i)=>i?s.lineTo(...q):s.moveTo(...q));s.closePath();return s},bv=.05;
for(const s of[-1,1]){for(const x of[-1,1])slab(poly([[x*(JM+bv+.02),s*(HW+bv)],[x*(HL-JC-bv-.02),s*(HW+bv)],[x*(HL-JC+.12),s*(J+.02)],[x*(JM+bv),s*(J+.02)]]),.33,bv,cush,.33);
 slab(poly([[s*(HL+bv),-(HW-JC-bv-.02)],[s*(HL+bv),HW-JC-bv-.02],[s*(I+.02),HW-JC+.12],[s*(I+.02),-(HW-JC+.12)]]),.33,bv,cush,.33)}
// each pocket is a hole cut into the frame: centre, radius and the arc that bites into the wood
const HO=[],rc=.56,rm=.48,dc=Math.sqrt(rc*rc-.3*.3),t1=Math.atan2(.3,dc),t2=Math.atan2(.16,Math.sqrt(rm*rm-.16*.16)),PI=Math.PI,cx=HL+.12,cz=HW+.12;
HO.push([cx,-cz,rc,-PI+t1,PI/2-t1],[cx,cz,rc,-PI/2+t1,PI-t1],[0,HW+.26,rm,t2,PI-t2],[-cx,cz,rc,t1,PI*1.5-t1],[-cx,-cz,rc,PI/2+t1,2*PI-t1],[0,-HW-.26,rm,PI+t2,2*PI-t2]);
const grain=tex(1024,256,(g,w,h)=>{g.fillStyle='#5a2010';g.fillRect(0,0,w,h);for(let i=0;i<420;i++){g.strokeStyle=i%3?'#2a0c0530':'#a4502a28';g.lineWidth=.5+Math.random()*2.2;const y=Math.random()*h;g.beginPath();g.moveTo(0,y);g.bezierCurveTo(w*.3,y+Math.random()*14-7,w*.6,y+Math.random()*14-7,w,y);g.stroke()}});grain.wrapS=grain.wrapT=T.RepeatWrapping;grain.repeat.set(.12,.45);
const OX=I+.78,OZ=J+.78,wood=new T.MeshPhysicalMaterial({map:grain,roughness:.4,clearcoat:1,clearcoatRoughness:.22,envMapIntensity:.5});
{const o=new T.Shape(),k=.55;o.moveTo(-OX+k,-OZ);o.lineTo(OX-k,-OZ);o.quadraticCurveTo(OX,-OZ,OX,-OZ+k);o.lineTo(OX,OZ-k);o.quadraticCurveTo(OX,OZ,OX-k,OZ);o.lineTo(-OX+k,OZ);o.quadraticCurveTo(-OX,OZ,-OX,OZ-k);o.lineTo(-OX,-OZ+k);o.quadraticCurveTo(-OX,-OZ,-OX+k,-OZ);
const i=new T.Path();for(const q of HO)i.absarc(q[0],q[1],q[2],q[3],q[4],false);i.closePath();o.holes.push(i);slab(o,.9,.06,wood,.42)}
const dark=new T.MeshStandardMaterial({color:lin('#120805'),roughness:.9,side:T.DoubleSide,envMapIntensity:.15}),brass=new T.MeshStandardMaterial({color:lin('#d3a04a'),metalness:1,roughness:.28}),hole=new T.MeshBasicMaterial({color:0x030102});
for(const q of HO){const len=q[4]-q[3];add(new T.CircleGeometry(q[2]-.05,44),hole,q[0],.008,q[1]).rotation.x=-PI/2;
 add(new T.CylinderGeometry(q[2]-.02,q[2]-.02,.42,40,1,true,PI/2-q[4],len),dark,q[0],.2,q[1]);
 const g=new T.Group(),m=new T.Mesh(new T.TorusGeometry(q[2]+.03,.055,10,44,len),brass);m.rotation.z=q[3];g.add(m);g.rotation.x=PI/2;g.position.set(q[0],.42,q[1]);sc.add(g)}
// the room: carpet, legs and lamps, seen from the player's side of the table
const room=new T.Group();sc.add(room);
{const f=document.createElement('canvas');f.width=f.height=512;const q=f.getContext('2d'),a=q.createRadialGradient(256,256,30,256,256,256);a.addColorStop(0,'#1d0510');a.addColorStop(.3,'#2f0a19');a.addColorStop(.62,'#5a1731');a.addColorStop(1,'#5a173100');q.fillStyle=a;q.fillRect(0,0,512,512);
const ft=new T.CanvasTexture(f);ft.encoding=T.sRGBEncoding;const m=new T.Mesh(new T.PlaneGeometry(92,74),new T.MeshBasicMaterial({map:ft,transparent:true,depthWrite:false,toneMapped:false}));m.rotation.x=-Math.PI/2;m.position.y=-4.6;m.renderOrder=-2;room.add(m);
const body=new T.Mesh(new T.BoxGeometry(HL*2+1.6,.8,HW*2+1.6),wood);body.position.y=-.85;room.add(body);
for(const x of[-1,-.34,.34,1])for(const z of[-1,1]){const l=new T.Mesh(new T.CylinderGeometry(.42,.24,3.6,20),wood);l.position.set(x*(HL-.4),-2.9,z*(HW-.3));room.add(l)}}
const lamps=new T.Group();sc.add(lamps);const shadeM=new T.MeshStandardMaterial({color:lin('#0d5a3a'),roughness:.4,side:T.DoubleSide,transparent:true}),glowM=new T.MeshBasicMaterial({color:0xfff0c8,transparent:true,toneMapped:false}),rodM=new T.MeshStandardMaterial({color:lin('#d9a441'),metalness:1,roughness:.3,transparent:true});
for(const x of[-6,0,6]){const a=new T.Mesh(new T.CylinderGeometry(.28,1.05,.75,36,1,true),shadeM),b=new T.Mesh(new T.CircleGeometry(.98,36),glowM),c=new T.Mesh(new T.CylinderGeometry(.03,.03,7,8),rodM);a.position.set(x,7,0);b.position.set(x,6.66,0);b.rotation.x=Math.PI/2;c.position.set(x,10.8,0);lamps.add(a,b,c)}
const geo=new T.SphereGeometry(R,40,28);for(const b of B)b.m=add(geo,new T.MeshPhysicalMaterial({color:lin(COL[b.v]),roughness:.2,clearcoat:1,clearcoatRoughness:.04,envMapIntensity:.9}),0,R,0,1);
// red dots on the white, so you can see it slide, roll and spin
const dots=tex(512,256,(g,w,h)=>{g.fillStyle=COL[0];g.fillRect(0,0,w,h);g.fillStyle='#c81a30';for(let i=0;i<4;i++){g.beginPath();g.arc(w*(i+.5)/4,h/2,13,0,7);g.fill()}g.fillRect(0,0,w,13);g.fillRect(0,h-13,w,13)});
cue.m.material.color.set(0xffffff);cue.m.material.map=dots;
const wv=new T.Vector3(),wq=new T.Quaternion();
const flat=(g,o)=>{const m=new T.Mesh(g,new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:o,depthWrite:false}));m.rotation.x=-Math.PI/2;const h=new T.Group();h.add(m);h.position.y=.025;sc.add(h);return h};
const bar=()=>flat(new T.PlaneGeometry(1,.045).translate(.5,0,0),.85),L1=bar(),L2=bar(),L3=bar(),ring=flat(new T.RingGeometry(R*.82,R,40),.9);L3.children[0].material.opacity=.4;
const line=(h,x,z,a,l)=>{h.visible=l>.02;h.position.set(x,.025,z);h.rotation.y=-a;h.scale.x=Math.max(.02,l)};
const stick=new T.Group(),tilt=new T.Group();stick.add(tilt);sc.add(stick);tilt.rotation.z=-.17;
const part=(r1,r2,l,x,col)=>{const m=new T.Mesh(new T.CylinderGeometry(r1,r2,l,20),new T.MeshPhysicalMaterial({color:lin(col),roughness:.35,clearcoat:.8}));m.rotation.z=-Math.PI/2;m.position.x=x-l/2;m.castShadow=true;tilt.add(m)};
part(.04,.04,.06,0,'#3d86c6');part(.044,.044,.11,-.06,'#f4ead2');part(.044,.085,5.2,-.17,'#d79a4e');part(.085,.115,2.4,-5.37,'#2a0f0a');
const look=(aiming,pull,full)=>{stick.visible=aiming;for(const o of[L1,L2,L3,ring])o.visible=false;if(!aiming)return;
 const dx=Math.cos(ang),dz=Math.sin(ang);stick.position.set(cue.x,R,cue.z);stick.rotation.y=-ang;tilt.position.set(-(R+.1+pull),.03+Math.max(0,pull)*.17,0);
 let t=1e9,hit=null;for(const b of B){if(b===cue||!b.on)continue;const x=b.x-cue.x,z=b.z-cue.z,p=x*dx+z*dz,q=x*x+z*z-p*p;if(p<=0||q>=4*R*R)continue;const k=p-Math.sqrt(4*R*R-q);if(k<t){t=Math.max(0,k);hit=b}}
 for(const[p,v,m]of[[cue.x,dx,HL-R],[cue.z,dz,HW-R]])if(Math.abs(v)>1e-6){const k=(Math.sign(v)*m-p)/v;if(k<t){t=k;hit=null}}
 if(!full){line(L1,cue.x+dx*R,cue.z+dz*R,ang,Math.min(1.8,t-R));return}
 const gx=cue.x+dx*t,gz=cue.z+dz*t;line(L1,cue.x+dx*R,cue.z+dz*R,ang,t-2*R);ring.visible=true;ring.position.set(gx,.025,gz);
 if(hit){const ox=(hit.x-gx)/(2*R),oz=(hit.z-gz)/(2*R),cs=dx*ox+dz*oz;line(L2,hit.x+ox*R,hit.z+oz*R,Math.atan2(oz,ox),.5+2.6*cs);const px=dx-cs*ox,pz=dz-cs*oz,pl=Math.hypot(px,pz);if(pl>.08)line(L3,gx+px/pl*R,gz+pz/pl*R,Math.atan2(pz,px),1.5*pl)}};
let W=0,H=0,top=null;
let sharp=2;const fit=force=>{const r=$('stage').getBoundingClientRect(),w=Math.round(r.width),h=Math.round(r.height);if(!w||!h||(w===W&&h===H&&!force))return;W=w;H=h;R3.setPixelRatio(Math.min(devicePixelRatio||1,sharp));R3.setSize(W,H,false);
 const tall=W/H<1,up=tall?1.3:.86;cam.clearViewOffset();cam.fov=26;cam.aspect=1;cam.updateProjectionMatrix();
 const X=HL+CU+.84,Z=HW+CU+.84,P=[];for(const x of[-X,X])for(const z of[-Z,Z])for(const y of[-.42,.44])P.push(new T.Vector3(x,y,z));
 const D=64,pos=new T.Vector3(tall?-Math.cos(up)*D:0,Math.sin(up)*D,tall?0:Math.cos(up)*D);cam.position.copy(pos);cam.lookAt(0,0,0);cam.updateMatrixWorld();let x1=0,y0=1,y1=-1;for(const p of P){const v=p.clone().project(cam);x1=Math.max(x1,Math.abs(v.x));y0=Math.min(y0,v.y);y1=Math.max(y1,v.y)}
 const box=i=>$(i).getBoundingClientRect(),flat=H<=480,L=left,pw=box('pow').width+14,tp=flat?52:box('p1').bottom+54,bt=flat?6:H-box('pad').top+6;
 const lp=L?pw:flat?6:6,rp=L?6:pw,iw=W-lp-rp,ih=H-tp-bt,f=Math.min(iw/x1,ih/((y1-y0)/2));
 // the view is centred on the space the controls leave free
 top={pos,at:new T.Vector3(),fov:2*Math.atan(Math.tan(13*Math.PI/180)*H/f)*180/Math.PI,sx:(rp-lp)/2,sy:H/2-(tp+ih/2)-(y0+y1)/4*f,px:tall?(rp-lp)/4:0,py:flat?0:(bt-tp)/3};if(C.m<0)C.m=-1;kick()};
// C is the smoothed camera: m blends from overhead (0) to behind the cue (1), w pulls back while balls run
const C={m:-1,x:0,z:0,a:0,e:.35,w:0},calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const film=(d,o)=>{if(!top)return false;const snap=C.m<0||calm,k=(v,rate)=>snap?1:1-Math.exp(-d*rate),turn=wrap(o.a-C.a);
 let far=0;const go=(n,to,rate)=>{const x=(to-C[n])*k(0,rate);far=Math.max(far,Math.abs(to-C[n]-x));C[n]+=x};
 go('m',o.m,4.5);go('x',o.x,o.fast?30:4.5);go('z',o.z,o.fast?30:4.5);go('e',o.e,14);go('w',o.w,3);const t=turn*k(0,o.fast?22:4.5);far=Math.max(far,Math.abs(turn-t));C.a=wrap(C.a+t);
 const s=C.m*C.m*(3-2*C.m),dx=Math.cos(C.a),dz=Math.sin(C.a),q=W/H,tall=q<1,back=(tall?3.5:3.3)+C.w*2.4+C.e*1.1,h=(tall?1.05:.85)+C.e*5+C.w*2.6,ah=(tall?2.9:3.2)+C.w*2.4,pf=Math.max(40,Math.min(70,2*Math.atan(.36/q)*180/Math.PI));
 const P=new T.Vector3(C.x-dx*back,R+h,C.z-dz*back),A=new T.Vector3(C.x+dx*ah,-.1,C.z+dz*ah);
 cam.position.lerpVectors(top.pos,P,s);const at=new T.Vector3().lerpVectors(top.at,A,s);
 // overhead looks almost straight down, so keep the horizon level the whole way
 cam.up.set(0,1,0);cam.lookAt(at);cam.fov=top.fov+(pf-top.fov)*s;cam.aspect=W/H;cam.setViewOffset(W,H,top.sx+(top.px-top.sx)*s,top.sy+(top.py-top.sy)*s,W,H);cam.updateMatrixWorld();
 lamps.visible=s>.03;for(const m of[shadeM,glowM,rodM])m.opacity=s*s;room.visible=s>.03;
 return far>.0008};
const ray=new T.Raycaster(),pl=new T.Plane(new T.Vector3(0,1,0),-R),pt=new T.Vector3();
const right=new T.Vector3();
const view={ease:()=>{if(sharp>1.3){sharp=sharp>1.6?1.5:1.25;fit(true)}},fit,look,film,size:(x,z)=>{right.setFromMatrixColumn(cam.matrixWorld,0);const a=view.screen(x,z),b=view.screen(x+right.x*R,z+right.z*R);return Math.hypot(a[0]-b[0],a[1]-b[1])},at:e=>{const r=cv.getBoundingClientRect();ray.setFromCamera({x:(e.clientX-r.left)/r.width*2-1,y:1-(e.clientY-r.top)/r.height*2},cam);return ray.ray.intersectPlane(pl,pt)&&{x:pt.x,z:pt.z}},
 screen:(x,z)=>{const v=new T.Vector3(x,R,z).project(cam),r=cv.getBoundingClientRect();return[r.left+(v.x+1)/2*r.width,r.top+(1-v.y)/2*r.height]},
 draw:d=>{let busy=false;for(const b of B){if(b.on){b.m.visible=true;b.m.position.set(b.x,R,b.z);if(b===cue){wv.set(b.a,b.s,b.c);const w=wv.length();if(w>.01)b.m.quaternion.premultiply(wq.setFromAxisAngle(wv.divideScalar(w),w*d*PACE))}}else if(b.t>0){b.t-=d*3.6;const k=1-Math.max(0,b.t),q=Math.min(1,k*2);b.m.position.set(b.x+(b.pk[0]-b.x)*q,R-k*k*1.1,b.z+(b.pk[1]-b.z)*q);b.m.visible=b.t>0;busy=true}else b.m.visible=false}
 R3.render(sc,cam);return busy}};return view})();

// ---------- sound ----------
let ac=null,lastN=0;
const wake=()=>{if(!sound)return;try{ac=ac||new(window.AudioContext||window.webkitAudioContext)();if(ac.state==='suspended')ac.resume()}catch{}};
const play=()=>{const list=noises;noises=[];if(!ac||!sound||!list.length||performance.now()-lastN<22)return;lastN=performance.now();const[k,v]=list.sort((a,b)=>b[1]-a[1])[0],t=ac.currentTime,o=ac.createOscillator(),g=ac.createGain();
 o.type=k==='ball'?'triangle':'sine';o.frequency.setValueAtTime(k==='ball'?2100:k==='tip'?900:150,t);o.frequency.exponentialRampToValueAtTime(k==='ball'?900:k==='tip'?300:60,t+.06);g.gain.setValueAtTime(Math.min(.5,.05+v*.5),t);g.gain.exponentialRampToValueAtTime(.001,t+(k==='pot'?.28:.07));o.connect(g).connect(ac.destination);o.start(t);o.stop(t+.3)};

// ---------- screen ----------
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify({v:2,aimSp,S,sound,left,code,b:B.map(b=>[b.x,b.z,b.on]),online,D,myView}))}catch{}};
const paint=()=>{['p1','p2'].forEach((id,i)=>{const e=$(id);e.classList.toggle('on',S.turn===i&&!S.over);e.querySelector('b').textContent=S.names[i];e.querySelector('small').textContent=`Frames ${S.frames[i]}`;const dot=online&&i!==seat;e.querySelector('b').classList.toggle('dot',dot);e.querySelector('b').classList.toggle('off',dot&&!peerOn);e.querySelector('b').title=dot?peerOn?'Online now':'Not here right now':'';e.querySelector('output').textContent=S.score[i]});
 const on=S.phase==='red'?[1]:S.phase==='colour'?[2,3,4,5,6,7]:[S.next];$('on').innerHTML=on.map(v=>`<i style="--c:${COL[v]}"></i>`).join('');
 $('brk').textContent=S.brk?`Break ${S.brk}`:S.phase==='red'?'On red':S.phase==='colour'?'Any colour':`On ${NAME[S.next]}`;$('on').style.gridTemplateColumns=`repeat(${Math.min(on.length,6)},auto)`;
 $('cam').hidden=S.over||!view;$('cam').textContent=vw(S.turn)?'Overhead':'Behind cue';const off=live||S.over||!mine();$('cam').disabled=live||S.over;for(const i of['pow','pad'])$(i).setAttribute('aria-disabled',off);$('spin').disabled=off;document.body.classList.toggle('left',left)};
const setSpin=(s,e=0)=>{const l=Math.max(1,Math.sqrt(s*s+e*e));s/=l;e/=l;spin=Math.abs(s)<.1?0:s;side=Math.abs(e)<.1?0:e;$('spin').firstElementChild.style.transform=`translate(${side*20}px,${-spin*20}px)`;$('ball').firstElementChild.style.transform=`translate(${side*42}px,${-spin*42}px)`};
const openSpin=o=>{$('spinbox').hidden=!o;$('spin').setAttribute('aria-expanded',o)};
let tt=0;const toast=(big,sub)=>{const e=$('toast');e.textContent='';const b=document.createElement('b');b.textContent=big;e.append(b);if(sub)e.append(sub);e.classList.add('go');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('go'),1900)};
const setPower=p=>{power=Math.max(0,Math.min(1,p));const e=$('pow'),h=e.clientHeight,y=power*(h-60);e.style.setProperty('--h',h+'px');e.firstElementChild.style.height=(power?y+30:0)+'px';const k=e.querySelector('b');k.style.transform=`translateY(${y}px)`;k.textContent=power?Math.round(power*100)+'%':'Pull';e.querySelector('span').style.visibility=power>.62?'hidden':'';e.setAttribute('aria-valuenow',Math.round(power*100));kick()};
const firstHit=a=>{const dx=Math.cos(a),dz=Math.sin(a);let t=1e9,h=null;for(const b of B){if(b===cue||!b.on)continue;const x=b.x-cue.x,z=b.z-cue.z,p=x*dx+z*dz,q=x*x+z*z-p*p;if(p>0&&q<4*R*R){const k=p-Math.sqrt(4*R*R-q);if(k<t){t=k;h=b}}}return h};
const aimBest=()=>{const l=B.filter(b=>b!==cue&&b.on&&(S.phase==='red'?b.v===1:S.phase==='colour'?b.v>1:b.v===S.next)).sort((a,b)=>Math.hypot(a.x-cue.x,a.z-cue.z)-Math.hypot(b.x-cue.x,b.z-cue.z)),c=l.find(b=>l.includes(firstHit(Math.atan2(b.z-cue.z,b.x-cue.x))))||l[0];if(c)ang=Math.atan2(c.z-cue.z,c.x-cue.x)};
const win=(n,w)=>{n.over=true;n.frames[w]++;n.won=w};
const showEnd=why=>{const w=S.won??0;$('dt').textContent=`${S.names[w]} wins the frame`;$('dinfo').textContent=`${why?why+' ':''}Score ${S.score[0]} to ${S.score[1]}. Frames: ${S.names[0]} ${S.frames[0]}, ${S.names[1]} ${S.frames[1]}. Best breaks this match: ${S.hi[0]} and ${S.hi[1]}.`;$('done').hidden=false};
const resolve=h=>{const keep=B.map(b=>({...b}));shot={first:0,pots:[],white:false};strikeCue(h);simulate();
 const r=judge(S,shot,redsLeft()),n=r.n;n.frames=[...n.frames];r.back.sort((a,b)=>b-a).forEach(respot);if(r.tie){respot(7);n.turn=Math.random()<.5?0:1}if(n.hand)placeWhite();if(r.end)win(n,n.score[0]>n.score[1]?0:1);
 const out={S:n,b:snap(),msg:r.msg,foul:r.foul,tie:r.tie,was:S.turn};keep.forEach((k,i)=>Object.assign(B[i],k));noises=[];return out};
const settle=()=>{const r=plan;plan=null;S=r.S;lay(r.b);live=false;shot=null;setSpin(0);setPower(0);aimBest();
 $('say').textContent=r.msg+(online&&!S.over?mine()?' Your turn.':` Waiting for ${S.names[S.turn]}.`:'')+(S.hand&&!S.over&&mine()?` ${online?'Drag':S.names[S.turn]+', drag'} the white inside the D.`:'');
 if(S.over)showEnd(r.msg);else if(S.turn!==r.was||r.tie)toast(online?mine()?'Your turn':`${S.names[S.turn]} to play`:`${S.names[S.turn]} to play`,r.foul?`Foul, ${r.foul} points`:r.tie?'Black ball decider':'');
 if(online&&mine()&&!S.over&&S.turn!==r.was)try{navigator.vibrate?.([30,60,30])}catch{}
 paint();save();kick();badge();if(queue.length)setTimeout(next2,300)};
const badge=()=>{document.title=online&&S&&!S.over&&mine()?'Your turn, Snooker for two':'Snooker for two'};
const speed=p=>.9+(TOP-.9)*Math.pow(p,1.9);
let rp=0,sentAim=0,lastAim='';
let slow=0,strike=0,go=0,last=0,acc=0,raf=0;
const loop=t=>{raf=0;const gap=t-last,d=Math.min(.06,gap/1000||.016);last=t;let again=false;if(live&&view&&gap<400){slow=gap>30?slow+1:Math.max(0,slow-1);if(slow>25){slow=0;view.ease()}}
 if(strike>0){strike-=d;again=true;if(strike<=0){strikeCue(hit0);noises.push(['tip',go*.6]);shot={first:0,pots:[],white:false};live=true;acc=0;paint()}}
 let mv=false;if(live){acc+=d*PACE;mv=true;while(acc>1/300&&mv){acc-=1/300;mv=step(1/300)}}
 play();
 let cams=false;if(view){const from=live||strike>0?held:g&&g.move?g.from:null,moving=view.film(d,{m:S&&!S.over?vw(live||strike>0?held.t:S.turn):0,x:from?from.x:cue.x,z:from?from.z:cue.z,a:from?from.a:ang,e:tiltUp,w:live?1:0,fast:!!g&&!g.move});
 const aiming=!!S&&!live&&!S.over;view.look(aiming,strike>0?Math.max(0,strike/.11)*(.25+go*1.5)-.08:(mine()?power:rp)*1.5+((mine()?power:rp)?.1:0),!!S&&S.guide[S.turn]); const busy=view.draw(d);if(busy)again=true;if(moving)cams=true}
 if(live&&!mv&&!again)settle();else if(live)again=true;
 if(online&&code&&can()){const a=JSON.stringify([D.rev,+ang.toFixed(4),+cue.x.toFixed(3),+cue.z.toFixed(3),+power.toFixed(2)]);if(a!==lastAim){if(t-sentAim>300){sentAim=t;lastAim=a;beat()}else again=true}}
 if(again||cams)kick()};
const kick=()=>{if(!raf)raf=requestAnimationFrame(t=>{if(t-last>200)last=t-16;loop(t)})};
const swing=()=>{held={x:cue.x,z:cue.z,a:ang,t:S.turn};S.hand=false;strike=.11;openSpin(false);$('say').textContent='';setPower(0);for(const i of['pow','pad'])$(i).setAttribute('aria-disabled','true');kick()};
const shoot=()=>{if(!can()||power<.03){setPower(0);return}
 go=+power.toFixed(4);ang=+ang.toFixed(6);spin=+spin.toFixed(3);side=+side.toFixed(3);lay(snap());{const v=speed(go);hit0={u:+(Math.cos(ang)*v).toFixed(6),w:+(Math.sin(ang)*v).toFixed(6),s:spin,e:side}}const before=snap();S.hand=false;plan=resolve(hit0);
 if(online)commit(plan.S,plan.b,{b:before,a:ang,p:go,...hit0,msg:plan.msg,foul:plan.foul,tie:plan.tie,was:plan.was});
 try{navigator.vibrate?.(12)}catch{}swing()};

// ---------- controls ----------
const can=()=>S&&!live&&!S.over&&strike<=0&&mine();
let g=null,aimSp=1;
const pace=(e,dx)=>{const v=Math.abs(dx)/Math.max(4,e.timeStamp-g.t),q=Math.max(0,Math.min(1,(v-.06)/1.2));return q*q*(3-2*q)}; // 0 = creeping, 1 = quick flick
const AIM=[.55,1,1.7],aimText=()=>$('aims').textContent=`Aim speed: ${['slow','normal','fast'][aimSp]}`;
if(view){
const px=(e,b)=>{const p=view.screen(b.x,b.z);return Math.hypot(p[0]-e.clientX,p[1]-e.clientY)};
cv.addEventListener('pointerdown',e=>{openSpin(false);if(!e.isPrimary||e.button>0||!can())return;wake();const p=view.at(e);try{cv.setPointerCapture(e.pointerId)}catch{}
 g={id:e.pointerId,x:e.clientX,y:e.clientY,lx:e.clientX,ly:e.clientY,t:e.timeStamp,a:p?Math.atan2(p.z-cue.z,p.x-cue.x):0,move:S.hand&&px(e,cue)<Math.max(view.size(cue.x,cue.z)*1.6,40),ox:p?cue.x-p.x:0,oz:p?cue.z-p.z:0,from:{x:cue.x,z:cue.z,a:ang},far:false}});
cv.addEventListener('pointermove',e=>{if(!g||e.pointerId!==g.id||!can())return;if(Math.hypot(e.clientX-g.x,e.clientY-g.y)>7)g.far=true;if(!g.far)return;const p=view.at(e);
 if(g.move){if(p){const[x,z]=inD(p.x+g.ox,p.z+g.oz);if(freeAt(x,z,cue)){cue.x=x;cue.z=z}}}
 else if(vw(S.turn)){const dx=e.clientX-g.lx;ang=wrap(ang+dx*(.0007+.0036*pace(e,dx))*AIM[aimSp]);tiltUp=Math.max(0,Math.min(1,tiltUp+(e.clientY-g.ly)*.004))}
 else if(p){const a=Math.atan2(p.z-cue.z,p.x-cue.x);if(Math.hypot(p.x-cue.x,p.z-cue.z)>R)ang+=wrap(a-g.a)*(.3+.7*pace(e,Math.sqrt((e.clientX-g.lx)**2+(e.clientY-g.ly)**2)))*Math.min(1,AIM[aimSp]);g.a=a}
 g.lx=e.clientX;g.ly=e.clientY;g.t=e.timeStamp;kick()});
cv.addEventListener('pointerup',e=>{if(!g||e.pointerId!==g.id)return;if(!g.far&&!g.move&&can()){const p=view.at(e),b=B.filter(b=>b!==cue&&b.on).map(b=>[px(e,b),b]).sort((a,b)=>a[0]-b[0])[0],q=b&&b[0]<Math.max(view.size(b[1].x,b[1].z)*1.4,22)?b[1]:p;if(q&&Math.hypot(q.x-cue.x,q.z-cue.z)>R)ang=Math.atan2(q.z-cue.z,q.x-cue.x)}
 if(g.move)save();g=null;kick()});
cv.addEventListener('pointercancel',()=>{g=null});
}else $('say').textContent='This browser cannot draw the 3D table. Try Chrome, Edge or Safari with graphics acceleration on.';
{const p=$('pow');let id=null,y0=0;
p.addEventListener('pointerdown',e=>{if(!can())return;wake();openSpin(false);id=e.pointerId;y0=e.clientY;try{p.setPointerCapture(id)}catch{}});
p.addEventListener('pointermove',e=>{if(e.pointerId===id)setPower((e.clientY-y0-6)/((p.clientHeight-60)*.9))});
p.addEventListener('pointerup',e=>{if(e.pointerId!==id)return;id=null;shoot()});
p.addEventListener('pointercancel',()=>{id=null;setPower(0)});}
const nudge=d=>{if(can()){ang=wrap(ang+d);kick()}};
{const p=$('dial');let id=null,x=0,off=0;
p.addEventListener('pointerdown',e=>{if(!can())return;openSpin(false);id=e.pointerId;x=e.clientX;try{p.setPointerCapture(id)}catch{}});
p.addEventListener('pointermove',e=>{if(e.pointerId!==id)return;const d=e.clientX-x;x=e.clientX;off=(off+d)%14;p.style.setProperty('--x',off+'px');nudge(d*.0002)});
for(const k of['pointerup','pointercancel'])p.addEventListener(k,()=>{id=null})}
$('spin').onclick=()=>{if(can())openSpin($('spinbox').hidden)};$('spinok').onclick=()=>openSpin(false);$('nospin').onclick=()=>setSpin(0);
{const p=$('ball');let id=null;const at=e=>{const r=p.getBoundingClientRect();setSpin((r.top+r.height/2-e.clientY)/(r.height*.36),(e.clientX-r.left-r.width/2)/(r.width*.36))};
p.addEventListener('pointerdown',e=>{id=e.pointerId;try{p.setPointerCapture(id)}catch{}at(e)});p.addEventListener('pointermove',e=>{if(e.pointerId===id)at(e)});for(const k of['pointerup','pointercancel'])p.addEventListener(k,()=>{id=null})}
addEventListener('keydown',e=>{if(!can()||document.querySelector('.ov:not([hidden])'))return;const k=e.key,f=e.shiftKey?.0007:.006;
 if(k==='ArrowLeft')nudge(-f);else if(k==='ArrowRight')nudge(f);else if(k==='ArrowDown')setPower(power+.05);else if(k==='ArrowUp')setPower(power-.05);else if(k==='Enter'&&(e.target===$('pow')||e.target===document.body)){wake();shoot()}else return;e.preventDefault()});
const openFrame=()=>{B.forEach(b=>b.t=0);rack();S.score=[0,0];S.turn=S.opener;S.phase='red';S.next=2;S.brk=0;S.hand=true;S.over=false};
const greet=()=>{plan=null;live=false;strike=0;ang=0;aimBest();setSpin(0);setPower(0);$('done').hidden=true;$('say').textContent=online&&!mine()?`${S.names[S.turn]} breaks. You will see their shot here.`:`${online?'You break':S.names[S.turn]+' breaks'}. Drag the white inside the D, then aim.`;toast(online&&mine()?'You break':`${S.names[S.turn]} to break`);paint();save();kick();badge()};
$('start').onclick=()=>{wake();shut();const n=[$('n1').value.trim()||'Player one',$('n2').value.trim()||'Player two'];if(n[0]===n[1])n[1]+=' 2';S=fresh(n,[+$('g1').value,+$('g2').value]);$('setup').hidden=true;view?.fit(true);openFrame();greet()};
$('next').onclick=()=>{S.opener=1-S.opener;openFrame();if(online)commit(S,snap());greet()};
const again=()=>{if(S&&!online){$('n1').value=S.names[0];$('n2').value=S.names[1];$('g1').value=S.guide[0];$('g2').value=S.guide[1]}$('pause').hidden=$('done').hidden=true;$('setup').hidden=false;tab(online||!S?2:1);lobby()};
$('fresh').onclick=$('fresh2').onclick=again;
$('menu').onclick=()=>{if(!S||live||strike>0)return;const reds=redsLeft(),lv=S.phase==='clear'?[2,3,4,5,6,7].filter(v=>v>=S.next).reduce((a,b)=>a+b,0):reds*8+27+(S.phase==='colour'?7:0);
 $('pinfo').textContent=`${lv} points left on the table.`;$('give').textContent=online?'Concede this frame':`${S.names[S.turn]} concedes this frame`;$('give').disabled=!mine()||S.over;setHand();$('pause').hidden=false;$('back').focus()};
$('cam').onclick=()=>{if(!S||live||S.over||strike>0)return;if(online)myView=myView?0:1;else S.view[S.turn]=S.view[S.turn]?0:1;paint();save();kick()};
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
$('aims').onclick=()=>{aimSp=(aimSp+1)%3;aimText();if(S)save()};
$('hand').onclick=()=>{left=!left;if(S)paint();setHand();view?.fit(true);if(S)save()};
const setHand=()=>$('hand').textContent=`Power lever: ${left?'left':'right'}`;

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
 d.seats=d.seats.slice(0,2).map(p=>p&&{id:String(p.id).slice(0,20),name:String(p.name||'Player').slice(0,14),guide:p.guide?1:0});d.k=String(d.k||'');
 if(d.seats[1]){const q=d.S;if(!q||!two(q.score)||!two(q.frames)||!two(q.hi)||![0,1].includes(q.turn)||!['red','colour','clear'].includes(q.phase)||!num(q.next)||!num(q.brk)||!okB(d.b))return null;
  q.names=d.seats.map(p=>p.name);q.guide=d.seats.map(p=>p.guide);q.view=[1,1];if(d.shot&&!(okB(d.shot.b)&&num(d.shot.a)&&num(d.shot.p)&&num(d.shot.s)&&num(d.shot.u)&&num(d.shot.w)&&num(d.shot.e)&&Math.abs(d.shot.u)<45&&Math.abs(d.shot.w)<45))d.shot=null;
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
const me=()=>{const name=$('me').value.trim()||'Player';try{localStorage.setItem('snooker-name',name)}catch{}return{id:myId,name,guide:+$('gm').value}};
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
const show=d=>{plan=null;live=false;strike=0;S=d.S;lay(d.b);B.forEach(b=>{if(!b.on)b.t=0});setSpin(0);setPower(0);rp=0;aimBest();if(S.over)showEnd(d.msg);else $('done').hidden=true;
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
$('snd').onclick=()=>{sound=!sound;$('snd').textContent=`Sound: ${sound?'on':'off'}`;if(S)save()};

// ---------- start, or pick up the saved match ----------
rack();
try{const d=JSON.parse(localStorage.getItem(KEY));if(d){if(d.v!==2&&d.b?.length===B.length)d.b=widen(d.b);if([0,1,2].includes(d.aimSp))aimSp=d.aimSp;aimText();sound=d.sound!==false;left=!!d.left;$('snd').textContent=`Sound: ${sound?'on':'off'}`}
 const m=d?.online&&okCode(d.code)&&clean(d.D);
 if(m){code=d.code;myView=d.myView??1;const i=m.seats.findIndex(p=>p?.id===myId);if(i>=0){remote=D=m;online=true;seat=i;if(m.seats[1]){$('setup').hidden=true;show(m)}}else code=''}
 else if(d?.S&&!d.online&&d.b?.length===B.length){S=d.S;S.view=S.view||[1,1];lay(d.b);$('setup').hidden=true;aimBest();if(S.over)showEnd('');else $('say').textContent=`Match resumed. ${S.names[S.turn]} to play.`;paint()}
}catch{}
try{$('me').value=$('me').value||localStorage.getItem('snooker-name')||''}catch{}
if(!fromHash()){lobby();stream()}
if(view){view.fit();const ro=new ResizeObserver(()=>view.fit());ro.observe($('stage'));document.addEventListener('visibilitychange',kick);cv.addEventListener('webglcontextlost',e=>e.preventDefault());cv.addEventListener('webglcontextrestored',kick)}
kick();
}
