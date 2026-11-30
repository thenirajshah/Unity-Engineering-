"""Validate the compact animation data embedded in published pages."""
import json
import math
import re

TRIGGERS = {'load', 'scroll', 'hover', 'focus', 'click', 'progress'}
EASINGS = {'smooth', 'in', 'out', 'steady', 'spring'}
PROPERTIES = set('opacity transform translate scale rotate transformOrigin filter clipPath color backgroundColor borderColor borderRadius boxShadow textShadow'.split())


def valid_frames(frames):
    if not isinstance(frames, list) or not 2 <= len(frames) <= 20:
        return False
    last = -1
    for frame in frames:
        if not isinstance(frame, dict) or not PROPERTIES.intersection(frame):
            return False
        for name, value in frame.items():
            if name == 'offset':
                if type(value) not in (int, float) or not math.isfinite(value) or not last <= value <= 1 or value < 0:
                    return False
                last = value
            elif (name not in PROPERTIES or not isinstance(value, str) or len(value) > 220
                  or not re.fullmatch(r'[a-zA-Z0-9#%.,()+\-\s/]+', value)
                  or re.search(r'\b(?:url|var|env|attr)\s*\(', value, re.I)):
                return False
    return True


def motion_attribute(configs):
    if not isinstance(configs, dict) or len(configs) > len(TRIGGERS):
        raise ValueError('Invalid Studio animation list')
    animations = []
    for trigger, config in configs.items():
        if trigger not in TRIGGERS or not isinstance(config, dict):
            raise ValueError('Invalid Studio animation trigger')
        effect, easing = config.get('effect'), config.get('easing')
        if not isinstance(effect, str) or not re.fullmatch(r'[a-z][a-z-]{0,24}', effect) or easing not in EASINGS:
            raise ValueError('Invalid Studio animation effect or easing')
        if any(type(config.get(key)) is not int or not low <= config[key] <= high
               for key, low, high in [('duration', 100, 5000), ('delay', 0, 3000), ('iterations', 1, 5)]):
            raise ValueError('Invalid Studio animation timing')
        entry = {key: config[key] for key in ('effect', 'easing', 'duration', 'delay', 'iterations')}
        entry['trigger'] = trigger
        if effect == 'custom':
            frames = config.get('frames')
            if not valid_frames(frames):
                raise ValueError('Invalid custom Studio keyframes')
            entry['frames'] = frames
        if trigger == 'scroll' and config.get('repeat') is True:
            entry['repeat'] = True
        animations.append(entry)
    return {'data-studio-motion': json.dumps(animations, separators=(',', ':'))} if animations else {}
