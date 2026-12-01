/*
 * Adapted from GSAP Vault's Parallax Hero and Image Clip Reveal.
 * Copyright (c) 2026 GSAP Vault (gsapvault.com). MIT; see vendor/GSAP-VAULT-MIT.txt.
 * Source: github.com/jaydickinson/free-gsap-effects at 12b7c0c144276322f240464181255b448752e56b.
 */
(() => {
  const {gsap, ScrollTrigger} = window;
  const home = document.body;
  if (!home.classList.contains('home') || !gsap || !ScrollTrigger) return;
  const hero = home.querySelector('[data-vault-parallax]');
  if (!hero) return;
  gsap.registerPlugin(ScrollTrigger);

  const CLOSED_CLIPS = {
    up: 'polygon(0% 100%, 42% 100%, 50% 94%, 58% 100%, 100% 100%, 0% 100%)',
    right: 'polygon(0% 0%, 0% 42%, 6% 50%, 0% 58%, 0% 100%, 0% 0%)'
  };
  const OPEN_CLIP = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 100%, 0% 0%)';
  const animations = gsap.matchMedia();

  // The homepage uses natural scrolling. The source's optional pin and smooth-scroll layer are omitted.
  animations.add('(min-width: 900px) and (pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)', () => {
    const layers = gsap.utils.toArray('[data-vault-depth]', hero).filter(layer => !layer.hasAttribute('data-studio-motion'));
    if (!layers.length) return;

    const speed = layer => Number(layer.dataset.vaultDepth) || 1;
    gsap.to(layers, {
      y: (_, layer) => (1 - speed(layer)) * 42,
      ease: 'none',
      scrollTrigger: {trigger:hero,start:'top top',end:'bottom top',scrub:.5}
    });

    // Scroll owns y in pixels. Pointer drift uses the independent percent components.
    const setters = layers.map(layer => ({
      depth:speed(layer),
      x:gsap.quickTo(layer,'xPercent',{duration:.45,ease:'power3.out'}),
      y:gsap.quickTo(layer,'yPercent',{duration:.45,ease:'power3.out'})
    }));
    function drift(event) {
      if (event.pointerType === 'touch') return;
      const rect = hero.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width - .5) * 2;
      const y = ((event.clientY - rect.top) / rect.height - .5) * 2;
      for (const layer of setters) {
        layer.x(x * layer.depth * 1.15);
        layer.y(y * layer.depth * 1.05);
      }
    }
    function reset() {
      for (const layer of setters) {
        layer.x(0);
        layer.y(0);
      }
    }
    hero.addEventListener('pointermove',drift,{passive:true});
    hero.addEventListener('pointerleave',reset,{passive:true});
    return () => {
      hero.removeEventListener('pointermove',drift);
      hero.removeEventListener('pointerleave',reset);
    };
  });

  animations.add('(prefers-reduced-motion: no-preference)', () => {
    for (const wrapper of home.querySelectorAll('[data-vault-reveal]')) {
      const image = wrapper.querySelector('img');
      if (!image || wrapper.hasAttribute('data-studio-motion') || image.hasAttribute('data-studio-motion')) continue;
      // Visitors restored midway down the page should see images already onscreen.
      if (wrapper.getBoundingClientRect().top < window.innerHeight * .68) continue;

      const figure = wrapper.closest('figure');
      const caption = figure?.querySelector('figcaption');
      const clip = CLOSED_CLIPS[wrapper.dataset.vaultReveal] || CLOSED_CLIPS.up;
      const timeline = gsap.timeline({
        scrollTrigger:{trigger:wrapper,start:'top 86%',once:true},
        onComplete:() => gsap.set([wrapper,image,caption].filter(Boolean),{clearProps:'clipPath,transform,opacity'})
      });
      timeline.fromTo(wrapper,{clipPath:clip},{clipPath:OPEN_CLIP,duration:.9,ease:'expo.inOut'},0)
        .fromTo(image,{scale:1.12},{scale:1,duration:1.08,ease:'power3.out'},0);
      if (caption) timeline.fromTo(caption,{y:9,opacity:.2},{y:0,opacity:1,duration:.35,ease:'power2.out'},.65);
    }
  });

  // Keep bfcache navigation usable while releasing timelines on a real unload.
  window.addEventListener('pagehide', event => {
    if (!event.persisted) animations.revert();
  });
})();
