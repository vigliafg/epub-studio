import { useEffect, useState } from 'react';
import { Tags } from 'lucide-react';
import { Dialog, Field } from '../ui/Dialog';
import { activeArchive, closeTool, saveActive } from '../actions';
import { store } from '../state/store';
import type { EpubMetadata } from '../core/types';

const EMPTY: EpubMetadata = {
  title: '',
  authors: [],
  language: 'it',
  publisher: '',
  description: '',
  identifier: '',
  date: '',
  subjects: [],
};

export function MetadataTool() {
  const [form, setForm] = useState<EpubMetadata>(EMPTY);
  const [authorsText, setAuthorsText] = useState('');
  const [subjectsText, setSubjectsText] = useState('');

  useEffect(() => {
    void (async () => {
      const ctx = await activeArchive();
      if (!ctx) return;
      const meta = ctx.archive.structure.metadata;
      setForm(meta);
      setAuthorsText(meta.authors.join('; '));
      setSubjectsText(meta.subjects.join('; '));
    })();
  }, []);

  const apply = async (save: boolean) => {
    const ctx = await activeArchive();
    if (!ctx) return;
    const patch: Partial<EpubMetadata> = {
      ...form,
      authors: authorsText.split(';').map((s) => s.trim()).filter(Boolean),
      subjects: subjectsText.split(';').map((s) => s.trim()).filter(Boolean),
    };
    const done = await store.busy('Aggiornamento metadati…', async () => {
      await ctx.archive.setMetadata(patch);
      return true;
    });
    if (!done) return;
    store.setTabDirty(ctx.docId, true);
    store.toast('Metadati aggiornati nell’OPF');
    if (save) await saveActive(false);
  };

  const set = (key: keyof EpubMetadata, value: string) => setForm((current) => ({ ...current, [key]: value }));

  return (
    <Dialog
      title="Metadati"
      subtitle="pacchetto OPF"
      icon={<Tags size={15} />}
      onClose={closeTool}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeTool}>
            Annulla
          </button>
          <button className="btn" onClick={() => void apply(false)}>
            Applica
          </button>
          <button className="btn primary" onClick={() => void apply(true)}>
            Applica e salva EPUB
          </button>
        </>
      }
    >
      <Field label="Titolo">
        <input type="text" value={form.title} onChange={(e) => set('title', e.target.value)} />
      </Field>
      <div className="row">
        <Field label="Autori" hint="separati da ;">
          <input type="text" value={authorsText} onChange={(e) => setAuthorsText(e.target.value)} />
        </Field>
        <Field label="Lingua">
          <input type="text" value={form.language ?? ''} onChange={(e) => set('language', e.target.value)} />
        </Field>
      </div>
      <div className="row">
        <Field label="Editore">
          <input type="text" value={form.publisher ?? ''} onChange={(e) => set('publisher', e.target.value)} />
        </Field>
        <Field label="Data">
          <input type="text" value={form.date ?? ''} onChange={(e) => set('date', e.target.value)} placeholder="2026" />
        </Field>
        <Field label="Identificatore">
          <input type="text" value={form.identifier ?? ''} onChange={(e) => set('identifier', e.target.value)} />
        </Field>
      </div>
      <Field label="Soggetti" hint="separati da ;">
        <input type="text" value={subjectsText} onChange={(e) => setSubjectsText(e.target.value)} />
      </Field>
      <Field label="Descrizione">
        <textarea value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} />
      </Field>
      <div className="note">
        Le modifiche sono scritte nell’OPF dell’archivio in memoria. Per il file su disco usa “Applica e salva EPUB”.
      </div>
    </Dialog>
  );
}
