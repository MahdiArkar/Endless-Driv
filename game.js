(() => {
const canvas=document.getElementById('game'),ctx=canvas.getContext('2d');
const overlay=document.getElementById('overlay'),startBtn=document.getElementById('start-btn');
const scoreEl=document.getElementById('score'),bestEl=document.getElementById('best'),flash=document.getElementById('flash');
let running=false,score=0,best=Number(localStorage.getItem('neon-racer-best')||0);
let playerLane=1,enemies=[],roadOffset=0,spawnTimer=0,speed=5,lastTime=0,animation=0,playerColor='#e51b32';
const W=500,H=700;
// Italian supercar paint palette for the traffic cars.
const trafficColors=['#ffd21f','#f4f4f2','#222831','#1f62c9','#b7bdc7','#ff7a1a','#18b879'];
function resize(){const d=Math.min(devicePixelRatio||1,2);canvas.width=W*d;canvas.height=H*d;ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0)}
new ResizeObserver(resize).observe(canvas);resize();
const laneX=l=>115+l*135;

/* ------------------------------------------------------------------
   Colour helpers
------------------------------------------------------------------ */
const hexRGB=h=>{const v=parseInt(h.slice(1),16);return[v>>16,(v>>8)&255,v&255]};
const clamp=n=>Math.max(0,Math.min(255,n));
const shade=(hex,n)=>{const[r,g,b]=hexRGB(hex);return`rgb(${clamp(r+n)},${clamp(g+n)},${clamp(b+n)})`};
const lum=h=>{const[r,g,b]=hexRGB(h);return(.299*r+.587*g+.114*b)/255};

/* ------------------------------------------------------------------
   Ferrari-inspired top-down supercar renderer.
   Each car is painted once into an offscreen sprite (3x resolution)
   and cached, so the game loop only blits images (fast on phones).
   Original design: no brand badge or logo.
------------------------------------------------------------------ */
const SPR_W=110,SPR_H=170,OX=55,OY=86,SPR_K=3;
const spriteCache=new Map();

// Closed Catmull-Rom spline -> smooth bezier outline.
function smoothClosed(c,p){
  const n=p.length;c.moveTo(p[0][0],p[0][1]);
  for(let i=0;i<n;i++){
    const a=p[(i-1+n)%n],b=p[i],d=p[(i+1)%n],e=p[(i+2)%n];
    c.bezierCurveTo(b[0]+(d[0]-a[0])/6,b[1]+(d[1]-a[1])/6,d[0]-(e[0]-b[0])/6,d[1]-(e[1]-b[1])/6,d[0],d[1]);
  }
}
// Right half (nose -> tail) -> full symmetric loop.
const mirrorLoop=r=>r.concat(r.slice(1,-1).reverse().map(([x,y])=>[-x,y]));

function buildCar(color,player,stripe){
  const k=SPR_K,cv=document.createElement('canvas');
  cv.width=SPR_W*k;cv.height=SPR_H*k;
  const c=cv.getContext('2d');c.scale(k,k);c.translate(OX,OY);
  const lift=lum(color)<.25?20:0,sh=n=>shade(color,n+lift);
  const OUT=mirrorLoop([[0,-75],[8,-74.2],[16,-71],[23,-65],[27.5,-57],[29.5,-47],[30.5,-37],[30.5,-27],[29,-16],[27,-5],[26.5,6],[28.5,17],[32,27],[34,38],[33.5,48],[31,56],[25.5,61.5],[15,64.5],[0,65.5]]);
  const body=()=>{c.beginPath();smoothClosed(c,OUT);c.closePath()};
  const both=f=>{f(1);f(-1)};
  const poly=(pts,s=1)=>{c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x*s,y):c.moveTo(x*s,y));c.closePath()};
  const shape=loop=>{c.beginPath();smoothClosed(c,loop);c.closePath()};

  // Ground shadow (+ neon underglow for the player's car).
  c.save();c.shadowColor='rgba(0,0,0,.7)';c.shadowBlur=11*k;c.shadowOffsetY=3.5*k;c.fillStyle='#000';body();c.fill();c.restore();
  if(player){c.save();c.shadowColor='rgba(53,232,255,.7)';c.shadowBlur=20*k;c.fillStyle='#000';body();c.fill();c.restore()}

  // Front splitter and rear diffuser (carbon), peeking out under the body.
  c.fillStyle='#07090c';c.beginPath();c.roundRect(-27,-77,54,9,[5,5,2,2]);c.fill();
  c.strokeStyle='rgba(255,255,255,.22)';c.lineWidth=.5;c.beginPath();c.moveTo(-24,-76.4);c.lineTo(24,-76.4);c.stroke();
  c.fillStyle='#07090c';c.beginPath();c.roundRect(-21,58,42,10,[1,1,4,4]);c.fill();
  c.strokeStyle='rgba(180,190,200,.25)';c.lineWidth=.5;
  for(let i=-3;i<=3;i++){c.beginPath();c.moveTo(i*5.5,62);c.lineTo(i*6.2,67.6);c.stroke()}

  // Wide performance tyres (narrower at the front, wider at the rear).
  const tyre=(x,y,w,h)=>{
    const g=c.createLinearGradient(x-w/2,0,x+w/2,0);
    g.addColorStop(0,'#030405');g.addColorStop(.5,'#232a33');g.addColorStop(1,'#030405');
    c.fillStyle=g;c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,w*.3);c.fill();
    c.strokeStyle='rgba(0,0,0,.65)';c.lineWidth=.6;
    for(const o of[-w/4,w/4]){c.beginPath();c.moveTo(x+o,y-h/2+2);c.lineTo(x+o,y+h/2-2);c.stroke()}
    c.strokeStyle='rgba(255,255,255,.07)';c.lineWidth=.5;
    for(let t=-h/2+3;t<h/2-2;t+=3.2){c.beginPath();c.moveTo(x-w/2+1,y+t);c.lineTo(x+w/2-1,y+t+1);c.stroke()}
  };
  tyre(-30.5,-40,11,27);tyre(30.5,-40,11,27);tyre(-31.5,35,13,30);tyre(31.5,35,13,30);

  // Paint: cylindrical horizontal gradient, then everything else clipped to the body.
  body();
  const gx=c.createLinearGradient(-35,0,35,0);
  [[0,-72],[.1,-38],[.26,-6],[.46,22],[.54,28],[.72,2],[.9,-34],[1,-76]].forEach(([o,n])=>gx.addColorStop(o,sh(n)));
  c.fillStyle=gx;c.fill();
  c.save();body();c.clip();
  const stripes=()=>{if(stripe){c.fillStyle=stripe;c.fillRect(-8.5,-80,6,150);c.fillRect(2.5,-80,6,150)}};
  stripes();
  const gy=c.createLinearGradient(0,-75,0,66);
  gy.addColorStop(0,'rgba(255,255,255,.20)');gy.addColorStop(.3,'rgba(255,255,255,.03)');
  gy.addColorStop(.65,'rgba(0,0,0,.06)');gy.addColorStop(1,'rgba(0,0,0,.38)');
  c.fillStyle=gy;c.fillRect(-40,-80,80,150);
  c.lineCap='round';

  both(s=>{
    // Hood shut line, centre crease and fender crest.
    c.strokeStyle='rgba(0,0,0,.4)';c.lineWidth=.6;
    c.beginPath();c.moveTo(s*21,-31);c.bezierCurveTo(s*23,-45,s*19,-62,s*7,-72);c.stroke();
    c.strokeStyle='rgba(255,255,255,.28)';c.lineWidth=.5;
    c.beginPath();c.moveTo(s*21.8,-31);c.bezierCurveTo(s*23.8,-45,s*19.8,-62,s*7.8,-72);c.stroke();
    c.strokeStyle='rgba(0,0,0,.22)';c.lineWidth=.8;
    c.beginPath();c.moveTo(s*4.5,-70);c.bezierCurveTo(s*7,-58,s*8,-46,s*9,-35);c.stroke();
    c.strokeStyle='rgba(255,255,255,.25)';c.lineWidth=.5;
    c.beginPath();c.moveTo(s*5.4,-70);c.bezierCurveTo(s*7.9,-58,s*8.9,-46,s*9.9,-35);c.stroke();
    c.strokeStyle='rgba(255,255,255,.22)';c.lineWidth=1.1;
    c.beginPath();c.moveTo(s*25.5,-58);c.bezierCurveTo(s*28,-50,s*28.5,-40,s*28,-30);c.stroke();

    // Hood heat extractors with louvres.
    poly([[5.5,-56],[13.5,-54],[14.5,-42],[6.5,-44]],s);c.fillStyle='#07090c';c.fill();
    c.strokeStyle='rgba(190,200,210,.35)';c.lineWidth=.5;
    for(let i=0;i<4;i++){const y=-52+i*2.6;c.beginPath();c.moveTo(s*(6.2+i*.3),y);c.lineTo(s*(14-i*.1),y+1.4);c.stroke()}

    // Slim wrap-around LED headlamps.
    poly([[11,-68.5],[22.5,-64.5],[27.5,-55.5],[26,-53],[12,-62.5]],s);c.fillStyle='#06080b';c.fill();
    c.strokeStyle='rgba(255,255,255,.35)';c.lineWidth=.4;c.stroke();
    c.save();c.shadowColor='#bff3ff';c.shadowBlur=5*k;c.strokeStyle='#f2fdff';c.lineWidth=1.5;
    c.beginPath();c.moveTo(s*13,-65.3);c.lineTo(s*23.5,-61.5);c.lineTo(s*26,-56.5);c.stroke();c.restore();
    c.fillStyle='#9fd9ea';c.beginPath();c.arc(s*18,-60.5,1.6,0,6.3);c.fill();
  });

  // Glasshouse (windshield, side glass, rear glass) as one dark glass shape.
  const GH=mirrorLoop([[0,-35],[11,-33.6],[19.5,-30.2],[22.6,-22],[22.8,-8],[21.2,8],[17.8,19],[10,24.5],[0,26]]);
  shape(GH);
  const gg=c.createLinearGradient(-18,-36,18,26);
  gg.addColorStop(0,'#b9dbe8');gg.addColorStop(.18,'#35566a');gg.addColorStop(.5,'#0b1822');gg.addColorStop(.85,'#162b38');gg.addColorStop(1,'#07101a');
  c.fillStyle=gg;c.fill();c.strokeStyle='rgba(0,0,0,.7)';c.lineWidth=.9;c.stroke();
  c.save();shape(GH);c.clip();
  c.fillStyle='rgba(255,255,255,.17)';poly([[-16,-33],[-8,-34.5],[3,-12],[-5,-10]]);c.fill();
  c.fillStyle='rgba(255,255,255,.08)';poly([[4,-34.5],[8,-34],[13,-12],[9.5,-11]]);c.fill();
  c.restore();

  // Body-coloured roof panel.
  const ROOF=mirrorLoop([[0,-10.5],[9,-10.7],[15.5,-9.2],[17.2,-2],[16.6,7],[13,15],[7,18.5],[0,19.4]]);
  shape(ROOF);
  const rg=c.createLinearGradient(-17,0,17,0);
  [[0,-50],[.2,-12],[.45,22],[.55,26],[.8,-8],[1,-52]].forEach(([o,n])=>rg.addColorStop(o,sh(n)));
  c.fillStyle=rg;c.fill();
  c.save();shape(ROOF);c.clip();stripes();c.restore();
  shape(ROOF);c.strokeStyle='rgba(0,0,0,.45)';c.lineWidth=.6;c.stroke();
  c.fillStyle='rgba(255,255,255,.14)';poly([[-11,-9],[-6,-9.5],[-4,17],[-9,14]]);c.fill();

  both(s=>{
    // A-pillars, door shut lines and handles.
    c.strokeStyle=sh(-25);c.lineWidth=2.4;c.lineCap='butt';
    c.beginPath();c.moveTo(s*21,-29.5);c.lineTo(s*16.3,-9.5);c.stroke();
    c.lineCap='round';
    c.strokeStyle='rgba(0,0,0,.35)';c.lineWidth=.5;
    c.beginPath();c.moveTo(s*24.8,-22);c.lineTo(s*25.4,6);c.stroke();
    c.strokeStyle='rgba(0,0,0,.5)';c.lineWidth=.9;
    c.beginPath();c.moveTo(s*25.7,-4);c.lineTo(s*25.8,-.5);c.stroke();

    // Signature side air intakes behind the doors, with fins.
    poly([[22.8,8],[26.5,9],[29,17.5],[29.2,27],[23.5,23.5]],s);
    const ig=c.createLinearGradient(s*23,0,s*29,0);ig.addColorStop(0,'#020304');ig.addColorStop(1,'#10161c');
    c.fillStyle=ig;c.fill();c.strokeStyle='rgba(255,255,255,.28)';c.lineWidth=.5;c.stroke();
    c.strokeStyle='rgba(170,180,190,.4)';
    for(let i=0;i<3;i++){const y=12+i*4.4;c.beginPath();c.moveTo(s*(23.6+i*.5),y);c.lineTo(s*(27.2+i*.6),y+1.2);c.stroke()}

    // Flying-buttress channels and haunch highlight.
    c.strokeStyle='rgba(0,0,0,.5)';c.lineWidth=.9;
    c.beginPath();c.moveTo(s*13,24);c.bezierCurveTo(s*15,34,s*16,46,s*15.5,56);c.stroke();
    c.beginPath();c.moveTo(s*21,28);c.bezierCurveTo(s*22.5,38,s*24,46,s*24,53);c.stroke();
    c.strokeStyle='rgba(255,255,255,.2)';c.lineWidth=1.3;
    c.beginPath();c.moveTo(s*28.5,30);c.bezierCurveTo(s*30.5,38,s*30.5,46,s*29,52);c.stroke();
  });

  // Glass engine cover with louvres and a red plenum.
  c.beginPath();c.moveTo(-9.5,27);c.lineTo(9.5,27);c.bezierCurveTo(11.5,36,12.5,46,12,55);c.lineTo(-12,55);c.bezierCurveTo(-12.5,46,-11.5,36,-9.5,27);c.closePath();
  const eg=c.createLinearGradient(-12,27,12,55);eg.addColorStop(0,'#26343e');eg.addColorStop(.4,'#080d12');eg.addColorStop(1,'#141f27');
  c.fillStyle=eg;c.fill();c.strokeStyle='rgba(255,255,255,.28)';c.lineWidth=.5;c.stroke();
  c.save();c.clip();
  c.fillStyle='#2a0b10';c.beginPath();c.roundRect(-5.5,33,11,12,2);c.fill();
  c.strokeStyle='#8b1a27';c.lineWidth=.5;c.strokeRect(-4.5,34,9,10);
  c.strokeStyle='rgba(255,255,255,.12)';
  for(let y=28;y<55;y+=2.6){c.beginPath();c.moveTo(-12,y);c.lineTo(12,y);c.stroke()}
  c.restore();

  // Ducktail lip, dark rear fascia, round tail lamps and twin exhausts.
  c.strokeStyle='rgba(255,255,255,.45)';c.lineWidth=.8;
  c.beginPath();c.moveTo(-24,56.6);c.quadraticCurveTo(0,51.3,24,56.6);c.stroke();
  const rf=c.createLinearGradient(0,56,0,66);rf.addColorStop(0,'#0e1217');rf.addColorStop(1,'#050607');
  c.fillStyle=rf;c.beginPath();c.moveTo(-28,58.5);c.quadraticCurveTo(0,53,28,58.5);c.lineTo(28,70);c.lineTo(-28,70);c.closePath();c.fill();
  c.strokeStyle='rgba(0,0,0,.6)';c.lineWidth=.6;c.beginPath();c.moveTo(-28,58.5);c.quadraticCurveTo(0,53,28,58.5);c.stroke();
  both(s=>{
    for(const x of[10.5,20]){
      c.save();c.shadowColor='#ff1b3a';c.shadowBlur=4*k;
      c.fillStyle='#07090c';c.beginPath();c.arc(s*x,59.8,3.9,0,7);c.fill();
      c.strokeStyle='#ff2a45';c.lineWidth=1.2;c.beginPath();c.arc(s*x,59.8,2.9,0,7);c.stroke();
      c.restore();
      c.fillStyle='#ff6b7d';c.beginPath();c.arc(s*x,59.8,.9,0,7);c.fill();
    }
    const eg2=c.createRadialGradient(s*3.6-.5,61.3,.2,s*3.6,62,2.5);
    eg2.addColorStop(0,'#f2f5f7');eg2.addColorStop(.6,'#8d969e');eg2.addColorStop(1,'#3a4046');
    c.fillStyle=eg2;c.beginPath();c.arc(s*3.6,62,2.5,0,7);c.fill();
    c.fillStyle='#050607';c.beginPath();c.arc(s*3.6,62,1.5,0,7);c.fill();
  });

  // Clear-coat reflections on hood and haunch.
  const hg=c.createLinearGradient(-20,0,-8,0);
  hg.addColorStop(0,'rgba(255,255,255,0)');hg.addColorStop(.5,'rgba(255,255,255,.32)');hg.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle=hg;poly([[-20,-68],[-8,-70],[-9,-37],[-22,-35]]);c.fill();
  const hg2=c.createLinearGradient(-33,0,-26,0);
  hg2.addColorStop(0,'rgba(255,255,255,0)');hg2.addColorStop(.5,'rgba(255,255,255,.22)');hg2.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle=hg2;poly([[-33,28],[-26,24],[-26,52],[-32,50]]);c.fill();
  c.restore();

  // Rim light around the body edge.
  body();
  const rim=c.createLinearGradient(-35,-75,35,65);
  rim.addColorStop(0,'rgba(255,255,255,.55)');rim.addColorStop(.45,'rgba(255,255,255,.08)');rim.addColorStop(1,'rgba(0,0,0,.55)');
  c.strokeStyle=rim;c.lineWidth=.9;c.stroke();

  // Wing mirrors.
  both(s=>{
    c.save();c.translate(s*30,-25);c.rotate(s*-.18);
    const mg=c.createLinearGradient(-3.4,0,3.4,0);mg.addColorStop(0,sh(-45));mg.addColorStop(.5,sh(20));mg.addColorStop(1,sh(-45));
    c.fillStyle=mg;c.beginPath();c.roundRect(-3.4,-3.4,6.8,7,2.4);c.fill();
    c.strokeStyle='rgba(0,0,0,.55)';c.lineWidth=.5;c.stroke();
    c.fillStyle='rgba(255,255,255,.3)';c.beginPath();c.ellipse(-.6,-1.2,1.2,1.8,0,0,7);c.fill();
    c.restore();
  });
  return cv;
}

