"""Build the visual editor's snapshots and apply its structured overrides."""
from collections import Counter
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit
import json
import re
from studio_design import DESIGN_SCHEMA, css_rule, declarations
from studio_motion import motion_attribute

VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
TEXT = set('h1 h2 h3 h4 p a address figcaption span b strong em summary li small dt dd'.split())
BLOCKED_CLASSES = {'cards', 'category-grid', 'gallery-grid', 'mega-grid', 'lineup', 'breadcrumb', 'brand', 'equipment-comparison', 'editor-page-links', 'editor-page-menu'}
PRESETS = {
    'text': ('Text section', 'Write a short introduction or add more detail here.', 'neutral'),
    'image': ('Image and text', 'Explain what visitors are looking at.', 'neutral'),
    'action': ('Call to action', 'Give visitors a clear next step.', 'graphite'),
    'features': ('Feature cards', 'Highlight services, capabilities or benefits.', 'neutral'),
    'faq': ('Frequently asked questions', 'Answer common customer questions.', 'neutral'),
}
ACCENTS = {'orange', 'blue', 'forest'}
ASSET_PREFIX = '/assets/'


def same_site_asset(value, root):
    if not isinstance(value, str) or not value.startswith(ASSET_PREFIX):
        return False
    path = PurePosixPath(value)
    return (path.suffix.lower() in {'.png', '.webp', '.jpg', '.jpeg', '.avif'}
            and '..' not in path.parts and (root / value.lstrip('/')).is_file())


def safe_link(value):
    if not isinstance(value, str) or not value or len(value) > 2048 or re.search(r'[\s\\]', value):
        return False
    try:
        parts = urlsplit(value)
    except ValueError:
        return False
    return ((value.startswith('/') and not value.startswith('//') and not parts.netloc)
            or value.startswith('#')
            or (parts.scheme == 'https' and bool(parts.hostname) and not parts.username and not parts.password)
            or (parts.scheme in {'mailto', 'tel'} and bool(parts.path)))


class Element:
    def __init__(self, tag, attrs, start, opening_end):
        self.tag = tag
        self.attrs = dict(attrs)
        self.start = start
        self.opening_end = opening_end
        self.closing_start = opening_end
        self.end = opening_end
        self.children = []
        self.text = []

    def walk(self):
        yield self
        for child in self.children:
            yield from child.walk()

    @property
    def classes(self):
        return set(self.attrs.get('class', '').split())


class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.html = html
        self.lines = [0] + [match.end() for match in re.finditer('\n', html)]
        self.root = Element('', [], 0, 0)
        self.root.end = self.root.closing_start = len(html)
        self.stack = [self.root]
        self.feed(html)
        self.close()

    def position(self):
        line, col = self.getpos()
        return self.lines[line - 1] + col

    def handle_starttag(self, tag, attrs):
        start = self.position()
        node = Element(tag, attrs, start, start + len(self.get_starttag_text()))
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_endtag(self, tag):
        if self.stack[-1].tag == tag:
            node = self.stack.pop()
            node.closing_start = self.position()
            node.end = self.html.index('>', node.closing_start) + 1

    def handle_data(self, text):
        if self.stack[-1].tag in TEXT and text.strip():
            start = self.position()
            self.stack[-1].text.append((start, self.html.index('<', start), text))


def attrs_tag(tag, attrs):
    values = (f'{key}="{escape(value, quote=True)}"' if value is not None else key for key, value in attrs.items())
    return '<' + ' '.join([tag, *values]) + '>'


def child_keys(nodes):
    counts = Counter()
    for node in nodes:
        name = node.attrs.get('id') or next(
            (name for name in node.attrs.get('class', '').split() if name not in {'shell', 'band', 'light', 'dark', 'btn', 'outline'}),
            node.tag)
        name = re.sub(r'[^\w-]', '-', name, flags=re.ASCII)
        counts[name] += 1
        yield node, f'{name}-{counts[name]}'


def section_id(path):
    return path.strip('/').replace('/', '--') or 'home'


