'use strict';

(() => {
  const presets = {
    fade: ['Fade in', [{opacity:0},{opacity:1}]],
    'fade-out': ['Fade out and return', [{opacity:1},{opacity:.15},{opacity:1}]],
    up: ['Slide up', [{opacity:0,transform:'translateY(24px)'},{opacity:1,transform:'none'}]],
    down: ['Slide down', [{opacity:0,transform:'translateY(-24px)'},{opacity:1,transform:'none'}]],
    left: ['Slide from left', [{opacity:0,transform:'translateX(-32px)'},{opacity:1,transform:'none'}]],
    right: ['Slide from right', [{opacity:0,transform:'translateX(32px)'},{opacity:1,transform:'none'}]],
    grow: ['Zoom in', [{opacity:0,transform:'scale(.86)'},{opacity:1,transform:'none'}]],
    'zoom-out': ['Zoom out', [{opacity:0,transform:'scale(1.12)'},{opacity:1,transform:'none'}]],
    blur: ['Blur to clear', [{opacity:.1,filter:'blur(10px)'},{opacity:1,filter:'blur(0px)'}]],
    flip: ['Flip in', [{opacity:0,transform:'perspective(700px) rotateY(-50deg)'},{opacity:1,transform:'none'}]],
    turn: ['Rotate in', [{opacity:0,transform:'rotate(-9deg) scale(.92)'},{opacity:1,transform:'none'}]],
    reveal: ['Wipe reveal', [{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0)'}]],
    'reveal-up': ['Wipe upward', [{clipPath:'inset(100% 0 0 0)'},{clipPath:'inset(0)'}]],
    lift: ['Hover lift', [{transform:'none'},{transform:'translateY(-8px)'}]],
    'hover-grow': ['Hover zoom', [{transform:'none'},{transform:'scale(1.045)'}]],
    tilt: ['Hover tilt', [{transform:'none'},{transform:'perspective(900px) rotateX(3deg) rotateY(-4deg)'}]],
    shine: ['Brighten', [{filter:'brightness(1)'},{filter:'brightness(1.16)'}]],
    shadow: ['Raise shadow', [{boxShadow:'0 0 0 rgba(0,0,0,0)'},{boxShadow:'0 14px 28px rgba(0,0,0,.22)'}]],
    grayscale: ['Grayscale to colour', [{filter:'grayscale(1)'},{filter:'grayscale(0)'}]],
    pulse: ['Pulse', [{transform:'none'},{transform:'scale(1.06)'},{transform:'none'}]],
    bounce: ['Bounce', [{transform:'none'},{transform:'translateY(-14px)'},{transform:'translateY(5px)'},{transform:'none'}]],
    shake: ['Shake', [{transform:'none'},{transform:'translateX(-8px)'},{transform:'translateX(8px)'},{transform:'translateX(-4px)'},{transform:'none'}]],
    swing: ['Swing', [{transform:'none'},{transform:'rotate(5deg)'},{transform:'rotate(-3deg)'},{transform:'none'}]],
    wobble: ['Wobble', [{transform:'none'},{transform:'translateX(-7px) rotate(-3deg)'},{transform:'translateX(6px) rotate(2deg)'},{transform:'none'}]],
    float: ['Float', [{transform:'none'},{transform:'translateY(-12px)'},{transform:'none'}]],
    parallax: ['Scroll drift', [{transform:'translateY(16px)'},{transform:'translateY(-16px)'}]]
  };

  const triggers = {
    load:'On page load', scroll:'On entering view', hover:'On mouse hover',
    focus:'On keyboard focus', click:'On click', progress:'With scroll progress'
  };
  const easings = {smooth:'ease-in-out', out:'ease-out', in:'ease-in', steady:'linear', spring:'cubic-bezier(.22,1,.36,1)'};
  const properties = new Set([
    'opacity','transform','translate','scale','rotate','transformOrigin','filter','clipPath',
    'color','backgroundColor','borderColor','borderRadius','boxShadow','textShadow'
  ]);
  const kebab = key => key.replace(/[A-Z]/g, char => '-' + char.toLowerCase());
  const camel = key => key.trim().replace(/-([a-z])/g, (_,char) => char.toUpperCase());

  function normalizeFrames(input) {
    if (!Array.isArray(input) || input.length < 2 || input.length > 20) {
      throw new Error('Use 2–20 keyframes.');
    }
    let lastOffset = -1;
    return input.map(frame => {
      if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw new Error('Each keyframe must be an object.');
      const clean = {};
      let hasProperty = false;
      for (const [key,value] of Object.entries(frame)) {
        if (key === 'offset') {
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1 || value < lastOffset) {
            throw new Error('Offsets must run from 0 to 1 in increasing order.');
          }
          lastOffset = value;
          clean.offset = value;
          continue;
        }
        const css = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
        if (!properties.has(key) || typeof css !== 'string' || css.length > 220 ||
            !/^[a-z0-9#%.,()+\-\s/]+$/i.test(css) || /\b(?:url|var|env|attr)\s*\(/i.test(css) ||
            !CSS.supports(kebab(key),css)) {
          throw new Error('Unsupported animation property or value: ' + key.slice(0,40) + '.');
        }
        clean[key] = css;
        hasProperty = true;
      }
      if (!hasProperty) throw new Error('Each keyframe needs an animation property.');
      return clean;
    });
  }

  function parseCss(code) {
    const declaration = code.match(/^@keyframes\s+[a-z][\w-]*\s*\{([\s\S]*)\}\s*$/i);
    if (!declaration) throw new Error('Paste one complete CSS @keyframes block.');
    const frames = [];
    const remainder = declaration[1].replace(/([^{}]+)\{([^{}]*)\}/g, (_, points, rules) => {
      const styles = {};
      for (const rule of rules.split(';').filter(part => part.trim())) {
        const [key,value,...extra] = rule.split(':');
        if (!value || extra.length) throw new Error('Check the CSS keyframe declarations.');
        const property = camel(key);
        if (!properties.has(property)) throw new Error('Unsupported animation property: ' + property.slice(0,40) + '.');
        styles[property] = value.trim();
      }
      for (const point of points.split(',').map(part => part.trim().toLowerCase())) {
        if (point !== 'from' && point !== 'to' && !/^\d+(?:\.\d+)?%$/.test(point)) {
          throw new Error('Use from, to or percentage stops in CSS keyframes.');
        }
        frames.push({offset:point === 'from' ? 0 : point === 'to' ? 1 : parseFloat(point)/100,...styles});
        if (frames.length > 20) throw new Error('Use 2–20 keyframes.');
      }
      return '';
    });
    if (remainder.trim()) throw new Error('Use a single CSS @keyframes block with no selectors or extra rules.');
    return frames.sort((first,second) => first.offset-second.offset);
  }

  function parseCode(code) {
    if (code.length > 5000) throw new Error('Use up to 5,000 characters of keyframe code.');
    const input = code.trim();
    if (input.startsWith('[')) {
      let frames;
      try { frames = JSON.parse(input); } catch { throw new Error('Check the JSON keyframe syntax.'); }
      return normalizeFrames(frames);
    }
    return normalizeFrames(parseCss(input.replace(/\/\*[\s\S]*?\*\//g,'')));
  }

  function normalized(config) {
    if (!config || !Object.hasOwn(triggers,config.trigger) || !Object.hasOwn(easings,config.easing)) throw new Error('Choose a trigger and easing.');
    const {duration,delay,iterations} = config;
    if (!Number.isInteger(duration) || duration < 100 || duration > 5000 ||
        !Number.isInteger(delay) || delay < 0 || delay > 3000 ||
        !Number.isInteger(iterations) || iterations < 1 || iterations > 5) {
      throw new Error('Use 100–5,000 ms duration, 0–3,000 ms delay and 1–5 plays.');
    }
    const frames = config.effect === 'custom' ? normalizeFrames(config.frames) : presets[config.effect]?.[1];
    if (!frames) throw new Error('Choose an animation effect.');
    return {frames,duration,delay,iterations,easing:easings[config.easing]};
  }

  function play(node, config, {hold = false, scrub = false} = {}) {
    if (!node || node.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const {frames,duration,delay,iterations,easing} = normalized(config);
    return node.animate(frames,{duration,delay:scrub ? 0 : delay,iterations:scrub ? 1 : iterations,easing,fill:hold || scrub ? 'both' : 'none'});
  }

  function connect(doc) {
    const view = doc.defaultView;
    const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
    const eventScope = new AbortController();
    const active = new Map();
    const scrollEntries = new Map();
    const progress = new Map();
    let request = 0;

    function release(node, animation) {
      if (active.get(node)?.animation !== animation) return;
      animation.cancel();
      active.delete(node);
      if (progress.has(node)) scheduleProgress();
    }

    function start(node, config) {
      active.get(node)?.animation.cancel();
      const hold = ['hover','focus'].includes(config.trigger);
      const animation = play(node,config,{hold});
      if (!animation) return;
      active.set(node,{animation,trigger:config.trigger});
      if (!hold) animation.finished.then(() => release(node,animation),() => {});
    }

    function end(node, trigger) {
      const state = active.get(node);
      if (state?.trigger !== trigger) return;
      const {animation} = state;
      if ((animation.currentTime || 0) <= 0) release(node,animation);
      else if (animation.playbackRate > 0) {
        animation.reverse();
        animation.finished.then(() => release(node,animation),() => {});
      }
    }

    const observer = new view.IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const config = scrollEntries.get(entry.target);
        if (!config || motion.matches) continue;
        start(entry.target,config);
        if (!config.repeat) observer.unobserve(entry.target);
      }
    },{threshold:.08});

    function updateProgress() {
      request = 0;
      if (motion.matches) return;
      for (const [node,state] of progress) {
        if (active.has(node)) continue;
        const bounds = node.getBoundingClientRect();
        if (!bounds.height || bounds.bottom < 0 || bounds.top > view.innerHeight) continue;
        if (!state.animation) {
          state.animation = play(node,state.config,{scrub:true});
          state.animation?.pause();
        }
        const amount = (view.innerHeight - bounds.top) / (view.innerHeight + bounds.height);
        if (state.animation) state.animation.currentTime = Math.min(1,Math.max(0,amount)) * state.config.duration;
      }
    }

    const listen = (node,type,handler) => node.addEventListener(type,handler,{signal:eventScope.signal,passive:true});
    for (const node of doc.querySelectorAll('[data-studio-motion]')) {
      let configs;
      try { configs = JSON.parse(node.dataset.studioMotion); } catch { continue; }
      if (!Array.isArray(configs)) continue;
      for (const config of configs) {
        try { normalized(config); } catch { continue; }
        const ifEnabled = event => { if (!motion.matches && (event?.type !== 'pointerenter' || event.pointerType !== 'touch')) start(node,config); };
        if (config.trigger === 'load' && node.getClientRects().length) ifEnabled();
        if (config.trigger === 'hover') {
          listen(node,'pointerenter',ifEnabled);
          listen(node,'pointerleave',() => end(node,'hover'));
          if (!configs.some(item => item.trigger === 'focus')) {
            listen(node,'focusin',event => { if (event.target.matches(':focus-visible')) ifEnabled(event); });
            listen(node,'focusout',event => { if (!node.contains(event.relatedTarget)) end(node,'hover'); });
          }
        }
        if (config.trigger === 'focus') {
          listen(node,'focusin',event => { if (event.target.matches(':focus-visible')) ifEnabled(event); });
          listen(node,'focusout',event => { if (!node.contains(event.relatedTarget)) end(node,'focus'); });
        }
        if (config.trigger === 'click') listen(node,'click',ifEnabled);
        if (config.trigger === 'scroll') {
          scrollEntries.set(node,config);
          observer.observe(node);
        }
        if (config.trigger === 'progress') progress.set(node,{config,animation:null});
      }
    }
    function scheduleProgress() {
      if (!request) request = view.requestAnimationFrame(updateProgress);
    }
    if (progress.size) {
      listen(view,'scroll',scheduleProgress);
      listen(view,'resize',scheduleProgress);
      scheduleProgress();
    }
    function cancelAll() {
      for (const {animation} of active.values()) animation.cancel();
      active.clear();
      for (const state of progress.values()) {
        state.animation?.cancel();
        state.animation = null;
      }
    }
    listen(motion,'change',() => {
      if (motion.matches) cancelAll();
      else if (progress.size) scheduleProgress();
    });
    return () => {
      eventScope.abort();
      if (request) view.cancelAnimationFrame(request);
      observer.disconnect();
      cancelAll();
    };
  }

  window.studioMotion = {presets,triggers,easings,parseCode,normalized,play,connect};
  if (document.querySelector('[data-studio-motion]')) connect(document);
})();
