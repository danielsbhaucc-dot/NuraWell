import { creditLine, type RightsRecord } from './policy';

/**
 * XMP packet with standard fields (any photo tool shows them) plus the full record.
 * The record is ASCII-only JSON, so every reader gets it back intact.
 */
const esc = (s: string) => s
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const ascii = (json: string) => json.replace(/[\u0080-\uFFFF]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const alt = (tag: string, v: string) => `<${tag}><rdf:Alt><rdf:li xml:lang="x-default">${esc(v)}</rdf:li></rdf:Alt></${tag}>`;

export function buildXmp(r: RightsRecord): string {
  const creator = r.kind === 'ai' ? r.model : r.author;
  const media = r.kind === 'ai' ? '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>' : '';
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:mr="https://platform.local/ns/media-rights/1.0/">
<dc:creator><rdf:Seq><rdf:li>${esc(creator)}</rdf:li></rdf:Seq></dc:creator>
${alt('dc:rights', r.licenseName)}
${alt('dc:description', creditLine(r))}
<dc:source>${esc(r.sourceUrl)}</dc:source>
<photoshop:Credit>${esc(creditLine(r))}</photoshop:Credit>
<photoshop:Source>${esc(r.sourceUrl)}</photoshop:Source>
${alt('xmpRights:UsageTerms', `${r.licenseName}: ${r.licenseUrl}`)}
<xmpRights:WebStatement>${esc(r.licenseUrl)}</xmpRights:WebStatement>
${media}
<mr:record>${esc(ascii(JSON.stringify(r)))}</mr:record>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Reads the record back from an XMP packet or from the raw bytes of a file. Null = not documented. */
export function readXmp(data: string | Uint8Array): RightsRecord | null {
  const s = typeof data === 'string' ? data : latin1(data);
  const from = s.indexOf('<mr:record>');
  const to = s.indexOf('</mr:record>', from);
  if (from < 0 || to < 0) return null;
  try {
    const r = JSON.parse(unesc(s.slice(from + 11, to))) as RightsRecord;
    return r && typeof r === 'object' && ['cc0', 'stock', 'ai'].includes(r.kind) ? r : null;
  } catch {
    return null;
  }
}
function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}
