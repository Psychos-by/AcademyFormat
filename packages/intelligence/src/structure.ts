import { identifyTitle } from "./title.ts"
import { proseRoles, type Assignment, type Block, type Role } from "@academy/core"
import type { z } from "zod"
import type { BlockDetail } from "./analysis.ts"

type Label = z.infer<typeof Role>
type Assigned = z.infer<typeof Assignment>
type Section = "titlePage"|"abstract"|"contents"|"introduction"|"body"|"conclusions"|"appendix"|"bibliography"
type Classification = {
  id:string
  section:Section|null
  blockRole:Exclude<Label,"body"|"introduction"|"conclusions"|"appendix"|"bibliography">|"paragraph"|"reference"
}

const labels = new Map<string,Section>()
function register(section:Section, names:string[]) {
  for (const name of names) labels.set(name,section)
}
register("introduction",["wstęp","wprowadzenie","introduction"])
register("conclusions",["podsumowanie","wnioski","wnioski końcowe","zakończenie","conclusion","conclusions"])
register("bibliography",["bibliografia","materiały źródłowe","literatura","references","bibliography"])
register("appendix",["załącznik","załączniki","aneks","appendix","appendices"])
register("abstract",["streszczenie","abstract"])
register("contents",["spis treści","table of contents"])

// Keep the planner's validated role vocabulary at the adapter boundary.
function assignment({id,section,blockRole}:Classification):Assigned {
  if (blockRole==="reference") return {id,role:"bibliography"}
  if (blockRole!=="paragraph") return {id,role:blockRole}
  if (!section || section==="titlePage") throw Error("Missing prose section")
  return {id,role:section}
}

// Run once in document order after joining all provider chunks. Section here is
// semantic context, independent of the Word section governing page geometry.
export function classify(blocks:z.infer<typeof Block>[], details:BlockDetail[], model:Assigned[],
  corrections:Assigned[], reuse:boolean) {
  const proposed = new Map(model.map(a=>[a.id,a.role]))
  const fixed = new Map(corrections.map(a=>[a.id,a.role]))
  const titlePage = identifyTitle(blocks,details,proposed,labels)
  const numberedChapters = new Set<string>()
  let current:Section|null = null
  const classification = blocks.map(({id,kind,protected:locked,standalonePageBreak},i):Classification=>{
    const d = details[i]!
    let role = fixed.get(id) ?? proposed.get(id)!
    const editable = !locked && kind==="paragraph" && !d.parentId && !d.fields && !d.images
    const uncertain = titlePage.status==="review" && titlePage.opening?.id===id
    const infer = editable && !uncertain && !fixed.has(id) && !reuse
    const text = (d.text ?? "").normalize("NFC").trim()
    const prefix = /^(\d{1,3}(?:\.\d{1,3}){0,2})\.?[ \t\u00a0]+(?=\p{L})/u.exec(text)
    const title = prefix ? text.slice(prefix[0].length) : text.replace(/^\d+\)[ \t]+/,"")
    const label = labels.get(title.toLowerCase().replace(/:$/,""))
    const native = /^(?:heading|nagłówek)\s*([123])$/iu.exec(d.style ?? "")
    const candidate = proseRoles.has(role) || role==="bibliography" || role==="unknown"
    const canIdentify = infer && !d.numberedList && !/^TOC/i.test(d.style ?? "")
    if (infer && standalonePageBreak && proseRoles.has(role)) role = "unknown"
    else if (canIdentify && prefix && text.length<=180 && !/[\r\n]/.test(text) &&
        (/^heading[123]$/.test(role) || (candidate && native))) {
      role = (["heading1","heading2","heading3"] as const)[prefix[1]!.split(".").length-1]!
    } else if (canIdentify && candidate && label && (!native || native[1]==="1")) role = "heading1"

    if (kind==="footnote") current = null
    if (role==="titlePage" && !current) current = "titlePage"
    if (editable && role==="heading1") {
      current = label ?? "body"
      if (prefix && current==="body" && !prefix[1]!.includes(".")) numberedChapters.add(id)
    } else if (editable && (role==="heading2" || role==="heading3") &&
        (!current || current==="titlePage")) current = "body"
    if (role==="body" || role==="introduction" || role==="conclusions" || role==="appendix") {
      if (editable && current==="titlePage") current = null
      const section = infer && current ? current : role
      if (section==="bibliography") return {id,section,blockRole:"reference"}
      if (section==="contents" || section==="abstract") return {id,section,blockRole:section}
      return {id,section,blockRole:"paragraph"}
    }
    if (role==="bibliography") return {id,section:role,blockRole:"reference"}
    if (role==="titlePage" || role==="abstract" || role==="contents") return {id,section:role,blockRole:role}
    return {id,section:kind==="section" || kind==="footnote" ? null : current,blockRole:role}
  })
  return {titlePage,classification,assignments:classification.map(assignment),numberedChapters}
}
