import { createHash } from "node:crypto"
import { DOMParser, onErrorStopParsing, XMLSerializer } from "@xmldom/xmldom"
import { unzipSync, strFromU8 } from "fflate"

export function inspect(bytes: Uint8Array) {
  const parts = unzipSync(bytes)
  const parse = (path: string) => new DOMParser({ onError: onErrorStopParsing })
    .parseFromString(strFromU8(parts[path]!), "application/xml")
  const main = "word/document.xml"
  const doc = parse(main)
  const elements = Array.from(doc.getElementsByTagName("*"))
  const hashes: Record<string, string> = {}
  for (const path of Object.keys(parts).sort()) {
    if (path.endsWith(".xml") || path.endsWith(".rels")) parse(path)
    if (path !== main) hashes[path] = createHash("sha256").update(parts[path]!).digest("hex")
  }
  const select = (tags: string[]) => elements.filter(el => tags.includes(el.tagName))
  const xml = () => new XMLSerializer().serializeToString(doc)
  const protectedContent = {
    text: select(["w:t", "w:tab", "w:br", "m:t"]).map(el => [el.tagName, el.textContent]),
    fields: select(["w:instrText", "w:fldSimple", "w:fldChar"]).map(el =>
      el.getAttribute("w:instr") ?? el.getAttribute("w:fldCharType") ?? el.textContent),
    structure: select(["w:tbl","w:tr","w:tc","w:gridSpan","w:vMerge","w:gridCol","w:tcW"])
      .map(el => [el.tagName, el.getAttribute("w:val"), el.getAttribute("w:w")]),
    objects: select(["w:drawing","m:oMath","w:bookmarkStart","w:bookmarkEnd","w:footnoteReference",
      "w:hyperlink","w:sectPr","w:b","w:i","w:vertAlign"]).map(el => el.tagName),
    relationships: Object.keys(parts).filter(k => k.endsWith(".rels")).sort().flatMap(k =>
      Array.from(parse(k).getElementsByTagNameNS("*", "Relationship"))
        .map(el => [k, el.getAttribute("Type"), el.getAttribute("Target"), el.getAttribute("TargetMode")]))
      .sort(),
    media: Object.values(Object.fromEntries(Object.entries(hashes).filter(([k]) => k.startsWith("word/media/")))).sort(),
  }
  return { doc, hashes, xml, protectedContent }
}

export function differences(before: Uint8Array, after: Uint8Array) {
  const left = inspect(before).protectedContent
  const right = inspect(after).protectedContent
  return (Object.keys(left) as (keyof typeof left)[]).filter(key =>
    JSON.stringify(left[key]) !== JSON.stringify(right[key]))
}
