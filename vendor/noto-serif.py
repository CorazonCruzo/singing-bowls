"""Make the small serif of the headings: Latin, Russian, modern Greek and marks.

    python3 vendor/noto-serif.py /usr/share/fonts/noto/NotoSerif-Regular.ttf

Only the standard library and woff2_compress are needed. Outlines, metrics and
kerning are kept, hinting and all other glyphs are left out.
"""
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
wanted = {*range(0x20, 0x7F), *range(0xA0, 0x180), *range(0x384, 0x3CF),
          *range(0x410, 0x450), *map(ord, 'Ёёẞ№„“”‘’–—…−₂₃₄₅₆')}


class Reader:
    def __init__(self, data):
        self.data = data

    def u16(self, at, count=None):
        values = struct.unpack_from(f'>{count or 1}H', self.data, at)
        return values[0] if count is None else values

    def i16(self, at):
        return struct.unpack_from('>h', self.data, at)[0]

    def u32(self, at):
        return struct.unpack_from('>L', self.data, at)[0]


def tables_of(font):
    r = Reader(font)
    return {font[at:at + 4].decode(): font[r.u32(at + 8):r.u32(at + 8) + r.u32(at + 12)]
            for at in range(12, 12 + 16 * r.u16(4), 16)}


def glyphs_by_char(cmap):
    r = Reader(cmap)
    starts = [r.u32(4 + 8 * i + 4) for i in range(r.u16(2))]
    base = next(at for at in starts if r.u16(at) == 4)
    n = r.u16(base + 6) // 2
    ends, firsts, deltas, offsets = (base + 14 + 2 * n * i + (2 if i else 0) for i in range(4))
    found = {}
    for i in range(n):
        for c in range(r.u16(firsts + 2 * i), r.u16(ends + 2 * i) + 1):
            offset, at = r.u16(offsets + 2 * i), offsets + 2 * i
            glyph = c if not offset else r.u16(at + offset + 2 * (c - r.u16(firsts + 2 * i)))
            if glyph and c < 0xFFFF:
                found[c] = (glyph + r.u16(deltas + 2 * i)) & 0xFFFF
    return found


def parts_of(glyph):
    """Offsets of the glyph numbers inside a composite glyph, and its end."""
    r, at, spots = Reader(glyph), 10, []
    if len(glyph) < 10 or r.i16(0) >= 0:
        return [], len(glyph)
    while True:
        flags = r.u16(at)
        spots.append(at + 2)
        at += 8 if flags & 1 else 6
        at += 2 if flags & 8 else 4 if flags & 0x40 else 8 if flags & 0x80 else 0
        if not flags & 0x20:
            return spots, at


def without_hints(glyph):
    if not glyph:
        return glyph
    r, contours = Reader(glyph), Reader(glyph).i16(0)
    if contours < 0:
        spots, end = parts_of(glyph)
        glyph = bytearray(glyph[:end])
        for at in spots:
            struct.pack_into('>H', glyph, at - 2, r.u16(at - 2) & ~0x100)
        return bytes(glyph)
    at = 10 + 2 * contours
    return glyph[:at] + b'\0\0' + glyph[at + 2 + r.u16(at):]