class SiteEditor:
    def __init__(self, root, config):
        self.root = root
        self.config = config
        self.directory = root / 'admin/editor-data'
        self.directory.mkdir(parents=True, exist_ok=True)
        self.routes = []
        self.design_rules = []
        self.theme = declarations(config.get('theme', {}), 'theme')
        if self.theme:
            self.design_rules.append(css_rule('body[data-studio-theme]', self.theme))

    def section_attrs(self, path, key, design, locked):
        attrs = {}
        properties = declarations(design, 'section')
        if properties:
            token = sha256(f'{path} {key}'.encode()).hexdigest()[:16]
            attrs['data-studio-section'] = token
            self.design_rules.append(css_rule(f'[data-studio-section="{token}"]', properties))
        for name, attr in (('background', 'bg'), ('text', 'text'), ('accent', 'accent'), ('padding', 'pad')):
            if name in design:
                attrs['data-studio-' + attr] = None
        if design.get('align') in {'left', 'center', 'right'}:
            attrs['data-studio-align'] = design['align']
        visibility = design.get('visibility')
        if not locked and visibility in {'desktop', 'mobile'}:
            attrs['data-studio-visibility'] = visibility
        return attrs

    def render(self, path, title, html, *, template_file=None, snapshot=True):
        document = Document(html)
        main = next(node for node in document.root.walk() if node.tag == 'main')
        sections = {key: node for node, key in child_keys(main.children) if node.tag in {'section', 'div', 'nav'} and 'breadcrumb' not in node.classes}
        groups = {}
        bindings = {}

        def register(node, key, group):
            if node.classes & BLOCKED_CLASSES or node.tag in {'dialog', 'form', 'button', 'script'}:
                return
            fields = {}
            if node.text:
                fields['text'] = [value.strip() for _, _, value in node.text]
            if node.tag == 'a' and 'href' in node.attrs and (node.text or node.children):
                fields['href'] = node.attrs['href']
            if node.tag == 'img' and node.attrs.get('src', '').startswith(ASSET_PREFIX):
                fields.update(src=node.attrs['src'], alt=node.attrs.get('alt', ''))
            if fields:
                bindings[node] = (key, fields, group)
            for child, name in child_keys(node.children):
                register(child, key + '/' + name, group)

        for key, node in sections.items():
            heading = next((item for item in node.walk() if item.tag in {'h1', 'h2', 'h3'}), None)
            label = ' '.join(value.strip() for item in heading.walk() for _, _, value in item.text) if heading else key.rsplit('-', 1)[0].replace('-', ' ').title()
            groups[key] = {'label': label, 'locked': any(child.tag in {'h1', 'form'} for child in node.walk())}
            register(node, key, key)
        for tag in ('header', 'footer'):
            node = next(node for node in document.root.walk() if node.tag == tag)
            groups[tag] = {'label': tag.capitalize() + ' · site-wide', 'locked': True}
            register(node, tag, tag)

        config = self.config.get('pages', {}).get(path, {})
        styles = config.get('styles', {})
        section_design = config.get('design', {})
        motion = config.get('motion', {})
        decorations = {key: self.section_attrs(path, key, section_design[key], groups[key]['locked'])
                       for key in sections if key in section_design}
        hidden = config.get('hidden', [])
        global_fields = self.config.get('global', {})
        page_fields = config.get('fields', {})
        node_sections = {node: key for key, node in sections.items()}
        accent = self.config.get('accent', 'orange')
        if accent not in ACCENTS:
            raise ValueError('Invalid site accent')
        blocks = {}
        for block in config.get('blocks', []):
            key = block['id']
            if not re.fullmatch(r'block-[a-f\d-]{36}', key) or key in blocks:
                raise ValueError('Invalid or duplicate editor section ID')
            if block['type'] not in PRESETS:
                raise ValueError('Invalid editor section type')
            attrs = self.section_attrs(path, key, section_design.get(key, {}), False)
            attrs.update(motion_attribute(motion.get(key, {})))
            effects = {name: motion_attribute(motion.get(f'{key}/{name}', {}))
                       for name in ('heading', 'description', 'src', 'button')}
            blocks[key] = self.render_block(block, attrs, effects)

        def opening(node, template):
            attrs = dict(node.attrs)
            key = node_sections.get(node)
            binding = bindings.get(node)
            changed = False
            if template and (binding or key):
                changed = True
                if binding:
                    attrs['data-editor-field'] = binding[0]
                if key:
                    attrs['data-editor-section'] = key
            if not template:
                target = binding[0] if binding else key
                for candidate in (key, target):
                    if candidate in motion:
                        attrs.update(motion_attribute(motion[candidate]))
                        changed = True
            if not template and key:
                if decorations.get(key):
                    attrs.update(decorations[key])
                    changed = True
                if key in hidden and not groups[key]['locked']:
                    attrs['hidden'] = None
                    changed = True
                if styles.get(key) in {'neutral', 'graphite'}:
                    attrs['data-editor-surface'] = styles[key]
                    changed = True
            if not template and node.tag == 'body':
                if accent != 'orange':
                    attrs['data-editor-accent'] = accent
                    changed = True
                if self.theme:
                    attrs['data-studio-theme'] = None
                    changed = True
                for prop, attr in (('--studio-dark-text', 'dark-text'), ('--accent', 'link')):
                    if prop in self.theme:
                        attrs['data-studio-' + attr] = None
                        changed = True
            if not template and binding:
                field, defaults, group = binding
                override = (global_fields if group in {'header', 'footer'} else page_fields).get(field, {})
                if 'href' in defaults and 'href' in override:
                    target = override['href']
                    if not safe_link(target):
                        raise ValueError(f'Invalid editor link for {path} {field}')
                    attrs['href'] = target
                    changed = True
                if 'src' in defaults and 'src' in override:
                    target = override['src']
                    if not same_site_asset(target, self.root):
                        raise ValueError(f'Invalid editor image for {path} {field}')
                    attrs['src'] = target
                    attrs.pop('srcset', None)
                    attrs.pop('sizes', None)
                    for metric in ('width', 'height'):
                        if isinstance(override.get(metric), int) and 0 < override[metric] <= 10000:
                            attrs[metric] = str(override[metric])
                    changed = True
                if 'alt' in defaults and 'alt' in override:
                    attrs['alt'] = override['alt'][:300]
                    changed = True
            return attrs_tag(node.tag, attrs) if changed else html[node.start:node.opening_end]

        def render_node(node, template):
            body = []
            offset = node.opening_end
            binding = bindings.get(node)
            fields = {}
            if binding and not template:
                field, _, group = binding
                fields = (global_fields if group in {'header', 'footer'} else page_fields).get(field, {})
            events = [(child.start, child.end, render_node(child, template), child) for child in node.children]
            for i, (start, end, original) in enumerate(node.text):
                text = fields.get('text', {}).get(str(i))
                if isinstance(text, str):
                    left = original[:len(original) - len(original.lstrip())]
                    right = original[len(original.rstrip()):]
                    events.append((start, end, escape(left + text[:5000] + right), None))
            ordered = []
            if node is main and not template:
                rendered = {node_sections[child]: fragment for _, _, fragment, child in events if child in node_sections}
                order = list(dict.fromkeys(config.get('order', []) + list(sections) + list(blocks)))
                ordered = [rendered[key] if key in rendered else blocks[key] for key in order if key in rendered or key in blocks]
            for start, end, fragment, child in sorted(events, key=lambda event: event[0]):
                body.append(html[offset:start])
                if ordered and child in node_sections:
                    fragment = ordered.pop(0)
                body.append(fragment)
                offset = end
            body.extend(ordered)
            return opening(node, template) + ''.join(body) + html[offset:node.end]

        if snapshot and path != '/404.html':
            filename = template_file or section_id(path)
            if not template_file:
                self.routes.append({'path': path, 'title': title, 'file': filename})
            data = {
                'html': render_node(document.root, True),
                'groups': groups,
                'sections': list(sections),
                'fields': {key: {'values': field, 'group': group} for key, field, group in bindings.values()},
            }
            (self.directory / (filename + '.json')).write_text(json.dumps(data, ensure_ascii=False))
        return render_node(document.root, False)

    def render_block(self, block, attrs, effects):
        heading, description, default_style = PRESETS[block['type']]
        style = block.get('style', default_style)
        if style not in {'neutral', 'graphite'}:
            style = default_style
        image = ''
        if block['type'] == 'image' and block.get('src'):
            if not same_site_asset(block['src'], self.root):
                raise ValueError('Invalid editor block image')
            image = attrs_tag('img', {**effects['src'], 'src': block['src'], 'alt': block.get('alt', ''),
                                      'width': '1200', 'height': '800', 'loading': 'lazy'})
        action = ''
        if block['type'] == 'action':
            href = block.get('href', '/quotation/')
            if not safe_link(href):
                raise ValueError('Invalid editor block link')
            button_class = 'btn outline' if block.get('variant') == 'outline' else 'btn'
            action = attrs_tag('a', {**effects['button'], 'class': button_class, 'href': href})
            action += escape(block.get('button', 'Request a Quote')) + '</a>'
        items = ''
        if block['type'] in {'faq', 'features'}:
            entries = block.get('items', [])
            markup = []
            for entry in entries:
                title = escape(entry['title'])
                copy = escape(entry['copy'])
                if block['type'] == 'faq':
                    markup.append(f'<details><summary>{title}</summary><p>{copy}</p></details>')
                else:
                    markup.append(f'<article><h3>{title}</h3><p>{copy}</p></article>')
            items = f'<div class="studio-block-items studio-{block["type"]}">{"".join(markup)}</div>'
        attrs.update({'class': 'band editor-block', 'data-editor-surface': style})
        if block['type'] == 'image' and block.get('layout') == 'image-first':
            attrs['data-studio-layout'] = 'image-first'
        title = attrs_tag('h2', effects['heading']) + escape(block.get('heading', heading)) + '</h2>'
        copy = attrs_tag('p', {**effects['description'], 'class': 'lede'})
        copy += escape(block.get('description', description)) + '</p>'
        return (attrs_tag('section', attrs) + '<div class="shell editor-block-layout">'
                f'<div>{title}{copy}{action}</div>{image}{items}</div></section>')

    def finish(self, reserved):
        (self.root / 'assets/studio-design.css').write_text('\n'.join(self.design_rules))
        assets = sorted('/' + image.relative_to(self.root).as_posix() for image in (self.root / 'assets').rglob('*')
                        if image.is_file() and image.suffix.lower() in {'.png', '.webp', '.jpg', '.jpeg', '.avif'}
                        and not re.search(r'-(small|thumb|card|crop|420|260)\.', image.name))
        (self.directory / 'index.json').write_text(json.dumps({
            'routes': self.routes, 'reserved': reserved, 'assets': assets, 'presets': PRESETS, 'design': DESIGN_SCHEMA, 'published': self.config
        }, ensure_ascii=False))
