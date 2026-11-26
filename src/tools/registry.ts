import {
  Archive,
  CheckCheck,
  FileDown,
  FileSearch,
  Globe,
  ImageDown,
  Info,
  Keyboard,
  Layers,
  PencilLine,
  Scissors,
  Stethoscope,
  Tags,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface ToolMeta {
  id: string;
  name: string;
  description: string;
  group: 'Lettura' | 'Modifica' | 'Trasforma' | 'Esporta' | 'Sistema';
  icon: LucideIcon;
  requiresDoc?: boolean;
  requiresCalibre?: boolean;
}

export const TOOLS: ToolMeta[] = [
  {
    id: 'slimmer',
    name: 'Slimmer immagini',
    description: 'Ricodifica le immagini dell’EPUB e mostra lo spazio risparmiato.',
    group: 'Trasforma',
    icon: ImageDown,
    requiresDoc: true,
  },
  {
    id: 'splitter',
    name: 'Splitter capitoli',
    description: 'Estrae un capitolo (con i suoi sotto-capitoli) in un EPUB autonomo.',
    group: 'Trasforma',
    icon: Scissors,
    requiresDoc: true,
  },
  {
    id: 'check',
    name: 'Check book',
    description: 'Verifica coerenza di OPF, manifest, spine, link e asset.',
    group: 'Modifica',
    icon: CheckCheck,
    requiresDoc: true,
  },
  {
    id: 'metadata',
    name: 'Metadati',
    description: 'Titolo, autori, lingua, editore, descrizione, soggetti.',
    group: 'Modifica',
    icon: Tags,
    requiresDoc: true,
  },
  {
    id: 'replace',
    name: 'Trova e sostituisci',
    description: 'Sostituzione testuale su tutti i file HTML/CSS/OPF dell’archivio.',
    group: 'Modifica',
    icon: FileSearch,
    requiresDoc: true,
  },
  {
    id: 'rename',
    name: 'Rinomina file',
    description: 'Rinomina un file dell’archivio riscrivendo i riferimenti che lo puntano.',
    group: 'Modifica',
    icon: PencilLine,
    requiresDoc: true,
  },
  {
    id: 'addfile',
    name: 'Aggiungi file',
    description: 'Inserisce un nuovo documento o foglio di stile nell’archivio.',
    group: 'Modifica',
    icon: Upload,
    requiresDoc: true,
  },
  {
    id: 'removefile',
    name: 'Elimina file',
    description: 'Rimuove un file dall’archivio e dal manifest.',
    group: 'Modifica',
    icon: Trash2,
    requiresDoc: true,
  },
  {
    id: 'site',
    name: 'Esporta sito statico',
    description: 'Genera un sito HTML autonomo con indice, capitoli e asset.',
    group: 'Esporta',
    icon: Globe,
    requiresDoc: true,
  },
  {
    id: 'export',
    name: 'Esporta documento',
    description: 'Testo, Markdown, HTML o JSON del contenuto del libro.',
    group: 'Esporta',
    icon: FileDown,
    requiresDoc: true,
  },
  {
    id: 'annotations',
    name: 'Esporta annotazioni',
    description: 'Evidenziazioni e note del libro in JSON o Markdown.',
    group: 'Esporta',
    icon: Archive,
    requiresDoc: true,
  },
  {
    id: 'upgrade',
    name: 'Aggiorna a EPUB 3',
    description: 'Converte il pacchetto con la pipeline di Calibre.',
    group: 'Trasforma',
    icon: Layers,
    requiresDoc: true,
    requiresCalibre: true,
  },
  {
    id: 'polish',
    name: 'Politura Calibre',
    description: 'Compressione, subset font, CSS inutilizzati, punteggiatura.',
    group: 'Trasforma',
    icon: Wand2,
    requiresDoc: true,
    requiresCalibre: true,
  },
  {
    id: 'calibre',
    name: 'Diagnostica Calibre',
    description: 'Stato del sidecar, versione, percorso dell’eseguibile.',
    group: 'Sistema',
    icon: Stethoscope,
  },
  {
    id: 'shortcuts',
    name: 'Scorciatoie',
    description: 'Elenco delle scorciatoie da tastiera.',
    group: 'Sistema',
    icon: Keyboard,
  },
  {
    id: 'about',
    name: 'Informazioni',
    description: 'Versione, architettura e crediti dei progetti integrati.',
    group: 'Sistema',
    icon: Info,
  },
];

export const GROUPS: ToolMeta['group'][] = ['Modifica', 'Trasforma', 'Esporta', 'Lettura', 'Sistema'];
