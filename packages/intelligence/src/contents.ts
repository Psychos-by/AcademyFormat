// Treat a whole, unambiguous instruction as local shorthand. Mixed prose
// requires a provider decision plus evidence in the cited segment itself.
const english = /(?:please )?(?:add|insert|generate|create|include|provide|make|i need|i want|(?:the )?(?:thesis|paper|document|work) (?:must|shall|should) (?:include|contain|have)) (?:(?:a|an|the) )?(?:(?:automatic|editable|word|dynamic|missing) ){0,3}(?:table of contents|toc)(?: if missing)?/
const polish = /(?:prosze )?(?:dodaj|wstaw|wygeneruj|utworz|stworz|uwzglednij|zamiesc|(?:po)?prosze o|praca (?:musi|powinna) zawierac|nalezy (?:dodac|wstawic|zamiescic)) (?:(?:automatyczny|edytowalny|brakujacy) ){0,2}spis tresci/
const required = /(?:a |the )?(?:table of contents|toc):? (?:(?:is )?(?:required|mandatory)|must be included)|spis tresci:? (?:jest )?(?:wymagany|obowiazkowy)|(?:wymagany|obowiazkowy) (?:jest )?spis tresci/
const omit = /^(?:(?:please )?(?:do not add|don't add|omit|remove|skip|no) (?:a |the )?(?:table of contents|toc)|(?:nie dodawaj|nie wstawiaj|pomin|usun|bez) spis(?:u)? tresci)$/
const request = new RegExp(`\\b(?:${english.source}|${polish.source}|${required.source})\\b`)

export function contentsRequest(normalized:string) {
  const phrase = normalized.replace(/\s+/g," ").replace(/[.!]$/,"")
  if (request.exec(phrase)?.[0]===phrase) return true
  if (omit.test(phrase)) return false
}

export function permitsContents(text:string,insert:boolean) {
  const subject = /\b(?:table of contents|toc|spis(?:u|ie|em)? tresci)\b/
  const contrary = /\b(?:never|not|no|don't|don’t|optional|example|omit|skip|remove|without|nie|bez|usun|pomin|opcjonaln\w*|przyklad\w*)\b/
  const normalized = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replaceAll("ł","l").replace(/\s+/g," ")
  if (!insert) return subject.test(normalized)
  return normalized.split(/[.!?;]/).some(s=>request.test(s) && !contrary.test(s))
}
