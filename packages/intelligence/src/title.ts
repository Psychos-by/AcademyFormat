import { proseRoles, type Assignment, type Block, type Rule } from "@academy/core"
import type { z } from "zod"
import type { BlockDetail } from "./analysis.ts"

type Physical = z.infer<typeof Block>
type Role = z.infer<typeof Assignment>["role"]
type Title = {status:"none"|"detected"|"review", opening?:Physical}

const institution = /^(?:uniwersytet|akademia|politechnika|szkoła wyższa|wydział|university|faculty|college)\s|\suniversity$/iu
const thesis = /^(?:praca (?:magisterska|licencjacka|inżynierska|dyplomowa)|rozprawa doktorska|(?:master['’]?s|bachelor['’]?s|doctoral) (?:thesis|dissertation))\b/iu
const author = /^(?:autor(?:ka)?|promotor|opiekun|supervisor|author|submitted by|nr albumu|numer albumu|pod kierunkiem)\s*[:\s]/iu
const name = /^\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+){1,2}$/u
const date = /^(?:[\p{L} .,’-]{2,45}\s+)?(?:19|20)\d{2}(?:\s*r\.?)?$/iu

// Use independent signals from the opening only. A single Title style or
// provider guess can protect a paragraph but cannot establish a cover.
export function identifyTitle(blocks:Physical[], details:BlockDetail[], roles:Map<string,Role>,
  labels:ReadonlyMap<string,string>):Title {
  const lines:Physical[] = []
  function protect() {
    for (const line of lines) roles.set(line.id,line.kind==="table" ? "layoutTable" : "titlePage")
  }
  const signals = new Set<string>()
  let count = 0, predicted = 0, spacer = false, ended = false, possibleName = false
  for (const [i,b] of blocks.entries()) {
    const d = details[i]!
    if (d.parentId || b.kind==="section") continue
    if (lines.length>=32 || b.kind==="footnote") break
    const text = (d.text ?? "").normalize("NFC").trim()
    const role = roles.get(b.id)
    const explicit = b.pageStart==="manual" || b.pageStart==="before"
    const label = labels.has(text.toLowerCase().replace(/:$/,""))
    const sentence = /[.!?]$/u.test(text) && !date.test(text)
    const marked = role==="titlePage" || d.style==="Title"
    const strong = count>=2 && (signals.size>=2 || predicted>=2 && (signals.size>=1 || label) ||
      count>=3 && possibleName && signals.size>=1 && (label || ended))
    const nativeBreak = explicit && predicted>0 && signals.size>0
    const opening = label || /^heading[123]$/.test(role ?? "") || role==="abstract" || role==="contents"
    const newSection = opening && (spacer || /^\d+[. ]/.test(text))
    if (text && (label || explicit || (strong && (newSection || ended || sentence)))) {
      if (!strong && !nativeBreak) break
      protect()
      const safe = /\p{L}/u.test(text) && b.pageStart && b.pageStart!=="unsafe" && !b.protected && !d.images && !d.numberedList &&
        (opening || sentence || role && proseRoles.has(role))
      if (!safe) {
        roles.set(b.id,"unknown")
        return {status:"review",opening:b}
      }
      if (label || role==="unknown" || role==="titlePage") roles.set(b.id,label ? "heading1" : "body")
      return {status:"detected",opening:b}
    }
    if (b.kind==="table") {
      if (ended) break
      lines.push(b)
      continue
    }
    if (b.kind!=="paragraph" || text.length>220 || d.numberedList || sentence && !marked) break
    lines.push(b)
    if (!text) {
      spacer = true
      continue
    }
    spacer = false
    count++
    if (marked) predicted++
    if (institution.test(text)) signals.add("institution")
    else if (name.test(text)) possibleName = true
    if (thesis.test(text)) signals.add("thesis")
    if (author.test(text)) signals.add("author")
    if (date.test(text)) {
      signals.add("date")
      ended = true
    }
  }
  if (signals.size>=2 || predicted>=2) {
    protect()
    return {status:"review"}
  }
  return {status:"none"}
}

// Recompute from the original after every merge. The mandatory boundary
// supersedes a flowing chapter default and survives a change of standard.
export function separateTitle(title:Title, rules:Rule[]) {
  const first = title.opening
  if (!first) return rules
  const rest = rules.filter(r=>r.target!==first.id || r.feature!=="pageBreakBefore")
  if (title.status==="review") return rest
  // A new style can introduce or remove an inherited page start.
  const restyle = rest.some(r=>r.target===first.id && r.feature==="headingLevel")
  if (first.pageStart!=="missing" && !restyle) return rest
  rest.push({target:first.id,feature:"pageBreakBefore",value:first.pageStart!=="manual",ruleId:"title-separation",
    source:{kind:"preset",sourceId:"title-separation",version:"v1"}})
  return rest
}
