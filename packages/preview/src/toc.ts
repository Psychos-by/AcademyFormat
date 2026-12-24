import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs"
import { RenderError } from "./convert.ts"

type Outline = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>
export type Entry = {text:string,page:number}
export type Line = {text:string,page:number}
const normalize = (s:string) => s.normalize("NFKC").replace(/\s/g,"").toLowerCase()

// Writer exports native headings as PDF bookmarks. Check their destinations
// independently of the visible cached numbers and require both text occurrences.
export async function verifyToc(pdf:PDFDocumentProxy, entries:readonly Entry[], lines:Line[]) {
  const invalid = () => new RenderError("invalid PDF")
  const pages:number[] = []
  async function visit(outline:Outline) {
    for (const {title,dest,items} of outline) {
      const expected = entries[pages.length]
      if (!expected) return
      if (normalize(title)===normalize(expected.text)) {
        const destination = typeof dest==="string" ? await pdf.getDestination(dest) : dest
        if (!destination?.[0]) throw invalid()
        pages.push(await pdf.getPageIndex(destination[0])+1)
      }
      await visit(items)
    }
  }
  await visit(await pdf.getOutline())
  if (!entries.length || pages.length!==entries.length) throw invalid()

  let cursor = 0
  function find(entry:Entry, headingPage?:number) {
    const title = normalize(entry.text)
    for (;cursor<lines.length;cursor++) {
      const line = lines[cursor]!
      if (line.page>(headingPage ?? pages[0]!)) break
      if (headingPage && line.page!==headingPage) continue
      // Join wrapped lines on this page. Never accept a substring of body text.
      let text = normalize(line.text)
      let end = cursor
      while (text.length<title.length && title.startsWith(text) && lines[end+1]?.page===line.page)
        text += normalize(lines[++end]!.text)
      if (!text.startsWith(title)) continue
      const suffix = text.slice(title.length)
      if (headingPage ? suffix!=="" : suffix.replace(/^\.+/,"")!==String(entry.page)) continue
      cursor = end+1
      return
    }
    throw invalid()
  }
  for (const entry of entries) find(entry)
  entries.forEach((entry,i)=>find(entry,pages[i]!))
  return pages
}
