const navigation = document.querySelector('#navigation');
const menu = document.querySelector('.menu-button');
const mega = document.querySelector('.mega');

function closeMenu() {
  navigation.classList.remove('open');
  menu.setAttribute('aria-expanded', 'false');
  mega.open = false;
}
menu.addEventListener('click', () => {
  if (navigation.classList.contains('open')) {
    closeMenu();
    return;
  }
  navigation.classList.add('open');
  menu.setAttribute('aria-expanded', 'true');
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (mega.open) {
    mega.open = false;
    mega.querySelector('summary').focus();
  } else if (navigation.classList.contains('open')) {
    closeMenu();
    menu.focus();
  }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.nav')) closeMenu();
});
navigation.addEventListener('click', (event) => {
  if (event.target.closest('a')) closeMenu();
});

const header = document.querySelector('.header');
const updateHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 60);
updateHeader();
window.addEventListener('scroll', updateHeader, { passive: true });
window.addEventListener('pageshow', updateHeader);

const motion = matchMedia('(prefers-reduced-motion: no-preference)');
if (motion.matches && 'IntersectionObserver' in window) {
  const revealThreshold = .1;
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.intersectionRatio < revealThreshold) continue;
      reveal.unobserve(entry.target);
      if (motion.matches) entry.target.classList.add('revealed');
    }
  }, { threshold: revealThreshold });
  for (const element of document.querySelectorAll('[data-reveal]')) reveal.observe(element);
}

const desktopComparison = matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
for (const comparison of document.querySelectorAll('[data-equipment-comparison]')) {
  const frame = comparison.querySelector('.comparison-frame');
  const photo = comparison.querySelector('.comparison-photo');
  const drawing = comparison.querySelector('.comparison-drawing');
  const controls = comparison.querySelector('.comparison-controls');
  const buttons = [...controls.querySelectorAll('button')];
  let selected = null;
  let hovering = false;

  function renderView() {
    const view = selected ?? (desktopComparison.matches && !hovering ? 'drawing' : 'photo');
    frame.dataset.view = view;
    drawing.setAttribute('aria-hidden', String(view === 'photo'));
    photo.inert = view === 'drawing';
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.equipmentView === view));
    }
  }

  drawing.hidden = false;
  drawing.decode().then(() => {
    hovering = desktopComparison.matches && frame.matches(':hover');
    controls.hidden = false;
    for (const button of buttons) {
      button.addEventListener('click', () => {
        selected = button.dataset.equipmentView;
        renderView();
      });
    }
    frame.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      hovering = true;
      renderView();
    });
    frame.addEventListener('pointerleave', () => {
      hovering = false;
      renderView();
    });
    desktopComparison.addEventListener('change', () => {
      hovering = desktopComparison.matches && frame.matches(':hover');
      renderView();
    });
    renderView();
  }).catch(() => {
    drawing.hidden = true;
  });
}

const productGallery = document.querySelector('[data-product-gallery]');
if (productGallery) {
  const zoom = productGallery.querySelector('.product-image-link');
  const image = zoom.querySelector('img');
  const original = { src: image.src, srcset: image.srcset, alt: image.alt };
  const dialog = productGallery.querySelector('dialog');
  const dialogImage = dialog.querySelector('img');
  const views = [...productGallery.querySelectorAll('[data-gallery-src]')];
  if (views.length) productGallery.querySelector('.gallery-controls').hidden = false;
  let transition;
  for (const [index, view] of views.entries()) {
    view.addEventListener('click', () => {
      const active = index === 0;
      const source = active ? original.src : view.dataset.gallerySrc;
      if (zoom.href === new URL(source, location.href).href) return;
      transition?.cancel();
      if (active && original.srcset) image.srcset = original.srcset;
      else image.removeAttribute('srcset');
      image.src = source;
      image.alt = active ? original.alt : `Component detail from ${original.alt.toLowerCase()}`;
      zoom.href = source;
      for (const option of views) option.setAttribute('aria-pressed', String(option === view));
      if (motion.matches && image.animate) {
        const selected = zoom.href;
        image.decode().then(() => {
          if (motion.matches && zoom.href === selected) {
            transition?.cancel();
            transition = image.animate([{ opacity: .72 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
          }
        }).catch(() => {});
      }
    });
  }
  zoom.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.showModal) return;
    event.preventDefault();
    dialogImage.src = zoom.href;
    dialogImage.alt = image.alt;
    dialogImage.hidden = false;
    dialog.showModal();
  });
}

const search = document.querySelector('#search');
const category = document.querySelector('#category');
const grid = document.querySelector('#product-grid');

