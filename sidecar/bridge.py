#!/usr/bin/env python3
"""
EPUB Studio — bridge del motore ebook.

Parla JSON-lines su stdin/stdout e funziona con due motori intercambiabili:

  * `calibre`       — installazione di Calibre presente sul sistema
                      (motore completo: include `polish.check` e le CLI)
  * `ebook_convert` — pacchetto PyPI `ebook-convert`, estrazione automatica del
                      motore di Calibre, senza Qt. È quello che EPUB Studio
                      distribuisce nel proprio runtime, così l'app funziona su
                      macchine dove Calibre non è installato.

Le funzioni sono le stesse del motore Calibre, cambia solo il namespace degli
import; le operazioni non disponibili nel motore ridotto vengono dichiarate
esplicitamente invece di fallire in modo opaco.
"""

import importlib
import json
import os
import shutil
import subprocess
import sys
import traceback

ROOT = None          # 'calibre' oppure 'ebook_convert'
INFO = {}


# --------------------------------------------------------------------------- #
# rilevamento del motore
# --------------------------------------------------------------------------- #

def _probe(root):
    """Verifica che `root` esponga il motore OEB headless."""
    try:
        importlib.import_module(f'{root}.ebooks.oeb.polish.container')
        return True
    except Exception:
        return False


def load_engine():
    global ROOT, INFO
    if ROOT is not None:
        return ROOT
    for root in ('calibre', 'ebook_convert'):
        if _probe(root):
            ROOT = root
            break
    if ROOT is None:
        raise RuntimeError(
            'nessun motore ebook disponibile: serve Calibre oppure il pacchetto ebook-convert'
        )

    version = ''
    try:
        constants = importlib.import_module(f'{ROOT}.constants')
        version = str(getattr(constants, '__version__', ''))
        calibre_version = str(getattr(constants, 'CALIBRE_VERSION', '') or '')
    except Exception:
        calibre_version = ''

    INFO = {
        'engine': ROOT,
        'version': version,
        'calibre_version': calibre_version,
        'check': _has('ebooks.oeb.polish.check.main'),
        'polish': _has('ebooks.oeb.polish.main'),
        'convert': _has('main') or _has('ebooks.conversion.cli'),
        'subset': _has('ebooks.oeb.polish.subset'),
        'spell': _has('ebooks.oeb.polish.spell'),
    }
    return ROOT


def _has(suffix):
    try:
        importlib.import_module(f'{ROOT}.{suffix}')
        return True
    except Exception:
        return False


def _mod(suffix):
    load_engine()
    return importlib.import_module(f'{ROOT}.{suffix}')


# --------------------------------------------------------------------------- #
# helper
# --------------------------------------------------------------------------- #

def _container(path):
    return _mod('ebooks.oeb.polish.container').get_container(path)


def _text(value):
    try:
        return str(value)
    except Exception:
        return ''


def _spine_names(container):
    """Nomi degli spine item, normalizzati a percorsi interni all'archivio.

    Con il motore completo `spine_items` restituisce nomi; con quello ridotto
    restituisce percorsi assoluti nella cartella temporanea di lavoro.
    """
    out = []
    for item in list(container.spine_items):
        name = item
        if os.path.isabs(item) and hasattr(container, 'abspath_to_name'):
            try:
                name = container.abspath_to_name(item)
            except Exception:
                name = item
        out.append(name)
    return out


def _toc_tree(nodes):
    out = []
    for n in nodes:
        out.append({
            'id': _text(getattr(n, 'id', '')) or _text(id(n)),
            'title': _text(getattr(n, 'title', '') or getattr(n, 'dest', '')),
            'dest': _text(getattr(n, 'dest', '')),
            'children': _toc_tree(getattr(n, 'children', []) or []),
        })
    return out


def _use_cli():
    """Le CLI di Calibre funzionano solo dentro l'interprete di Calibre stesso.

    Con il runtime distribuito (python generico + ebook-convert) i binari di
    sistema, se presenti, girerebbero con un PYTHONPATH incompatibile: in quel
    caso si usano le API Python del pacchetto.
    """
    load_engine()
    return ROOT == 'calibre'


def _which(name):
    if not _use_cli():
        return None
    exe = name + ('.exe' if os.name == 'nt' else '')
    here = os.path.dirname(os.path.abspath(sys.argv[0])) if sys.argv else ''
    for base in (here, os.path.dirname(sys.executable)):
        cand = os.path.join(base, exe)
        if os.path.exists(cand):
            return cand
    return shutil.which(name)


def _run_tool(name, args, timeout=900):
    tool = _which(name)
    if not tool:
        raise RuntimeError(f'{name} non disponibile in questo motore')
    proc = subprocess.run([tool] + args, capture_output=True, text=True, timeout=timeout)
    return {
        'code': proc.returncode,
        'stdout': (proc.stdout or '')[-6000:],
        'stderr': (proc.stderr or '')[-6000:],
        'cmd': ' '.join([tool] + args),
    }


