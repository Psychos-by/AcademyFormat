import { DOMImplementation, XMLSerializer, type Document, type Element } from "@xmldom/xmldom"
import type { Rule } from "@academy/core"
import { W, type readPackage } from "./package.ts"

type Package = Awaited<ReturnType<typeof readPackage>>
const rels = "http://schemas.openxmlformats.org/package/2006/relationships"
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
const types = "http://schemas.openxmlformats.org/package/2006/content-types"
const relPath = "word/_rels/document.xml.rels"
const manifestPath = "[Content_Types].xml"
const all = (node:Document | Element, tag:string) => Array.from(node.getElementsByTagNameNS(W,tag))

// Word can split an instruction across runs. Keep nested instructions separate.
function hasField(doc:Document, test:RegExp) {
  const stack:string[] = []
  for (const el of all(doc,"*")) {
    if (el.localName === "fldSimple" && test.test(el.getAttributeNS(W,"instr") ?? "")) return true
    if (el.localName === "instrText" && stack.length) stack[stack.length-1] += el.textContent ?? ""
    if (el.localName !== "fldChar") continue
    const action = el.getAttributeNS(W,"fldCharType")
    if (action === "begin") stack.push("")
    if (action === "end" && test.test(stack.pop() ?? "")) return true
  }
  return false
}

export function hasToc(doc:Document) {
  return hasField(doc,/^\s*TOC\b/i)
}

function save(pkg:Package,path:string,doc:Document) {
  pkg.docs.set(path,doc)
  pkg.parts.set(path,Buffer.from(new XMLSerializer().serializeToString(doc)))
}

function addPart(pkg:Package,kind:"footer"|"settings",filename:string) {
  const path = "word/" + filename
  const manifest = pkg.docs.get(manifestPath)!
  const relationships = pkg.docs.get(relPath) ??
    new DOMImplementation().createDocument(rels,"Relationships",null)
  const ids = new Set(Array.from(relationships.getElementsByTagNameNS(rels,"Relationship"),r=>r.getAttribute("Id")))
  const overrides = Array.from(manifest.getElementsByTagNameNS(types,"Override"))
  if (pkg.parts.has(path) || overrides.some(el=>el.getAttribute("PartName") === "/"+path))
    throw Error("Conflicting pagination part")
  let n = 1
  while (ids.has("rId"+n)) n++
  const id = "rId"+n
  const rel = relationships.createElementNS(rels,"Relationship")
  rel.setAttribute("Id",id)
  rel.setAttribute("Type",office+"/"+kind)
  rel.setAttribute("Target",filename)
  relationships.documentElement!.appendChild(rel)
  const type = manifest.createElementNS(types,"Override")
  type.setAttribute("PartName","/"+path)
  type.setAttribute("ContentType","application/vnd.openxmlformats-officedocument.wordprocessingml."+kind+"+xml")
  manifest.documentElement!.appendChild(type)
  save(pkg,relPath,relationships)
  save(pkg,manifestPath,manifest)
  return id
}

function settings(pkg:Package) {
  const links = Array.from(pkg.docs.get(relPath)?.getElementsByTagNameNS(rels,"Relationship") ?? [])
    .filter(r => r.getAttribute("Type") === office+"/settings")
  if (!links.length) return
  const path = links[0]!.getAttribute("Target")
  const doc = pkg.docs.get("word/settings.xml")
  if (links.length !== 1 || (path !== "settings.xml" && path !== "/word/settings.xml") ||
      doc?.documentElement?.namespaceURI !== W || doc.documentElement.localName !== "settings")
    throw Error("Unsupported settings relationship")
  return doc
}

export function refresh(pkg:Package, enabled:boolean) {
  if (!hasToc(pkg.body)) throw Error("No existing TOC field")
  const existing = settings(pkg)
  // updateFields is document-wide. Never turn it on for external-data fields.
  if (enabled && Array.from(pkg.docs.values()).some(doc =>
    hasField(doc,/^\s*(DDEAUTO|DDE|INCLUDETEXT|INCLUDEPICTURE|LINK|DATABASE|RD)\b/i)))
    throw Error("External field prevents automatic updates")
  if (!existing && !enabled) return
  if (!existing) addPart(pkg,"settings","settings.xml")
  const doc = existing ?? new DOMImplementation().createDocument(W,"w:settings",null)
  const root = doc.documentElement!
  const flags = all(doc,"updateFields")
  if (flags.length > 1 || (flags[0] && flags[0].parentNode !== root)) throw Error("Ambiguous update settings")
  const flag = flags[0] ?? doc.createElementNS(W,"w:updateFields")
  if (!flags.length) {
    const following = new Set(["hdrShapeDefaults","footnotePr","endnotePr","compat","docVars","rsids",
      "attachedSchema","themeFontLang","clrSchemeMapping","doNotIncludeSubdocsInStats","doNotAutoCompressPictures",
      "forceUpgrade","captions","readModeInkLockDown","smartTagType","shapeDefaults","decimalSymbol","listSeparator"])
    const next = Array.from(root.childNodes).find(n=>n.nodeType===1 &&
      (following.has(n.localName!) || n.localName==="mathPr"))
    root.insertBefore(flag,next ?? null)
  }
  flag.setAttributeNS(W,"w:val",enabled?"true":"false")
  save(pkg,"word/settings.xml",doc)
}

