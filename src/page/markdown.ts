/**
 * Markdown for the page: a step's `detail`, the script's `summary` and an element's `note`.
 *
 * Raw HTML is shown as typed, links go only to the web, mail or another step, and code is highlighted
 * here so the page ships no highlighter. A fence whose info names a file, such as
 * "```ts src/render/encode.ts:88-108", becomes a cited excerpt: the path and lines head the block, its
 * gutter counts from the first line, and with the script's `source` the heading links to those lines.
 */
import hljs from "highlight.js/lib/common";
import { Marked, type Tokens } from "marked";

export interface MarkdownOptions {
  /** Base URL that cited file paths are appended to, e.g. https://github.com/owner/repo/blob/<sha> */
  source?: string;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A link target the page may follow: the web, mail, or a step of this page. */
export function safeHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const h = href.trim();
  if (/^#step-\d+$/.test(h)) return h;
  if (/^(https?:|mailto:)/i.test(h)) return h;
  return null;
}

const external = (href: string) => /^https?:/i.test(href);

/** "src/a.ts:10-20" -> path and lines. Paths have a slash or a dot so ordinary words are left alone. */
export function parseCitation(text: string): { path: string; start?: number; end?: number } | null {
  const m = /^((?:[\w.@-]+\/)*[\w@-][\w.@-]*\.[\w]+)(?::(\d+)(?:-(\d+))?)?$/.exec(text.trim());
  if (!m || (!m[1].includes("/") && !m[2])) return null;
  const start = m[2] ? Number(m[2]) : undefined;
  const end = m[3] ? Number(m[3]) : start;
  return { path: m[1], start, end: end !== undefined && start !== undefined && end < start ? start : end };
}

/** GitHub-style link to a file and its lines. */
export function citationUrl(source: string | undefined, c: { path: string; start?: number; end?: number }): string | null {
  if (!source) return null;
  const base = source.replace(/\/+$/, "");
  const lines = c.start === undefined ? "" : c.end !== undefined && c.end !== c.start ? `#L${c.start}-L${c.end}` : `#L${c.start}`;
  return `${base}/${c.path.split("/").map(encodeURIComponent).join("/")}${lines}`;
}

function highlight(code: string, lang: string): string {
  const language = lang && hljs.getLanguage(lang) ? lang : null;
  if (!language) return escapeHtml(code);
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}

/** Highlighted HTML split into lines, each line closing and reopening the spans that cross it. */
function splitLines(html: string): string[] {
  const out: string[] = [];
  const open: string[] = [];
  let line = "";
  for (const part of html.split(/(<span[^>]*>|<\/span>|\n)/)) {
    if (!part) continue;
    if (part === "\n") {
      out.push(line + "</span>".repeat(open.length));
      line = open.join("");
    } else {
      if (part.startsWith("<span")) open.push(part);
      else if (part === "</span>") open.pop();
      line += part;
    }
  }
  out.push(line + "</span>".repeat(open.length));
  return out;
}

function codeBlock(text: string, info: string, o: MarkdownOptions): string {
  const [lang = "", ...rest] = info.trim().split(/\s+/);
  const label = rest.join(" ");
  const citation = label ? parseCitation(label) : null;
  const directUrl = label && /^https?:\/\//.test(label) ? label : null;
  const lines = splitLines(highlight(text.replace(/\n$/, ""), lang === "text" ? "" : lang));
  const first = citation?.start ?? 1;
  const numbered = citation?.start !== undefined;
  // each line is a block of its own, so the lines are not separated by newlines as well
  const rows = lines.map((l, i) => `<span class="ln"${numbered ? ` data-n="${first + i}"` : ""}>${l || " "}</span>`).join("");
  let head = "";
  if (citation) {
    const url = citationUrl(o.source, citation);
    const where = citation.start === undefined ? "" : citation.end !== citation.start ? ` <span class="lines">lines ${citation.start}–${citation.end}</span>` : ` <span class="lines">line ${citation.start}</span>`;
    const name = `<span class="path">${escapeHtml(citation.path)}</span>${where}`;
    head = `<figcaption>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${name}<span class="ext" aria-hidden="true">↗</span></a>` : name}</figcaption>`;
  } else if (directUrl) {
    head = `<figcaption><a href="${escapeHtml(directUrl)}" target="_blank" rel="noopener"><span class="path">${escapeHtml(directUrl.replace(/^https?:\/\//, ""))}</span><span class="ext" aria-hidden="true">↗</span></a></figcaption>`;
  } else if (label) head = `<figcaption><span class="path">${escapeHtml(label)}</span></figcaption>`;
  const langClass = lang ? ` data-lang="${escapeHtml(lang)}"` : "";
  return `<figure class="code${numbered ? " numbered" : ""}"${langClass}>${head}<pre><code>${rows}</code></pre></figure>\n`;
}

function parser(o: MarkdownOptions): Marked {
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    renderer: {
      html: ({ text }: Tokens.HTML | Tokens.Tag) => escapeHtml(text),
      code: ({ text, lang }: Tokens.Code) => codeBlock(text, lang ?? "", o),
      heading({ tokens, depth }: Tokens.Heading) {
        // the step's own title is the h2, so its detail starts at h3
        const level = Math.min(6, depth + 2);
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
      link({ href, title, tokens }: Tokens.Link) {
        const text = this.parser.parseInline(tokens);
        const target = safeHref(href);
        if (!target) return text;
        const t = title ? ` title="${escapeHtml(title)}"` : "";
        return `<a href="${escapeHtml(target)}"${t}${external(target) ? ' target="_blank" rel="noopener"' : ""}>${text}</a>`;
      },
      image({ text }: Tokens.Image) {
        // images would need fetching; the page carries none of its own
        return escapeHtml(text);
      },
      codespan({ text }: Tokens.Codespan) {
        // marked has already escaped the text
        const raw = text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        const citation = parseCitation(raw);
        const url = citation && citationUrl(o.source, citation);
        return url ? `<a class="cite" href="${escapeHtml(url)}" target="_blank" rel="noopener"><code>${text}</code></a>` : `<code>${text}</code>`;
      },
      table(token: Tokens.Table) {
        const cell = (c: Tokens.TableCell, tag: string) => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
        const head = `<tr>${token.header.map((c) => cell(c, "th")).join("")}</tr>`;
        const body = token.rows.map((r) => `<tr>${r.map((c) => cell(c, "td")).join("")}</tr>`).join("");
        return `<div class="table"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>\n`;
      },
    },
  });
  return marked;
}

export function renderMarkdown(md: string, o: MarkdownOptions = {}): string {
  return parser(o).parse(md, { async: false }) as string;
}

export function renderInline(md: string, o: MarkdownOptions = {}): string {
  return parser(o).parseInline(md, { async: false }) as string;
}

export { escapeHtml };
