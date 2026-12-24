import { expect, test } from "vitest"
import { Operation, plan } from "@academy/core"
import { AnalysisSession, FakeProvider, offlineProvider } from "@academy/intelligence"

const note = {kind:"note",sourceId:"student",line:1}
const guide = {kind:"guide",sourceId:"guide",blockId:"rule",page:1}
const input = {
  documentId:"thesis",
  blocks:[
    {id:"cover",kind:"paragraph",protected:true,sectionId:"first"},
    {id:"first",kind:"section",protected:true},
    {id:"h1",kind:"paragraph",protected:false},
    {id:"h2",kind:"paragraph",protected:false},
    {id:"h3",kind:"paragraph",protected:false},
    {id:"locked",kind:"paragraph",protected:true},
    {id:"second",kind:"section",protected:false},
  ],
  details:[
    {id:"cover",style:"Title",text:"Study"},
    {id:"first"},
    {id:"h1",style:"Heading1",text:"Discussion"},
    {id:"h2",style:"Heading2",text:"Impact"},
    {id:"h3",style:"Heading3",text:"Details"},
    {id:"locked",style:"Heading1",text:"Protected"},
    {id:"second"},
  ],
}
const options = {schemaVersion:1,documentId:input.documentId,blocks:input.blocks,capabilities:{insertToc:true},conflicts:[]}

test.each([
  {source:note,text:"Please add an editable table of contents."},
  {source:note,text:"Dodaj spis treści"},
  {source:guide,text:"A table of contents is required."},
  {source:guide,text:"Praca musi zawierać spis treści."},
])("P19 derives one document-wide request from $text", async requirement=>{
  const provider = offlineProvider()
  const {rules,assignments,titleStatus} = await new AnalysisSession(provider).analyze({...input,requirements:[requirement]})
  expect(provider.calls.requirements).toBe(0)
  expect(rules).toMatchObject([{target:"first",feature:"insertToc",value:true,source:requirement.source}])
  const ops = plan({...options,rules,assignments,titleStatus})
  expect(ops).toHaveLength(1)
  expect(Operation.parse(ops[0]).toc).toEqual({headings:[{id:"h1",level:1},{id:"h2",level:2},{id:"h3",level:3}],
    manualContents:false,ambiguousTitle:false,titleIds:["cover"]})
  const manual = assignments.map(a=>a.id==="h1" ? {...a,role:"contents"} : a)
  expect(plan({...options,rules,assignments:manual,titleStatus:"review"})[0]!.toc)
    .toMatchObject({manualContents:true,ambiguousTitle:true})
  expect(()=>plan({...options,rules:[{...rules[0],target:"second"}],assignments})).toThrow()
  expect(()=>plan({...options,rules:[{...rules[0],source:{kind:"preset",sourceId:"style",version:"v1"}}],assignments})).toThrow()
})

test("P19 retains generation on unrelated revisions and clears it on a scoped request", async ()=>{
  const session = new AnalysisSession(offlineProvider())
  const initial = await session.analyze(input)
  expect(initial.rules).toEqual([])
  const add = await session.analyze({...input,requirements:[{source:note,text:"Insert a TOC"}]})
  const next = await session.analyze({...input,previousRoles:add.assignments,prior:add.rules,
    requirements:[{source:note,text:"apa7"}]})
  expect(next.rules).toContainEqual(add.rules[0])
  const cancel = await session.analyze({...input,previousRoles:next.assignments,prior:next.rules,
    requirements:[{source:note,text:"Nie dodawaj spisu treści."}]})
  expect(cancel.rules.filter(r=>r.feature==="insertToc")).toMatchObject([{value:false}])
  expect(cancel.rules.some(r=>r.feature==="headingLevel")).toBe(true)
})

test.each([
  {text:"Use MLA",inferred:true,allowed:false},
  {text:"Add a TOC and justify the prose",inferred:true,allowed:false},
  {text:"Use 12 pt",inferred:false,allowed:false},
  {text:"Do not include a table of contents",inferred:false,allowed:false},
  {text:"An optional table of contents may be added",inferred:false,allowed:false},
  {text:"Add a TOC and justify the prose",inferred:false,allowed:true},
])("P19 checks explicit provider evidence %#", async ({text,inferred,allowed})=>{
  const provider = new FakeProvider(r=>{
    if (r.task!=="requirements") return offlineProvider().analyze(r)
    return {warnings:[],proposals:[
      {id:"s1",target:"section",feature:"insertToc",value:true,inferred},
      {id:"s1",target:"headings",feature:"alignment",value:"left"},
    ]}
  })
  const result = await new AnalysisSession(provider).analyze({...input,requirements:[{text,source:guide}]})
  expect(result.rules.some(r=>r.feature==="insertToc")).toBe(allowed)
  expect(result.rules.some(r=>r.feature==="alignment")).toBe(true)
  expect(result.warnings).toHaveLength(allowed ? 0 : 1)
})

test.each([true,false])("P19 reconciles refreshToc=%s with a simultaneous insertion", async value=>{
  const provider = new FakeProvider(r=>{
    if (r.task!=="requirements") return offlineProvider().analyze(r)
    return {warnings:[],proposals:["insertToc","refreshToc"].map(feature=>({
      id:"s1",target:"section",feature,value:feature==="insertToc" || value,
    }))}
  })
  const text = "Add a TOC. " + (value ? "Update fields." : "Disable field updates.")
  const result = await new AnalysisSession(provider).analyze({...input,requirements:[{text,source:note}]})
  expect(result.rules.map(r=>r.feature)).toEqual(value ? ["insertToc"] : [])
  expect(result.warnings).toHaveLength(value ? 0 : 1)
})
