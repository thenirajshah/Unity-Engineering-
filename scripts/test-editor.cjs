const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const products = require('../src/products.json');
const published = require('../dist/admin/editor-data/index.json').published;

module.exports = async function testEditor({browser, serveBuiltFile}) {
  const origin = 'https://unity-engineering.pages.dev';
  const api = 'https://api.github.com/repos/thenirajshah/Unity-Engineering-';
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  try {
    await context.route(origin + '/**', serveBuiltFile);
    let saved = null;
    let uploads = [];
    let staged = null;
    let stale = true;
    await context.route(api + '**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.slice(new URL(api).pathname.length);
      assert.equal(request.headers().authorization, 'Bearer github_pat_editor_fixture');
      const json = request.postDataJSON();
      const send = data => route.fulfill({json: data});
      if (!path) return send({permissions:{push:true}});
      if (path === '/git/ref/heads/main') return send({object:{sha:'head'}});
      if (path === '/git/commits/head') return send({tree:{sha:'base-tree'}});
      if (path.endsWith('/products.json') || path.endsWith('/site-editor.json')) {
        assert.equal(url.searchParams.get('ref'), 'head');
        const data = path.endsWith('/products.json') ? products : stale ? {...published, accent:'forest'} : published;
        return send({content:Buffer.from(JSON.stringify(data)).toString('base64')});
      }
      if (path === '/git/blobs') {
        assert.equal(json.encoding, 'base64');
        assert.equal(Buffer.from(json.content, 'base64').subarray(8,12).toString(), 'WEBP');
        const blob = 'upload-' + uploads.length;
        uploads.push(blob);
        return send({sha:blob});
      }
      if (path === '/git/trees') {
        assert.equal(json.base_tree, 'base-tree');
        assert.equal(json.tree.length, 2);
        assert.match(json.tree[0].path, /^public\/assets\/editor\/uploads\/.+\.webp$/);
        assert(uploads.includes(json.tree[0].sha));
        assert.equal(json.tree[1].path, 'src/site-editor.json');
        staged = JSON.parse(json.tree[1].content);
        assert.equal(staged.pages['/'].blocks[0].src, json.tree[0].path.slice('public'.length));
        return send({sha:'editor-tree'});
      }
      if (path === '/git/commits') {
        assert.deepEqual(json.parents,['head']);
        assert.equal(json.tree,'editor-tree');
        return send({sha:'editor-commit'});
      }
      if (path === '/git/refs/heads/main') {
        assert.deepEqual(json,{sha:'editor-commit',force:false});
        saved = staged;
        return send({object:{sha:'editor-commit'}});
      }
      assert.fail(path);
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto(origin + '/admin/#website-editor');
    const preview = page.frameLocator('#editor-frame');
    const form = page.locator('#editor-settings');
    const layers = page.locator('#editor-layer-list');
    const publish = page.getByRole('button',{name:'Publish website'});
    await preview.locator('.hero h1').waitFor();
    assert.match(await preview.locator('.hero h1').innerText(), /Process Equipment/);
    assert(await preview.locator('#navigation').isVisible());
    assert(await page.getByRole('button',{name:'Discard draft'}).isDisabled());
    const draftFile = page.locator('#editor-draft-file');
    await draftFile.setInputFiles({
      name:'draft-backup.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({baseline:published,draft:{...published,accent:'forest'},staged:{}}))
    });
    await page.getByText('Draft imported.',{exact:false}).waitFor();
    assert.equal(await preview.locator('body').getAttribute('data-editor-accent'),'forest');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal(await preview.locator('body').getAttribute('data-editor-accent'),'orange');
    await preview.locator('.hero h1').dblclick({position:{x:8,y:8},force:true});
    const inline = preview.getByRole('textbox',{name:'Edit selected text'});
    await inline.fill('Fabricated in Ankleshwar');
    await inline.press('Enter');
    assert.match(await preview.locator('.hero h1').innerText(), /^Fabricated in Ankleshwar/);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert.match(await preview.locator('.hero h1').innerText(), /^Pharmaceutical/);
    await page.getByRole('button',{name:'Redo',exact:true}).click();
    assert.match(await preview.locator('.hero h1').innerText(), /^Fabricated in Ankleshwar/);
    await preview.locator('.hero-image img').click({force:true});
    const chooseImage = page.getByRole('button',{name:'Change image',exact:true});
    await chooseImage.click();
    const media = page.getByRole('dialog',{name:'Image library'});
    await media.getByRole('searchbox',{name:'Search images'}).fill('welding');
    assert(await media.getByRole('button',{name:'welding',exact:true}).isVisible());
    await media.getByRole('button',{name:'welding',exact:true}).click();
    await media.getByLabel('Image description').fill('Welding in the workshop');
    await media.getByRole('button',{name:'Use image'}).click();
    assert.match(await preview.locator('.hero-image img').getAttribute('src'),/fabrication\/welding\.webp$/);
    assert.equal(await preview.locator('.hero-image img').getAttribute('alt'),'Welding in the workshop');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert(!/fabrication\/welding/.test(await preview.locator('.hero-image img').getAttribute('src')));
    await preview.locator('.hero-image img').click({force:true});

    await form.getByRole('button',{name:'Animation',exact:true}).click();
    const motion = page.getByRole('dialog',{name:'Animation',exact:true});
    await motion.locator('#editor-motion-effect').selectOption('custom');
    const code = motion.getByRole('textbox',{name:'Custom keyframe code',exact:true});
    await code.fill('@keyframes broken { from { filter: url(attacker.svg); } to { filter: none; } }');
    await motion.getByRole('button',{name:'Apply animation'}).click();
    await motion.getByText('Unsupported animation property or value:',{exact:false}).waitFor();
    await code.fill('@keyframes lift { from { transform: translateY(0); } to { transform: translateY(-12px); } }');
    await motion.getByRole('button',{name:'Apply animation'}).click();
    await motion.getByText('Animation added to the draft.').waitFor();
    await motion.locator('#editor-motion-trigger').selectOption('click');
    await motion.locator('#editor-motion-effect').selectOption('custom');
    await code.fill('[{"opacity":1},{"opacity":0.6},{"opacity":1}]');
    await motion.getByRole('button',{name:'Apply animation'}).click();
    await motion.getByText('Animation added to the draft.').waitFor();
    await motion.getByRole('button',{name:'Close',exact:true}).click();
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    const motionImage = preview.locator('.hero-image img');
    await motionImage.hover({force:true});
    assert(await motionImage.evaluate(node => node.getAnimations().length > 0));
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.getByRole('heading',{name:'Site Studio'}).hover();
    await motionImage.hover({force:true});
    assert.equal(await motionImage.evaluate(node => node.getAnimations().length),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.getByRole('button',{name:'Back to editor',exact:true}).click();

    const intro = layers.getByRole('button',{name:'Built around your process.'});
    const hidden = await intro.locator('..').getAttribute('data-layer');
    await intro.click();
    await page.getByRole('button',{name:'Hide section'}).click();
    assert(await preview.locator('[data-editor-section="' + hidden + '"]').isHidden());
    await preview.getByRole('button',{name:'Add section before Find equipment for your process.'}).click({force:true});
    const templates = page.getByRole('dialog',{name:'Add a section'});
    assert.match(await templates.locator('#editor-library-location').innerText(),/Insert before Find equipment/);
    await templates.getByRole('button',{name:'Image and text'}).click();
    await form.getByLabel('Heading').fill('Inside the workshop');
    await form.getByRole('button',{name:'Choose an image'}).click();
    await media.getByLabel('Upload a photo').setInputFiles({
      name:'workshop.webp',mimeType:'image/webp',buffer:readFileSync('public/assets/fabrication/welding.webp')
    });
    await media.getByText('Ready to use.',{exact:false}).waitFor();
    await media.getByLabel('Image description').fill('Workshop welding');
    await media.getByRole('button',{name:'Use image'}).click();
    await preview.locator('.editor-block img').waitFor();
    assert.match(await preview.locator('.editor-block img').getAttribute('src'), /^data:image\/webp/);
    const inserted = layers.locator('[data-layer^="block-"]');
    const drop = layers.locator('[data-layer="' + hidden + '"]');
    await inserted.locator('.editor-grip').dragTo(drop, {targetPosition:{x:20,y:3}});
    assert.equal(await preview.locator('#main > [data-editor-section]').nth(2).locator('h2').innerText(),'Inside the workshop');
    await page.getByRole('button',{name:'Add section',exact:true}).click();
    const card = page.getByRole('dialog',{name:'Add a section'}).getByRole('button',{name:'Text section',exact:true});
    const target = preview.locator('[data-editor-section="equipment-band-1"]');
    await target.scrollIntoViewIfNeeded();
    const destination = await target.boundingBox();
    const paper = await page.locator('.editor-paper').boundingBox();
    const x = destination.x + 160;
    const y = Math.max(paper.y + 30,destination.y + 30);
    const source = await card.boundingBox();
    await page.mouse.move(source.x + source.width/2,source.y + source.height/2);
    await page.mouse.down();
    await page.mouse.move(x,y,{steps:20});
    await page.mouse.move(x+1,y+1,{steps:2});
    await page.mouse.up();
    assert.equal(await preview.locator('[data-editor-section]').evaluateAll((nodes) => {
      const at = nodes.findIndex(node => node.dataset.editorSection === 'equipment-band-1');
      return nodes[at-1].querySelector('h2')?.textContent;
    }),'Text section');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal(await preview.getByRole('heading',{name:'Text section',exact:true}).count(),0);
    await page.getByLabel('Site accent').selectOption('blue');
    await page.getByRole('button',{name:'Site design'}).click();
    const design = page.getByRole('dialog',{name:'Site design'});
    await design.getByLabel('Palette preset').selectOption('steel');
    const fillHex = async (container,name,value) => {
      const input = container.getByLabel(name + ' hex colour');
      await input.fill(value);
      await input.press('Tab');
    };
    await fillHex(design,'Page background','#eee9df');
    await fillHex(design,'Primary buttons','#264653');
    await design.getByLabel('Button shape').selectOption('pill');
    await design.getByRole('button',{name:'Done'}).click();
    assert.equal(await preview.locator('body').evaluate(node => getComputedStyle(node).backgroundColor),'rgb(238, 233, 223)');
    assert.equal(await preview.locator('.hero .btn').first().evaluate(node => getComputedStyle(node).backgroundColor),'rgb(38, 70, 83)');
    await page.getByRole('button',{name:'Tablet',exact:true}).click();
    assert.equal(await preview.locator('body').evaluate(() => window.innerWidth),768);
    await page.getByRole('button',{name:'Mobile',exact:true}).click();
    assert.equal(await preview.locator('body').evaluate(() => window.innerWidth),390);
    assert((await page.locator('#editor-frame').boundingBox()).width <= 390);
    await page.getByLabel('Page',{exact:true}).selectOption('/about/');
    await preview.locator('.editorial-hero').waitFor();
    assert.equal(await preview.locator('body').getAttribute('data-editor-accent'),'blue');

    await page.getByRole('button',{name:'Add page',exact:true}).click();
    const newPage = page.getByRole('dialog',{name:'Add a page'});
    await newPage.getByLabel('Page name').fill('Workshop Services');
    assert.equal(await newPage.getByLabel('URL slug').inputValue(),'workshop-services');
    await newPage.getByLabel('Page description').fill('Learn about Unity Engineering fabrication services.');
    await newPage.getByLabel('URL slug').fill('about');
    await newPage.getByRole('button',{name:'Create draft page'}).click();
    await newPage.getByText('This URL is already in use.',{exact:false}).waitFor();
    await newPage.getByLabel('URL slug').fill('workshop-services');
    await newPage.getByLabel('Show this page in the website footer').check();
    await newPage.getByRole('button',{name:'Create draft page'}).click();
    await preview.getByRole('heading',{name:'Workshop Services',exact:true}).waitFor();
    assert.equal(await preview.getByRole('link',{name:'Workshop Services',exact:true}).getAttribute('href'), '/workshop-services/');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await preview.locator('.hero h1').waitFor();
    assert.equal(await page.locator('#editor-page option[value="/workshop-services/"]').count(),0);
    await page.getByRole('button',{name:'Redo',exact:true}).click();
    await page.getByLabel('Page',{exact:true}).selectOption('/workshop-services/');
    await preview.getByRole('heading',{name:'Workshop Services',exact:true}).waitFor();
    await page.getByRole('button',{name:'Add section',exact:true}).click();
    await page.getByRole('dialog',{name:'Add a section'}).getByRole('button',{name:'Call to action'}).click();
    await form.getByLabel('Heading').fill('Discuss your project');
    await preview.getByRole('heading',{name:'Discuss your project',exact:true}).waitFor();
    await form.getByLabel('Button style').selectOption('outline');
    await form.getByText('Section colours and layout',{exact:true}).click();
    await fillHex(form,'Background','#143a32');
    await form.getByLabel('Text alignment').selectOption('center');
    assert.equal(await preview.locator('.editor-block').evaluate(node => getComputedStyle(node).backgroundColor),'rgb(20, 58, 50)');
    await page.getByRole('button',{name:'Duplicate section'}).click();
    assert.equal(await preview.locator('.editor-block').count(),2);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal(await preview.locator('.editor-block').count(),1);
    await page.getByRole('button',{name:'Page settings',exact:true}).click();
    const settings = page.getByRole('dialog',{name:'Page settings'});
    await settings.getByLabel('Browser and search title').fill('Workshop Services for Procurement');
    await settings.getByLabel('Browser and search title').press('Tab');
    await settings.getByLabel('Ask search engines to exclude this page').check();
    await settings.getByLabel('Show this page in the top menu').check();
    await settings.getByRole('button',{name:'Done'}).click();
    await page.getByRole('button',{name:'Add section',exact:true}).click();
    await page.getByRole('dialog',{name:'Add a section'}).getByRole('button',{name:'Frequently asked questions'}).click();
    await form.getByLabel('Question',{exact:true}).fill('How do I share my project requirements?');
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    await preview.getByText('How do I share my project requirements?',{exact:true}).click({force:true});
    assert(await preview.locator('details.studio-faq, .studio-faq details').evaluate(node => node.open));
    await page.getByRole('button',{name:'Back to editor',exact:true}).click();

    await page.reload();
    await preview.getByRole('heading',{name:'Inside the workshop'}).waitFor();
    await page.getByLabel('Page',{exact:true}).selectOption('/workshop-services/');
    await preview.getByRole('heading',{name:'Discuss your project',exact:true}).waitFor();
    assert(await publish.isDisabled());
    await page.getByRole('button',{name:'Connect GitHub'}).click();
    await page.getByLabel('GitHub access token').fill('github_pat_editor_fixture');
    await page.getByRole('button',{name:'Connect',exact:true}).click();
    await page.getByRole('button',{name:'Close',exact:true}).click();
    await publish.click();
    await page.getByText('Could not publish. A newer website edit', {exact:false}).waitFor();
    assert.equal(saved,null);
    assert.equal(uploads.length,0);
    stale = false;
    await publish.click();
    await page.getByText('Saved to GitHub. The public website updates', {exact:false}).waitFor();
    assert.equal(saved.accent,'blue');
    assert(saved.pages['/'].hidden.includes(hidden));
    assert.equal(saved.theme.background,'#eee9df');
    assert.equal(saved.theme.accent,'#264653');
    assert.equal(saved.theme.buttonShape,'pill');
    const [imageMotion] = Object.values(saved.pages['/'].motion);
    assert.equal(imageMotion.hover.frames[1].transform,'translateY(-12px)');
    assert.equal(imageMotion.click.frames[1].opacity,'0.6');
    assert.deepEqual(saved.newPages['/workshop-services/'], {
      title:'Workshop Services', description:'Learn about Unity Engineering fabrication services.', footer:true, header:true
    });
    const created = saved.pages['/workshop-services/'];
    const [cta,faq] = created.blocks;
    assert.equal(cta.heading,'Discuss your project');
    assert.equal(cta.variant,'outline');
    assert.equal(faq.items[0].title,'How do I share my project requirements?');
    assert.equal(created.design[cta.id].background,'#143a32');
    assert.deepEqual(created.seo,{title:'Workshop Services for Procurement',noindex:true});
    assert.equal(saved.pages['/'].blocks[0].heading,'Inside the workshop');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert(await page.getByLabel('Section',{exact:true}).isVisible());
    assert.deepEqual(errors,[]);
    console.log('Website editor passed in-canvas text, canvas insertion, template drag, visual media and undo, custom animation code and hover, contextual controls, undo and redo, section presets, draggable layers, image staging, responsive preview, draft restore, custom palettes, section styles, FAQs, SEO, new pages and safe publishing with mocked GitHub.');
  } finally {
    await context.close();
  }
};
