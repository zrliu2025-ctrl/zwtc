// Store a fraction of the usable viewport so the pet stays reachable after resizing.
export function petPosition(root,button,panel,user){
 const key='zhiwu-pet-position-'+user;
 let point=null,drag=null,suppress=false,frame=0;
 try{const p=JSON.parse(localStorage.getItem(key));if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))point=p;}catch{}
 const clamp=(n,max)=>Math.max(0,Math.min(Math.max(0,max),n));
 function place(){
  const box=button.getBoundingClientRect(),w=innerWidth,h=innerHeight;
  if(point){
   root.style.inset='auto';
   root.style.left=(6+clamp(point.x,1)*Math.max(0,w-box.width-12))+'px';
   root.style.top=(6+clamp(point.y,1)*Math.max(0,h-box.height-12))+'px';
  }
  if(panel.hidden||w<=720){panel.style.removeProperty('left');panel.style.removeProperty('top');panel.style.removeProperty('max-height');return;}
  const b=button.getBoundingClientRect(),above=b.top-14,below=h-b.bottom-14;
  const sideRoom=Math.max(above,below),height=Math.min(510,Math.max(160,sideRoom));
  panel.style.maxHeight=height+'px';
  panel.style.left=(8+clamp(b.right-panel.offsetWidth-8,w-panel.offsetWidth-16))+'px';
  panel.style.top=(8+clamp((above>=below?b.top-panel.offsetHeight-6:b.bottom+6)-8,h-panel.offsetHeight-16))+'px';
 }
 function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(place);}
 const down=e=>{if(e.button!==0)return;const b=button.getBoundingClientRect();suppress=false;drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:e.clientX-b.left,dy:e.clientY-b.top};button.setPointerCapture(e.pointerId);};
 const move=e=>{if(!drag||drag.id!==e.pointerId)return;if(!suppress&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
  suppress=true;point={x:clamp((e.clientX-drag.dx-6)/Math.max(1,innerWidth-button.offsetWidth-12),1),y:clamp((e.clientY-drag.dy-6)/Math.max(1,innerHeight-button.offsetHeight-12),1)};place();};
 const up=e=>{if(!drag||drag.id!==e.pointerId)return;drag=null;if(suppress&&point){if(point.x<.035)point.x=0;if(point.x>.965)point.x=1;place();try{localStorage.setItem(key,JSON.stringify(point));}catch{}}};
 button.addEventListener('pointerdown',down);button.addEventListener('pointermove',move);button.addEventListener('pointerup',up);button.addEventListener('pointercancel',up);
 const observer=new ResizeObserver(schedule);observer.observe(panel);window.addEventListener('resize',schedule);
 place();
 return {place,consumed(e){const was=suppress;suppress=false;return was&&e.detail!==0;},close(){observer.disconnect();window.removeEventListener('resize',schedule);cancelAnimationFrame(frame);root.removeAttribute('style');}};
}
