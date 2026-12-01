"""Separate the public Pages build from the administrator deployment."""
from pathlib import Path
import shutil

PUBLIC_ORIGIN = 'https://unity-engineering.pages.dev'
STUDIO_ORIGIN = 'https://studio.unity-engineering.pages.dev'


def apply_deployment(dist, mode):
    if mode == 'combined':
        return

    headers = dist / '_headers'
    if mode == 'public':
        shutil.rmtree(dist / 'admin')
        (dist / 'admin').mkdir()
        (dist / 'admin/index.html').write_text(Path('src/admin-moved.html').read_text())
        shutil.copyfile('src/admin-moved.js', dist / 'admin/moved.js')
        updated = headers.read_text().replace("connect-src 'self' https://api.github.com", "connect-src 'self'")
        headers.write_text(updated.split('\n/admin/editor-data/*')[0])
        return

    # The builder needs local images, styles and page snapshots, but no public routes.
    for file in dist.iterdir():
        if file.name == '_headers' or (file.is_dir() and file.name in {'assets', 'admin'}):
            continue
        if file.is_dir():
            shutil.rmtree(file)
        else:
            file.unlink()
    landing = dist / 'admin/index.html'
    document = landing.read_text().replace('<body>', f'<body data-studio-origin="{STUDIO_ORIGIN}">', 1)
    document = document.replace('href="/" class="brand"', f'href="{PUBLIC_ORIGIN}/" class="brand"', 1)
    document = document.replace('href="/gallery/">View gallery', f'href="{PUBLIC_ORIGIN}/gallery/">View gallery', 1)
    landing.write_text(document)
    (dist / '_redirects').write_text('/ /admin/ 302\n')
    (dist / 'robots.txt').write_text('User-agent: *\nDisallow: /\n')
    (dist / '404.html').write_text('''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page unavailable | Unity Engineering Studio</title></head>
<body><main><h1>Page unavailable</h1><p><a href="/admin/#website-editor">Open Site Studio</a></p>
<p><a href="https://unity-engineering.pages.dev/">Visit the public website</a></p></main></body></html>''')
