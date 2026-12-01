'use strict';

function createStudioMedia({getAssets, getStaged, prepare}) {
  const byId = key => document.getElementById('editor-media-' + key);
  const modal = document.getElementById('editor-media');
  const grid = byId('grid');
  const search = byId('search');
  const category = byId('category');
  const more = byId('more');
  const upload = byId('upload');
  const confirm = byId('use');
  const status = byId('status');

  const pageSize = 30;
  let files = [];
  let pending = new Map();
  let selected = '';
  let apply = null;
  let cursor = 0;
  let filtered = [];
  let opening = 0;

  const readable = path => path.split('/').at(-1).replace(/\.[^.]+$/, '')
    .replace(/-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,'').replaceAll('-',' ');
  function collection(path) {
    if (path.startsWith('/assets/editor/uploads/')) return 'Studio uploads';
    if (path.startsWith('/assets/equipment/')) return 'Equipment';
    if (path.startsWith('/assets/fabrication/')) return 'Fabrication';
    return 'Brand and site';
  }

  function source(path) {
    return pending.get(path)?.data || getStaged()[path]?.data || path;
  }

  function select(path) {
    selected = path;
    confirm.disabled = !path;
    const image = byId('preview-img');
    byId('preview').hidden = !path;
    byId('alt').disabled = !path;
    if (path) image.src = source(path);
    else image.removeAttribute('src');
    byId('name').textContent = path ? readable(path) : '';
    for (const button of grid.querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.image === path));
    }
  }

  function appendImages() {
    const section = document.createDocumentFragment();
    for (const asset of filtered.slice(cursor, cursor + pageSize)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.image = asset;
      button.className = 'studio-media-tile';
      button.setAttribute('aria-pressed',String(asset === selected));
      button.title = readable(asset);
      const image = document.createElement('img');
      image.src = source(asset);
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.width = 160;
      image.height = 105;
      const label = document.createElement('span');
      label.textContent = readable(asset);
      button.append(image,label);
      button.addEventListener('click',() => select(asset));
      section.append(button);
    }
    grid.append(section);
    cursor = Math.min(cursor + pageSize,filtered.length);
    more.hidden = cursor >= filtered.length;
    byId('results').textContent = filtered.length ? 'Showing ' + cursor + ' of ' + filtered.length + ' images' : 'No images match this search.';
  }

  function filter() {
    const words = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    filtered = files.filter(path => {
      const name = readable(path).toLowerCase() + ' ' + collection(path).toLowerCase();
      return (!category.value || collection(path) === category.value) && words.every(word => name.includes(word));
    });
    cursor = 0;
    grid.replaceChildren();
    appendImages();
  }

  function categories() {
    const previous = category.value;
    const names = [...new Set(files.map(collection))].sort();
    category.replaceChildren(new Option('All images',''), ...names.map(name => new Option(name,name)));
    category.value = names.includes(previous) ? previous : '';
  }

  function open(settings) {
    opening++;
    pending = new Map();
    apply = settings.apply;
    files = [...new Set([settings.current, ...Object.keys(getStaged()).reverse(), ...getAssets()].filter(Boolean))];
    search.value = '';
    category.value = '';
    upload.value = '';
    upload.disabled = false;
    status.textContent = '';
    byId('target').textContent = settings.label;
    byId('alt').value = settings.alt || '';
    categories();
    select(settings.current || '');
    filter();
    modal.showModal();
    search.focus();
  }

  search.addEventListener('input',filter);
  category.addEventListener('change',filter);
  more.addEventListener('click',() => {
    const oldCount = cursor;
    appendImages();
    grid.children[oldCount]?.focus();
  });
  upload.addEventListener('change',async () => {
    const file = upload.files[0];
    if (!file) return;
    const request = ++opening;
    upload.disabled = true;
    status.textContent = 'Preparing WebP image…';
    try {
      const {path,image} = await prepare(file);
      if (request !== opening || !modal.open) return;
      pending.set(path,image);
      files.unshift(path);
      search.value = '';
      categories();
      category.value = collection(path);
      select(path);
      filter();
      status.textContent = 'Ready to use. This photo will be included when you publish.';
    } catch (error) {
      if (request === opening) status.textContent = 'Could not prepare the image. ' + error.message;
    } finally {
      if (request === opening) {
        upload.disabled = false;
        upload.value = '';
      }
    }
  });
  confirm.addEventListener('click',() => {
    if (!selected || !apply) return;
    apply(selected,pending.get(selected) || getStaged()[selected],byId('alt').value.trim());
    modal.close();
  });
  byId('close').addEventListener('click',() => modal.close());
  modal.addEventListener('close',() => {
    opening++;
    pending.clear();
    apply = null;
    grid.replaceChildren();
    byId('preview-img').removeAttribute('src');
  });

  return {open,source,readable};
}