def kerning(gpos, wanted):
    """Horizontal kerning of every pair of the wanted glyphs."""
    r = Reader(gpos)
    features, lookups = r.u16(6), r.u16(8)
    used = set()
    for i in range(r.u16(features)):
        if gpos[features + 2 + 6 * i:features + 6 + 6 * i] == b'kern':
            at = features + r.u16(features + 6 + 6 * i)
            used.update(r.u16(at + 4, r.u16(at + 2)))

    def coverage(at):
        if r.u16(at) == 1:
            return {g: i for i, g in enumerate(r.u16(at + 4, r.u16(at + 2)))}
        found = {}
        for i in range(r.u16(at + 2)):
            first, last, index = r.u16(at + 4 + 6 * i, 3)
            found.update({g: index + g - first for g in range(first, last + 1)})
        return found

    def classes(at):
        if r.u16(at) == 1:
            first = r.u16(at + 2)
            return {first + i: c for i, c in enumerate(r.u16(at + 6, r.u16(at + 4)))}
        found = {}
        for i in range(r.u16(at + 2)):
            first, last, c = r.u16(at + 4 + 6 * i, 3)
            found.update({g: c for g in range(first, last + 1)})
        return found

    pairs = {}
    for index in sorted(used):
        lookup, here_ = lookups + r.u16(lookups + 2 + 2 * index), {}
        for i in range(r.u16(lookup + 4)):
            at, kind = lookup + r.u16(lookup + 6 + 2 * i), r.u16(lookup)
            if kind == 9:
                kind, at = r.u16(at + 2), at + r.u32(at + 4)
            if kind != 2:
                continue
            # A value holds one number for every bit of its format.
            form, second = r.u16(at + 4), r.u16(at + 6)
            size, size2 = 2 * bin(form).count('1'), 2 * bin(second).count('1')
            shift = 2 * bin(form & 3).count('1')
            covered = {g: i for g, i in coverage(at + r.u16(at + 2)).items() if g in wanted}
            if not form & 4:
                continue
            # The first table that knows the pair, or its class, decides.
            if r.u16(at) == 1:
                for left, i in covered.items():
                    row = at + r.u16(at + 10 + 2 * i)
                    for k in range(r.u16(row)):
                        spot = row + 2 + k * (2 + size + size2)
                        if r.u16(spot) in wanted:
                            here_.setdefault((left, r.u16(spot)), r.i16(spot + 2 + shift))
            else:
                one, two, count = classes(at + r.u16(at + 8)), classes(at + r.u16(at + 10)), r.u16(at + 14)
                for left in covered:
                    for right in wanted:
                        spot = at + 16 + (one.get(left, 0) * count + two.get(right, 0)) * (size + size2)
                        here_.setdefault((left, right), r.i16(spot + shift))
        for pair, value in here_.items():
            pairs[pair] = pairs.get(pair, 0) + value
    return {pair: value for pair, value in pairs.items() if value}