function getSprite(color,player,stripe){
  const key=color+(player?'P':'T')+(stripe||'');
  let s=spriteCache.get(key);
  if(!s){s=buildCar(color,player,stripe);spriteCache.set(key,s)}
  return s;
}
function drawCar(x,y,color,player=false,stripe=''){
  const s=player?1:.94;
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(getSprite(color,player,stripe),-OX,-OY,SPR_W,SPR_H);
  ctx.restore();
}
function drawBeam(x,y){
  const g=ctx.createLinearGradient(0,y-66,0,y-330);
  g.addColorStop(0,'rgba(220,245,255,.26)');g.addColorStop(1,'rgba(220,245,255,0)');
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.fillStyle=g;
  ctx.beginPath();ctx.moveTo(x-22,y-66);ctx.lineTo(x+22,y-66);ctx.lineTo(x+85,y-330);ctx.lineTo(x-85,y-330);ctx.closePath();ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------
   Road, game loop and controls (unchanged gameplay)
------------------------------------------------------------------ */
function drawRoad(dt){ctx.fillStyle='#101a28';ctx.fillRect(0,0,W,H);ctx.fillStyle='#102c36';ctx.fillRect(30,0,12,H);ctx.fillRect(458,0,12,H);ctx.fillStyle='#28384b';ctx.fillRect(65,0,370,H);ctx.fillStyle='#d5faff';ctx.globalAlpha=.7;ctx.fillRect(65,0,3,H);ctx.fillRect(432,0,3,H);ctx.globalAlpha=1;roadOffset=(roadOffset+dt*speed*.12)%90;for(let i=1;i<3;i++){const x=65+i*123.33;for(let y=-90+roadOffset;y<H;y+=90){ctx.fillStyle='#65768b';ctx.globalAlpha=.65;ctx.fillRect(x-2,y,4,45);ctx.globalAlpha=1}}for(let y=-40+roadOffset*1.3;y<H;y+=75){ctx.fillStyle='#35e8ff';ctx.globalAlpha=.35;ctx.fillRect(48,y,3,22);ctx.fillRect(449,y+28,3,22);ctx.globalAlpha=1}}
function draw(){
  ctx.clearRect(0,0,W,H);drawRoad(16);
  drawBeam(laneX(playerLane),H-105);
  enemies.forEach(e=>drawCar(laneX(e.lane),e.y,e.color,false,e.stripe));
  drawCar(laneX(playerLane),H-105,playerColor,true);
  const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#0005');g.addColorStop(.2,'transparent');g.addColorStop(.8,'transparent');g.addColorStop(1,'#0007');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
}
function reset(){score=0;speed=5;playerLane=1;enemies=[];spawnTimer=0;roadOffset=0;scoreEl.textContent='0'}
function start(){reset();running=true;overlay.classList.add('hidden');lastTime=performance.now();cancelAnimationFrame(animation);animation=requestAnimationFrame(loop)}
function endGame(){running=false;flash.classList.remove('hit');void flash.offsetWidth;flash.classList.add('hit');if(score>best){best=score;localStorage.setItem('neon-racer-best',best);bestEl.textContent=String(best)}document.getElementById('overlay-title').textContent='NEON RACER';startBtn.textContent='PLAY AGAIN';overlay.classList.remove('hidden')}
function spawnEnemy(){
  const color=trafficColors[Math.floor(Math.random()*trafficColors.length)];
  // ~30% of traffic cars get twin racing stripes.
  const stripe=Math.random()<.3?(lum(color)>.55?'#1b212b':'#f4f4f4'):'';
  enemies.push({lane:Math.floor(Math.random()*3),y:-85,color,stripe,passed:false});
}
function loop(now){if(!running)return;const dt=Math.min((now-lastTime)/16.67,2);lastTime=now;speed=Math.min(11,5+score/450);spawnTimer+=dt;if(spawnTimer>Math.max(28,66-score/18)){spawnTimer=0;spawnEnemy()}enemies.forEach(e=>{e.y+=speed*dt;if(!e.passed&&e.y>H-100){e.passed=true;score+=10;scoreEl.textContent=String(score)}if(e.lane===playerLane&&e.y>H-160&&e.y<H-45)endGame()});enemies=enemies.filter(e=>e.y<H+90);draw();if(running)animation=requestAnimationFrame(loop)}
function move(d){if(running)playerLane=Math.max(0,Math.min(2,playerLane+d))}
document.addEventListener('keydown',e=>{if(['ArrowLeft','a','A'].includes(e.key)){e.preventDefault();move(-1)}if(['ArrowRight','d','D'].includes(e.key)){e.preventDefault();move(1)}if(e.key===' '&&!running)start()});
document.getElementById('left-btn').addEventListener('pointerdown',()=>move(-1));document.getElementById('right-btn').addEventListener('pointerdown',()=>move(1));
canvas.addEventListener('pointerdown',e=>{if(!running)return;const r=canvas.getBoundingClientRect();move((e.clientX-r.left)/r.width<.5?-1:1)});
document.querySelectorAll('.swatch').forEach(b=>b.addEventListener('click',()=>{playerColor=b.dataset.color;document.querySelectorAll('.swatch').forEach(x=>x.classList.toggle('active',x===b));draw()}));
startBtn.addEventListener('click',start);bestEl.textContent=String(best);draw();
})();
