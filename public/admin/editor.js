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
  let history = [];
  let historyIndex = -1;
  let dragged = '';
  let templateDrag = '';
  let insertBefore = null;
  let sectionSelected = false;
  let activeBlockField = '';
  let contextActive = false;
  let inlineEntry = null;
  let canvasScale = 1;
  let previewMode = false;
  let motionCleanup = null;
  let testMotion = null;

  async function getData(file) {
    const response = await fetch(dataDirectory + file + '.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('The editor could not load this page. Try again.');
    return response.json();
  }

  function pages() {
    return [...catalog.routes, ...Object.entries(draft.newPages || {}).map(([path, settings]) => ({
      path, title: settings.title, file: '---new-page', settings
    }))];
  }

  function refreshPages() {
    setOptions($('editor-page'), pages().map(page => [page.path, page.path === '/' ? 'Home' : page.title + ' · ' + page.path]));
    if (route) $('editor-page').value = route.path;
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
    for (const id of ['editor-new-page','editor-page-settings','editor-design-open','editor-preview-mode','editor-import-draft']) {
      $(id).disabled = !route || busy || loading;
    }
    $('editor-undo').disabled = busy || loading || historyIndex < 1;
    $('editor-redo').disabled = busy || loading || historyIndex + 1 >= history.length;
    $('editor-open-access').textContent = editorAccess.connected() ? 'GitHub connected' : 'Connect GitHub';
  }

  function tidy() {
    if (draft.newPages && !Object.keys(draft.newPages).length) delete draft.newPages;
    if (draft.theme && !Object.keys(draft.theme).length) delete draft.theme;
    for (const [path, page] of Object.entries(draft.pages)) {
      for (const [key, value] of Object.entries(page)) {
        if (Array.isArray(value) ? !value.length : !Object.keys(value).length) delete page[key];
      }
      if (!Object.keys(page).length) delete draft.pages[path];
    }
  }

  function record(track = true) {
    tidy();
    const state = JSON.stringify(draft);
    if (track && state !== history[historyIndex]) {
      history = [...history.slice(0, historyIndex + 1), state].slice(-41);
      historyIndex = history.length - 1;
    }
    let stored = true;
    try {
      if (changed()) localStorage.setItem(storageKey, JSON.stringify({baseline, draft, staged}));
      else localStorage.removeItem(storageKey);
    } catch {
      stored = false;
    }
    $('editor-commit').hidden = true;
    status.textContent = changed()
      ? (editorAccess.connected() ? 'Draft has unpublished changes.' : 'Draft saved in this browser. Connect GitHub to publish.')
      : 'Published design · No unsaved changes';
    if (!stored && changed()) status.textContent += ' This draft is only saved in the open tab.';
    updateState();
  }

  function addInput(container, title, type, value, onChange, options) {
    const label = document.createElement('label');
    label.textContent = title;
    const input = document.createElement(type);
    if (options) setOptions(input, options);
    input.value = value;
    input.dataset.editorControl = title;
    input.setAttribute('aria-label', title);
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

  async function prepareStudioImage(file) {
    const image = (await preparePhoto(file)).full;
    const name = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0,45) || 'photo';
    return {path:'/assets/editor/uploads/' + name + '-' + crypto.randomUUID() + '.webp',image};
  }

  const media = createStudioMedia({getAssets:() => assets,getStaged:() => staged,prepare:prepareStudioImage});

  function imageControl(container, current, alt, label, apply) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'studio-image-control';
    button.dataset.editorImageButton = '';
    if (current) {
      const img = document.createElement('img');
      img.src = media.source(current);
      img.alt = '';
      img.width = 48;
      img.height = 35;
      button.append(img);
    }
    const text = document.createElement('span');
    text.textContent = current ? 'Browse images' : 'Choose an image';
    button.append(text);
    button.addEventListener('click',() => media.open({current,alt,label,apply:(path,image,description) => {
      if (image) staged[path] = image;
      apply(path,image,description);
      renderControls();
      requestAnimationFrame(() => $('editor-settings').querySelector('[data-editor-image-button]')?.focus({preventScroll:true}));
    }}));
    container.append(button);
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
      const blockField = activeBlockField;
      status.textContent = 'Preparing image…';
      try {
        const {path,image} = await prepareStudioImage(file);
        if (route !== page || selected !== group || activeField !== field || activeBlockField !== blockField) return;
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
      return pages().some(page => page.path === url.pathname)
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

  const hexColor = /^#[0-9a-f]{6}$/i;
  const colorPresets = {
    unity: {accent:'#ff5500',buttonText:'#130d09',link:'#953007'},
    steel: {accent:'#13678a',buttonText:'#ffffff',link:'#124c6b',darkBackground:'#152637',darkText:'#ffffff'},
    forest: {accent:'#206448',buttonText:'#ffffff',link:'#20533e',darkBackground:'#162c24',darkText:'#ffffff'},
    mono: {background:'#ffffff',text:'#161616',muted:'#4b4b4b',border:'#bebebe',accent:'#171717',buttonText:'#ffffff',link:'#343434',darkBackground:'#242424',darkText:'#ffffff'}
  };

  function contrastRatio(first, second) {
    const luminance = hex => {
      const c = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    };
    const [lighter, darker] = [luminance(first), luminance(second)].sort((a,b) => b - a);
    return (lighter + .05) / (darker + .05);
  }

  function contrastNotice() {
    const values = draft.theme || {};
    const color = key => values[key] || catalog.design.theme.colors[key][2];
    const pairs = [['text','background','page text'],['buttonText','accent','button text'],['darkText','darkBackground','dark section text']];
    const low = pairs.filter(([text,bg]) => contrastRatio(color(text),color(bg)) < 4.5).map(([, , label]) => label);
    $('editor-contrast').textContent = low.length ? 'Low contrast for ' + low.join(', ') + '. Choose colours that are easier to read.' : '';
  }

  function colorControls(container, scope, values, setValue, defaults = {}) {
    const schema = catalog.design[scope];
    for (const [key, [label, , fallback]] of Object.entries(schema.colors)) {
      const field = document.createElement('div');
      field.className = 'studio-color-field';
      const name = document.createElement('span');
      name.textContent = label;
      const picker = document.createElement('input');
      picker.type = 'color';
      picker.setAttribute('aria-label',label + ' colour picker');
      const hex = document.createElement('input');
      hex.type = 'text';
      hex.maxLength = 7;
      hex.spellcheck = false;
      hex.setAttribute('aria-label',label + ' hex colour');
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Reset';
      reset.setAttribute('aria-label','Reset ' + label.toLowerCase());
      const initial = defaults[key] || fallback;
      function show(value) {
        picker.value = value || initial;
        hex.value = value || '';
        hex.placeholder = initial;
      }
      show(values[key]);
      picker.addEventListener('input', () => { hex.value = picker.value; });
      picker.addEventListener('change', () => setValue(key, picker.value));
      hex.addEventListener('change', () => {
        const value = hex.value.trim();
        hex.setCustomValidity(!value || hexColor.test(value) ? '' : 'Enter a six-digit hex code such as #225577.');
        if (!hex.reportValidity()) return;
        show(value);
        setValue(key, value.toLowerCase());
      });
      reset.addEventListener('click', () => {
        hex.setCustomValidity('');
        show('');
        setValue(key, '');
      });
      field.append(name,picker,hex,reset);
      container.append(field);
    }
    for (const [key,[label,,options]] of Object.entries(schema.selects)) {
      addInput(container,label,'select',values[key] || '',value => setValue(key,value),
        [['','Original'],...Object.entries(options).map(([value,[name]]) => [value,name])]);
    }
  }

  function changeTheme(key, value) {
    const values = draft.theme ||= {};
    if (value) values[key] = value;
    else delete values[key];
    contrastNotice();
    applyPreview();
    record();
  }

  function renderDesignDialog() {
    const controls = $('editor-theme-controls');
    controls.replaceChildren();
    const defaults = draft.accent === 'blue' ? {accent:'#65bded',link:'#195f88'}
      : draft.accent === 'forest' ? {accent:'#79c6a4',link:'#1a6749'} : {};
    colorControls(controls,'theme',draft.theme || {},changeTheme,defaults);
    contrastNotice();
  }

  function sectionDesign(container, key, locked) {
    const details = document.createElement('details');
    details.className = 'studio-section-design';
    const heading = document.createElement('summary');
    heading.textContent = 'Section colours and layout';
    const controls = document.createElement('div');
    controls.className = 'studio-design-controls';
    details.append(heading,controls);
    container.append(details);
    const values = current().design?.[key] || {};
    details.addEventListener('toggle', () => {
      if (!details.open || controls.children.length) return;
      function update(name, value) {
        const sections = current().design ||= {};
        const design = sections[key] ||= {};
        if (value) design[name] = value;
        else delete design[name];
        if (!Object.keys(design).length) delete sections[key];
        applyPreview();
        record();
      }
      const node = getElement(frame.contentDocument, key, 'section');
      const sampled = node && frame.contentWindow.getComputedStyle(node);
      const hex = rgb => {
        const channels = rgb?.match(/\d+/g);
        return channels?.length === 3 ? '#' + channels.map(c => Number(c).toString(16).padStart(2,'0')).join('') : '';
      };
      colorControls(controls,'section',values,update,{background:hex(sampled?.backgroundColor),text:hex(sampled?.color)});
      if (!locked) addInput(controls,'Device visibility','select',values.visibility || '',value => update('visibility',value),
        [['','Desktop and mobile'],['desktop','Desktop only'],['mobile','Mobile only']]);
    });
  }

  function applyDeclarations(node, values, scope) {
    const schema = catalog.design[scope];
    let custom = false;
    for (const [key,[,prop]] of Object.entries(schema.colors)) {
      const value = values?.[key];
      if (hexColor.test(value || '')) {
        node.style.setProperty(prop,value);
        custom = true;
      } else node.style.removeProperty(prop);
    }
    for (const [key,[,prop,options]] of Object.entries(schema.selects)) {
      const choice = options[values?.[key]]?.[1];
      if (choice) {
        node.style.setProperty(prop,choice);
        custom = true;
      } else node.style.removeProperty(prop);
    }
    return custom;
  }

  function applySectionDesign(node, values, locked) {
    node.toggleAttribute('data-studio-section',applyDeclarations(node,values,'section'));
    for (const [key,attr] of [['background','bg'],['text','text'],['accent','accent'],['padding','pad']]) {
      node.toggleAttribute('data-studio-' + attr, Boolean(values?.[key]));
    }
    if (values?.align) node.dataset.studioAlign = values.align;
    else delete node.dataset.studioAlign;
    if (!locked && ['desktop','mobile'].includes(values?.visibility)) node.dataset.studioVisibility = values.visibility;
    else delete node.dataset.studioVisibility;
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
      addInput(container,'Image position','select',block.layout || '',value => edit('layout',value),
        [['','Image right'],['image-first','Image left']]);
      imageControl(container,block.src,block.alt,block.heading,(path,image,description) => {
        block.src = path;
        block.alt = description;
        applyPreview();
        record();
      });
      imageUpload(container, value => edit('src', value));
      addInput(container, 'Image description', 'textarea', block.alt || '', value => edit('alt', value.slice(0, 300)));
    }
    if (block.type === 'action') {
      addInput(container,'Button style','select',block.variant || '',value => edit('variant',value),
        [['','Filled'],['outline','Outline']]);
      addInput(container, 'Button label', 'textarea', block.button, value => edit('button', value));
      linkInput(container, 'Button destination', block.href, true, value => edit('href', value));
    }
    if (['faq','features'].includes(block.type)) itemControls(container,block);
  }

  function itemControls(container, block) {
    const faq = block.type === 'faq';
    function refresh() {
      applyPreview();
      record();
      renderControls();
    }
    (block.items || []).forEach((item,index) => {
      const group = document.createElement('fieldset');
      group.className = 'studio-item-controls';
      const legend = document.createElement('legend');
      legend.textContent = (faq ? 'Question ' : 'Card ') + (index + 1);
      group.append(legend);
      const change = (key,value) => {
        item[key] = value;
        applyPreview();
        record();
      };
      addInput(group,faq ? 'Question' : 'Card title','textarea',item.title,value => change('title',value));
      addInput(group,faq ? 'Answer' : 'Card description','textarea',item.copy,value => change('copy',value));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = faq ? 'Remove question' : 'Remove card';
      remove.disabled = block.items.length <= 1;
      remove.addEventListener('click',() => {
        block.items.splice(index,1);
        refresh();
      });
      group.append(remove);
      container.append(group);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = faq ? 'Add question' : 'Add card';
    add.disabled = block.items?.length >= 12;
    add.addEventListener('click',() => {
      (block.items ||= []).push(faq ? {title:'New question',copy:'Add your answer.'} : {title:'New feature',copy:'Describe the feature.'});
      refresh();
    });
    container.append(add);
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
      imageControl(container,override.src ?? values.src,override.alt ?? values.alt,'Selected image',(path,image,description) => {
        const next = fieldMap()[key] ||= {};
        if (path === values.src) delete next.src;
        else next.src = path;
        if (image && next.src) {
          next.width = image.width;
          next.height = image.height;
        } else {
          delete next.width;
          delete next.height;
        }
        if (description === values.alt) delete next.alt;
        else next.alt = description;
        if (!Object.keys(next).length) delete fieldMap()[key];
        applyPreview();
        record();
      });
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

  function renderLayers(entries, reorderable) {
    const list = $('editor-layer-list');
    list.replaceChildren(...entries.map(([key, name]) => {
      const row = document.createElement('li');
      row.dataset.layer = key;
      row.toggleAttribute('data-selected', key === selected);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.setAttribute('aria-pressed', String(key === selected));
      button.addEventListener('click', () => selectGroup(key, '', true));
      if (reorderable.includes(key)) {
        const grip = document.createElement('span');
        grip.className = 'editor-grip';
        grip.draggable = true;
        grip.title = 'Drag to reorder';
        grip.setAttribute('aria-hidden', 'true');
        row.append(grip);
      }
      row.append(button);
      return row;
    }));
  }

  function renderControls() {
    const page = current();
    const list = localSections();
    const blocks = new Map((page.blocks || []).map(item => [item.id, item]));
    if (!list.includes(selected) && !['header', 'footer'].includes(selected)) selected = list[0] || 'header';
    const entries = [
      ...list.map(key => [key, ((page.hidden || []).includes(key) ? '(Hidden) ' : '') + (blocks.get(key)?.heading || snapshot.groups[key]?.label || 'New section')]),
      ['header', snapshot.groups.header.label], ['footer', snapshot.groups.footer.label]
    ];
    setOptions($('editor-section'), entries);
    renderLayers(entries, list);
    $('editor-selection').textContent = entries.find(([key]) => key === selected)?.[1] || 'Page section';
    $('editor-section').value = selected;
    const index = list.indexOf(selected);
    $('editor-up').disabled = index < 1;
    $('editor-down').disabled = index < 0 || index >= list.length - 1;
    const block = blocks.get(selected);
    if (!block) activeBlockField = '';
    $('editor-duplicate').disabled = !block;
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
          sectionSelected = false;
          renderControls();
          highlight(true);
        }, fields.map(([key, field]) => [key, describeField(key, field.values)]));
        fieldControls(panel, activeField, snapshot.fields[activeField]);
      }
    }
    if (index >= 0) sectionDesign(panel,selected,!block && snapshot.groups[selected].locked);
    if (index >= 0 || activeField) {
      const animation = document.createElement('button');
      animation.type = 'button';
      animation.textContent = 'Animation';
      animation.addEventListener('click',openMotion);
      panel.append(animation);
    }
    renderSelectionTrail();
    highlight(false);
    updateState();
  }

  function renderSelectionTrail() {
    const section = $('editor-select-section');
    const element = $('editor-canvas-element');
    section.textContent = $('editor-selection').textContent;
    section.hidden = !selected || previewMode;
    section.disabled = !localSections().includes(selected);
    const labels = {heading:'Heading',description:'Text',button:'Button',src:'Image'};
    const values = snapshot.fields[activeField]?.values;
    element.textContent = sectionSelected ? '' : labels[activeBlockField] || (values?.src ? 'Image' : values?.href ? 'Link' : values?.text ? 'Text' : '');
    element.hidden = !element.textContent || previewMode;
    const context = frame.contentDocument;
    for (const rail of context?.querySelectorAll('[data-studio-insertion]') || []) {
      rail.toggleAttribute('data-selected-edge',rail.previousElementSibling?.dataset.editorSection === selected);
    }
  }

  function getElement(doc, key, type) {
    return doc.querySelector('[data-editor-' + type + '="' + CSS.escape(key) + '"]');
  }

  function selectedElement(doc) {
    const block = (current().blocks || []).find(item => item.id === selected);
    const section = getElement(doc, selected, 'section');
    if (sectionSelected && section) return section;
    if (block) return (activeBlockField && section?.querySelector('[data-block-field="' + activeBlockField + '"]')) || section;
    if (activeField && snapshot.fields[activeField]?.group === selected) return getElement(doc, activeField, 'field');
    return section || doc.querySelector(selected === 'footer' ? 'footer' : 'header');
  }

  function positionContext() {
    const tools = $('editor-context');
    const doc = frame.contentDocument;
    const node = doc?.getElementById('main') && !previewMode && contextActive && !inlineEntry && selectedElement(doc);
    const rect = node && node.getBoundingClientRect();
    const visible = rect && rect.height > 0 && rect.bottom > 0 && rect.top < frame.clientHeight;
    tools.hidden = !visible;
    if (!visible) return;
    const values = sectionSelected ? null : snapshot.fields[activeField]?.values;
    $('editor-inline').hidden = !values?.text?.length && !['heading','description','button'].includes(activeBlockField);
    $('editor-image-action').hidden = !values?.src && activeBlockField !== 'src';
    $('editor-motion-context').hidden = !motionTargets().length;
    $('editor-link-action').hidden = !values?.href && activeBlockField !== 'button';
    const viewport = frame.parentElement.clientWidth;
    const top = Math.max(4, Math.min(rect.top * canvasScale - tools.offsetHeight - 5, frame.parentElement.clientHeight - tools.offsetHeight - 5));
    const left = Math.max(4, Math.min(frame.offsetLeft + rect.left * canvasScale, viewport - tools.offsetWidth - 4));
    tools.style.top = top + 'px';
    tools.style.left = left + 'px';
  }

  function fitCanvas() {
    const paper = frame.parentElement;
    if (!paper.clientWidth || !paper.clientHeight) return;
    const device = frame.dataset.device;
    const width = device === 'mobile' ? 390 : device === 'tablet' ? 768 : Math.max(paper.clientWidth, 1200);
    canvasScale = Math.min(1, paper.clientWidth / width);
    frame.style.width = width + 'px';
    frame.style.height = Math.floor(paper.clientHeight / canvasScale) + 'px';
    frame.style.left = Math.max(0, (paper.clientWidth - width * canvasScale) / 2) + 'px';
    frame.style.transform = 'scale(' + canvasScale + ')';
    positionContext();
  }

  function highlight(scroll) {
    const doc = frame.contentDocument;
    if (!doc?.getElementById('main')) return;
    doc.querySelectorAll('[data-editor-focus]').forEach(node => node.removeAttribute('data-editor-focus'));
    const highlighted = selectedElement(doc);
    if (highlighted) {
      highlighted.setAttribute('data-editor-focus', '');
      if (scroll && !highlighted.hidden) highlighted.scrollIntoView({block:'center', behavior:'instant'});
    }
    positionContext();
  }

  function blockPreview(doc, block, existing) {
    const section = existing || doc.createElement('section');
    section.className = 'band editor-block';
    section.dataset.editorSection = block.id;
    section.dataset.editorSurface = block.style;
    if (block.type === 'image' && block.layout === 'image-first') section.dataset.studioLayout = 'image-first';
    else delete section.dataset.studioLayout;
    const layout = doc.createElement('div');
    layout.className = 'shell editor-block-layout';
    const copy = doc.createElement('div');
    const heading = doc.createElement('h2');
    heading.textContent = block.heading;
    heading.dataset.blockField = 'heading';
    const description = doc.createElement('p');
    description.className = 'lede';
    description.textContent = block.description;
    description.dataset.blockField = 'description';
    copy.append(heading, description);
    if (block.type === 'action') {
      const link = doc.createElement('a');
      link.className = block.variant === 'outline' ? 'btn outline' : 'btn';
      link.textContent = block.button;
      link.dataset.blockField = 'button';
      link.href = block.href;
      copy.append(link);
    }
    layout.append(copy);
    if (block.type === 'image' && block.src) {
      const img = doc.createElement('img');
      img.src = staged[block.src]?.data || block.src;
      img.alt = block.alt || '';
      img.dataset.blockField = 'src';
      layout.append(img);
    }
    if (['faq','features'].includes(block.type)) {
      const faq = block.type === 'faq';
      const items = doc.createElement('div');
      items.className = 'studio-block-items studio-' + block.type;
      for (const entry of block.items || []) {
        const item = doc.createElement(faq ? 'details' : 'article');
        const title = doc.createElement(faq ? 'summary' : 'h3');
        const text = doc.createElement('p');
        title.textContent = entry.title;
        text.textContent = entry.copy;
        item.append(title,text);
        items.append(item);
      }
      layout.append(items);
    }
    section.replaceChildren(layout);
    return section;
  }

  function motionElement(doc,key) {
    if (key.startsWith('block-') && key.includes('/')) {
      const [section,field] = key.split('/');
      return getElement(doc,section,'section')?.querySelector('[data-block-field="' + CSS.escape(field) + '"]');
    }
    return getElement(doc,key,'field') || getElement(doc,key,'section');
  }

  function syncMotion(doc, settings) {
    motionCleanup?.();
    motionCleanup = null;
    doc.querySelectorAll('[data-studio-motion]').forEach(node => node.removeAttribute('data-studio-motion'));
    for (const [key,triggers] of Object.entries(settings || {})) {
      const node = motionElement(doc,key);
      if (!node) continue;
      const animations = Object.entries(triggers).map(([trigger,config]) => ({...config,trigger}));
      node.dataset.studioMotion = JSON.stringify(animations);
    }
    if (previewMode && doc.querySelector('[data-studio-motion]')) motionCleanup = studioMotion.connect(doc);
  }

  function applyPreview() {
    const doc = frame.contentDocument;
    const main = doc?.getElementById('main');
    if (!snapshot || !main) return;
    const page = current();
    main.querySelectorAll('[data-studio-insertion]').forEach(rail => rail.remove());
    for (const [flag, selector] of [['footer','.editor-page-links'],['header','.editor-page-menu-links']]) {
      const nav = doc.querySelector(selector);
      if (!nav) continue;
      const entries = Object.entries(draft.newPages || {}).filter(([, settings]) => settings[flag]);
      const group = flag === 'header' ? nav.parentElement : nav;
      group.hidden = !entries.length;
      nav.replaceChildren(...entries.map(([path, settings]) => {
        const link = doc.createElement('a');
        link.href = path;
        link.textContent = settings.title;
        if (path === route.path) link.setAttribute('aria-current','page');
        return link;
      }));
    }
    doc.body.dataset.editorAccent = draft.accent || 'orange';
    doc.body.toggleAttribute('data-studio-preview',previewMode);
    doc.body.toggleAttribute('data-studio-theme',applyDeclarations(doc.body,draft.theme,'theme'));
    doc.body.toggleAttribute('data-studio-dark-text',Boolean(draft.theme?.darkText));
    doc.body.toggleAttribute('data-studio-link',Boolean(draft.theme?.link));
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
      applySectionDesign(node,page.design?.[key],!block && snapshot.groups[key].locked);
      if (!previous) {
        const first = main.querySelector(':scope > [data-editor-section]');
        if (node !== first) main.insertBefore(node, first);
      } else if (node !== previous.nextElementSibling) {
        main.insertBefore(node, previous.nextSibling);
      }
      previous = node;
    }
    syncMotion(doc,page.motion);
    canvasInsertionPoints(doc,main);
    renderSelectionTrail();
    highlight(false);
  }

  function selectGroup(group, field = '', scroll = false, blockField = '') {
    selected = group;
    activeField = field;
    activeBlockField = blockField;
    sectionSelected = false;
    contextActive = true;
    renderControls();
    highlight(scroll);
  }

  function showFrame(html) {
    motionCleanup?.();
    motionCleanup = null;
    testMotion?.cancel();
    testMotion = null;
    const template = new DOMParser().parseFromString(html, 'text/html');
    template.querySelectorAll('script,[data-studio-css]').forEach(node => node.remove());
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
        function pick(event, editText) {
          if (previewMode) {
            const link = event.target.closest('a[href]');
            if (link && !editText) {
              const href = link.getAttribute('href');
              if (!href.startsWith('#')) {
                event.preventDefault();
                const url = new URL(href,location.origin);
                if (url.origin === location.origin && pages().some(page => page.path === url.pathname)) openPage(url.pathname);
                else if (validLink(href,false)) window.open(url.href,'_blank','noopener,noreferrer');
              }
            }
            return;
          }
          if (event.target.closest('.editor-inline-entry')) return;
          event.preventDefault();
          const key = event.target.closest('[data-editor-field]')?.dataset.editorField;
          const group = snapshot.fields[key]?.group || event.target.closest('[data-editor-section]')?.dataset.editorSection;
          if (group) {
            selectGroup(group, key, false, event.target.closest('[data-block-field]')?.dataset.blockField);
            if (editText) editInline();
          }
        }
        doc.addEventListener('click', event => pick(event, false));
        doc.addEventListener('dblclick', event => pick(event, true));
        doc.addEventListener('scroll', positionContext, {passive:true});
        resolve();
      }, {once: true});
      frame.srcdoc = '<!doctype html>' + template.documentElement.outerHTML;
    });
  }

  function prepareNewPage(next, page) {
    const doc = new DOMParser().parseFromString(next.html, 'text/html');
    const heading = doc.querySelector('main h1');
    const intro = doc.querySelector('main .intro .lede');
    for (const [node, value] of [[heading, page.title], [intro, page.settings.description]]) {
      node.textContent = value;
      next.fields[node.dataset.editorField].values.text = [value];
    }
    next.groups[next.sections[0]].label = page.title;
    doc.querySelector('.breadcrumb [aria-current="page"]').textContent = page.title;
    next.html = '<!doctype html>' + doc.documentElement.outerHTML;
    return next;
  }

  async function openPage(path) {
    if (loading || busy) return;
    const page = pages().find(item => item.path === path);
    if (!page) return;
    loading = true;
    $('editor-page').disabled = true;
    $('editor-shell').inert = true;
    updateState();
    try {
      const next = await getData(page.file);
      route = page;
      snapshot = page.settings ? prepareNewPage(next, page) : next;
      selected = snapshot.sections[0] || 'header';
      activeField = '';
      activeBlockField = '';
      sectionSelected = false;
      contextActive = false;
      $('editor-context').hidden = true;
      $('editor-page').value = route.path;
      $('editor-canvas-page').textContent = route.path === '/' ? 'Home' : route.title;
      $('editor-shell').hidden = false;
      fitCanvas();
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

  function editInline() {
    const doc = frame.contentDocument;
    const node = selectedElement(doc);
    const block = (current().blocks || []).find(item => item.id === selected);
    const blockKey = activeBlockField;
    const fieldKey = activeField;
    const field = snapshot.fields[fieldKey];
    if (inlineEntry || (!block && !field?.values.text?.length)) return;
    if (block && !['heading','description','button'].includes(blockKey)) return;
    const part = [...node.childNodes].find(child => child.nodeType === 3 && (block || child.__editorPart !== undefined));
    if (!part) return;
    const entry = doc.createElement('span');
    entry.className = 'editor-inline-entry';
    entry.contentEditable = 'plaintext-only';
    entry.setAttribute('role','textbox');
    entry.setAttribute('aria-label','Edit selected text');
    entry.textContent = part.nodeValue.trim();
    const original = entry.textContent;
    inlineEntry = entry;
    $('editor-context').hidden = true;
    part.replaceWith(entry);
    function finish(accept) {
      if (inlineEntry !== entry) return;
      inlineEntry = null;
      const text = entry.textContent.trim().slice(0,5000);
      entry.replaceWith(part);
      if (accept && text !== original) {
        if (block) block[blockKey] = text;
        else {
          const target = ['header','footer'].includes(field.group) ? draft.global : (current().fields ||= {});
          ((target[fieldKey] ||= {}).text ||= {})[part.__editorPart] = text;
        }
        applyPreview();
        record();
        renderControls();
      }
      positionContext();
    }
    entry.addEventListener('blur', () => finish(true));
    entry.addEventListener('keydown', event => {
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        finish(event.key === 'Enter');
      }
    });
    entry.focus();
    // The selected words can be replaced immediately by typing.
    const range = doc.createRange();
    range.selectNodeContents(entry);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(range);
  }

  function focusSettings(label) {
    const control = label && $('editor-settings').querySelector('[data-editor-control="' + label + '"]');
    if (control) {
      control.focus();
      control.scrollIntoView({block:'nearest'});
    } else {
      $('editor-inspector').scrollIntoView({block:'nearest'});
    }
  }

  function toggleAccess(open) {
    $('admin-access').hidden = !open;
    $('editor-open-access').setAttribute('aria-expanded', String(open));
    if (open) (editorAccess.connected() ? $('disconnect') : $('access-token')).focus();
    else $('editor-open-access').focus();
  }

  function travel(offset) {
    const index = historyIndex + offset;
    if (!history[index]) return;
    historyIndex = index;
    draft = JSON.parse(history[index]);
    refreshAfterHistory(false);
  }

  function refreshAfterHistory(track = true) {
    $('editor-accent').value = draft.accent;
    refreshPages();
    record(track);
    if (pages().some(page => page.path === route.path)) {
      applyPreview();
      renderControls();
    } else {
      openPage('/');
    }
  }

  function reorder(order) {
    current().order = order;
    applyPreview();
    record();
    renderControls();
    highlight(true);
  }

  const layers = $('editor-layer-list');
  layers.addEventListener('dragstart', event => {
    if (!event.target.matches('.editor-grip')) return;
    dragged = event.target.closest('[data-layer]').dataset.layer;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragged);
    indicateCanvasDrag();
  });
  function dropTarget(event) {
    const row = event.target.closest('[data-layer]');
    if (!dragged || !row || row.dataset.layer === dragged || !localSections().includes(row.dataset.layer)) return null;
    return row;
  }
  function clearDrop() {
    layers.querySelectorAll('[data-drop]').forEach(row => delete row.dataset.drop);
  }
  layers.addEventListener('dragover', event => {
    clearDrop();
    const row = dropTarget(event);
    if (!row) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = row.getBoundingClientRect();
    row.dataset.drop = event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before';
  });
  layers.addEventListener('drop', event => {
    const row = dropTarget(event);
    if (!row) return;
    event.preventDefault();
    const order = localSections().filter(key => key !== dragged);
    order.splice(order.indexOf(row.dataset.layer) + (row.dataset.drop === 'after' ? 1 : 0), 0, dragged);
    selected = dragged;
    activeField = '';
    activeBlockField = '';
    dragged = '';
    clearCanvasDrag();
    contextActive = true;
    clearDrop();
    reorder(order);
  });
  layers.addEventListener('dragend', () => {
    clearCanvasDrag();
    dragged = '';
    clearDrop();
  });

  function move(offset) {
    const list = localSections();
    const index = list.indexOf(selected);
    if (index < 0 || !list[index + offset]) return;
    list.splice(index, 1);
    list.splice(index + offset, 0, selected);
    reorder(list);
  }

  function validateDraft() {
    for (const page of Object.values(draft.pages)) {
      for (const block of page.blocks || []) {
        if (!block.heading.trim()) throw new Error('Enter a heading for each new section.');
        if (block.type === 'image' && !block.src) throw new Error('Choose an image for each new image section.');
        if (block.type === 'action' && !block.button.trim()) throw new Error('Enter a button label for each call to action.');
        if (['faq','features'].includes(block.type) && block.items?.some(item => !item.title.trim() || !item.copy.trim())) {
          throw new Error('Complete the title and text for each feature or FAQ item.');
        }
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
      history = [JSON.stringify(draft)];
      historyIndex = 0;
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

  const motionDialog = $('editor-motion-dialog');
  const motionForm = $('editor-motion-form');
  const motionStatus = $('editor-motion-status');
  const motionValue = key => $('editor-motion-' + key);
  const cssMotionExample = '@keyframes lift-and-settle {\n  0% { transform: translateY(0); opacity: 1; }\n  55% { transform: translateY(-12px); opacity: .8; }\n  100% { transform: translateY(0); opacity: 1; }\n}';

  function motionTargets() {
    const options = [];
    if (!sectionSelected && activeBlockField) options.push([selected + '/' + activeBlockField,'Selected element']);
    else if (!sectionSelected && activeField && snapshot.fields[activeField]?.group === selected) options.push([activeField,'Selected element']);
    if (localSections().includes(selected)) options.push([selected,'Whole section']);
    return options;
  }

  function motionOptions() {
    const custom = motionValue('effect').value === 'custom';
    const trigger = motionValue('trigger').value;
    $('editor-motion-code-field').hidden = !custom;
    motionValue('code').required = custom;
    $('editor-motion-repeat-row').hidden = trigger !== 'scroll';
    motionValue('iterations').disabled = trigger === 'progress';
    motionValue('delay').disabled = trigger === 'progress';
    motionValue('remove').disabled = !current().motion?.[motionValue('target').value]?.[trigger];
    motionStatus.textContent = '';
  }

  function loadMotion() {
    const trigger = motionValue('trigger').value;
    const saved = current().motion?.[motionValue('target').value]?.[trigger];
    const defaults = {hover:'lift',focus:'shadow',click:'pulse',progress:'parallax'};
    motionValue('effect').value = saved?.effect || defaults[trigger] || 'up';
    motionValue('easing').value = saved?.easing || (trigger === 'progress' ? 'steady' : 'smooth');
    motionValue('duration').value = saved?.duration ?? 450;
    motionValue('delay').value = saved?.delay ?? 0;
    motionValue('iterations').value = saved?.iterations ?? 1;
    motionValue('repeat').checked = Boolean(saved?.repeat);
    motionValue('code').value = saved?.frames ? JSON.stringify(saved.frames,null,2) : '';
    motionOptions();
  }

  function openMotion() {
    const targets = motionTargets();
    if (!targets.length) return;
    setOptions(motionValue('target'),targets);
    setOptions(motionValue('trigger'),Object.entries(studioMotion.triggers));
    setOptions(motionValue('effect'),[
      ...Object.entries(studioMotion.presets).map(([value,[label]]) => [value,label]),['custom','Custom keyframe code']
    ]);
    const easingNames = {smooth:'Ease in and out',out:'Ease out',in:'Ease in',steady:'Linear',spring:'Spring-like'};
    setOptions(motionValue('easing'),Object.entries(easingNames));
    motionValue('trigger').value = Object.keys(current().motion?.[targets[0][0]] || {})[0] || 'hover';
    loadMotion();
    motionDialog.showModal();
  }

  function readMotion() {
    const trigger = motionValue('trigger').value;
    const effect = motionValue('effect').value;
    const config = {
      trigger,effect,easing:motionValue('easing').value,duration:motionValue('duration').valueAsNumber,
      delay:trigger === 'progress' ? 0 : motionValue('delay').valueAsNumber,
      iterations:trigger === 'progress' ? 1 : motionValue('iterations').valueAsNumber
    };
    if (trigger === 'scroll' && motionValue('repeat').checked) config.repeat = true;
    if (effect === 'custom') config.frames = studioMotion.parseCode(motionValue('code').value);
    studioMotion.normalized(config);
    return config;
  }

  $('editor-motion-context').addEventListener('click',openMotion);
  $('editor-motion-close').addEventListener('click',() => motionDialog.close());
  motionValue('target').addEventListener('change',loadMotion);
  motionValue('trigger').addEventListener('change',loadMotion);
  motionValue('effect').addEventListener('change',motionOptions);
  motionValue('example').addEventListener('click',() => {
    motionValue('code').value = cssMotionExample;
    motionValue('code').focus();
  });
  motionValue('play').addEventListener('click',() => {
    if (!motionForm.reportValidity()) return;
    try {
      const config = readMotion();
      const node = motionElement(frame.contentDocument,motionValue('target').value);
      if (!node || !node.getClientRects().length) throw new Error('Show the target in the active device view to play it.');
      if (frame.contentWindow.matchMedia('(prefers-reduced-motion: reduce)').matches) throw new Error('Your device has reduced motion enabled.');
      motionDialog.close();
      node.scrollIntoView({block:'center',behavior:'instant'});
      testMotion?.cancel();
      testMotion = studioMotion.play(node,config);
    } catch (error) {
      motionStatus.textContent = error.message;
    }
  });
  motionValue('remove').addEventListener('click',() => {
    const effects = current().motion;
    const key = motionValue('target').value;
    delete effects[key][motionValue('trigger').value];
    if (!Object.keys(effects[key]).length) delete effects[key];
    applyPreview();
    record();
    loadMotion();
    motionStatus.textContent = 'Animation removed from the draft.';
  });
  motionForm.addEventListener('submit',event => {
    event.preventDefault();
    try {
      const config = readMotion();
      const target = motionValue('target').value;
      const effects = current().motion ||= {};
      const {trigger,...animation} = config;
      (effects[target] ||= {})[trigger] = animation;
      applyPreview();
      record();
      motionOptions();
      motionStatus.textContent = 'Animation added to the draft.';
    } catch (error) {
      motionStatus.textContent = error.message;
    }
  });

  $('editor-design-open').addEventListener('click', () => {
    $('editor-palette-preset').value = '';
    renderDesignDialog();
    $('editor-design-dialog').showModal();
  });
  $('editor-design-close').addEventListener('click', () => $('editor-design-dialog').close());
  $('editor-palette-preset').addEventListener('change', event => {
    const colors = colorPresets[event.target.value];
    if (!colors) return;
    const {headingFont, bodyFont, buttonShape} = draft.theme || {};
    draft.theme = {
      ...Object.fromEntries(Object.entries({headingFont,bodyFont,buttonShape}).filter(([,value]) => value)),
      ...colors
    };
    renderDesignDialog();
    applyPreview();
    record();
  });
  $('editor-reset-design').addEventListener('click', () => {
    delete draft.theme;
    draft.accent = 'orange';
    $('editor-accent').value = 'orange';
    $('editor-palette-preset').value = '';
    renderDesignDialog();
    applyPreview();
    record();
  });
  $('editor-preview-mode').addEventListener('click', event => {
    previewMode = !previewMode;
    event.currentTarget.setAttribute('aria-pressed',String(previewMode));
    event.currentTarget.textContent = previewMode ? 'Back to editor' : 'Preview';
    $('editor-shell').toggleAttribute('data-preview',previewMode);
    applyPreview();
    fitCanvas();
  });

  function renderPageSettings() {
    const controls = $('editor-seo-controls');
    controls.replaceChildren();
    $('editor-settings-url').textContent = route.path;
    const site = frame.contentDocument;
    const seo = current().seo || {};
    function update(key,value) {
      const settings = current().seo ||= {};
      if (value) settings[key] = value;
      else delete settings[key];
      record();
    }
    const title = addInput(controls,'Browser and search title','input',seo.title || '', value => update('title',value.trim()));
    title.maxLength = 160;
    title.placeholder = route.settings ? route.title + ' | Unity Engineering' : site.title;
    const initial = route.settings?.description || site.querySelector('meta[name="description"]')?.content || '';
    const description = addInput(controls,'Search description','textarea',seo.description || '',value => update('description', value.trim()));
    description.maxLength = 200;
    description.placeholder = initial;
    function checkbox(label,checked,apply) {
      const row = document.createElement('label');
      row.className = 'studio-check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = checked;
      input.addEventListener('change', () => apply(input.checked));
      row.append(input,label);
      controls.append(row);
    }
    checkbox('Ask search engines to exclude this page',Boolean(seo.noindex),checked => update('noindex',checked));
    const custom = draft.newPages?.[route.path];
    if (custom) {
      for (const [key,label] of [['header','Show this page in the top menu'],['footer','Show this page in the website footer']]) {
        checkbox(label,Boolean(custom[key]),checked => {
          draft.newPages[route.path][key] = checked;
          applyPreview();
          record();
        });
      }
    }
  }

  $('editor-page-settings').addEventListener('click', () => {
    renderPageSettings();
    $('editor-settings-dialog').showModal();
  });
  $('editor-settings-close').addEventListener('click', () => $('editor-settings-dialog').close());

  $('editor-duplicate').addEventListener('click', () => {
    const page = current();
    const block = page.blocks?.find(item => item.id === selected);
    if (!block) return;
    const copy = {...structuredClone(block), id:'block-' + crypto.randomUUID()};
    const order = localSections();
    order.splice(order.indexOf(selected) + 1,0,copy.id);
    page.blocks.push(copy);
    if (page.design?.[block.id]) page.design[copy.id] = structuredClone(page.design[block.id]);
    if (page.motion) for (const [key,animation] of Object.entries(page.motion)) {
      if (key === block.id || key.startsWith(block.id + '/')) {
        page.motion[copy.id + key.slice(block.id.length)] = structuredClone(animation);
      }
    }
    page.order = order;
    applyPreview();
    record();
    selectGroup(copy.id,'',true);
  });

  const pageForm = $('editor-page-form');
  const pageDialog = $('editor-page-dialog');
  const pageTitle = $('editor-new-title');
  const pageSlug = $('editor-new-slug');
  const pageError = $('editor-new-page-error');
  let manualSlug = false;
  const slugify = title => title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '');
  const showPath = () => {
    $('editor-new-path').textContent = '/' + (pageSlug.value ? pageSlug.value + '/' : '');
    pageError.textContent = '';
  };

  $('editor-new-page').addEventListener('click', () => {
    pageForm.reset();
    manualSlug = false;
    showPath();
    pageDialog.showModal();
    pageTitle.focus();
  });
  $('editor-cancel-page').addEventListener('click', () => pageDialog.close());
  pageTitle.addEventListener('input', () => {
    if (!manualSlug) pageSlug.value = slugify(pageTitle.value);
    showPath();
  });
  pageSlug.addEventListener('input', () => {
    manualSlug = Boolean(pageSlug.value);
    showPath();
  });
  pageForm.addEventListener('submit', event => {
    event.preventDefault();
    const path = '/' + pageSlug.value + '/';
    const title = pageTitle.value.trim();
    const description = $('editor-new-description').value.trim();
    if (!title || !description) {
      pageError.textContent = 'Enter a page name and description.';
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pageSlug.value) || pageSlug.value.length > 64) {
      pageError.textContent = 'Use lowercase letters, numbers and single hyphens for the URL.';
      return;
    }
    if (catalog.reserved.includes(path) || pages().some(page => page.path === path)) {
      pageError.textContent = 'This URL is already in use. Choose another slug.';
      return;
    }
    const settings = {title, description, footer: $('editor-new-footer').checked};
    if ($('editor-new-header').checked) settings.header = true;
    (draft.newPages ||= {})[path] = settings;
    refreshPages();
    record();
    pageDialog.close();
    openPage(path);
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
      if (page.design) delete page.design[selected];
      if (page.motion) for (const key of Object.keys(page.motion)) {
        if (key === selected || key.startsWith(selected + '/')) delete page.motion[key];
      }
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
  function insertPreset(type, before = insertBefore) {
    const [heading, description, style] = catalog.presets[type];
    const id = 'block-' + crypto.randomUUID();
    const page = current();
    const order = localSections();
    const position = before && order.includes(before) ? order.indexOf(before) : order.length;
    order.splice(position,0,id);
    const block = {id,type,heading,description,style};
    if (type === 'action') Object.assign(block,{href:'/quotation/',button:'Request a Quote'});
    if (type === 'features') block.items = [
      {title:'Engineering',copy:'Describe an engineering capability.'},
      {title:'Fabrication',copy:'Describe a fabrication service.'},
      {title:'Quality',copy:'Describe an inspection or test.'}
    ];
    if (type === 'faq') block.items = [{title:'How can I request a quote?',copy:'Use the quotation form to share your equipment requirements.'}];
    (page.blocks ||= []).push(block);
    page.order = order;
    applyPreview();
    record();
    if ($('editor-library').open) $('editor-library').close();
    selectGroup(id, '', true);
  }

  function buildLibrary() {
    for (const [type, [label]] of Object.entries(catalog.presets)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'editor-preset';
      button.draggable = true;
      const preview = document.createElement('div');
      preview.className = 'editor-preset-preview';
      preview.dataset.kind = type;
      preview.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 3; i++) preview.append(document.createElement('span'));
      button.append(preview, label);
      button.addEventListener('click', () => insertPreset(type));
      button.addEventListener('dragstart',event => {
        templateDrag = type;
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('application/x-unity-section',type);
        indicateCanvasDrag();
      });
      button.addEventListener('dragend',clearCanvasDrag);
      $('editor-presets').append(button);
    }
  }

  function canvasInsertionPoints(doc, main) {
    const sections = [...main.querySelectorAll(':scope > [data-editor-section]')];
    function add(before) {
      const rail = doc.createElement('div');
      rail.className = 'studio-insertion';
      rail.dataset.studioInsertion = before?.dataset.editorSection || '';
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = '+ Add section';
      button.setAttribute('aria-label',before ? 'Add section before ' + sectionName(rail.dataset.studioInsertion) : 'Add section at end of page');
      button.addEventListener('click',event => {
        event.preventDefault();
        event.stopPropagation();
        openLibrary(rail.dataset.studioInsertion || null);
      });
      rail.append(button);
      main.insertBefore(rail,before);
    }
    for (const section of sections) if (section.getClientRects().length) add(section);
    add(null);
  }

  function sectionName(key) {
    return snapshot.groups[key]?.label || current().blocks?.find(block => block.id === key)?.heading || 'this section';
  }

  function openLibrary(before) {
    const dialog = $('editor-library');
    if (dialog.open) dialog.close();
    insertBefore = before;
    const docked = matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches;
    $('editor-library-location').textContent = (before ? 'Insert before ' + sectionName(before) + '.' : 'Insert at the end of the page.')
      + (docked ? ' Choose a layout or drag it onto the canvas.' : ' Choose a layout.');
    dialog.toggleAttribute('data-docked',docked);
    if (docked) dialog.show();
    else dialog.showModal();
  }

  function indicateCanvasDrag() {
    $('editor-drop-surface').hidden = false;
    frame.contentDocument.body.toggleAttribute('data-studio-drag',true);
  }

  function getCanvasDrop(event) {
    if ((!templateDrag && !dragged) || previewMode) return null;
    const bounds = frame.getBoundingClientRect();
    const x = (event.clientX - bounds.left)/canvasScale;
    const y = (event.clientY - bounds.top)/canvasScale;
    const doc = frame.contentDocument;
    const target = doc.elementFromPoint(x,y)?.closest('[data-studio-insertion],[data-editor-section]');
    if (!target) return null;
    if (target.hasAttribute('data-studio-insertion')) return target;
    const rect = target.getBoundingClientRect();
    const sibling = y < rect.top + rect.height/2 ? target.previousElementSibling : target.nextElementSibling;
    if (sibling?.hasAttribute('data-studio-insertion')) return sibling;
    return null;
  }

  function clearCanvasDrag() {
    templateDrag = '';
    $('editor-drop-surface').hidden = true;
    const doc = frame.contentDocument;
    doc?.body?.removeAttribute('data-studio-drag');
    doc?.querySelectorAll('[data-drop-edge]').forEach(node => node.removeAttribute('data-drop-edge'));
  }

  function canvasDragOver(event) {
    const bounds = frame.getBoundingClientRect();
    if (event.clientY - bounds.top < 25) frame.contentDocument.scrollingElement.scrollTop -= 18;
    if (bounds.bottom - event.clientY < 25) frame.contentDocument.scrollingElement.scrollTop += 18;
    const rail = getCanvasDrop(event);
    frame.contentDocument.querySelectorAll('[data-drop-edge]').forEach(node => {
      if (node !== rail) node.removeAttribute('data-drop-edge');
    });
    if (!rail) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = templateDrag ? 'copy' : 'move';
    rail.toggleAttribute('data-drop-edge',true);
  }

  function canvasDrop(event) {
    const rail = getCanvasDrop(event);
    if (!rail) return;
    event.preventDefault();
    const before = rail.dataset.studioInsertion;
    const type = templateDrag;
    clearCanvasDrag();
    if (type) insertPreset(type,before);
    else if (dragged !== before) {
      const order = localSections().filter(key => key !== dragged);
      order.splice(before ? order.indexOf(before) : order.length,0,dragged);
      selected = dragged;
      activeField = '';
      activeBlockField = '';
      sectionSelected = true;
      contextActive = true;
      dragged = '';
      clearDrop();
      reorder(order);
    }
  }

  $('editor-drop-surface').addEventListener('dragover',canvasDragOver);
  $('editor-drop-surface').addEventListener('drop',canvasDrop);

  $('editor-library-open').addEventListener('click', () => {
    const order = localSections();
    const index = order.indexOf(selected);
    openLibrary(index >= 0 ? order[index+1] || null : null);
  });
  $('editor-library-close').addEventListener('click', () => $('editor-library').close());
  $('editor-library').addEventListener('keydown',event => {
    if (event.key === 'Escape' && $('editor-library').hasAttribute('data-docked')) $('editor-library').close();
  });
  $('editor-select-section').addEventListener('click',() => {
    sectionSelected = true;
    activeBlockField = '';
    contextActive = true;
    renderControls();
    highlight(true);
  });
  $('editor-open-access').addEventListener('click', () => toggleAccess($('admin-access').hidden));
  $('editor-close-access').addEventListener('click', () => toggleAccess(false));
  $('editor-undo').addEventListener('click', () => travel(-1));
  $('editor-redo').addEventListener('click', () => travel(1));
  $('editor-inline').addEventListener('click', editInline);
  $('editor-image-action').addEventListener('click', () => $('editor-settings').querySelector('[data-editor-image-button]')?.click());
  $('editor-link-action').addEventListener('click', () => focusSettings(activeBlockField === 'button' ? 'Button destination' : 'Link destination'));
  $('editor-inspect').addEventListener('click', () => focusSettings('Section background'));
  new ResizeObserver(fitCanvas).observe(frame.parentElement);
  const draftFile = $('editor-draft-file');
  $('editor-import-draft').addEventListener('click',() => {
    if (!route || busy || loading) return;
    draftFile.click();
  });
  draftFile.addEventListener('change',async () => {
    const file = draftFile.files[0];
    draftFile.value = '';
    if (!file || !route || busy || loading) return;
    if (file.size > 15 * 1024 * 1024) {
      status.textContent = 'The draft backup is too large to import.';
      return;
    }
    try {
      const imported = JSON.parse(await file.text());
      if (JSON.stringify(imported.baseline) !== JSON.stringify(baseline)) {
        throw new Error('This draft was saved against a different published version.');
      }
      const data = imported.draft;
      const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
      if (!isObject(data) || !isObject(data.pages) || !isObject(data.global) ||
          Object.values(data.pages).some(page => !isObject(page)) ||
          Object.values(data.newPages || {}).some(page => !isObject(page) || typeof page.title !== 'string')) {
        throw new Error('This file is not a valid Site Studio draft.');
      }
      const images = Object.entries(imported.staged || {});
      for (const [path,image] of images) {
        if (!/^\/assets\/editor\/uploads\/[a-z0-9-]+\.webp$/.test(path) ||
            !/^data:image\/webp;base64,[a-zA-Z0-9+/=]+$/.test(image?.data || '') ||
            ![image.width,image.height].every(size => Number.isInteger(size) && size > 0 && size <= 1440)) {
          throw new Error('The backup contains an invalid staged image.');
        }
      }
      if (changed() && !window.confirm('Replace the open draft with this backup? You can undo the import.')) return;
      const previous = draft;
      const previousImages = staged;
      draft = data;
      staged = {...staged,...Object.fromEntries(images)};
      try {
        refreshAfterHistory();
      } catch (error) {
        draft = previous;
        staged = previousImages;
        refreshAfterHistory();
        throw error;
      }
      status.textContent = 'Draft imported. Review the changes before publishing.';
    } catch (error) {
      status.textContent = 'Could not import the draft. ' + error.message;
    }
  });
  $('editor-restore').addEventListener('click', () => {
    if (!window.confirm('Discard all unpublished website edits in this browser?')) return;
    draft = structuredClone(baseline);
    history = [];
    historyIndex = -1;
    for (const path of Object.keys(staged)) if (!assets.includes(path)) delete staged[path];
    refreshAfterHistory();
  });
  const devices = ['desktop','tablet','mobile'];
  function setDevice(device) {
    frame.dataset.device = device;
    for (const option of devices) $('editor-' + option).setAttribute('aria-pressed', String(option === device));
    fitCanvas();
  }
  for (const device of devices) $('editor-' + device).addEventListener('click', () => setDevice(device));
  setDevice(matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop');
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
      refreshPages();
      buildLibrary();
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
