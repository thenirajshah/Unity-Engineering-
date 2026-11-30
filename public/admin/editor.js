'use strict';

(() => {
  const frame = $('editor-frame');
  const publishButton = $('editor-publish');
  const status = $('editor-status');
  const storageKey = 'unity-engineering-editor-draft';
  const dataDirectory = '/admin/editor-data/';
  let catalog, baseline, draft, snapshot, route;
  let selected = '';
  let activeField = '';
  let loading = false;
  let busy = false;
  let assets = [];
  let staged = {};

  async function getData(file) {
    const response = await fetch(dataDirectory + file + '.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('The editor could not load this page. Try again.');
    return response.json();
  }

  function current() {
    return draft.pages[route.path] ||= {};
  }

  function localSections() {
    const page = current();
    const defaults = [...snapshot.sections, ...(page.blocks || []).map(block => block.id)];
    return [...new Set([...(page.order || []), ...defaults])].filter(key => defaults.includes(key));
  }

  function setOptions(select, entries) {
    select.replaceChildren(...entries.map(([value, text]) => new Option(text, value)));
  }

  function changed() {
    tidy();
    return JSON.stringify(draft) !== JSON.stringify(baseline);
  }

  function updateState() {
    publishButton.disabled = !draft || !changed() || !editorAccess.connected() || busy || loading;
    $('editor-restore').disabled = !draft || !changed() || busy || loading;
  }

  function tidy() {
    for (const [path, page] of Object.entries(draft.pages)) {
      for (const [key, value] of Object.entries(page)) {
        if (Array.isArray(value) ? !value.length : !Object.keys(value).length) delete page[key];
      }
      if (!Object.keys(page).length) delete draft.pages[path];
    }
  }

  function record() {
    let stored = true;
    try {
      if (changed()) localStorage.setItem(storageKey, JSON.stringify({baseline, draft, staged}));
      else localStorage.removeItem(storageKey);
    } catch {
      stored = false;
    }
    $('editor-commit').hidden = true;
    status.textContent = changed()
      ? (editorAccess.connected() ? 'Draft has unpublished changes.' : 'Draft has unpublished changes. Connect GitHub above to publish.')
      : 'Draft matches the published design.';
    if (!stored && changed()) status.textContent += ' This draft is only saved in the open tab.';
    updateState();
  }

  function addInput(container, title, type, value, onChange, options) {
    const label = document.createElement('label');
    label.textContent = title;
    const input = document.createElement(type);
    if (options) setOptions(input, options);
    input.value = value;
    if (type === 'textarea') {
      input.rows = 3;
      input.maxLength = 5000;
    }
    if (type === 'input') input.maxLength = 2048;
    label.append(input);
    container.append(label);
    input.addEventListener(type === 'textarea' ? 'input' : 'change', () => onChange(input.value, input));
    return input;
  }

  function assetOptions(value) {
    return [['', 'Select an image'], ...[...new Set([value, ...Object.keys(staged), ...assets].filter(Boolean))].map(path => [
      path, path.split('/').at(-1).replace(/\.[^.]+$/, '').replaceAll('-', ' ')
    ])];
  }

  function imageUpload(container, apply) {
    const label = document.createElement('label');
    label.textContent = 'Upload an image';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    label.append(input);
    container.append(label);
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      const page = route;
      const group = selected;
      const field = activeField;
      status.textContent = 'Preparing image…';
      try {
        const image = (await preparePhoto(file)).full;
        if (route !== page || selected !== group || activeField !== field) return;
        const name = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 45) || 'photo';
        const path = '/assets/editor/uploads/' + name + '-' + crypto.randomUUID() + '.webp';
        staged[path] = image;
        apply(path, image);
        renderControls();
      } catch (error) {
        status.textContent = 'Unable to prepare image. ' + error.message;
      }
    });
  }

  function validLink(value, allowAnchor) {
    if (!value || /[\s\\]/.test(value)) return false;
    if (value.startsWith('#')) {
      if (!allowAnchor) return false;
      return value === '#' || Boolean(frame.contentDocument?.getElementById(value.slice(1)));
    }
    if (value.startsWith('/') && !value.startsWith('//')) {
      const url = new URL(value, location.origin);
      return catalog.routes.some(page => page.path === url.pathname)
        || assets.includes(url.pathname) || ['/assets/catalogue.pdf', '/404.html'].includes(url.pathname);
    }
    try {
      const url = new URL(value);
      return (url.protocol === 'https:' && url.hostname && !url.username && !url.password)
        || (['mailto:', 'tel:'].includes(url.protocol) && url.pathname);
    } catch {
      return false;
    }
  }

  function linkInput(container, title, initial, allowAnchor, apply) {
    addInput(container, title, 'input', initial, (value, input) => {
      input.setCustomValidity('');
      if (validLink(value.trim(), allowAnchor)) {
        apply(value.trim());
      } else {
        input.setCustomValidity('Choose a published page path or a valid HTTPS, email or phone link.');
        input.reportValidity();
      }
    });
  }

  function fieldsFor(group) {
    return Object.entries(snapshot.fields).filter(([, field]) => field.group === group);
  }

  function themeInput(container, initial, apply, useDefault = false) {
    addInput(container, 'Section background', 'select', initial, apply, [
      ...(useDefault ? [['', 'Original design']] : []), ['neutral', 'Light steel'], ['graphite', 'Graphite']
    ]);
  }

  function blockControls(container, block) {
    const edit = (key, value) => {
      block[key] = value;
      applyPreview();
      record();
    };
    addInput(container, 'Heading', 'textarea', block.heading, value => edit('heading', value));
    addInput(container, 'Text', 'textarea', block.description, value => edit('description', value));
    themeInput(container, block.style, value => edit('style', value));
    if (block.type === 'image') {
      addInput(container, 'Image', 'select', block.src || '', value => edit('src', value), assetOptions(block.src));
      imageUpload(container, value => edit('src', value));
      addInput(container, 'Image description', 'textarea', block.alt || '', value => edit('alt', value.slice(0, 300)));
    }
    if (block.type === 'action') {
      addInput(container, 'Button label', 'textarea', block.button, value => edit('button', value));
      linkInput(container, 'Button destination', block.href, true, value => edit('href', value));
    }
  }

  function describeField(key, values) {
    const node = frame.contentDocument?.querySelector('[data-editor-field="' + CSS.escape(key) + '"]');
    if (values.src) return 'Image · ' + (values.alt || values.src.split('/').at(-1)).slice(0, 65);
    const display = values.text?.join(' ').slice(0, 74) || values.href || key;
    return (node?.tagName === 'A' ? 'Link · ' : '') + display;
  }

  function fieldControls(container, key, field) {
    const {values, group} = field;
    const globalField = group === 'header' || group === 'footer';
    const fieldMap = () => globalField ? draft.global : (current().fields ||= {});
    const override = fieldMap()[key] || {};
    const edit = (name, value) => {
      const target = fieldMap();
      (target[key] ||= {})[name] = value;
      applyPreview();
      record();
    };
    for (const [i, text] of (values.text || []).entries()) {
      addInput(container, i ? 'Text part ' + (i + 1) : 'Text', 'textarea', override.text?.[i] ?? text, value => {
        edit('text', {...fieldMap()[key]?.text, [i]: value});
      });
    }
    if ('href' in values) linkInput(container, 'Link destination', override.href ?? values.href, !globalField, value => edit('href', value));
    if ('src' in values) {
      addInput(container, 'Image', 'select', override.src ?? values.src, value => {
        const target = fieldMap();
        if (value && value !== values.src) {
          const update = target[key] ||= {};
          update.src = value;
          delete update.width;
          delete update.height;
        }
        else if (target[key]) {
          delete target[key].src;
          delete target[key].width;
          delete target[key].height;
          if (!Object.keys(target[key]).length) delete target[key];
        }
        applyPreview();
        record();
      }, assetOptions(override.src ?? values.src));
      imageUpload(container, (path, image) => {
        const record = fieldMap()[key] ||= {};
        record.width = image.width;
        record.height = image.height;
        edit('src', path);
      });
      addInput(container, 'Image description', 'textarea', override.alt ?? values.alt, value => edit('alt', value.slice(0, 300)));
    }
    if (Object.keys(override).length) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Reset element';
      reset.addEventListener('click', () => {
        delete fieldMap()[key];
        applyPreview();
        record();
        renderControls();
      });
      container.append(reset);
    }
  }

  function renderControls() {
    const page = current();
    const list = localSections();
    const blocks = new Map((page.blocks || []).map(item => [item.id, item]));
    if (!list.includes(selected) && !['header', 'footer'].includes(selected)) selected = list[0] || 'header';
    setOptions($('editor-section'), [
      ...list.map(key => [key, ((page.hidden || []).includes(key) ? '(Hidden) ' : '') + (blocks.get(key)?.heading || snapshot.groups[key]?.label || 'New section')]),
      ['header', snapshot.groups.header.label], ['footer', snapshot.groups.footer.label]
    ]);
    $('editor-section').value = selected;
    const index = list.indexOf(selected);
    $('editor-up').disabled = index < 1;
    $('editor-down').disabled = index < 0 || index >= list.length - 1;
    const block = blocks.get(selected);
    $('editor-visibility').disabled = !block && (index < 0 || snapshot.groups[selected].locked);
    $('editor-visibility').textContent = block ? 'Remove section' : (page.hidden || []).includes(selected) ? 'Show section' : 'Hide section';
    const panel = $('editor-settings');
    panel.replaceChildren();
    if (block) {
      blockControls(panel, block);
    } else {
      if (index >= 0) themeInput(panel, page.styles?.[selected] || '', value => {
        const styles = current().styles ||= {};
        if (value) styles[selected] = value;
        else delete styles[selected];
        applyPreview();
        record();
      }, true);
      const fields = fieldsFor(selected);
      if (!fields.some(([key]) => key === activeField)) activeField = fields[0]?.[0] || '';
      if (activeField) {
        addInput(panel, 'Element', 'select', activeField, value => {
          activeField = value;
          renderControls();
          highlight(true);
        }, fields.map(([key, field]) => [key, describeField(key, field.values)]));
        fieldControls(panel, activeField, snapshot.fields[activeField]);
      }
    }
    highlight(false);
    updateState();
  }

  function getElement(doc, key, type) {
    return doc.querySelector('[data-editor-' + type + '="' + CSS.escape(key) + '"]');
  }

  function highlight(scroll) {
    const doc = frame.contentDocument;
    if (!doc?.getElementById('main')) return;
    doc.querySelectorAll('[data-editor-focus]').forEach(node => node.removeAttribute('data-editor-focus'));
    const block = (current().blocks || []).some(item => item.id === selected);
    const highlighted = (!block && activeField && snapshot.fields[activeField]?.group === selected && getElement(doc, activeField, 'field'))
      || getElement(doc, selected, 'section') || doc.querySelector(selected === 'footer' ? 'footer' : 'header');
    if (highlighted) {
      highlighted.setAttribute('data-editor-focus', '');
      if (scroll && !highlighted.hidden) highlighted.scrollIntoView({block:'center', behavior:'instant'});
    }
  }

  function blockPreview(doc, block, existing) {
    const section = existing || doc.createElement('section');
    section.className = 'band editor-block';
    section.dataset.editorSection = block.id;
    section.dataset.editorSurface = block.style;
    const layout = doc.createElement('div');
    layout.className = 'shell editor-block-layout';
    const copy = doc.createElement('div');
    const heading = doc.createElement('h2');
    heading.textContent = block.heading;
    const description = doc.createElement('p');
    description.className = 'lede';
    description.textContent = block.description;
    copy.append(heading, description);
    if (block.type === 'action') {
      const link = doc.createElement('a');
      link.className = 'btn';
      link.textContent = block.button;
      link.href = block.href;
      copy.append(link);
    }
    layout.append(copy);
    if (block.type === 'image' && block.src) {
      const img = doc.createElement('img');
      img.src = staged[block.src]?.data || block.src;
      img.alt = block.alt || '';
      layout.append(img);
    }
    section.replaceChildren(layout);
    return section;
  }

  function applyPreview() {
    const doc = frame.contentDocument;
    const main = doc?.getElementById('main');
    if (!snapshot || !main) return;
    const page = current();
    doc.body.dataset.editorAccent = draft.accent || 'orange';
    for (const [key, field] of Object.entries(snapshot.fields)) {
      const node = getElement(doc, key, 'field');
      if (!node) continue;
      const overrides = ['header', 'footer'].includes(field.group) ? draft.global : page.fields;
      const values = {...field.values, ...overrides?.[key]};
      const textNodes = [...node.childNodes].filter(child => child.nodeType === 3 && child.__editorPart !== undefined);
      for (const item of textNodes) {
        const i = item.__editorPart;
        const original = field.values.text?.[i];
        if (original !== undefined) item.nodeValue = item.__editorPrefix + (overrides?.[key]?.text?.[i] ?? original) + item.__editorSuffix;
      }
      if ('href' in values) node.setAttribute('href', values.href);
      if ('src' in values) {
        const previewSrc = staged[values.src]?.data || values.src;
        if (node.getAttribute('src') !== previewSrc) node.setAttribute('src', previewSrc);
        if (values.src !== field.values.src || !node.__editorSrcset) node.removeAttribute('srcset');
        else node.setAttribute('srcset', node.__editorSrcset);
        node.alt = values.alt;
      }
    }
    for (const key of snapshot.sections) {
      const node = getElement(doc, key, 'section');
      node.hidden = !snapshot.groups[key].locked && (page.hidden || []).includes(key);
      if (page.styles?.[key]) node.dataset.editorSurface = page.styles[key];
      else delete node.dataset.editorSurface;
    }
    const order = localSections();
    const blocks = new Map((page.blocks || []).map(block => [block.id, block]));
    const nodes = new Map([...main.querySelectorAll(':scope > [data-editor-section]')].map(node => [node.dataset.editorSection, node]));
    for (const [key, node] of nodes) {
      if (!order.includes(key)) node.remove();
    }
    let previous = null;
    for (const key of order) {
      const existing = nodes.get(key);
      const block = blocks.get(key);
      const node = block ? blockPreview(doc, block, existing) : existing;
      if (!previous) {
        const first = main.querySelector(':scope > [data-editor-section]');
        if (node !== first) main.insertBefore(node, first);
      } else if (node !== previous.nextElementSibling) {
        main.insertBefore(node, previous.nextSibling);
      }
      previous = node;
    }
    highlight(false);
  }

  function selectGroup(group, field = '', scroll = false) {
    selected = group;
    activeField = field;
    renderControls();
    highlight(scroll);
  }

  function showFrame(html) {
    const template = new DOMParser().parseFromString(html, 'text/html');
    template.querySelectorAll('script').forEach(node => node.remove());
    const link = template.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/admin/editor-canvas.css';
    template.head.append(link);
    return new Promise(resolve => {
      frame.addEventListener('load', () => {
        const doc = frame.contentDocument;
        for (const node of doc.querySelectorAll('[data-editor-field]')) {
          [...node.childNodes].filter(child => child.nodeType === 3 && child.nodeValue.trim()).forEach((item, index) => {
            item.__editorPart = index;
            item.__editorPrefix = item.nodeValue.match(/^\s*/)[0];
            item.__editorSuffix = item.nodeValue.match(/\s*$/)[0];
          });
          node.__editorSrcset = node.getAttribute('srcset');
        }
        doc.addEventListener('click', event => {
          event.preventDefault();
          const key = event.target.closest('[data-editor-field]')?.dataset.editorField;
          const group = snapshot.fields[key]?.group || event.target.closest('[data-editor-section]')?.dataset.editorSection;
          if (group) selectGroup(group, key);
        });
        resolve();
      }, {once: true});
      frame.srcdoc = '<!doctype html>' + template.documentElement.outerHTML;
    });
  }

  async function openPage(path) {
    if (loading || busy) return;
    const page = catalog.routes.find(item => item.path === path);
    if (!page) return;
    loading = true;
    $('editor-page').disabled = true;
    $('editor-shell').inert = true;
    updateState();
    try {
      const next = await getData(page.file);
      route = page;
      snapshot = next;
      selected = snapshot.sections[0] || 'header';
      activeField = '';
      $('editor-page').value = route.path;
      $('editor-shell').hidden = false;
      await showFrame(snapshot.html);
      applyPreview();
      renderControls();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      loading = false;
      $('editor-page').disabled = false;
      $('editor-shell').inert = false;
      updateState();
    }
  }

  function move(offset) {
    const list = localSections();
    const index = list.indexOf(selected);
    if (index < 0 || !list[index + offset]) return;
    list.splice(index, 1);
    list.splice(index + offset, 0, selected);
    current().order = list;
    applyPreview();
    record();
    renderControls();
    highlight(true);
  }

  function validateDraft() {
    for (const page of Object.values(draft.pages)) {
      for (const block of page.blocks || []) {
        if (!block.heading.trim()) throw new Error('Enter a heading for each new section.');
        if (block.type === 'image' && !block.src) throw new Error('Choose an image for each new image section.');
        if (block.type === 'action' && !block.button.trim()) throw new Error('Enter a button label for each call to action.');
      }
    }
  }

  $('editor-publish').addEventListener('click', async () => {
    if (publishButton.disabled) return;
    if (!window.confirm('Publish these website changes to the live Unity Engineering site?')) return;
    busy = true;
    $('editor-shell').inert = true;
    $('editor-page').disabled = true;
    $('disconnect').disabled = true;
    updateState();
    try {
      validateDraft();
      status.textContent = 'Saving the website to GitHub…';
      const config = JSON.stringify(draft);
      const uploads = Object.entries(staged).filter(([path]) => config.includes(JSON.stringify(path)));
      $('editor-commit').href = await editorAccess.save(baseline, draft, uploads);
      $('editor-commit').hidden = false;
      assets = [...assets, ...uploads.map(([path]) => path)];
      baseline = structuredClone(draft);
      try { localStorage.removeItem(storageKey); } catch {}
      status.textContent = 'Saved to GitHub. The public website updates after the Cloudflare build finishes.';
    } catch (error) {
      status.textContent = 'Could not publish. ' + error.message;
    } finally {
      busy = false;
      $('editor-shell').inert = false;
      $('editor-page').disabled = false;
      $('disconnect').disabled = false;
      updateState();
    }
  });

  $('editor-page').addEventListener('change', event => openPage(event.target.value));
  $('editor-section').addEventListener('change', event => selectGroup(event.target.value, '', true));
  $('editor-up').addEventListener('click', () => move(-1));
  $('editor-down').addEventListener('click', () => move(1));
  $('editor-accent').addEventListener('change', event => {
    draft.accent = event.target.value;
    applyPreview();
    record();
  });
  $('editor-visibility').addEventListener('click', () => {
    const page = current();
    const block = (page.blocks || []).find(item => item.id === selected);
    if (block) {
      page.blocks = page.blocks.filter(item => item !== block);
      if (page.order) page.order = page.order.filter(key => key !== selected);
    } else {
      const hidden = new Set(page.hidden || []);
      if (hidden.has(selected)) hidden.delete(selected);
      else hidden.add(selected);
      page.hidden = [...hidden];
    }
    applyPreview();
    record();
    renderControls();
  });
  $('editor-add').addEventListener('click', () => {
    const type = $('editor-preset').value;
    const [heading, description, style] = catalog.presets[type];
    const id = 'block-' + crypto.randomUUID();
    const page = current();
    const order = localSections();
    order.splice(order.includes(selected) ? order.indexOf(selected) + 1 : order.length, 0, id);
    (page.blocks ||= []).push({id, type, heading, description, style, ...(type === 'action' ? {href:'/quotation/', button:'Request a Quote'} : {})});
    page.order = order;
    applyPreview();
    record();
    selectGroup(id, '', true);
  });
  $('editor-restore').addEventListener('click', () => {
    if (!window.confirm('Discard all unpublished website edits in this browser?')) return;
    draft = structuredClone(baseline);
    for (const path of Object.keys(staged)) if (!assets.includes(path)) delete staged[path];
    $('editor-accent').value = draft.accent;
    applyPreview();
    record();
    renderControls();
  });
  for (const device of ['mobile', 'desktop']) {
    $('editor-' + device).addEventListener('click', () => {
      frame.toggleAttribute('data-mobile', device === 'mobile');
      $('editor-mobile').setAttribute('aria-pressed', String(device === 'mobile'));
      $('editor-desktop').setAttribute('aria-pressed', String(device === 'desktop'));
    });
  }
  document.addEventListener('admin-access-change', updateState);
  document.addEventListener('site-editor-open', async () => {
    if (catalog || loading) return;
    loading = true;
    try {
      catalog = await getData('index');
      assets = catalog.assets;
      baseline = catalog.published;
      draft = structuredClone(baseline);
      try {
        const stored = JSON.parse(localStorage.getItem(storageKey));
        if (stored && JSON.stringify(stored.baseline) === JSON.stringify(baseline)) {
          draft = stored.draft;
          staged = stored.staged || {};
        }
      } catch {}
      $('editor-accent').value = draft.accent || 'orange';
      setOptions($('editor-page'), catalog.routes.map(page => [page.path, page.path === '/' ? 'Home' : page.title]));
      setOptions($('editor-preset'), Object.entries(catalog.presets).map(([key, [name]]) => [key, name]));
      loading = false;
      record();
      await openPage('/');
    } catch (error) {
      catalog = null;
      loading = false;
      status.textContent = error.message;
    }
  });
  if (location.hash === '#website-editor') showEditor(true);
})();
