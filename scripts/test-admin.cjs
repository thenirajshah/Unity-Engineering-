const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const products = require('../src/products.json');
const gallery = require('../src/gallery-uploads.json');

module.exports = async function testAdmin({browser, serveBuiltFile}) {
  const origin = 'https://unity-engineering.pages.dev';
  const api = 'https://api.github.com/repos/thenirajshah/Unity-Engineering-';
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  try {
    await context.route(origin + '/**', serveBuiltFile);
    let head = 'original-head';
    let tree = null;
    let updatedProducts = products;
    let uploadedGallery = gallery;
    let blocked = false;
    let denied = true;
    let pushes = 0;
    const blobs = new Map();
    await context.route(api + '**', async route => {
      const request = route.request();
      const {pathname, searchParams} = new URL(request.url());
      const relative = pathname.slice(new URL(api).pathname.length);
      const data = request.postDataJSON();
      assert.equal(request.headers().authorization, 'Bearer github_pat_test_fixture');
      const fulfill = (json, status = 200) => route.fulfill({status, json});
      if (relative === '') return fulfill({permissions: {push: !denied}});
      if (relative === '/git/ref/heads/main') return fulfill({object: {sha: head}});
      if (relative === '/git/commits/' + head) return fulfill({tree: {sha: 'tree-' + head}});
      if (relative.startsWith('/contents/')) {
        assert.equal(searchParams.get('ref'), head);
        const json = relative.endsWith('/products.json') ? updatedProducts : uploadedGallery;
        return fulfill({content: Buffer.from(JSON.stringify(json)).toString('base64')});
      }
      if (relative === '/git/blobs') {
        assert.equal(data.encoding, 'base64');
        const image = Buffer.from(data.content, 'base64');
        assert.equal(image.subarray(8,12).toString(), 'WEBP');
        const sha = 'blob-' + blobs.size;
        blobs.set(sha, image);
        return fulfill({sha}, 201);
      }
      if (relative === '/git/trees') {
        assert.equal(data.base_tree, 'tree-' + head);
        assert.equal(data.tree.length, 3);
        for (const asset of data.tree.slice(0,2)) {
          assert.match(asset.path, /^public\/assets\/equipment\/uploads\/.+\.webp$/);
          assert(blobs.has(asset.sha));
        }
        tree = data.tree;
        return fulfill({sha: 'pending-tree'}, 201);
      }
      if (relative === '/git/commits') {
        assert.equal(data.tree, 'pending-tree');
        assert.deepEqual(data.parents, [head]);
        return fulfill({sha: 'published-' + pushes}, 201);
      }
      if (relative === '/git/refs/heads/main') {
        assert.equal(data.force, false);
        if (blocked) return fulfill({}, 422);
        head = data.sha;
        pushes++;
        const change = tree.at(-1);
        if (change.path === 'src/products.json') updatedProducts = JSON.parse(change.content);
        else if (change.path === 'src/gallery-uploads.json') uploadedGallery = JSON.parse(change.content);
        else assert.fail(change.path);
        return fulfill({object: {sha: head}});
      }
      assert.fail(relative);
    });

    const page = await context.newPage();
    await page.goto(origin + '/admin/');
    const connect = page.getByRole('button', {name:'Connect', exact:true});
    const waitText = (id, text) => page.waitForFunction(([id, text]) => document.getElementById(id).textContent.includes(text), [id, text]);
    assert(await page.locator('#workspace').isHidden());
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
    await page.getByLabel('GitHub access token').fill('github_pat_test_fixture');
    await connect.click();
    await waitText('access-status', 'needs write access');
    assert(await page.locator('#workspace').isHidden());
    denied = false;
    await page.getByLabel('GitHub access token').fill('github_pat_test_fixture');
    await connect.click();
    await page.locator('#workspace').waitFor();
    assert.equal(await page.getByLabel('GitHub access token').inputValue(), '');
    assert.equal(await page.locator('#product option').count(), products.length + 1);
    await page.getByLabel('Equipment', {exact:true}).selectOption('jacketed-reactor');
    const input = page.getByLabel('New photo');
    await input.setInputFiles({name:'bad.webp',mimeType:'image/webp',buffer:Buffer.from('invalid photo')});
    await waitText('publish-status', 'Choose a JPEG, PNG or WebP photo');
    assert(await page.getByRole('button',{name:'Publish image'}).isDisabled());
    const fixture = readFileSync('public/assets/equipment/jacketed-reactor-steel-grey.webp');
    await input.setInputFiles({name:'fixture.webp',mimeType:'image/webp',buffer:fixture});
    await waitText('publish-status', 'Photo ready');
    assert(await page.locator('#upload-preview').isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'Publish image'}).click();
    await waitText('publish-status', 'Product photo replaced');
    assert.equal(pushes,1);
    const replacement = updatedProducts.find(p => p.slug === 'jacketed-reactor');
    assert.match(replacement.approved_image.asset, /^equipment\/uploads\/jacketed-reactor-/);
    assert.equal(replacement.approved_image.detail, undefined);
    assert.equal(updatedProducts[1].approved_image.asset, products[1].approved_image.asset);

    await page.getByLabel('Action').selectOption('gallery');
    await page.getByLabel('Gallery caption').fill('Drive and flange view');
    await input.setInputFiles({name:'fixture.webp',mimeType:'image/webp',buffer:fixture});
    await waitText('publish-status', 'Photo ready');
    await page.getByRole('checkbox').check();
    blocked = true;
    await page.getByRole('button',{name:'Publish image'}).click();
    await waitText('publish-status','Publishing failed');
    assert.equal(pushes,1);
    blocked = false;
    await page.getByRole('button',{name:'Publish image'}).click();
    await waitText('publish-status','Gallery photo added');
    assert.equal(pushes,2);
    assert.equal(uploadedGallery.at(-1).product,'jacketed-reactor');
    assert.equal(uploadedGallery.at(-1).caption,'Drive and flange view');
    assert.equal(await page.evaluate(() => JSON.stringify([localStorage.length,sessionStorage.length])),'[0,0]');
    await page.getByRole('button',{name:'Disconnect'}).click();
    assert(await page.locator('#workspace').isHidden());
    assert.equal(await page.getByLabel('GitHub access token').inputValue(),'');
    console.log('Image admin passed access, preview, invalid file, product replacement, rejected publish retry, gallery upload and credential clearing checks with mocked GitHub.');
  } finally {
    await context.close();
  }
};
