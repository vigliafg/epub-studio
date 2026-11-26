import JSZip from 'jszip';
import fs from 'node:fs/promises';

/**
 * Genera un EPUB 3 minimo ma valido (mimetype stored, container, OPF, NAV, NCX,
 * 3 capitoli, 1 immagine SVG, 1 foglio di stile) usato come libro di esempio
 * per la modalità web e per le prove dell'engine.
 */

const TITLE = 'Manuale di EPUB Studio';
const AUTHOR = 'Noesis';
const UID = 'urn:uuid:8f1f2b90-1a2c-4b6e-9b1e-epubstudio0001';

const chapters = [
  {
    file: 'cap1.xhtml',
    title: 'Un libro è un archivio',
    body: `<h1>Un libro è un archivio</h1>
<p>Un file <em>EPUB</em> è, nella sua essenza, un archivio ZIP con una disciplina molto severa. Il primo elemento
in ordine di importanza è <strong>mimetype</strong>: deve essere il primo file, non compresso, e contenere una sola
riga di testo, <code>application/epub+zip</code>. Se questa regola salta, nessun lettore riconosce il libro.</p>
<p>Subito dopo viene <code>META-INF/container.xml</code>, che dice al mondo dove trovare il pacchetto. Il pacchetto è
un file OPF: metadati, manifest dei contenuti, ordine di lettura (spine), risorse. Tutto il resto è conseguenza.</p>
<blockquote>Un EPUB malformato è quasi sempre un EPUB con un OPF incoerente rispetto ai file che contiene.</blockquote>`,
  },
  {
    file: 'cap2.xhtml',
    title: 'Leggere, annotare, riscrivere',
    body: `<h1>Leggere, annotare, riscrivere</h1>
<p>Leggere un ebook è un'attività passiva solo in apparenza. Si evidenzia, si commenta, si estrae un capitolo per
studiarlo, si confrontano due edizioni. Ogni gesto produce dati che hanno bisogno di un posto stabile in cui vivere.</p>
<p>Per questo EPUB Studio separa tre livelli: il <strong>testo</strong> del libro, le <strong>annotazioni</strong>
che vi si appoggiano (agganciate a un CFI, non a un numero di pagina), e le <strong>trasformazioni</strong> che
producono un nuovo file. I primi due non devono mai sporcarsi a vicenda.</p>
<ul>
  <li>Il libro resta intatto finché non chiedi di salvare.</li>
  <li>Le annotazioni sono indipendenti dalla versione del file.</li>
  <li>Ogni trasformazione è una nuova uscita, non una scrittura in place.</li>
</ul>`,
  },
  {
    file: 'cap3.xhtml',
    title: 'La cassetta degli attrezzi',
    body: `<h1>La cassetta degli attrezzi</h1>
<p>Un editor EPUB serio fa poche cose, ma le fa in modo verificabile: controlla la coerenza del pacchetto,
riformatta, riscrive i link, comprime le immagini, riduce i font al solo sottoinsieme usato, rigenera l'indice.</p>
<table>
  <thead><tr><th>Operazione</th><th>Rischio</th><th>Verifica</th></tr></thead>
  <tbody>
    <tr><td>Compressione immagini</td><td>perdita di dettaglio</td><td>confronto visivo</td></tr>
    <tr><td>Subset dei font</td><td>glifi mancanti</td><td>rendering dei capitoli</td></tr>
    <tr><td>Riscrittura link</td><td>riferimenti rotti</td><td>Check book</td></tr>
  </tbody>
</table>
<p>Il resto è interfaccia: un buon programma non nasconde queste operazioni dietro un solo pulsante "sistema tutto".</p>`,
  },
];

const navList = chapters.map((c) => `      <li><a href="text/${c.file}">${c.title}</a></li>`).join('\n');
const navPoints = chapters
  .map(
    (c, i) => `    <navPoint id="np${i + 1}" playOrder="${i + 1}">
      <navLabel><text>${c.title}</text></navLabel>
      <content src="text/${c.file}"/>
    </navPoint>`,
  )
  .join('\n');

const manifestItems = chapters
  .map((c, i) => `    <item id="ch${i + 1}" href="text/${c.file}" media-type="application/xhtml+xml"/>`)
  .join('\n');
const spineItems = chapters.map((_, i) => `    <itemref idref="ch${i + 1}"/>`).join('\n');

async function main() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="it">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${UID}</dc:identifier>
    <dc:title>${TITLE}</dc:title>
    <dc:creator>${AUTHOR}</dc:creator>
    <dc:language>it</dc:language>
    <dc:publisher>Noesis</dc:publisher>
    <dc:description>Libro di esempio generato per EPUB Studio: tre capitoli, un'immagine, un foglio di stile.</dc:description>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="styles/book.css" media-type="text/css"/>
${manifestItems}
    <item id="cover-img" href="images/cover.svg" media-type="image/svg+xml" properties="cover-image"/>
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>
`,
  );
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="it">
<head><title>Indice</title><link rel="stylesheet" type="text/css" href="styles/book.css"/></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Indice</h1>
    <ol>
${navList}
    </ol>
  </nav>
</body>
</html>
`,
  );
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${UID}"/></head>
  <docTitle><text>${TITLE}</text></docTitle>
  <navMap>
${navPoints}
  </navMap>
</ncx>
`,
  );
  zip.file(
    'OEBPS/styles/book.css',
    `body { font-family: Georgia, 'Times New Roman', serif; line-height: 1.6; margin: 0 auto; max-width: 42em; padding: 2em 1.4em; color: #20201e; }
h1 { font-size: 1.7em; line-height: 1.25; margin: 0 0 1em; }
p { margin: 0 0 1em; text-align: justify; hyphens: auto; }
blockquote { margin: 1.4em 0; padding-left: 1em; border-left: 3px solid #b30b00; color: #4a4a46; font-style: italic; }
table { border-collapse: collapse; width: 100%; margin: 1.4em 0; font-size: .92em; }
th, td { border: 1px solid #d5d2ca; padding: .5em .7em; text-align: left; }
th { background: #f3f1ec; }
code { font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: .9em; background: #f3f1ec; padding: .1em .3em; border-radius: 3px; }
`,
  );
  for (const c of chapters) {
    zip.file(
      `OEBPS/text/${c.file}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="it">
<head><title>${c.title}</title><link rel="stylesheet" type="text/css" href="../styles/book.css"/></head>
<body>
${c.body}
</body>
</html>
`,
    );
  }
  zip.file(
    'OEBPS/images/cover.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">
  <rect width="600" height="900" fill="#1c1c1a"/>
  <rect x="40" y="40" width="520" height="820" fill="none" stroke="#b30b00" stroke-width="3"/>
  <text x="300" y="400" font-family="Georgia, serif" font-size="46" fill="#f4f2ee" text-anchor="middle">EPUB</text>
  <text x="300" y="455" font-family="Georgia, serif" font-size="46" fill="#f4f2ee" text-anchor="middle">STUDIO</text>
  <text x="300" y="510" font-family="Georgia, serif" font-size="18" fill="#b30b00" text-anchor="middle" letter-spacing="6">MANUALE</text>
</svg>
`,
  );

  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  await fs.mkdir('public', { recursive: true });
  await fs.writeFile('public/sample.epub', buf);
  console.log(`public/sample.epub — ${(buf.length / 1024).toFixed(1)} KB`);
}

main();