def subset(font):
    old = tables_of(font)
    r = {name: Reader(data) for name, data in old.items()}
    char_map = glyphs_by_char(old['cmap'])
    # The modern Greek block has gaps. Never map an absent character to .notdef.
    chars = sorted(c for c in wanted if char_map.get(c))
    missing = [c for c in 'Ёё¡¿ŒœẞßΆέΐΰς' if ord(c) not in chars]
    if missing:
        raise SystemExit('The font has no ' + ' '.join(missing))
    long = r['head'].i16(50)
    total = r['maxp'].u16(4)
    where = [r['loca'].u32(4 * i) if long else 2 * r['loca'].u16(2 * i) for i in range(total + 1)]
    outline = lambda g: old['glyf'][where[g]:where[g + 1]]

    keep = [0]
    for g in [char_map[c] for c in chars]:
        if g not in keep:
            keep.append(g)
    for g in keep:
        for at in parts_of(outline(g))[0]:
            if (part := Reader(outline(g)).u16(at)) not in keep:
                keep.append(part)
    number = {g: i for i, g in enumerate(keep)}

    glyf, loca = b'', [0]
    for g in keep:
        shape = bytearray(without_hints(outline(g)))
        for at in parts_of(outline(g))[0]:
            struct.pack_into('>H', shape, at, number[Reader(outline(g)).u16(at)])
        glyf += bytes(shape) + bytes(-len(shape) % 4)
        loca.append(len(glyf))

    wide = r['hhea'].u16(34)
    advance = lambda g: r['hmtx'].u16(4 * min(g, wide - 1))
    side = lambda g: r['hmtx'].i16(4 * g + 2) if g < wide else r['hmtx'].i16(4 * wide + 2 * (g - wide))

    # Runs of neighbouring characters with neighbouring glyphs.
    runs = []
    for c in chars:
        g = number[char_map[c]]
        if runs and runs[-1][1] == c - 1 and g - c == runs[-1][2]:
            runs[-1][1] = c
        else:
            runs.append([c, c, g - c])
    runs.append([0xFFFF, 0xFFFF, 1])
    n = len(runs)
    power = 1 << n.bit_length() - 1
    body = b''.join([struct.pack(f'>{n}H', *(b for _, b, _ in runs)), b'\0\0',
                     struct.pack(f'>{n}H', *(a for a, _, _ in runs)),
                     struct.pack(f'>{n}H', *(d & 0xFFFF for _, _, d in runs)), bytes(2 * n)])
    table = struct.pack('>7H', 4, 14 + len(body), 0, 2 * n, 2 * power, power.bit_length() - 1, 2 * (n - power)) + body

    pairs = sorted((number[a], number[b], v) for (a, b), v in kerning(old['GPOS'], set(keep)).items())
    power = 1 << len(pairs).bit_length() - 1
    kern = struct.pack('>9H', 0, 1, 0, 14 + 6 * len(pairs), 1, len(pairs), 6 * power,
                       power.bit_length() - 1, 6 * (len(pairs) - power)) + b''.join(struct.pack('>HHh', *p) for p in pairs)

    def patched(name, *changes):
        data = bytearray(old[name])
        for form, at, value in changes:
            struct.pack_into(form, data, at, value)
        return bytes(data)

    names, texts = [], b''
    for i in range(r['name'].u16(2)):
        platform, encoding, language, kind, length, at = r['name'].u16(6 + 12 * i, 6)
        if platform == 3 and kind in (0, 1, 2, 4, 5, 6, 13, 14):
            text = old['name'][r['name'].u16(4) + at:][:length]
            names.append(struct.pack('>6H', platform, encoding, language, kind, length, len(texts)))
            texts += text

    new = {
        'OS/2': patched('OS/2', ('>H', 64, chars[0]), ('>H', 66, chars[-1])),
        'cmap': struct.pack('>4HL', 0, 1, 3, 1, 12) + table,
        'glyf': glyf,
        'head': patched('head', ('>L', 8, 0), ('>h', 50, 1)),
        'hhea': patched('hhea', ('>H', 34, len(keep))),
        'hmtx': b''.join(struct.pack('>Hh', advance(g), side(g)) for g in keep),
        'kern': kern,
        'loca': struct.pack(f'>{len(loca)}L', *loca),
        'maxp': patched('maxp', ('>H', 4, len(keep)), *(('>H', at, 0) for at in range(16, 28, 2)), ('>H', 14, 1)),
        'name': struct.pack('>3H', 0, len(names), 6 + 12 * len(names)) + b''.join(names) + texts,
        'post': struct.pack('>L', 0x30000) + old['post'][4:32],
    }
    # Without instructions no table of them has to be there.
    count = len(new)
    power = 1 << count.bit_length() - 1
    head = struct.pack('>L4H', 0x10000, count, 16 * power, power.bit_length() - 1, 16 * (count - power))
    total_sum = lambda data: sum(struct.unpack(f'>{(len(data) + 3) // 4}L', data + bytes(-len(data) % 4))) & 0xFFFFFFFF
    at, body = 12 + 16 * count, b''
    for name in sorted(new):
        data = new[name]
        head += struct.pack('>4s3L', name.encode(), total_sum(data), at + len(body), len(data))
        body += data + bytes(-len(data) % 4)
    font = bytearray(head + body)
    struct.pack_into('>L', font, font.index(new['head'], 12 + 16 * count) + 8, (0xB1B0AFBA - total_sum(bytes(font))) & 0xFFFFFFFF)
    return bytes(font), len(keep), len(pairs)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    font, glyphs, pairs = subset(Path(sys.argv[1]).read_bytes())
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'noto-serif.ttf'
        path.write_bytes(font)
        subprocess.run(['woff2_compress', path], check=True, capture_output=True)
        packed = path.with_suffix('.woff2').read_bytes()
    (here / 'noto-serif.woff2').write_bytes(packed)
    print(f'{glyphs} glyphs, {pairs} kerning pairs, {len(font)} bytes, {len(packed)} packed')
