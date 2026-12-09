/* Oud Theory About Us: independent, editor-safe instances and page-aligned texture. */
(() => {
  'use strict';
  if (window.__oudAboutLoaded) return;
  window.__oudAboutLoaded = true;
  const roots = new Map();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, source = null, sourceObserver = null, resizeObserver = null;
  const schedule = () => {
    if (!roots.size || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; syncTexture(); });
  };
  function bindSource() {
    const next = document.getElementById('OudGlobalTexture');
    if (next === source) return;
    sourceObserver?.disconnect(); source = next;
    if (source) {
      sourceObserver = new MutationObserver(schedule);
      sourceObserver.observe(source, {childList:true, subtree:true, attributes:true, attributeFilter:['style','class','data-mode','data-reveal']});
    }
  }
  function syncTexture() {
    bindSource();
    const enabled = source && source.dataset.reveal === 'true';
    const src = enabled ? source.getBoundingClientRect() : null;
    const css = enabled ? getComputedStyle(source) : null;
    const mirror = enabled && source.classList.contains('oud-texture-tiled');
    const url = enabled ? css.getPropertyValue('--oud-texture-url').trim() || css.backgroundImage : '';
    const tiles = mirror ? Array.from(source.querySelectorAll('.oud-texture-tile')).map((el,i)=>({rect:el.getBoundingClientRect(), index:i})) : [];
    roots.forEach(({host,canvas},root) => {
      if (!host || !canvas || !root.isConnected) return;
      if (!enabled || root.dataset.oabIndependent === 'true') { host.hidden = true; return; }
      host.hidden = false;
      const rect = host.getBoundingClientRect();
      canvas.style.opacity = css.opacity;
      if (mirror) {
        const visible = tiles.filter(t=>t.rect.bottom>rect.top && t.rect.top<rect.bottom);
        const sig = JSON.stringify([url,rect.width,rect.height,visible.map(t=>[t.index,t.rect.left-rect.left,t.rect.top-rect.top,t.rect.width,t.rect.height])]);
        if (canvas.dataset.signature === sig) return;
        canvas.dataset.signature = sig;
        Object.assign(canvas.style,{left:'0px',top:'0px',width:rect.width+'px',height:rect.height+'px',backgroundImage:'none'});
        canvas.replaceChildren(...visible.map(({rect:t,index})=>{
          const el=document.createElement('div'); el.className='oab-texture-tile';
          Object.assign(el.style,{left:(t.left-rect.left)+'px',top:(t.top-rect.top)+'px',width:t.width+'px',height:t.height+'px',backgroundImage:url,transform:index%2?'scaleY(-1)':'none'});
          return el;
        }));
      } else {
        if (canvas.childElementCount) canvas.replaceChildren();
        delete canvas.dataset.signature;
        Object.assign(canvas.style,{left:(src.left-rect.left)+'px',top:(src.top-rect.top)+'px',width:src.width+'px',height:src.height+'px',backgroundImage:url,backgroundSize:css.backgroundSize,backgroundPosition:css.backgroundPosition,backgroundRepeat:css.backgroundRepeat});
      }
    });
  }
  function setup(root) {
    if (roots.has(root)) return;
    const abort = new AbortController(), signal=abort.signal;
    const state={abort,observer:null,host:root.querySelector('[data-oab-texture-host]'),canvas:root.querySelector('.oab-texture-canvas'),activate:null};
    roots.set(root,state);
    const tabs=Array.from(root.querySelectorAll('[data-oab-tab]'));
    const panels=tabs.map(tab=>document.getElementById(tab.getAttribute('aria-controls')));
    const activate=(i,focus=false)=>{
      if (!tabs[i]) return;
      tabs.forEach((tab,j)=>{tab.setAttribute('aria-selected',String(j===i));tab.tabIndex=j===i?0:-1;if(panels[j])panels[j].hidden=j!==i;});
      if(focus)tabs[i].focus(); schedule();
    };
    state.activate=activate;
    tabs.forEach((tab,i)=>{
      tab.addEventListener('click',()=>activate(i),{signal});
      tab.addEventListener('keydown',e=>{
        let next;
        if(e.key==='ArrowDown'||e.key==='ArrowRight')next=(i+1)%tabs.length;
        else if(e.key==='ArrowUp'||e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;
        else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;
        e.preventDefault();activate(next,true);
      },{signal});
    });
    const pause=root.querySelector('[data-oab-pause]');
    if(pause) pause.addEventListener('click',()=>{
      const paused=root.dataset.oabPaused!=='true';root.dataset.oabPaused=String(paused);
      pause.setAttribute('aria-pressed',String(paused));pause.setAttribute('aria-label',paused?'Resume marquee':'Pause marquee');pause.textContent=paused?'▶':'Ⅱ';
    },{signal});
    if(root.dataset.oabMotion==='true'&&!reduce.matches&&'IntersectionObserver' in window&&!document.documentElement.classList.contains('shopify-design-mode')){
      root.classList.add('oab-js');
      state.observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('oab-visible');state.observer.unobserve(entry.target);}}),{threshold:.08});
      root.querySelectorAll('.oab-reveal').forEach(el=>state.observer.observe(el));
    }
    resizeObserver?.observe(root);
  }
  function teardown(root) {
    const state=roots.get(root);if(!state)return;
    state.abort.abort();state.observer?.disconnect();resizeObserver?.unobserve(root);roots.delete(root);
  }
  function refresh() {
    roots.forEach((_,root)=>{if(!root.isConnected)teardown(root);});
    document.querySelectorAll('[data-oab-section]').forEach(setup);bindSource();schedule();
  }
  if('ResizeObserver' in window){resizeObserver=new ResizeObserver(schedule);resizeObserver.observe(document.body);}
  window.addEventListener('resize',schedule,{passive:true});window.addEventListener('load',refresh,{once:true});
  document.addEventListener('shopify:section:load',refresh);
  document.addEventListener('shopify:section:reorder',refresh);
  document.addEventListener('shopify:section:unload',e=>{roots.forEach((_,root)=>{if(e.target.contains(root))teardown(root);});schedule();});
  document.addEventListener('shopify:block:select',e=>{
    const root=e.target.closest('[data-oab-section]');const tab=e.target.closest('[data-oab-tab]');
    if(root&&tab){const tabs=Array.from(root.querySelectorAll('[data-oab-tab]'));roots.get(root)?.activate(tabs.indexOf(tab));}
    if(root?.classList.contains('oab-marquee'))root.dataset.oabPaused='true';
  });
  document.addEventListener('shopify:block:deselect',e=>{const root=e.target.closest('[data-oab-section]');if(root?.classList.contains('oab-marquee'))root.dataset.oabPaused='false';});
  document.addEventListener('click',e=>{
    const link=e.target.closest('[data-oab-section] a[href^="#"]');if(!link)return;
    const target=document.getElementById(link.hash.slice(1));if(!target)return;
    e.preventDefault();target.scrollIntoView({behavior:reduce.matches?'auto':'smooth',block:'start'});
    if(location.hash!==link.hash)history.pushState(null,'',link.hash);
  });
  refresh();
})();
