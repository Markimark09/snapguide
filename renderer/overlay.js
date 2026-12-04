'use strict';
const bg = document.getElementById('bg');
const sel = document.getElementById('sel');
const info = document.getElementById('info');
const help = document.getElementById('help');
const loupe = document.getElementById('loupe');
const loupeCanvas = document.getElementById('loupe-canvas');
const windowOutline = document.getElementById('window-outline');
const acceptButton = document.getElementById('accept');
const handles = Array.from(document.querySelectorAll('.handle'));
let full = null, scaleX = 1, scaleY = 1, scale = 1;
let rect = null, gesture = null, windowMode = false, winRects = [], active = true;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const width = () => window.innerWidth, height = () => window.innerHeight;

const HELP_REGION = 'Ziehe einen Bereich · W Fenster-Modus · ESC Abbrechen · Enter Übernehmen · Doppelklick = Monitor';
async function setWindowMode(enabled) {
    windowMode = enabled; windowOutline.style.display = 'none';
    if (windowMode) {
        try {
            winRects = (await window.api.getWindowRects()).map(fitWindowRect);
            help.textContent = winRects.length
                ? 'Fenster-Modus: Fenster anklicken · W zurück · ESC Abbrechen'
                : 'Fenster-Modus nicht verfügbar (Linux/keine Fenster erkannt) – nur Bereichsauswahl · W zurück';
        } catch (_) { winRects = []; help.textContent = 'Fenster-Modus nicht verfügbar – nur Bereichsauswahl'; }
    } else help.textContent = HELP_REGION;
    help.style.display = 'block';
}
window.api.onOverlayInit(({ dataUrl, scale: displayScale = 1, mode }) => {
    scale = displayScale || 1;
    bg.src = dataUrl;
    const img = new Image();
    img.onload = () => {
        full = img; scaleX = img.naturalWidth / width(); scaleY = img.naturalHeight / height();
        if (mode === 'window') void setWindowMode(true);
    };
    img.src = dataUrl;
});
function normalized(a, b) {
    const x1 = clamp(Math.min(a.x, b.x), 0, width()), y1 = clamp(Math.min(a.y, b.y), 0, height());
    const x2 = clamp(Math.max(a.x, b.x), 0, width()), y2 = clamp(Math.max(a.y, b.y), 0, height());
    return { x:x1, y:y1, w:x2-x1, h:y2-y1 };
}
function updateSel() {
    if (!rect) { sel.style.display='none'; info.style.display='none'; acceptButton.style.display='none'; return; }
    sel.style.display='block'; sel.style.left=rect.x+'px'; sel.style.top=rect.y+'px'; sel.style.width=rect.w+'px'; sel.style.height=rect.h+'px';
    sel.style.backgroundImage=`url(${bg.src})`; sel.style.backgroundSize=`${width()}px ${height()}px`; sel.style.backgroundPosition=`${-rect.x-2}px ${-rect.y-2}px`;
    info.textContent=`${Math.round(rect.w*scaleX)} × ${Math.round(rect.h*scaleY)} px`;
    info.style.display='block'; info.style.left=clamp(rect.x, 4, Math.max(4,width()-170))+'px'; info.style.top=clamp(rect.y-28, 4, height()-28)+'px';
    acceptButton.style.display='block'; acceptButton.style.left=clamp(rect.x+rect.w-100, 4, width()-110)+'px'; acceptButton.style.top=clamp(rect.y+rect.h+8, 4, height()-42)+'px';
}
function updateLoupe(p) {
    if (!full) return;
    const ctx=loupeCanvas.getContext('2d'); ctx.imageSmoothingEnabled=false;
    const sx=p.x*scaleX, sy=p.y*scaleY, source=35;
    ctx.clearRect(0,0,140,140); ctx.drawImage(full, sx-source/2, sy-source/2, source, source, 0,0,140,140);
    ctx.strokeStyle='#ef4444';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(70,0);ctx.lineTo(70,140);ctx.moveTo(0,70);ctx.lineTo(140,70);ctx.stroke();
    loupe.style.display='block'; loupe.style.left=clamp(p.x+18,4,width()-144)+'px'; loupe.style.top=clamp(p.y+18,4,height()-144)+'px';
}
function point(e){return{x:e.clientX,y:e.clientY}}
function fitWindowRect(r) { const x=clamp(r.x,0,width()), y=clamp(r.y,0,height()); return {x,y,w:Math.max(0,Math.min(r.w,width()-x)),h:Math.max(0,Math.min(r.h,height()-y))}; }
function windowAt(p) { return winRects.find(r=>p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h); }
function showWindow(r){ if(!r){windowOutline.style.display='none';return;} windowOutline.style.display='block';windowOutline.style.left=r.x+'px';windowOutline.style.top=r.y+'px';windowOutline.style.width=r.w+'px';windowOutline.style.height=r.h+'px'; }
function accepted(r=rect) {
    if(!active || !full) return;
    active=false;
    if(!r || r.w<1 || r.h<1) { window.api.overlayDone({}); return; }
    const sx=clamp(Math.round(r.x*scaleX),0,full.naturalWidth-1), sy=clamp(Math.round(r.y*scaleY),0,full.naturalHeight-1);
    const sw=clamp(Math.round(r.w*scaleX),1,full.naturalWidth-sx), sh=clamp(Math.round(r.h*scaleY),1,full.naturalHeight-sy);
    const c=document.createElement('canvas');c.width=sw;c.height=sh;c.getContext('2d').drawImage(full,sx,sy,sw,sh,0,0,sw,sh);
    window.api.overlayDone({dataUrl:c.toDataURL('image/png')});
}
function cancel(){if(active){active=false;window.api.overlayDone({});}}
function resizeRect(handle, start, current, original) {
    let left=original.x, top=original.y, right=left+original.w, bottom=top+original.h;
    if(handle.includes('w')) left=clamp(original.x+current.x-start.x,0,right-2);
    if(handle.includes('e')) right=clamp(original.x+original.w+current.x-start.x,left+2,width());
    if(handle.includes('n')) top=clamp(original.y+current.y-start.y,0,bottom-2);
    if(handle.includes('s')) bottom=clamp(original.y+original.h+current.y-start.y,top+2,height());
    return {x:left,y:top,w:right-left,h:bottom-top};
}
window.addEventListener('mousedown',(e)=>{
    if(!active||e.button!==0||!full)return;
    window.api.overlayLock();
    const p=point(e), handle=e.target.dataset && e.target.dataset.h;
    if(acceptButton.contains(e.target)){accepted();return;}
    if(windowMode){const r=windowAt(p);if(r){rect=fitWindowRect(r);updateSel();accepted();}return;}
    if(handle && rect){gesture={kind:'resize',handle,start:p,original:{...rect}};e.preventDefault();return;}
    if(rect && e.target===sel){gesture={kind:'move',start:p,original:{...rect}};return;}
    gesture={kind:'draw',start:p}; rect={x:p.x,y:p.y,w:0,h:0}; help.style.display='none';updateSel();
});
window.addEventListener('mousemove',(e)=>{
    if(!active)return; const p=point(e); updateLoupe(p);
    if(windowMode){showWindow(windowAt(p));return;}
    if(!gesture)return;
    if(gesture.kind==='draw') rect=normalized(gesture.start,p);
    else if(gesture.kind==='resize') rect=resizeRect(gesture.handle,gesture.start,p,gesture.original);
    else if(gesture.kind==='move') rect={...gesture.original,x:clamp(gesture.original.x+p.x-gesture.start.x,0,width()-gesture.original.w),y:clamp(gesture.original.y+p.y-gesture.start.y,0,height()-gesture.original.h)};
    updateSel();
});
window.addEventListener('mouseup',()=>{if(!gesture)return; if(gesture.kind==='draw'&&rect&&(rect.w<4||rect.h<4)){rect=null;updateSel();} gesture=null;});
acceptButton.addEventListener('click',(e)=>{e.stopPropagation();accepted();});
window.addEventListener('keydown',async(e)=>{
    if(e.key==='Escape'){e.preventDefault();cancel();}
    else if(e.key==='Enter'){e.preventDefault(); if(rect)accepted();else if(full)accepted({x:0,y:0,w:width(),h:height()});}
    else if(e.key.toLowerCase()==='w'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
        await setWindowMode(!windowMode);
    }
});
window.addEventListener('dblclick',()=>{if(full)accepted({x:0,y:0,w:width(),h:height()});});
window.addEventListener('contextmenu',(e)=>{e.preventDefault();cancel();});
