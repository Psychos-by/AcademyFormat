import { posix } from "node:path"
import { crc32 } from "node:zlib"
import { DOMParser, onErrorStopParsing, type Document } from "@xmldom/xmldom"
import { SaxesParser } from "saxes"
import { fromBufferPromise } from "yauzl"

export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
export const main = "word/document.xml"
const rels = "http://schemas.openxmlformats.org/package/2006/relationships"
const types = "http://schemas.openxmlformats.org/package/2006/content-types"
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const MiB = 1024 * 1024
export const limits = Object.freeze({ upload: 25 * MiB, expanded: 100 * MiB,
  entries: 2048, xml: 12 * MiB, nodes: 300000, depth: 128 })

function reject(): never { throw Error("Invalid or unsupported DOCX") }

async function unpack(input: Buffer) {
  if (input.readUInt32LE(0) !== 0x04034b50) reject()
  const zip = await fromBufferPromise(input, { strictFileNames: true })
  const parts = new Map<string, Buffer>()
  const seen = new Set<string>()
  let remaining = limits.expanded
  try {
    if (zip.entryCount > limits.entries) reject()
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName
      if (!name || name === "__proto__" || seen.has(name.toLowerCase()) || /[:?#\x00-\x1f]|(^|\/)\.{1,2}(\/|$)|\/\//.test(name) ||
          entry.isEncrypted() || ![0,8].includes(entry.compressionMethod) ||
          entry.uncompressedSize > remaining || !Number.isSafeInteger(entry.uncompressedSize)) reject()
      seen.add(name.toLowerCase())
      const header = await zip.readLocalFileHeaderPromise(entry)
      if (!header.fileName.equals(entry.fileNameRaw) || header.compressionMethod !== entry.compressionMethod ||
          header.generalPurposeBitFlag !== entry.generalPurposeBitFlag) reject()
      if (name.endsWith("/") && entry.uncompressedSize === 0) continue
      remaining -= entry.uncompressedSize
      const stream = await zip.openReadStreamPromise(entry)
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of stream) {
        size += chunk.length
        if (size > entry.uncompressedSize) reject()
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      if (size !== entry.uncompressedSize || crc32(bytes) !== entry.crc32) reject()
      parts.set(name, bytes)
    }
  } finally { zip.close() }
  return parts
}

function parseParts(parts: Map<string, Buffer>) {
  const documents = new Map<string, Document>()
  let nodes = 0
  for (const [name, bytes] of parts) {
    if (/vbaProject|activeX|_xmlsignatures/i.test(name)) reject()
    if (!/\.(xml|rels)$/i.test(name)) continue
    if (bytes.length > limits.xml) reject()
    const xml = new TextDecoder("utf-8", {fatal:true}).decode(bytes)
    let depth = 0
    const parser = new SaxesParser({xmlns:true})
    parser.on("doctype", reject)
    parser.on("xmldecl", d => { if (d.encoding && !/^utf-8$/i.test(d.encoding)) reject() })
    parser.on("opentag", tag => {
      nodes += 1 + Object.keys(tag.attributes).length
      if (++depth > limits.depth || nodes > limits.nodes) reject()
    })
    parser.on("closetag", () => { depth-- })
    parser.write(xml).close()
    const doc = new DOMParser({onError:onErrorStopParsing}).parseFromString(xml,"application/xml")
    documents.set(name,doc)
  }
  return documents
}

function validatePackage(parts: Map<string, Buffer>, docs: Map<string, Document>) {
  const manifest = docs.get("[Content_Types].xml")
  const body = docs.get(main)
  if (!manifest || manifest.documentElement?.namespaceURI !== types ||
      manifest.documentElement.localName !== "Types" || !body ||
      body.documentElement?.namespaceURI !== W || body.documentElement.localName !== "document" ||
      body.getElementsByTagNameNS(W,"body").length !== 1) reject()
  const overrides = Array.from(manifest.getElementsByTagNameNS(types, "Override"))
    .filter(el => el.getAttribute("PartName") === "/" + main)
  if (overrides.length !== 1 || overrides[0]!.getAttribute("ContentType") !==
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml") reject()
  for (const el of Array.from(manifest.getElementsByTagName("*"))) {
    if (/macroEnabled|vbaProject|activeX/i.test(el.getAttribute("ContentType") ?? "")) reject()
  }
  const idsByOwner = new Map<string, Set<string>>()
  let roots = 0
  for (const [name, doc] of docs) {
    if (!name.endsWith(".rels")) continue
    if (doc.documentElement?.namespaceURI !== rels || doc.documentElement.localName !== "Relationships") reject()
    const ids = new Set<string>()
    const owner = posix.join(posix.dirname(posix.dirname(name)),posix.basename(name,".rels"))
    if (name !== "_rels/.rels") {
      if (!parts.has(owner) || posix.basename(posix.dirname(name)) !== "_rels") reject()
      idsByOwner.set(owner,ids)
    }
    for (const el of Array.from(doc.getElementsByTagNameNS(rels, "Relationship"))) {
      const id = el.getAttribute("Id")
      const target = el.getAttribute("Target")
      const type = el.getAttribute("Type")
      if (!id || ids.has(id) || !type || !target) reject()
      ids.add(id)
      if (el.getAttribute("TargetMode") === "External") {
        if (type !== office + "/hyperlink") reject()
        continue // Preserve links as inert data. Never dereference a target.
      }
      const path = decodeURIComponent(target.split("#")[0]!)
      if (/[:\\]/.test(path)) reject()
      const resolved = posix.normalize(path.startsWith("/") ? path.slice(1) :
        posix.join(posix.dirname(posix.dirname(name)),path))
      if (!parts.has(resolved)) reject()
      if (name === "_rels/.rels" && type === office + "/officeDocument") {
        if (resolved !== main) reject()
        roots++
      }
    }
  }
  if (roots !== 1) reject()
  for (const [part,doc] of docs) {
    if (!part.endsWith(".xml")) continue
    for (const el of Array.from(doc.getElementsByTagName("*"))) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.namespaceURI === office && !idsByOwner.get(part)?.has(attr.value)) reject()
      }
    }
  }
  return body
}

export async function readPackage(bytes: Uint8Array) {
  try {
    if (bytes.length > limits.upload) reject()
    const original = Buffer.from(bytes)
    const parts = await unpack(original)
    const docs = parseParts(parts)
    const body = validatePackage(parts, docs)
    return { original, parts, docs, body }
  } catch { return reject() } // Do not surface parser diagnostics containing user content.
}