if (grid) {
  const count = document.querySelector('#count');
  const empty = document.querySelector('#no-results');
  const clear = document.querySelector('#clear-filters');
  const cards = [...grid.querySelectorAll('.card')];
  const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  function filter() {
    const terms = normalize(search.value).split(' ');
    let total = 0;
    for (const card of cards) {
      const matchesCategory = category.value === '' || card.dataset.category === category.value;
      const copy = normalize(card.dataset.search);
      const found = matchesCategory && terms.every((term) => copy.includes(term));
      card.hidden = !found;
      if (found) total += 1;
    }
    count.textContent = total === 1 ? '1 equipment entry' : `${total} equipment entries`;
    empty.hidden = total !== 0;
    clear.disabled = !search.value && !category.value;
  }
  function updateFilters() {
    const url = new URL(location.href);
    for (const [key, value] of [['q', search.value.trim()], ['category', category.value]]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, '', url);
    filter();
  }
  search.addEventListener('input', updateFilters);
  category.addEventListener('change', updateFilters);
  clear.addEventListener('click', () => {
    search.value = '';
    category.value = '';
    updateFilters();
    search.focus();
  });
  function restoreFilters() {
    const params = new URLSearchParams(location.search);
    search.value = params.get('q') ?? '';
    category.value = params.get('category') ?? '';
    if (category.selectedIndex === -1) category.value = '';
    filter();
  }
  restoreFilters();
  window.addEventListener('popstate', restoreFilters);

  const dialog = document.querySelector('#preview-dialog');
  for (const button of grid.querySelectorAll('.preview')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      const card = button.closest('.card');
      const source = card.querySelector('img');
      const image = dialog.querySelector('img');
      image.hidden = !source;
      dialog.querySelector('.image-pending').hidden = Boolean(source);
      if (source) {
        image.src = button.dataset.image;
        image.alt = source.alt;
      } else {
        image.removeAttribute('src');
      }
      dialog.querySelector('h2').textContent = button.dataset.title;
      dialog.querySelector('p').textContent = button.dataset.detail;
      dialog.querySelector('.detail-link').href = card.querySelector('.card-actions a').href;
      dialog.querySelector('.quote-link').href = card.querySelector('[href^="/quotation/"]').href;
      dialog.showModal();
    });
  }
}

const enquiry = document.querySelector('#enquiry');
if (enquiry) {
  const category = enquiry.elements.category;
  const equipment = enquiry.elements.equipment;
  const status = document.querySelector('#form-status');
  const requested = new URLSearchParams(location.search).get('equipment');
  const named = requested === 'gmp-semi-gmp-reactors' ? 'jacketed-reactor' : requested;
  const selected = [...equipment.options].find((option) => option.value === named && named);

  function filterEquipment() {
    if (category.value && equipment.selectedOptions[0]?.dataset.category !== category.value) {
      equipment.value = '';
    }
    for (const option of equipment.options) {
      option.hidden = Boolean(option.value && category.value && option.dataset.category !== category.value);
      option.disabled = option.hidden;
    }
  }

  if (selected) {
    equipment.value = selected.value;
    category.value = selected.dataset.category;
  }
  category.addEventListener('change', filterEquipment);
  equipment.addEventListener('change', () => {
    const selected = equipment.selectedOptions[0];
    if (selected.value) category.value = selected.dataset.category;
    filterEquipment();
  });
  filterEquipment();
  enquiry.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = [
      ['name', 'Name'], ['company', 'Company'], ['email', 'Email'], ['phone', 'Mobile'],
      ['category', 'Equipment category'], ['equipment', 'Equipment name'],
      ['material', 'Material'], ['pressure', 'Design pressure'], ['temperature', 'Design temperature'],
      ['requirements', 'Project requirements']
    ];
    const lines = ['Hello Unity Engineering,', '', 'I would like to request a quotation.', ''];
    for (const [field, label] of fields) {
      const input = enquiry.elements[field];
      const value = input.tagName === 'SELECT' && input.value ? input.selectedOptions[0].text : input.value.trim();
      if (value) lines.push(label + ': ' + value);
    }
    const body = encodeURIComponent(lines.join('\n'));
    if (event.submitter?.value === 'whatsapp') {
      window.open('https://wa.me/919898828701?text=' + body, '_blank', 'noopener,noreferrer');
      status.textContent = 'Review and send the draft in WhatsApp.';
    } else {
      const email = document.createElement('a');
      email.href = 'mailto:info@unityengineering.in?subject=Unity%20Engineering%20equipment%20enquiry&body=' + body;
      status.textContent = 'Review and send the draft in your email app.';
      email.click();
    }
  });
  for (const button of enquiry.querySelectorAll('button[type="submit"]')) button.disabled = false;
}
