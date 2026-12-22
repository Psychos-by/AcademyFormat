import { results } from "../apps/web/Summary.tsx"
import { test, expect } from "vitest"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { fixture } from "./fixtures/docx.ts"
import { livePaper } from "./fixtures/live.ts"

function structurePaper() {
  const files = unzipSync(fixture("B"))
  files["word/styles.xml"] = strToU8(strFromU8(files["word/styles.xml"]!).replace("</w:styles>",
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/>' +
    '<w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>'))
  const p = (text:string,style="Normal") =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  const body = [
    p("Wstęp"),p("Celem pracy jest opis zmian liczebności ptaków."),p("Badanie obejmuje trzy doliny."),
    p("1. Metody","Heading2"),
    ...Array.from({length:59},(_,i)=>p(`W punkcie ${i+1} obserwator zanotował ${i+4} przelotów w ciągu godziny.`)),
    p("1.1. Warunki pomiaru","Heading1"), // Last block of chunk one.
    p("Pomiary rozpoczęto przed świtem."),p("Temperatura wynosiła pięć stopni."),
    p("1.1.1. Wiatr","Heading2"),"<w:p/>",p("Wiatr wiał z zachodu."),p("Podmuchy były słabe."),
    p("2. Wyniki","Heading1"),p("Najwięcej ptaków było w pierwszej dolinie."),p("Wynik utrzymał się przez tydzień."),
    p("Podsumowanie"),p("Zaobserwowano wzrost liczebności."),p("Potrzebne są dalsze badania."),
    p("Załącznik"),p("Dane zebrano w maju."),p("Pomiary powtórzono w czerwcu."),
    "<w:p><w:r><w:t>◆ ◇ ◆</w:t></w:r></w:p>",
    "<w:sectPr/>",
  ].join("")
  files["word/document.xml"] = strToU8(strFromU8(files["word/document.xml"]!)
    .replace(/<w:body>.*<\/w:body>/s,"<w:body>"+body+"</w:body>"))
  return zipSync(files)
}

test.skipIf(process.env.ACADEMY_LIVE_P17!=="1")("P17 live structure across chunks",{timeout:300_000},async t=>{
  const {revise,chunks,model} = await livePaper(t,structurePaper())
  const initial = await revise("Wyjustuj tekst","apa7")
  const ids = initial.report.assignments.map((a:{id:string})=>a.id)
  expect(chunks).toEqual([ids.slice(0,64),ids.slice(64)])
  const follow = await revise("Pierwszy akapit po tytułach musi być bez wcięcia.\nAlign only main chapter prose to the right.")
  expect(chunks).toHaveLength(2)
  expect(follow.report.assignments).toEqual(initial.report.assignments)
  const headings = new Map([[0,1],[3,1],[63,2],[66,3],[70,1],[73,1],[76,1]])
  const first = new Set([1,4,64,68,71,74,77])
  console.log(model,chunks.map(c=>c.length),initial.report.unknown.length,"unknown")
  for (const {report,paragraphs} of [initial,follow]) {
    expect(paragraphs).toHaveLength(80)
    for (const [i,p] of paragraphs.entries()) {
      const attr = (tag:string,name="val")=>p.getElementsByTagName("w:"+tag)[0]?.getAttribute("w:"+name)
      const role = report.assignments[i].role
      const level = headings.get(i)
      if (level) {
        expect(role).toBe("heading"+level)
        expect(attr("pStyle")).toBe("Heading"+level)
        if (i===3 || i===70) expect(attr("pageBreakBefore")).toBe("0")
      } else if (i===79) {
        expect(role).toBe("unknown")
        expect(results(report).notices.some(n=>n.includes("Check paragraph formatting in Word"))).toBe(true)
        expect(report.unknown).toContain(ids[i])
        expect(report.rules.some((r:{target:string})=>r.target===ids[i])).toBe(false)
        expect(p.getElementsByTagName("w:pPr")).toHaveLength(0)
        expect(p.getElementsByTagName("w:rPr")).toHaveLength(0)
        expect(p.textContent).toBe("◆ ◇ ◆")
      } else if (i!==67) {
        const section = i<3 ? "introduction" : i<73 ? "body" : i<76 ? "conclusions" : "appendix"
        expect(role,"paragraph "+i).toBe(section)
        expect(report.classification[i]).toMatchObject({section,blockRole:"paragraph"})
        expect(attr("jc")).toBe(report===follow.report && section==="body" ? "right" : "both")
        expect(attr("ind","firstLine")).toBe(report===follow.report && first.has(i) ? "0" : "720")
      }
    }
  }
})
