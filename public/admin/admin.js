'use strict';

const repository = 'thenirajshah/Unity-Engineering-';
const production = document.body.dataset.studioOrigin || 'https://unity-engineering.pages.dev';
const apiRoot = 'https://api.github.com/repos/' + repository;
const $ = id => document.getElementById(id);
const accessForm = $('access-form');
const imageForm = $('image-form');
const tokenInput = $('access-token');
const productSelect = $('product');
const fileInput = $('photo-file');
const publish = $('publish');
const commitLink = $('commit-link');

let token = '';
let products = [];
let prepared = null;
let editorMode = false;

async function github(path, method = 'GET', body) {
  const response = await fetch(apiRoot + path, {
    method,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? {'Content-Type': 'application/json'} : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    const errors = {
      401: 'GitHub rejected the token. Connect again with a valid token.',
      403: 'GitHub denied this action. Check the token’s repository and Contents permissions.',
      404: 'GitHub could not access the website repository with this token.',
      409: 'The repository changed during upload. Review the image and try publishing again.',
      422: 'GitHub declined the update. Check branch rules or retry if another update was published.'
    };
    throw new Error(errors[response.status] || 'GitHub returned error ' + response.status + '. Try again.');
  }
  return response.json();
}

async function branchHead() {
  return (await github('/git/ref/heads/main')).object.sha;
}

async function readJson(path, head) {
  const file = await github('/contents/' + path + '?ref=' + encodeURIComponent(head));
  const bytes = Uint8Array.from(atob(file.content), letter => letter.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function showCurrent() {
  const product = products.find(item => item.slug === productSelect.value);
  $('current-preview').hidden = !product;
  if (product) {
    const photo = product.approved_image;
    $('current-photo').src = '/assets/' + (photo.full || photo).asset;
  }
}

function showProducts(next) {
  products = next;
  const selected = productSelect.value;
  productSelect.replaceChildren(new Option('Select equipment', ''));
  for (const product of products) productSelect.add(new Option(product.title, product.slug));
  productSelect.value = selected;
  showCurrent();
}

function clearAccess() {
  token = '';
  tokenInput.value = '';
  tokenInput.disabled = false;
  products = [];
  imageForm.reset();
  $('caption-field').hidden = true;
  $('workspace').hidden = true;
  $('disconnect').hidden = true;
  $('connect').disabled = false;
  $('upload-preview').hidden = true;
  $('new-photo').removeAttribute('src');
  $('current-photo').removeAttribute('src');
  $('publish-status').textContent = '';
  commitLink.hidden = true;
  prepared = null;
  document.dispatchEvent(new Event('admin-access-change'));
}

$('disconnect').addEventListener('click', () => {
  clearAccess();
  $('access-status').textContent = 'Disconnected.';
  tokenInput.focus();
});

if (location.origin === production) {
  $('connect').disabled = false;
} else {
  tokenInput.disabled = true;
  $('access-status').textContent = 'Publishing is available from the live admin workspace at studio.unity-engineering.pages.dev/admin/.';
}

accessForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (location.origin !== production || $('connect').disabled) return;
  const value = tokenInput.value.trim();
  if (!/^github_pat_[A-Za-z0-9_]+$/.test(value)) {
    $('access-status').textContent = 'Enter a fine-grained GitHub personal access token.';
    return;
  }
  token = value;
  tokenInput.value = '';
  tokenInput.disabled = true;
  $('connect').disabled = true;
  $('access-status').textContent = 'Checking GitHub access…';
  try {
    const repo = await github('');
    if (!repo.permissions?.push) throw new Error('This GitHub account needs write access to Unity-Engineering-.');
    showProducts(await readJson('src/products.json', await branchHead()));
    $('disconnect').hidden = false;
    $('workspace').hidden = editorMode;
    document.dispatchEvent(new Event('admin-access-change'));
    $('access-status').textContent = 'Connected to Unity-Engineering-.';
    (editorMode ? $('editor-publish') : $('operation')).focus();
  } catch (error) {
    clearAccess();
    $('access-status').textContent = error.message;
  }
});

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

async function encodeImage(bitmap, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob || blob.type !== 'image/webp') throw new Error('This browser could not create a WebP image.');
  return {width: canvas.width, height: canvas.height, data: await dataUrl(blob)};
}

async function preparePhoto(file) {
  if (file.size > 15 * 1024 * 1024) throw new Error('Choose a photo smaller than 15 MB.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
  const webp = String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  if (!jpeg && !png && !webp) throw new Error('Choose a JPEG, PNG or WebP photo.');
  const bitmap = await createImageBitmap(file);
  try {
    const full = await encodeImage(bitmap, 1440, .87);
    const small = full.width > 600 ? await encodeImage(bitmap, 600, .82) : null;
    return {full, small};
  } finally {
    bitmap.close();
  }
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  prepared = null;
  publish.disabled = true;
  $('upload-preview').hidden = true;
  $('new-photo').removeAttribute('src');
  $('permission').checked = false;
  commitLink.hidden = true;
  if (!file) {
    $('publish-status').textContent = '';
    return;
  }
  $('publish-status').textContent = 'Preparing photo…';
  try {
    const image = await preparePhoto(file);
    if (!token || file !== fileInput.files[0]) return;
    prepared = image;
    $('new-photo').src = image.full.data;
    $('upload-preview').hidden = false;
    $('publish-status').textContent = 'Photo ready. Review it before publishing.';
    publish.disabled = false;
  } catch (error) {
    if (file === fileInput.files[0]) $('publish-status').textContent = 'Could not prepare the photo. ' + error.message;
  }
});

