// Layered landscape drawn at the screen's pixel density. Only the lights move.
const canvas=document.getElementById('sky'),ctx=canvas.getContext('2d');
function landscape(){
const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,window.devicePixelRatio||1,3200/w);
canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d);
let seed=921;const rand=()=>((seed=seed*16807%2147483647)/2147483647);
function shade(y,b,stops){const g=ctx.createLinearGradient(0,y,0,b);for(const [p,c] of stops)g.addColorStop(p,c);return g}
const line=h*.806;
ctx.fillStyle=shade(0,line,[[0,'#040c22'],[.37,'#112961'],[.65,'#394caa'],[.86,'#a27ac7'],[1,'#ffb6ad']]);
ctx.fillRect(0,0,w,h);
for(let i=0;i<w*h/720;i++){
 const x=rand()*w,y=rand()*line,r=rand()**4*1.18+.25;
 ctx.fillStyle='rgba(232,250,255,'+rand()*.9+')';
 ctx.beginPath();ctx.arc(x,y,r,0,7);ctx.fill();
 if(i%34===0){ctx.fillRect(x-3,y-.36,6,.72);ctx.fillRect(x-.36,y-4,.72,8)}
}
ctx.globalCompositeOperation='screen';
for(let j=0;j<3;j++){
 for(let i=0;i<w+140;i+=1.35){
  const t=i/w, wave=.045*Math.sin(t*14+j*.5)+.023*Math.cos(t*26+j*.6);
  const y=h*(.34+.35*Math.sin(t*3.6+.22)+wave-.12*j);
  const g=shade(y-h*.54,y,[[0,'transparent'],[.7,t<.54?'#2987ed':'#6949ff'],[.965,t<.54?'#4cffe0':'#e198ff'],[1,'transparent']]);
  ctx.globalAlpha=(.09+rand()*.13)*(.12+Math.pow(Math.abs(t-.5)*2,1.55))*(j?.55:1);
  ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(i,y);ctx.quadraticCurveTo(i-35,y-h*.18,i+65,y-h*.55);ctx.lineTo(i+76,y-h*.55);ctx.quadraticCurveTo(i-32,y-h*.18,i+4,y);ctx.fill();
 }
}
ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
function ridge(n,color){
 const detail=[0];let delta=0;
 for(let x=0;x<=w+2;x+=2){
   const t=x/w,edge=Math.abs(t-.51)*2;
   delta=delta*.91+(rand()-.5)*5;
   detail.push(line+h*(.008+n*.016)-h*(.035+.168*edge**1.65+(.014+.028*edge)*Math.sin(t*17+n*3)+.021*Math.cos(t*40+n*9)+.007*Math.sin(t*86+n))+delta);
 }
 ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,line);
 for(let i=1;i<detail.length;i++)ctx.lineTo((i-1)*2,detail[i]);
 ctx.lineTo(w,line);ctx.fill();
 if(n===0){
 ctx.fillStyle='#eed8ff55';
 for(let i=1;i<detail.length-3;i+=2){
 const y=detail[i],x=i*2;
 if(y>detail[i+2])continue;
 ctx.beginPath();ctx.moveTo(x-2,y);ctx.lineTo(x+2,detail[i+2]);ctx.lineTo(x+rand()*24,y+rand()*19);ctx.fill();
 }}
}
['#7772b4','#544e9c','#303778','#17285a','#0d2044'].forEach((color,n)=>ridge(n,color));
ctx.fillStyle=shade(line,h,[[0,'#cd98b9'],[.13,'#6663a5'],[.48,'#213d7d'],[1,'#09152f']]);ctx.fillRect(0,line,w,h-line);
for(let i=0;i<2300;i++){
 const t=rand(),y=line+t*t*(h-line),x=rand()*w;
 ctx.fillStyle='rgba(253,219,255,'+(rand()*.34*Math.max(0,1-2.5*Math.abs(x/w-.51)))+')';
 ctx.fillRect(x,y,rand()*w*.075,t*1.5+.25)
}
function pine(x,y,size){
 ctx.fillRect(x-size*.012,y-size,size*.024,size);
 for(let j=1;j<11;j++){
 const top=y-size+size*j*.077,m=size*(.014+j*.014);
 ctx.beginPath();ctx.moveTo(x,top-size*.14);ctx.lineTo(x-m,top+m*.2);ctx.lineTo(x,top);ctx.lineTo(x+m,top+m*.3);ctx.fill()
 }}
for(let side=0;side<2;side++){
 ctx.save();if(side){ctx.translate(w,0);ctx.scale(-1,1)}
 for(let j=0;j<3;j++){
  ctx.fillStyle=['#102450','#091c40','#061127'][j];
  const reach=w*[.46,.35,.26][j];
  for(let x=0;x<reach;x+=1.4){
   const t=x/reach,base=line+h*(.023+.046*j+.009*Math.sin(13*t+side*2)),f=(1-t)**1.5;
   const y=base-h*(.16+.03*j)*f;
   ctx.fillRect(x,y,2.5,base-y+1);
   if(x%3<1.5)pine(x,y+2,(6+h*(.08+j*.061)*rand()**2)*f);
  }
 }
 ctx.restore()
}
}
let resize;window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(landscape,180)});landscape();