type Numbering = Extract<Rule,{feature:"pageNumbering"}>["value"]
function footer(spec:Numbering) {
  const doc = new DOMImplementation().createDocument(W,"w:ftr",null)
  function append(parent:Element,tag:string,attrs:Record<string,string> = {}) {
    const node = doc.createElementNS(W,"w:"+tag)
    for (const [key,value] of Object.entries(attrs)) node.setAttributeNS(W,"w:"+key,value)
    parent.appendChild(node)
    return node
  }
  const p = append(doc.documentElement!,"p")
  append(append(p,"pPr"),"jc",{val:spec.alignment})
  for (const action of ["begin","instruction","separate","result","end"]) {
    const r = append(p,"r")
    const props = append(r,"rPr")
    append(props,"rFonts",{ascii:spec.fontFamily,hAnsi:spec.fontFamily,cs:spec.fontFamily,eastAsia:spec.fontFamily})
    const val = String(Math.round(spec.fontSizePt*2))
    append(props,"sz",{val})
    append(props,"szCs",{val})
    if (action === "instruction") append(r,"instrText").textContent = "PAGE"
    else if (action === "result") append(r,"t").textContent = "1"
    else append(r,"fldChar",{fldCharType:action})
  }
  return doc
}

function number(pkg:Package,section:Element,spec:Numbering) {
  const sections = all(pkg.body,"sectPr")
  const first = all(section,"titlePg")
  const hidden = !!first[0] && !["0","false","off"].includes(first[0].getAttributeNS(W,"val") ?? "")
  if (sections.some(el=>el!==section) || all(section,"footerReference").length ||
      all(section,"pgNumType").length || all(settings(pkg) ?? pkg.body,"evenAndOddHeaders").length ||
      first.length>1 || (hidden && !spec.hideFirst) ||
      (hidden!==spec.hideFirst && all(section,"headerReference").length) ||
      Array.from(pkg.docs.values()).some(doc=>hasField(doc,/^\s*PAGE\b/i)))
    throw Error("Existing numbering or complex sections require review")
  const id = addPart(pkg,"footer","footer1.xml")
  save(pkg,"word/footer1.xml",footer(spec))
  const reference = pkg.body.createElementNS(W,"w:footerReference")
  reference.setAttributeNS(W,"w:type","default")
  reference.setAttributeNS(office,"r:id",id)
  const next = Array.from(section.childNodes).find(n=>n.nodeType===1 && n.localName!=="headerReference")
  section.insertBefore(reference,next ?? null)
  if (spec.hideFirst && !hidden) {
    const title = first[0] ?? pkg.body.createElementNS(W,"w:titlePg")
    title.setAttributeNS(W,"w:val","true")
    if (!first.length) {
      const after = ["textDirection","bidi","rtlGutter","docGrid","printerSettings","sectPrChange"]
      const following = Array.from(section.childNodes).find(n=>n.nodeType===1 && after.includes(n.localName!))
      section.insertBefore(title,following ?? null)
    }
  }
}

export function applyPagination(pkg:Package, section:Element, rules:readonly Rule[]) {
  for (const rule of rules) {
    if (rule.feature === "refreshToc") refresh(pkg,rule.value)
    else if (rule.feature === "pageNumbering") number(pkg,section,rule.value)
    else throw Error("Unexpected pagination rule")
  }
}

export function paginationValue(pkg:Package, feature:"pageNumbering"|"refreshToc") {
  if (feature==="refreshToc") {
    const flag = pkg.docs.get("word/settings.xml")?.getElementsByTagNameNS(W,"updateFields")[0]
    return flag && !["0","false","off"].includes(flag.getAttributeNS(W,"val") ?? "") ? "On" : "Off"
  }
  // The writer only supports adding a PAGE field to an unnumbered document.
  return Array.from(pkg.docs.values()).some(doc=>hasField(doc,/^\s*PAGE\b/i)) ? "Page numbers" : "No page numbers"
}
