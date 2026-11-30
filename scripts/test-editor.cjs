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
    const dropdown = page.getByLabel('Section',{exact:true});
    const publish = page.getByRole('button',{name:'Publish website'});
    await preview.locator('.hero h1').waitFor();
    assert.match(await preview.locator('.hero h1').innerText(), /Process Equipment/);
    assert(await page.getByRole('button',{name:'Discard draft'}).isDisabled());
    await preview.locator('.hero h1').click({position:{x:8,y:8},force:true});
    await form.getByLabel('Text',{exact:true}).fill('Fabricated in Ankleshwar');
    assert.match(await preview.locator('.hero h1').innerText(), /^Fabricated in Ankleshwar/);
    const hidden = await dropdown.locator('option').evaluateAll(options => options.find(item => item.textContent.includes('Built around')).value);
    await dropdown.selectOption(hidden);
    await page.getByRole('button',{name:'Hide section'}).click();
    assert(await preview.locator('[data-editor-section="' + hidden + '"]').isHidden());
    await page.getByLabel('Section templates').selectOption('image');
    await page.getByRole('button',{name:'Add section'}).click();
    await form.getByLabel('Heading').fill('Inside the workshop');
    await form.getByLabel('Upload an image').setInputFiles({
      name:'workshop.webp',mimeType:'image/webp',buffer:readFileSync('public/assets/fabrication/welding.webp')
    });
    await preview.locator('.editor-block img').waitFor();
    assert.match(await preview.locator('.editor-block img').getAttribute('src'), /^data:image\/webp/);
    await page.getByRole('button',{name:'Move up'}).click();
    assert.equal(await preview.locator('#main > [data-editor-section]').nth(2).locator('h2').innerText(),'Inside the workshop');
    await page.getByLabel('Site accent').selectOption('blue');
    await page.getByRole('button',{name:'Mobile',exact:true}).click();
    assert((await page.locator('#editor-frame').boundingBox()).width <= 390);
    await page.getByLabel('Page',{exact:true}).selectOption('/about/');
    await preview.locator('.editorial-hero').waitFor();
    assert.equal(await preview.locator('body').getAttribute('data-editor-accent'),'blue');

    await page.reload();
    await preview.getByRole('heading',{name:'Inside the workshop'}).waitFor();
    assert(await publish.isDisabled());
    await page.getByLabel('GitHub access token').fill('github_pat_editor_fixture');
    await page.getByRole('button',{name:'Connect',exact:true}).click();
    await publish.click();
    await page.getByText('Could not publish. A newer website edit', {exact:false}).waitFor();
    assert.equal(saved,null);
    assert.equal(uploads.length,0);
    stale = false;
    await publish.click();
    await page.getByText('Saved to GitHub. The public website updates', {exact:false}).waitFor();
    assert.equal(saved.accent,'blue');
    assert(saved.pages['/'].hidden.includes(hidden));
    assert.equal(saved.pages['/'].blocks[0].heading,'Inside the workshop');
    assert.deepEqual(errors,[]);
    console.log('Website editor passed visual edits, section presets, image staging, ordering, hiding, responsive preview, draft restore and safe publishing with mocked GitHub.');
  } finally {
    await context.close();
  }
};
