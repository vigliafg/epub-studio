import { useEffect, useRef, useState } from 'react';
import {
  openEpub,
  openSample,
  saveActive,
  launchTool,
  activeArchive,
  activeBook,
  closeTool,
} from '../actions';
import { store, useStore } from '../state/store';
import { readerBus } from '../state/bus';
import { bridge } from '../bridge';
import { closeDoc } from '../state/docs';

interface Item {
  label?: string;
  shortcut?: string;
  onClick?: () => void;
  disabled?: boolean;
  separator?: boolean;
  checked?: boolean;
}

export function MenuBar() {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const docs = useStore((s) => s.docs);
  const activeDocId = useStore((s) => s.activeDocId);
  const theme = useStore((s) => s.theme);
  const leftOpen = useStore((s) => s.leftOpen);
  const viewMode = useStore((s) => s.viewMode);
  const hasDoc = activeDocId !== 'library' && docs.length > 0;
  const doc = docs.find((d) => d.id === activeDocId);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    store.set({ theme: next });
    document.documentElement.dataset.theme = next;
  };

  const exportText = async () => {
    const ctx = await activeArchive();
    if (!ctx) return;
    const chapters = await ctx.archive.fullText();
    const text = chapters.map((c) => `## ${c.label}\n\n${c.text}`).join('\n\n');
    const name = `${ctx.archive.structure.metadata.title}.txt`;
    await bridge.saveFile(name, 'txt', new TextEncoder().encode(text));
  };

  const menus: { name: string; items: Item[] }[] = [
    {
      name: 'File',
      items: [
        { label: 'Apri EPUB…', shortcut: 'Ctrl+O', onClick: () => void openEpub() },
        { label: 'Apri libro di esempio', onClick: () => void openSample() },
        { separator: true },
        { label: 'Salva', shortcut: 'Ctrl+S', disabled: !hasDoc, onClick: () => void saveActive(false) },
        { label: 'Salva con nome…', shortcut: 'Ctrl+Shift+S', disabled: !hasDoc, onClick: () => void saveActive(true) },
        { separator: true },
        { label: 'Esporta sito statico…', disabled: !hasDoc, onClick: () => launchTool('site') },
        { label: 'Esporta testo…', disabled: !hasDoc, onClick: () => void exportText() },
        { separator: true },
        { label: 'Chiudi scheda', shortcut: 'Ctrl+W', disabled: !hasDoc, onClick: () => closeDoc(activeDocId) },
        { label: 'Libreria', onClick: () => store.set({ activeDocId: 'library' }) },
      ],
    },
    {
      name: 'Modifica',
      items: [
        { label: 'Trova e sostituisci…', shortcut: 'Ctrl+H', disabled: !hasDoc, onClick: () => launchTool('replace') },
        { separator: true },
        { label: 'Rinomina file…', disabled: !hasDoc, onClick: () => launchTool('rename') },
        { label: 'Aggiungi file…', disabled: !hasDoc, onClick: () => launchTool('addfile') },
        { separator: true },
        { label: 'Impostazioni…', disabled: true },
      ],
    },
    {
      name: 'Visualizza',
      items: [
        {
          label: 'Pagina singola',
          checked: viewMode === 'single',
          onClick: () => {
            store.set({ viewMode: 'single' });
            readerBus.handler?.setFlow('single');
          },
        },
        {
          label: 'Scorrevole',
          checked: viewMode === 'continuous',
          onClick: () => {
            store.set({ viewMode: 'continuous' });
            readerBus.handler?.setFlow('continuous');
          },
        },
        {
          label: 'Doppia pagina',
          checked: viewMode === 'facing',
          onClick: () => {
            store.set({ viewMode: 'facing' });
            readerBus.handler?.setFlow('facing');
          },
        },
        { separator: true },
        { label: 'Zoom avanti', shortcut: 'Ctrl++', onClick: () => readerBus.handler?.setZoom(store.get().zoom * 100 + 10) },
        { label: 'Zoom indietro', shortcut: 'Ctrl+-', onClick: () => readerBus.handler?.setZoom(store.get().zoom * 100 - 10) },
        { separator: true },
        { label: 'Pannello laterale', checked: leftOpen, onClick: () => store.set({ leftOpen: !leftOpen }) },
        { label: 'Tema scuro', checked: theme === 'dark', onClick: toggleTheme },
      ],
    },
    {
      name: 'Documento',
      items: [
        { label: 'Metadati…', disabled: !hasDoc, onClick: () => launchTool('metadata') },
        { label: 'Check book…', disabled: !hasDoc, onClick: () => launchTool('check') },
        { label: 'Report', disabled: !hasDoc, onClick: () => store.set({ leftTab: 'report', leftOpen: true }) },
        { separator: true },
        { label: 'Politura del motore…', disabled: !hasDoc, onClick: () => launchTool('polish') },
        { label: 'Aggiorna a EPUB 3…', disabled: !hasDoc, onClick: () => launchTool('upgrade') },
        { separator: true },
        {
          label: 'Apri nell’editor di Calibre',
          disabled: !hasDoc,
          onClick: () => {
            const book = activeBook();
            if (book) void bridge.calibre.openEditor(book.path);
          },
        },
      ],
    },
    {
      name: 'Commento',
      items: [
        { label: 'Evidenzia in giallo', disabled: !hasDoc, onClick: () => readerBus.handler?.highlight('yellow') },
        { label: 'Evidenzia in verde', disabled: !hasDoc, onClick: () => readerBus.handler?.highlight('green') },
        { label: 'Evidenzia in rosa', disabled: !hasDoc, onClick: () => readerBus.handler?.highlight('pink') },
        { label: 'Evidenzia in blu', disabled: !hasDoc, onClick: () => readerBus.handler?.highlight('blue') },
        { separator: true },
        { label: 'Aggiungi nota…', disabled: !hasDoc, onClick: () => readerBus.handler?.addNote() },
        { label: 'Pannello commenti', disabled: !hasDoc, onClick: () => store.set({ leftTab: 'comments', leftOpen: true }) },
        { separator: true },
        { label: 'Esporta annotazioni…', disabled: !hasDoc, onClick: () => launchTool('annotations') },
      ],
    },
    {
      name: 'Strumenti',
      items: [
        { label: 'Slimmer immagini…', disabled: !hasDoc, onClick: () => launchTool('slimmer') },
        { label: 'Trova e sostituisci…', disabled: !hasDoc, onClick: () => launchTool('replace') },
        { label: 'Splitter capitoli…', disabled: !hasDoc, onClick: () => launchTool('splitter') },
        { label: 'Metadati…', disabled: !hasDoc, onClick: () => launchTool('metadata') },
        { label: 'Sito statico…', disabled: !hasDoc, onClick: () => launchTool('site') },
        { separator: true },
        { label: 'Tutti gli strumenti…', onClick: () => launchTool('hub') },
        { label: 'Diagnostica Calibre', onClick: () => launchTool('calibre') },
      ],
    },
    {
      name: 'Finestra',
      items: [
        ...docs.map((d) => ({
          label: d.title,
          checked: d.id === activeDocId,
          onClick: () => store.set({ activeDocId: d.id }),
        })),
        ...(docs.length ? [{ separator: true }] : []),
        { label: 'Libreria', checked: activeDocId === 'library', onClick: () => store.set({ activeDocId: 'library' }) },
      ],
    },
    {
      name: 'Aiuto',
      items: [
        { label: 'Scorciatoie da tastiera', onClick: () => launchTool('shortcuts') },
        { label: 'Informazioni su EPUB Studio', onClick: () => launchTool('about') },
      ],
    },
  ];

  return (
    <div className="menubar" ref={ref}>
      <div className="brand">
        <span className="mark">EP</span>
        EPUB Studio
      </div>
      {menus.map((menu) => (
        <div key={menu.name} className={`menu-root ${open === menu.name ? 'open' : ''}`}>
          <button
            onClick={() => setOpen(open === menu.name ? null : menu.name)}
            onMouseEnter={() => open && setOpen(menu.name)}
          >
            {menu.name}
          </button>
          {open === menu.name && (
            <div className="menu-pop" role="menu">
              {menu.items.map((item, index) =>
                item.separator ? (
                  <div className="menu-sep" key={`sep-${index}`} />
                ) : (
                  <button
                    key={`${item.label}-${index}`}
                    className="menu-item"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(null);
                      item.onClick?.();
                    }}
                  >
                    <span style={{ width: 12, color: 'var(--accent)' }}>{item.checked ? '✓' : ''}</span>
                    <span>{item.label}</span>
                    {item.shortcut && <span className="shortcut">{item.shortcut}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      <div className="tb-spacer" />
      {doc && (
        <button className="tb-btn" onClick={closeTool} title="Chiudi strumento">
          <span className="mono" style={{ color: 'var(--muted)' }}>
            {doc.kind === 'reader' ? 'Lettura' : 'Modifica'}
          </span>
        </button>
      )}
    </div>
  );
}

export { activeBook };