productSelect.addEventListener('change', () => {
  $('permission').checked = false;
  showCurrent();
});
$('operation').addEventListener('change', () => {
  $('permission').checked = false;
  $('caption-field').hidden = $('operation').value !== 'gallery';
});

async function photoBlob(image, asset) {
  const blob = await github('/git/blobs', 'POST', {
    encoding: 'base64',
    content: image.data.split(',')[1]
  });
  return {path: 'public/assets/' + asset, mode: '100644', type: 'blob', sha: blob.sha};
}

async function commitFiles(head, base, dataPath, data, assets, message) {
  const tree = await github('/git/trees', 'POST', {
    base_tree: base,
    tree: [...assets, {path: dataPath, mode: '100644', type: 'blob', content: JSON.stringify(data, null, 2) + '\n'}]
  });
  const created = await github('/git/commits', 'POST', {
    message,
    tree: tree.sha,
    parents: [head]
  });
  await github('/git/refs/heads/main', 'PATCH', {sha: created.sha, force: false});
  return created.sha;
}

const editorAccess = {
  connected: () => Boolean(token && products.length),
  save: async (baseline, draft, uploads) => {
    const head = await branchHead();
    const path = 'src/site-editor.json';
    const [commit, latest] = await Promise.all([github('/git/commits/' + head), readJson(path, head)]);
    if (JSON.stringify(latest) !== JSON.stringify(baseline)) {
      throw new Error('A newer website edit is already saved. Reload after its Cloudflare build and review the latest version.');
    }
    const assets = await Promise.all(uploads.map(([asset, image]) => photoBlob(image, asset.slice('/assets/'.length))));
    const sha = await commitFiles(head, commit.tree.sha, path, draft, assets, 'Publish website design changes');
    return 'https://github.com/' + repository + '/commit/' + sha;
  }
};

$('show-media').addEventListener('click', () => showEditor(false));
$('show-editor').addEventListener('click', () => showEditor(true));

function showEditor(active) {
  editorMode = active;
  $('show-editor').setAttribute('aria-pressed', String(active));
  $('show-media').setAttribute('aria-pressed', String(!active));
  $('editor').hidden = !active;
  document.body.classList.toggle('studio-mode', active);
  $('admin-access').hidden = active;
  $('editor-open-access').setAttribute('aria-expanded', 'false');
  $('editor-close-access').hidden = !active;
  $('workspace').hidden = active || !editorAccess.connected();
  if (active) document.dispatchEvent(new Event('site-editor-open'));
}

async function publishPhoto(slug, operation, caption, image) {
  const gallery = operation === 'gallery';
  const head = await branchHead();
  const [commit, latestProducts] = await Promise.all([
    github('/git/commits/' + head),
    readJson('src/products.json', head)
  ]);
  const product = latestProducts.find(item => item.slug === slug);
  if (!product) throw new Error('This equipment was removed. Reconnect to refresh the list.');
  const stem = 'equipment/uploads/' + slug + '-' + crypto.randomUUID();
  const approval = {
    asset: stem + '.webp',
    width: image.full.width,
    height: image.full.height,
    label: 'Equipment photo',
    reference: 'Uploaded by a Unity Engineering repository editor with permission to publish'
  };
  const dataPath = gallery ? 'src/gallery-uploads.json' : 'src/products.json';
  let data = latestProducts;
  if (gallery) {
    data = await readJson(dataPath, head);
    data.push({product: slug, caption, image: approval});
  } else {
    product.approved_image = approval;
    // Remove the former gallery cover and component crops tied to the replaced primary photo.
    delete product.gallery_image;
  }
  const uploads = [photoBlob(image.full, approval.asset)];
  if (image.small) {
    approval.small = stem + '-small.webp';
    approval.small_width = image.small.width;
    uploads.push(photoBlob(image.small, approval.small));
  }
  const assets = await Promise.all(uploads);
  const message = (gallery ? 'Add gallery photo for ' : 'Replace website photo for ') + product.title;
  const sha = await commitFiles(head, commit.tree.sha, dataPath, data, assets, message);
  return {sha, title: product.title};
}

imageForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!token || !prepared || publish.disabled || !imageForm.reportValidity()) return;
  const gallery = $('operation').value === 'gallery';
  const status = $('publish-status');
  imageForm.inert = true;
  publish.disabled = true;
  $('disconnect').disabled = true;
  commitLink.hidden = true;
  status.textContent = 'Uploading and saving to GitHub…';
  try {
    const result = await publishPhoto(productSelect.value, $('operation').value, $('caption').value.trim(), prepared);
    commitLink.href = 'https://github.com/' + repository + '/commit/' + result.sha;
    commitLink.hidden = false;
    status.textContent = (gallery ? 'Gallery photo added for ' : 'Product photo replaced for ') + result.title
      + '. Saved to GitHub. The public website updates after Cloudflare finishes its build.';
    fileInput.value = '';
    $('permission').checked = false;
    $('caption').value = '';
    prepared = null;
  } catch (error) {
    status.textContent = 'Publishing failed. ' + error.message;
  } finally {
    imageForm.inert = false;
    publish.disabled = !prepared;
    $('disconnect').disabled = false;
  }
});
