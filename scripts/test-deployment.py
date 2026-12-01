"""Smoke-test both Cloudflare build outputs without publishing."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil
import subprocess
import sys

source = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as directory:
    work = Path(directory)
    for folder in ('public', 'scripts', 'src'):
        shutil.copytree(source / folder, work / folder)
    dist = work / 'dist'

    def build(branch):
        env = {**os.environ, 'CF_PAGES': '1', 'CF_PAGES_BRANCH': branch, 'CF_PAGES_COMMIT_SHA': 'a' * 40, 'SITE_EDITOR_BASELINE': '1'}
        env.pop('UNITY_DEPLOYMENT_MODE', None)
        subprocess.run([sys.executable, 'scripts/build.py'], cwd=work, env=env, check=True)

    build('main')
    assert (dist/'products/jacketed-reactor/index.html').is_file()
    assert 'vault-home.js' in (dist/'index.html').read_text()
    assert 'studio.unity-engineering.pages.dev/admin/' in (dist/'admin/index.html').read_text()
    assert (dist/'admin/moved.js').is_file()
    assert not (dist/'admin/admin.js').exists()
    assert not (dist/'admin/editor-data').exists()
    assert '/admin/admin.js /admin/ 302' in (dist/'_redirects').read_text()
    assert '/admin/editor-data/* /admin/ 302' in (dist/'_redirects').read_text()
    assert 'api.github.com' not in (dist/'_headers').read_text()
    assert 'https://unity-engineering.pages.dev/products/jacketed-reactor/' in (dist/'sitemap.xml').read_text()

    build('studio')
    assert not (dist/'index.html').exists()
    assert not (dist/'products').exists()
    assert not (dist/'sitemap.xml').exists()
    assert '/ /admin/ 302' in (dist/'_redirects').read_text()
    admin = (dist/'admin/index.html').read_text()
    assert f'<meta name="studio-revision" content="{"a" * 40}">' in admin
    assert 'data-studio-origin="https://studio.unity-engineering.pages.dev"' in admin
    assert 'href="https://unity-engineering.pages.dev/gallery/"' in admin
    data = json.loads((dist/'admin/editor-data/index.json').read_text())
    assert len(data['routes']) == 44
    assert (dist/'assets/site.css').is_file()
    assert 'Disallow: /' in (dist/'robots.txt').read_text()
print('Verified isolated public and Studio Cloudflare builds.')