def _convert(src, dst, extra=()):
    """Conversione: CLI di Calibre se presente, altrimenti API del pacchetto."""
    tool = _which('ebook-convert')
    if tool:
        return _run_tool('ebook-convert', [src, dst] + list(extra))
    main = _mod('main').main
    argv = [src, dst] + list(extra)
    code = main(argv)
    return {'code': int(code or 0), 'stdout': '', 'stderr': '', 'cmd': 'ebook-convert ' + ' '.join(argv)}


def _with_suffix(path, suffix):
    root, ext = os.path.splitext(path)
    return f'{root}{suffix}{ext or ".epub"}'


# --------------------------------------------------------------------------- #
# comandi di lettura
# --------------------------------------------------------------------------- #

def cmd_ping(_args):
    load_engine()
    return dict(INFO)


def cmd_files(args):
    c = _container(args['path'])
    spine = set(_spine_names(c))
    items = []
    for name in sorted(c.mime_map):
        items.append({
            'name': name,
            'mime': c.mime_map.get(name, ''),
            'size': c.filesize(name) if hasattr(c, 'filesize') else 0,
            'in_spine': name in spine,
        })
    return {'opf': c.opf_name, 'count': len(items), 'files': items}


def cmd_toc(args):
    c = _container(args['path'])
    toc = _mod('ebooks.oeb.polish.toc').get_toc(c)
    return {'toc': _toc_tree(toc), 'count': len(toc)}


def cmd_metadata(args):
    c = _container(args['path'])
    mi = c.mi
    return {
        'title': _text(mi.title),
        'authors': list(getattr(mi, 'authors', []) or []),
        'language': _text(getattr(mi, 'language', '')),
        'publisher': _text(getattr(mi, 'publisher', '') or ''),
        'description': _text(getattr(mi, 'comments', '') or ''),
        'identifier': _text(getattr(mi, 'identifier', '') or ''),
        'date': _text(getattr(mi, 'pubdate', '') or ''),
        'tags': list(getattr(mi, 'tags', []) or []),
        'opf_version': _text(getattr(c, 'opf_version', '')),
        'spine': len(list(c.spine_items)),
        'manifest': len(list(c.manifest_items)),
    }


def cmd_check(args):
    load_engine()
    if not INFO.get('check'):
        return {
            'count': 0,
            'errors': [],
            'unsupported': True,
            'engine': ROOT,
            'note': 'il motore distribuito con l’app non include il linter di Calibre: '
                    'resta attivo il controllo strutturale integrato di EPUB Studio',
        }
    c = _container(args['path'])
    errors = _mod('ebooks.oeb.polish.check.main').run_checks(c)
    out = []
    for e in errors:
        out.append({
            'level': _text(getattr(e, 'level', 'error')),
            'name': _text(getattr(e, 'name', '')),
            'msg': _text(getattr(e, 'msg', '')),
            'fixable': bool(getattr(e, 'fix', None)),
        })
    return {'count': len(out), 'errors': out}


def cmd_report(args):
    c = _container(args['path'])
    try:
        result = {}
        for key, value in _mod('ebooks.oeb.polish.report').get_report(
            c, ['words', 'files', 'images', 'styles', 'fonts']
        ):
            result[_text(key)] = json.loads(json.dumps(value, default=_text))
        return result
    except Exception:
        pass
    try:
        return json.loads(
            json.dumps(_mod('ebooks.oeb.polish.stats').get_stats(c, ['words', 'images', 'styles']), default=_text)
        )
    except Exception:
        pass
    # Motore ridotto: report minimo calcolato qui.
    import re as _re
    words = 0
    for name in _spine_names(c):
        try:
            with c.open(name) as handle:
                raw = handle.read()
            text = raw.decode('utf-8', 'replace') if isinstance(raw, bytes) else str(raw)
            text = _re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', text, flags=_re.S | _re.I)
            text = _re.sub(r'<[^>]+>', ' ', text)
            words += len([w for w in text.split() if w.strip()])
        except Exception:
            continue
    return {
        'words': words,
        'files': len(set(c.mime_map)),
        'spine': len(list(c.spine_items)),
        'manifest': len(list(c.manifest_items)),
        'images': len(list(c.manifest_items_of_type('image'))),
        '_note': 'report calcolato dal motore ridotto (senza il modulo report di Calibre)',
    }


# --------------------------------------------------------------------------- #
# trasformazioni
# --------------------------------------------------------------------------- #

