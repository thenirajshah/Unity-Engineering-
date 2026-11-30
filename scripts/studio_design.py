"""Validated options shared by the Site Studio preview and published styles."""
import re

THEME_COLORS = {
    'background': ['Page background', '--bg', '#f4f5f3'],
    'text': ['Main text', '--ink', '#17212b'],
    'muted': ['Secondary text', '--muted', '#465665'],
    'surface': ['Cards and panels', '--panel', '#ffffff'],
    'border': ['Borders', '--line', '#cbd0d1'],
    'accent': ['Primary buttons', '--orange', '#ff5500'],
    'buttonText': ['Button text', '--studio-button-text', '#130d09'],
    'link': ['Links and highlights', '--accent', '#953007'],
    'darkBackground': ['Header, footer and dark sections', '--studio-dark-bg', '#101720'],
    'darkText': ['Text on dark sections', '--studio-dark-text', '#f3f2ee'],
}
SECTION_COLORS = {
    'background': ['Background', '--studio-section-bg', '#f4f5f3'],
    'text': ['Text', '--studio-section-text', '#17212b'],
    'accent': ['Buttons and highlights', '--studio-section-accent', '#ff5500'],
    'buttonText': ['Button text', '--studio-section-button-text', '#130d09'],
}
THEME_SELECTS = {
    'headingFont': ['Heading font', '--display', {
        'space': ['Space Grotesk', '"Space Grotesk", Inter, sans-serif'],
        'inter': ['Inter', 'Inter, sans-serif'],
        'serif': ['Georgia', 'Georgia, serif'],
    }],
    'bodyFont': ['Body font', '--body', {
        'inter': ['Inter', 'Inter, sans-serif'],
        'system': ['System sans-serif', 'system-ui, sans-serif'],
        'serif': ['Georgia', 'Georgia, serif'],
    }],
    'buttonShape': ['Button shape', '--studio-button-radius', {
        'square': ['Square', '0'],
        'rounded': ['Rounded', '8px'],
        'pill': ['Pill', '100vmax'],
    }],
}
SECTION_SELECTS = {
    'padding': ['Vertical spacing', '--studio-section-padding', {
        'compact': ['Compact', 'clamp(1.5rem,4vw,3rem)'],
        'regular': ['Regular', 'clamp(2.5rem,6vw,5rem)'],
        'spacious': ['Spacious', 'clamp(4rem,8vw,8rem)'],
    }],
    'align': ['Text alignment', '--studio-section-align', {
        'left': ['Left', 'left'],
        'center': ['Center', 'center'],
        'right': ['Right', 'right'],
    }],
}
DESIGN_SCHEMA = {
    'theme': {'colors': THEME_COLORS, 'selects': THEME_SELECTS},
    'section': {'colors': SECTION_COLORS, 'selects': SECTION_SELECTS},
}


def declarations(values, scope):
    if not isinstance(values, dict):
        raise ValueError(f'Invalid {scope} design settings')
    result = {}
    schema = DESIGN_SCHEMA[scope]
    for key, value in values.items():
        if key in schema['colors']:
            if not isinstance(value, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', value):
                raise ValueError(f'Invalid colour for {scope}.{key}')
            result[schema['colors'][key][1]] = value
        elif key in schema['selects']:
            _, prop, options = schema['selects'][key]
            if not isinstance(value, str) or value not in options:
                raise ValueError(f'Invalid selection for {scope}.{key}')
            result[prop] = options[value][1]
    return result


def css_rule(selector, values):
    return selector + '{' + ';'.join(f'{key}:{value}' for key, value in values.items()) + '}'
