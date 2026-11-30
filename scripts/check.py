"""Check the generated site without a browser or external services."""
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import hashlib
import json
import subprocess
import re

out = Path('dist')
products = json.loads(Path('src/products.json').read_text())
cats = json.loads(Path('src/categories.json').read_text())
pages = list(out.rglob('index.html')) + [out/'404.html']
titles = set()
descriptions = set()

class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()
        self.headings = 0
        self.title = ''
        self.in_title = False
        self.description = None

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        if 'id' in data:
            assert data['id'] not in self.ids, f'Duplicate ID {data["id"]}'
            self.ids.add(data['id'])
        if tag == 'h1':
            self.headings += 1
        if tag == 'title':
            self.in_title = True
        if tag == 'meta' and data.get('name') == 'description':
            self.description = data.get('content')
        if tag == 'img':
            assert 'alt' in data and 'width' in data and 'height' in data
        self.links.extend(data[key] for key in ('src','href') if key in data)
        if 'srcset' in data:
            self.links.extend(candidate.strip().split()[0] for candidate in data['srcset'].split(','))

    def handle_endtag(self, tag):
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data

assert len(products) == 23
editor_data = json.loads((out/'admin/editor-data/index.json').read_text())
new_pages = editor_data['published'].get('newPages', {})
assert len(pages) == 46 + len(new_pages)
for path, settings in new_pages.items():
    content = (out/path.strip('/')/'index.html').read_text()
    seo = editor_data['published']['pages'].get(path, {}).get('seo', {})
    assert '<title>' + escape(seo.get('title', settings['title'] + ' | Unity Engineering')) + '</title>' in content
    assert 'name="description" content="' + escape(seo.get('description', settings['description'])) + '"' in content
    if settings['footer']:
        assert f'<a href="{path}">{escape(settings["title"])}</a>' in (out/'index.html').read_text()
assert 'name="robots" content="noindex,nofollow"' in (out/'admin/index.html').read_text()
if (out/'sitemap.xml').exists():
    sitemap = (out/'sitemap.xml').read_text()
    assert '/admin/<' not in sitemap and '/__page-template__/<' not in sitemap
    assert all((path + '</loc>' in sitemap) != editor_data['published']['pages'].get(path, {}).get('seo', {}).get('noindex', False) for path in new_pages)
removed_copy = ('Sizing on request', 'Capacity &amp; sizing', 'Required sizing', 'Working volume in kL')
for path in pages:
    document = Document()
    content = path.read_text()
    assert not any(copy in content for copy in removed_copy), path
    assert 'data-viewer' not in content and 'Launch interactive 3D' not in content, path
    document.feed(content)
    assert document.headings == 1, path
    assert document.title and document.title not in titles, path
    assert document.description and document.description not in descriptions, path
    titles.add(document.title)
    descriptions.add(document.description)
    for link in document.links:
        target = urlsplit(link)
        if target.fragment and not target.path:
            assert target.fragment in document.ids, (path,link)
        if not target.path.startswith('/') or target.netloc:
            continue
        relative = target.path.lstrip('/')
        file = out/relative
        assert file.is_file() or (file/'index.html').is_file(), (path,link)

image_hashes = set()
for p in products:
    approved = p['approved_image']
    asset = out/'assets'/approved['asset']
    digest = hashlib.sha256(asset.read_bytes()).hexdigest()
    assert digest not in image_hashes, p['slug']
    image_hashes.add(digest)
    content = (out/'products'/p['slug']/'index.html').read_text()
    primary = approved.get('full', approved)
    assert f'/assets/{primary["asset"]}' in content
    assert approved['label'] in content and 'Image pending' not in content
    assert not re.search(r'<figcaption[^>]*>\s*'+re.escape(escape(approved['label'])), content), p['slug']
    assert 'Zoom equipment image' in content
    assert 'https://wa.me/919898828701?text=' in content
    for heading in ('Working principle','Industrial applications','Construction features','Material options','Technical specifications'):
        assert heading in content, (p['slug'],heading)
for slug,*_ in cats:
    assert (out/'products/categories'/slug/'index.html').is_file(), slug
for path in out.rglob('*'):
    assert path.suffix != '.svg', path
    assert path.suffix != '.glb' and path.name != 'engine.js', path
pdf = out/'assets/catalogue.pdf'
assert pdf.read_bytes().startswith(b'%PDF-')
extracted = subprocess.check_output(['pdftotext', str(pdf), '-'], text=True)
normalize = lambda value: re.sub(r'\s+', ' ', value)
pdf_pages = [normalize(page) for page in extracted.split('\f') if page.strip()]
assert len(pdf_pages) == len(products) + 1
for p, pdf_page in zip(sorted(products, key=lambda product: product['cat']), pdf_pages[1:]):
    assert normalize(p['title']) in pdf_page, p['title']
    assert normalize(p['desc']) in pdf_page, p['slug']
    assert p['approved_image']['label'] not in pdf_page, p['slug']
assert not re.search(r'\b(capacity|sizing)\b', extracted, re.IGNORECASE)
industry_titles = [industry[1] for industry in json.loads(Path('src/industries.json').read_text())]
for path in ('index.html','industries/index.html'):
    content = (out/path).read_text()
    assert 'Solutions for Critical Manufacturing Environments' in content
    for title in industry_titles:
        assert escape(title) in content
assert next(p for p in products if p['slug'] == 'autoclave-reactors')['cat'] == 0
assert sum(p['cat'] == 2 for p in products) == 1
redirects = json.loads(Path('src/redirects.json').read_text())
for old,new in redirects.items():
    assert f'{old} {new} 301' in (out/'_redirects').read_text()
    assert not (out/old.strip('/')/'index.html').exists(), old
    assert (out/new.strip('/')/'index.html').exists(), new
for folder in ('renders','products','categories','details'):
    assert not (out/'assets'/folder).exists()
print(f'Verified {len(pages)} pages, 23 PDF entries, industries, redirects, image gating and the absence of 3D assets.')
