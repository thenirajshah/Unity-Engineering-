/* Test built documents using a virtual HTTPS origin. No servers or network needed. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const products = require('../src/products.json');
const categories = require('../src/categories.json');
const testLookbook = require('./test-lookbook.cjs');
const testAdmin = require('./test-admin.cjs');
const testEditor = require('./test-editor.cjs');

const origin = 'https://unity-engineering.test';
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary',
  '.pdf': 'application/pdf', '.json': 'application/json', '.woff2': 'font/woff2'
};

async function run() {
  fs.mkdirSync('test-results', { recursive:true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined
  });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const errors = [];
  const headerConfig = fs.readFileSync('public/_headers','utf8').split('\n\n')[0].split('\n').slice(1).filter(Boolean);
  const securityHeaders = Object.fromEntries(headerConfig.map((line) => {
    const colon = line.indexOf(':');
    return [line.slice(0,colon).trim(),line.slice(colon + 1).trim()];
  }));
  await context.addInitScript(() => {
    window.lab = { lcp:null, shifts:0 };
    new PerformanceObserver(list => {
      window.lab.lcp = list.getEntries().at(-1)?.startTime ?? window.lab.lcp;
    }).observe({type:'largest-contentful-paint',buffered:true});
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.lab.shifts += entry.value;
    }).observe({type:'layout-shift',buffered:true});
  });
  const serveBuiltFile = async route => {
    const routePath = new URL(route.request().url()).pathname;
    const name = path.resolve('dist', '.' + routePath);
    const file = routePath.endsWith('/') ? path.join(name, 'index.html') : name;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return route.fulfill({ path: 'dist/404.html', status:404, contentType:'text/html' });
    }
    return route.fulfill({ path: file, contentType: types[path.extname(file)], headers: { ...securityHeaders, 'content-length':String(fs.statSync(file).size) } });
  };
  await context.route(origin + '/**', serveBuiltFile);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  page.on('request', request => {
    if (/\.glb(?:$|\?)|\/assets\/engine\.js(?:$|\?)/.test(request.url())) errors.push('Unexpected model request ' + request.url());
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/assets/')) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  await testAdmin({browser, serveBuiltFile});
  await testEditor({browser, serveBuiltFile});
  await testLookbook({ browser, page, origin, serveBuiltFile });
  const routes = fs.readdirSync('dist', { recursive:true })
    .filter(name => name.endsWith('index.html'))
    .map(name => '/' + name.replace(/index\.html$/, ''));
  assert.equal(routes.length, 45);
  for (const width of [320,360,375,390,430,768,1024,1440,1920,2560]) {
    await page.setViewportSize({width, height:900});
    for (const route of routes) {
      const response = await page.goto(origin + route);
      assert.equal(response.status(), 200, route);
      assert(await page.locator('h1').isVisible(), route);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth
        ? [...document.querySelectorAll('body *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1)
          .slice(0, 8).map(element => element.outerHTML.slice(0, 85))
        : []);
      assert.deepEqual(overflow, [], `Overflow at ${width} on ${route}`);
    }
    if ([360,768,1440].includes(width)) {
      await page.goto(origin + '/');
      await page.locator('.hero-art img').evaluate(image => image.decode());
      await page.screenshot({path:`test-results/home-${width}.png`});
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin);
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await page.locator('.mega summary').click();
  assert(await page.locator('.mega-grid a.menu-cat').count() === 6);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:'Menu',exact:true}).getAttribute('aria-expanded'), 'false');

  await page.goto(origin + '/products/');
  const mobilePhoto = await page.locator('.card img').first().boundingBox();
  assert(mobilePhoto.width >= 340 && mobilePhoto.height >= 340);
  await page.screenshot({path:'test-results/catalogue-390.png'});
  await page.goto(origin + '/products/shell-tube-heat-exchanger/');
  const fullView = page.locator('.product-image-link img');
  await fullView.evaluate(img => img.decode());
  const exchanger = products.find(p => p.kind === 'exchanger').approved_image;
  if (exchanger.full) {
    const photoBounds = await fullView.boundingBox();
    assert(photoBounds.width / photoBounds.height > 1.8);
  }
  const imagePath = async locator => new URL(await locator.getAttribute('src'), origin).pathname;
  const exchangerPath = '/assets/' + (exchanger.full || exchanger).asset;
  assert.equal(await page.locator('#product-photos figcaption').count(), 0);
  const zoomEquipment = page.getByRole('link', {name:'Zoom equipment image'});
  await zoomEquipment.click();
  const largeView = page.getByRole('dialog', {name:'Equipment image'}).locator('img');
  await largeView.evaluate(img => img.decode());
  assert.equal(await imagePath(largeView), exchangerPath);
  await page.screenshot({path:'test-results/exchanger-zoom-390.png'});
  await page.getByRole('button', {name:'Close image'}).click();
  if (exchanger.detail && !exchanger.verified_comparison?.verified) {
    await page.getByRole('button', {name:'Component detail'}).click();
    await zoomEquipment.click();
    await largeView.evaluate(img => img.decode());
    assert.equal(await imagePath(largeView), '/assets/' + exchanger.detail);
    await page.getByRole('button', {name:'Close image'}).click();
    await page.getByRole('button', {name:'Full equipment'}).click();
    assert.equal(await imagePath(fullView), exchangerPath);
  }


  await page.setViewportSize({width:1440,height:950});
  await page.goto(origin + '/');
  assert.equal(await page.locator('.hero h1').evaluate(heading => getComputedStyle(heading).animationName), 'none');
  assert.match(await page.locator('.hero h1').innerText(), /Pharmaceutical & Chemical\s+Process Equipment/);
  assert.equal(await page.locator('.hero img').getAttribute('fetchpriority'), 'high');
  assert.equal(await page.locator('.hero').getByRole('link', {name:'Explore Equipment'}).getAttribute('href'), '/products/');
  assert.equal(await page.locator('.hero').getByRole('link', {name:'Request a Quote'}).getAttribute('href'), '/quotation/');
  await page.evaluate(() => scrollTo(0, 61));
  await page.locator('.header.is-scrolled').waitFor();
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('.header.is-scrolled').waitFor({state:'hidden'});
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await page.locator('.hero h1').evaluate(heading => getComputedStyle(heading).animationName), 'intro');
  await page.waitForFunction(() => window.gsap?.version === '3.15.1' &&
    window.ScrollTrigger.getAll().some(effect => effect.trigger.matches('[data-vault-parallax]')));
  const heroBox = await page.locator('.hero').boundingBox();
  await page.mouse.move(heroBox.x + heroBox.width * .8,heroBox.y + heroBox.height * .5);
  await page.waitForFunction(() => Math.abs(window.gsap.getProperty('.hero-art','xPercent')) > .2);
  const reveal = page.locator('.proof-story [data-vault-reveal]');
  assert.match(await reveal.evaluate(node => node.style.clipPath), /polygon/);
  await reveal.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('.proof-story [data-vault-reveal]').style.clipPath === '');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => window.ScrollTrigger.getAll().length === 0 &&
    document.querySelector('.hero-art').style.transform === '');
  await page.evaluate(() => scrollTo(0,0));
  await page.locator('.mega summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.mega-grid a').count(), 29);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.mega summary').evaluate(el => el === document.activeElement), true);

  await page.goto(origin + '/products/');
  assert.equal(await page.locator('script[src*="gsap-3.15.1"]').count(),0);
  await page.locator('.card img').evaluateAll(images => Promise.all(images.slice(0,3).map(image => image.decode())));
  const desktopPhoto = await page.locator('.card img').first().boundingBox();
  assert(desktopPhoto.width >= 600 && desktopPhoto.height >= 600);
  await page.screenshot({path:'test-results/catalogue-1440.png'});
  await page.locator('#search').fill('Limpet coil');
  assert.equal(await page.locator('#count').textContent(),'1 equipment entry');
  await page.locator('.card:visible .preview').click();
  assert(await page.getByRole('dialog').isVisible());
  assert(await page.getByRole('dialog').getByRole('img', {name: /Limpet Coil Reactors/}).isVisible());
  await page.keyboard.press('Escape');
  await page.locator('#category').selectOption('4');
  assert(await page.locator('#no-results').isVisible());
  await page.locator('#search').fill('');
  assert.equal(await page.locator('#count').textContent(),'7 equipment entries');
  await page.getByRole('button',{name:'Clear filters'}).click();
  assert.equal(await page.locator('#count').textContent(),'23 equipment entries');
  for (const [index] of categories.entries()) {
    await page.locator('#category').selectOption(String(index));
    assert.equal(await page.locator('.card:visible').count(), products.filter(product => product.cat === index).length);
  }

  await page.goto(origin + '/products/limpet-coil-reactors/');
  const galleryPhoto = page.locator('.product-image-link img');
  await galleryPhoto.evaluate(image => image.decode());
  await page.screenshot({path:'test-results/reactor-1440.png'});
  const limpet = products.find(p => p.kind === 'reactor-limpet');
  const limpetPhoto = limpet.approved_image;
  const hasDetail = limpetPhoto.detail && !limpetPhoto.verified_comparison?.verified;
  if (hasDetail) {
    await page.getByRole('button',{name:'Component detail'}).click();
    assert.equal(await imagePath(galleryPhoto), '/assets/' + limpetPhoto.detail);
  }
  await page.getByRole('link',{name:'Zoom equipment image'}).click();
  await page.locator('.image-dialog img').evaluate(image => image.decode());
  assert(await page.getByRole('dialog',{name:'Equipment image'}).isVisible());
  await page.keyboard.press('Escape');
  if (hasDetail) await page.getByRole('button',{name:'Full equipment'}).click();
  assert.equal(await imagePath(galleryPhoto), '/assets/' + (limpetPhoto.full || limpetPhoto).asset);
  const productWhatsApp = new URL(await page.getByRole('link',{name:'Enquire on WhatsApp'}).getAttribute('href'));
  assert.equal(productWhatsApp.pathname, '/919898828701');
  assert(productWhatsApp.searchParams.get('text').includes('Limpet Coil Reactors'));
  await page.goto(origin + '/manufacturing/');
  await page.locator('.editorial-hero img').evaluate(image => image.decode());
  await page.screenshot({path:'test-results/manufacturing-1440.png'});

  await page.goto(origin + '/quotation/?equipment=limpet-coil-reactors');
  assert.equal(await page.locator('#equipment-name').inputValue(),'limpet-coil-reactors');
  assert.equal(await page.locator('#equipment-category').inputValue(),'0');
  assert.equal(await page.locator('#enquiry').getByText(/capacity|sizing|working volume/i).count(), 0);
  assert.equal(await page.locator('form').evaluate(form => form.checkValidity()), false);
  await page.locator('#equipment-category').selectOption('1');
  assert.equal(await page.locator('#equipment-name').inputValue(),'');
  await page.locator('#equipment-name').selectOption('shell-tube-heat-exchanger');
  for (const [field,value] of Object.entries({name:'Testing',company:'Sample Company',email:'qa@example.test',phone:'+919999999999',pressure:'3 barg',requirements:'Example enquiry only'})) {
    await page.locator('#'+field).fill(value);
  }
  await page.evaluate(() => { window.open = (url) => { window.draftUrl = url; }; });
  await page.getByRole('button',{name:'Open WhatsApp draft'}).click();
  const draft = new URL(await page.evaluate(() => window.draftUrl));
  assert.equal(draft.origin + draft.pathname,'https://wa.me/919898828701');
  assert(draft.searchParams.get('text').includes('Example enquiry only'));
  assert(draft.searchParams.get('text').includes('Equipment name: Shell & Tube Heat Exchanger'));
  assert(draft.searchParams.get('text').includes('Design pressure: 3 barg'));
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.protocol === 'mailto:') window.emailDraft = this.href;
      else click.call(this);
    };
  });
  await page.getByRole('button',{name:'Open email draft'}).click();
  const emailDraft = new URL(await page.evaluate(() => window.emailDraft));
  assert.equal(emailDraft.pathname,'info@unityengineering.in');
  assert(emailDraft.searchParams.get('body').includes('Example enquiry only'));
  assert(emailDraft.searchParams.get('body').includes('Design pressure: 3 barg'));
  assert.equal(await page.locator('#form-status').textContent(),'Review and send the draft in your email app.');
  assert.equal(await page.locator('a[href^="tel:"]').first().getAttribute('href'),'tel:+919898828701');
  assert.equal(await page.locator('a[href^="mailto:"]').first().getAttribute('href'),'mailto:info@unityengineering.in');

  for (const p of products) {
    const response = await page.goto(origin + '/products/' + p.slug + '/');
    assert.equal(response.status(), 200);
    assert.equal(await page.locator('h1').textContent(), p.title);
    const href = '/quotation/?equipment=' + p.slug;
    assert.equal(await page.locator('.product-hero [href^="/quotation/"]').getAttribute('href'), href);
    assert.equal(await page.locator('.nav-quote').getAttribute('href'), href);
    await page.locator('.product-image-link img').evaluate(image => image.decode());
    assert.equal(await page.locator('[data-viewer], canvas').count(), 0);
    assert.equal(await page.locator('[data-equipment-comparison]').count(), p.approved_image.verified_comparison?.verified ? 1 : 0);
  }
  await page.goto(origin + '/quotation/?equipment=gmp-semi-gmp-reactors');
  assert.equal(await page.locator('#equipment-name').inputValue(), 'jacketed-reactor');
  await page.goto(origin + '/products/?q=RCVD&category=4');
  assert.equal(await page.locator('.card:visible').count(), 1);
  assert.match(await page.locator('.card:visible h2').innerText(), /Rotocone Vacuum Dryer/);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.waitForFunction(() => location.search === '');
  await page.locator('#search').fill('jacketed');
  await page.waitForFunction(() => new URLSearchParams(location.search).get('q') === 'jacketed');
  await page.reload();
  assert.equal(await page.locator('#search').inputValue(), 'jacketed');
  assert.equal(await page.locator('.card:visible h2').innerText(), 'Jacketed Reactor');
  await page.locator('.card:visible').getByRole('link', {name:'View details'}).click();
  await page.reload();
  assert.equal(await page.locator('h1').innerText(), 'Jacketed Reactor');
  await page.getByRole('link', {name:'Engineering details',exact:true}).click();
  await page.waitForFunction(() => {
    const section = document.querySelector('#engineering').getBoundingClientRect();
    return section.top >= document.querySelector('.header').getBoundingClientRect().bottom;
  });
  await page.locator('.product-hero').getByRole('link', {name:'Enquire about this equipment',exact:true}).click();
  await page.waitForFunction(() => document.querySelector('#equipment-name')?.value === 'jacketed-reactor');
  assert.equal(await page.locator('#equipment-name option:checked').textContent(), 'Jacketed Reactor');
  await page.goto(origin + '/gallery/');
  const limpetGalleryPhoto = page.locator(`img[src="/assets/${(limpet.gallery_image || limpetPhoto).asset}"]`);
  await limpetGalleryPhoto.scrollIntoViewIfNeeded();
  await limpetGalleryPhoto.evaluate(img => img.decode());
  for (const [slug] of categories) {
    assert.equal((await page.goto(origin + '/products/categories/' + slug + '/')).status(),200);
  }
  await page.goto(origin + '/industries/');
  assert.equal(await page.locator('.industry-grid article').count(), 5);
  await page.goto(origin + '/products/categories/heat-exchangers-columns/');
  assert(await page.locator('main').getByRole('link',{name:'Columns',exact:true}).isVisible());
  assert.equal((await page.goto(origin + '/missing')).status(),404);
  await page.goto(origin + '/catalogue/');
  const pendingDownload = page.waitForEvent('download');
  await page.getByRole('link',{name:'Download equipment catalogue PDF'}).click();
  const downloaded = await pendingDownload;
  assert.equal(downloaded.suggestedFilename(),'catalogue.pdf');
  await page.goto(origin);
  await page.locator('.hero-art img').evaluate(image => image.decode());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const pdf = await page.evaluate(async () => {
    const response = await fetch('/assets/catalogue.pdf');
    return { type:response.headers.get('content-type'), magic:new TextDecoder().decode((await response.arrayBuffer()).slice(0,5)) };
  });
  assert.deepEqual(pdf,{type:'application/pdf',magic:'%PDF-'});
  assert.deepEqual(errors, []);
  const timing = await page.evaluate(() => ({
    lcpMilliseconds: Math.round(window.lab.lcp),
    cumulativeLayoutShift: window.lab.shifts,
    decodedResourceBytes: performance.getEntriesByType('resource').filter(entry => !entry.name.endsWith('.pdf')).reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    heroImagePixels: document.querySelector('.hero-art img').naturalWidth,
    viewport: innerWidth
  }));
  fs.writeFileSync('test-results/browser-metrics.json',JSON.stringify(timing,null,2));
  await page.setViewportSize({width:390,height:900});
  await page.goto(origin);
  await page.locator('.hero-art img').evaluate(image => image.decode());
  await page.screenshot({path:'test-results/home-390.png'});
  console.log('Chromium passed all 45 routes at ten viewport widths, navigation, zoom, product WhatsApp, filters, quotation drafts, gallery images, no 3D requests, legacy enquiry, shareable filters, 404 and PDF checks.');
  await browser.close();
}
run().catch((error) => { console.error(error); process.exit(1); });