def cmd_polish(args):
    """
    Compressione immagini / subset font / CSS inutilizzati / punteggiatura.

    Con Calibre di sistema usa `ebook-polish`; con il motore distribuito chiama
    le stesse funzioni Python sui singoli passaggi.
    """
    path = args['path']
    out = args.get('out') or _with_suffix(path, '-polished')
    shutil.copyfile(path, out)

    if _which('ebook-polish'):
        flags = []
        if args.get('compress'):
            flags.append('--compress-images')
        if args.get('subset'):
            flags.append('--subset-fonts')
        if args.get('embed'):
            flags.append('--embed-fonts')
        if args.get('unusedCss'):
            flags.append('--remove-unused-css')
        if args.get('smarten'):
            flags.append('--smarten-punctuation')
        if args.get('hyphenate'):
            flags.append('--hyphenate')
        if not flags:
            flags = ['--compress-images']
        res = _run_tool('ebook-polish', flags + [out, out])
        return {'out': out, 'flags': flags, 'mode': 'cli', **res}

    # Motore ridotto (ebook-convert): può analizzare e convertire, ma il
    # pacchetto PyPI non include il riscrittore dello ZIP (ebooks.tweak),
    # quindi non è in grado di riscrivere il contenuto modificato su disco.
    # Non fingiamo che l'operazione sia riuscita: si dichiara e si rimanda
    # allo strumento integrato per le immagini.
    os.remove(out)
    return {
        'out': None,
        'flags': [],
        'mode': 'unsupported',
        'code': 1,
        'stdout': '',
        'stderr': '',
        'note': 'il motore distribuito (ebook-convert) non include il riscrittore del container: '
                'usa Slimmer per le immagini; subset font e CSS inutilizzati richiedono Calibre completo',
    }


def cmd_convert(args):
    if _which('ebook-convert'):
        res = _run_tool('ebook-convert', [args['path'], args['out']] + list(args.get('extra') or []))
        return {'out': args['out'], 'mode': 'cli', **res}
    res = _convert(args['path'], args['out'], args.get('extra') or [])
    return {'out': args['out'], 'mode': 'api', **res}


def cmd_upgrade(args):
    path = args['path']
    out = args.get('out') or _with_suffix(path, '-v3')
    version = str(args.get('epub_version') or '3')
    res = _convert(path, out, ['--epub-version', version])
    return {'out': out, **res}


def cmd_meta_write(args):
    path = args['path']
    argv = [path]
    for key, flag in (
        ('title', '--title'), ('authors', '--authors'), ('language', '--language'),
        ('publisher', '--publisher'), ('description', '--comments'),
        ('identifier', '--identifier'), ('tags', '--tags'),
    ):
        value = args.get(key)
        if value:
            argv += [flag, str(value)]
    tool = _which('ebook-meta')
    if not tool:
        raise RuntimeError('ebook-meta non disponibile in questo motore')
    return _run_tool(tool, argv[1:])


def cmd_split(args):
    path = args['path']
    outdir = args['outdir']
    os.makedirs(outdir, exist_ok=True)
    res = _convert(path, os.path.join(outdir, 'part.epub'), ['--split-on-page-breaks'])
    return {'outdir': outdir, **res}


def cmd_epubcheck(args):
    path = args['path']
    checker = shutil.which('epubcheck') or shutil.which('epubcheck.jar')
    jar = '/usr/share/java/epubcheck.jar'
    if checker and checker.endswith('.jar'):
        return _run_tool('java', ['-jar', checker, path])
    if checker:
        return _run_tool(checker, [path])
    if os.path.exists(jar):
        return _run_tool('java', ['-jar', jar, path])
    raise RuntimeError('epubcheck non installato (serve Java + epubcheck)')


def cmd_spell(args):
    load_engine()
    if not INFO.get('spell'):
        raise RuntimeError('spell check non disponibile in questo motore')
    c = _container(args['path'])
    sp = _mod('ebooks.oeb.polish.spell').EPUBSpellCheck(c, lang=args.get('lang') or 'en')
    sp.check()
    return {'errors': list(sp.all_errors)[:2000], 'count': len(sp.all_errors)}


COMMANDS = {
    'ping': cmd_ping,
    'files': cmd_files,
    'check': cmd_check,
    'toc': cmd_toc,
    'metadata': cmd_metadata,
    'report': cmd_report,
    'polish': cmd_polish,
    'convert': cmd_convert,
    'meta_write': cmd_meta_write,
    'upgrade': cmd_upgrade,
    'split': cmd_split,
    'epubcheck': cmd_epubcheck,
    'spell': cmd_spell,
}


# --------------------------------------------------------------------------- #
# ciclo principale
# --------------------------------------------------------------------------- #

def main():
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except Exception:
            continue
        rid = request.get('id')
        cmd = request.get('cmd')
        args = request.get('args') or {}
        try:
            fn = COMMANDS.get(cmd)
            if fn is None:
                raise RuntimeError(f'comando sconosciuto: {cmd}')
            payload = {'id': rid, 'ok': True, 'result': fn(args)}
        except Exception as exc:
            payload = {
                'id': rid,
                'ok': False,
                'error': f'{type(exc).__name__}: {exc}',
                'trace': traceback.format_exc()[-1500:],
            }
        sys.stdout.write(json.dumps(payload, default=_text) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
