// Student-paper review guidance. This data is never converted into operations.
// Section references point to APA 7 and the Polish adaptation respectively.
export function apaReview(id:"apa7"|"apa7-pl") {
  const pl = id==="apa7-pl"
  const sources = [
    {label:"APA student paper checklist",url:"https://apastyle.apa.org/instructional-aids/publication-manual-formatting-checklist.pdf"},
    {label:"APA reference examples",url:"https://apastyle.apa.org/style-grammar-guidelines/references/examples"},
    {label:"APA student paper setup",url:"https://apastyle.apa.org/instructional-aids/student-paper-setup-guide.pdf"},
  ]
  if (pl) sources.unshift({label:"Polish adaptation · Skimina et al. (2022)",url:"https://apa7.liberilibri.pl/"})
  const checks = {
    "Page setup and order · APA ch. 2": [
      "Check the upper-right header for automatic consecutive numbers starting at 1 on the title page. Student papers normally omit a running head.",
      pl ? "Check 25 mm margins and the paper size required by your institution. Disable automatic hyphenation (Polish guide, Appendix B)." :
        "Check US Letter paper, 1 inch margins and no automatic hyphenation. Keep an uneven right edge.",
      "Verify protected sections and landscape pages separately. Keep the assigned length and remove extra blank paragraphs.",
      "Start the title page, abstract if required, main text, references, collected endnotes, each end table, each end figure and each appendix on fresh pages in that order.",
      "Check the same readable type throughout, including headings and page numbers. Alternatives to our 12 pt Times New Roman default include 11 pt Arial, Calibri or Georgia. Code, notes and figure labels may need different type.",
      "Check double spacing including headings, quotations, captions and references. Review exceptions for tables, figure artwork, footnotes and displayed math.",
    ],
    "Title, abstract and keywords · APA ch. 2": [
      "Center the bold paper title three or four lines below the top. Keep it specific and concise. Leave a blank double-spaced line before the byline.",
      "Center the full author names, department and institution, course number and name, instructor and local due date on separate double-spaced lines. Omit credentials.",
      "Check assignment requirements for an abstract. Center its bold label above one unindented paragraph. Summarize the question, method, results and implications within the assigned length.",
      "If requested, indent the keyword line, italicize its label and separate the terms with commas. Check spelling and order.",
      "For professional submissions check journal instructions, author affiliations, author note, ORCID, disclosures, correspondence and running head separately.",
    ],
    "Headings and sections · APA ch. 2, PL ch. 1": [
      "Repeat the centered bold paper title at the start of the text. The opening paragraphs normally need no Introduction heading.",
      "Use heading levels in sequence without numbering or blank spacer lines. Center and bold major section labels. Check for headings stranded at page breaks.",
      "Levels 1–3 start new paragraphs of text. Use centered bold, left bold and left bold italic respectively. Check any inherited italics or underlines.",
      "Levels 4 and 5 are indented, bold and run into the paragraph after a period. Italicize level 5 as well.",
      pl ? "Use Polish sentence capitalization for headings and titles, preserving proper names." :
        "Use title case for headings, paper titles and table and figure titles. Capitalize major words and the opening word after a colon.",
      "Give each appendix a label and title on separate centered bold lines. Letter multiple appendices in mention order. Prefix their table and figure numbers with the appendix letter.",
    ],
    "Quotations and notes · APA ch. 2, 8, PL ch. 1–2": [
      pl ? "Use Polish quotation marks „…” for short quotations and an appropriate inner pair. Use s. for page locators." :
        "Use double quotation marks for short quotations and single marks for quotations inside them. Use p. or pp. for page locators.",
      "For 40 or more words use a separate double-spaced block without surrounding quotation marks. Indent the block one tab. Place a closing parenthetical citation after the final punctuation.",
      pl ? "Indent the first line of later paragraphs within a block quotation by half a tab more (PL 2)." :
        "Indent the first line of later paragraphs in the same block quotation an additional half inch.",
      "Check exact wording, omissions, bracketed additions, emphasis, author, year and page or alternative locator. Retain verse and original paragraph boundaries.",
      "Use sequential superscript note markers. Check content and attribution notes, placement at page foot or on a separate notes page, and permissions for reused material.",
      pl ? "Check double spacing in footnotes and the placement of markers under Polish punctuation conventions." :
        "Use consistent word-processor footnote defaults or double-space notes collected after the references.",
    ],
    "Tables and figures · APA ch. 7, PL ch. 7": [
      "Mention each item in the text, number tables and figures independently in first-use order and place each near its first mention or after the references. Avoid duplicated results.",
      pl ? "Use bold Tabela or Rysunek and its number, then an italic title on a new line above the item. Omit terminal periods." :
        "Set the label and number in bold above a separate italic title. Left-align both lines above the table or figure.",
      "Check column labels, stub, units, decimal precision and spanning headers. Align headings at the top and center them. Left-align row labels. Prefer centered values unless longer text needs left alignment.",
      "Use only necessary horizontal rules. Check multi-page headers, continuation labels, merged cells and column totals. Cells can use single, 1.5 or double spacing.",
      "Check figure clarity, legend, units, scale, axes, contrast, alternative text and legibility at final size. Prefer sans serif labels around 8–14 pt inside figures.",
      (pl ? "Start a general note with italic Adnotacja." : "Start a general note with italic Note.") +
        " Below the item, explain abbreviations and credits, then specific notes keyed by superscript letters and probability notes keyed by symbols. Check permissions.",
    ],
    "Citations · APA ch. 8, PL ch. 2": [
      "Credit paraphrases, data and quotations. Match author spellings and years in both directions between citations and references. Do not list private communications as recoverable sources.",
      pl ? "For two authors use i. For three or more, use the first surname and i in. from the first citation unless ambiguous." :
        "For two authors use and in narrative text and & in parentheses. For three or more use the first surname and et al. unless ambiguous.",
      "Check group names and abbreviations, missing authors or dates, translated or republished dates and secondary citations. List only the consulted source for indirect citations.",
      "Order grouped citations alphabetically and separate different authors with semicolons. Order the same authors’ dates chronologically. Distinguish same-year works with letters and ambiguous names with initials or additional surnames.",
    ],
    "Reference list · APA ch. 9–10, PL ch. 8": [
      (pl ? "Use the label Bibliografia." : "Use the label References.") +
        " Start a fresh page with the label centered and bold. Double-space entries, use a hanging indent and remove bullets and numbering.",
      "Check alphabetical ordering, single-author before shared authorship for the same first author, coauthor order, date order for identical authors and letter suffixes for same-year titles.",
      "Invert personal names and separate initials with spaces. List up to 20 authors. For 21 or more, include the first 19, " +
        (pl ? "a bracketed ellipsis […]" : "an unbracketed ellipsis") + " and the last author.",
      pl ? "Separate authors with commas without an ampersand. Check Polish editor, translator, edition and page abbreviations such as red., tłum. and s." :
        "Use an ampersand before the final author in a list of 2–20. Check editor, translator, edition, volume and page designations.",
      "Verify author, date, title and source against each work. Check replacements for missing data, bracketed descriptions, editions, translations and original dates.",
      "Use sentence case for work titles, italicize standalone works and preserve periodical capitalization. For articles check italic journal and volume, issue in parentheses, page range or article number.",
      "For books check the publisher without its city. For chapters include editors, book title and page range. Check theses, proceedings, reports, datasets, software, websites and audiovisual sources against their specific examples.",
      "Prefer a DOI as an https://doi.org/ link. Check when a URL or retrieval date is needed, avoid private database links and omit final punctuation after links.",
    ],
    "Source types · APA ch. 10–11, PL ch. 8": [
      "Use the work’s actual type even when accessed online. For magazine and newspaper items verify the full publication date, periodical name and pages or link.",
      "For reports identify the responsible organization and any report number. Omit a publisher identical to the author. Check editions and volume or entry details for reference works.",
      "Distinguish a presentation, poster or symposium from published proceedings. Check event dates, format, event name, location and any online record.",
      "For unpublished theses check the degree type, unpublished status and awarding institution. For archived theses add the repository, publication number if available and stable link.",
      pl ? "Use w druku for accepted undated works. For submitted manuscripts check the year written and bracketed status. For undated web text use b.d. and give the retrieval date." :
        "Distinguish in press, submitted, unpublished and preprint works. Use n.d. for missing dates. Include retrieval dates for changing, unarchived works.",
      "For data, software and assessments verify creators, year, title, version, resource type, distributor and persistent identifier. Distinguish the instrument from its manual.",
      "For recordings, broadcasts, films and episodes verify contributor roles, date, title, medium, parent series, producer or platform and retrieval link.",
      "For social media verify author, handle, date, text or title, media description, platform and URL. For websites identify the specific page and omit a site name identical to its author.",
      "For legal materials check the jurisdiction, case or instrument name, reporter or code, section, court, year and official locator using the applicable legal citation style.",
    ],
    "Research reporting and publication · APA ch. 1, 3, 12": [
      "Check attribution, permissions, consent, de-identification, conflicts of interest, funding, contributions, data availability and any required ethics statement with the authors.",
      "For quantitative research check design, hypotheses, sampling and exclusions, measurements, missing data, analyses, uncertainty and limitations against the relevant reporting checklist.",
      "For qualitative work review the approach, context, researcher perspective, participant selection, data collection, analysis and support for interpretations. For mixed methods check how the strands are linked.",
      "Before journal submission check the venue’s anonymity, word limits, files, figure resolution, supplements, permissions and proof requirements. Keep identifying material out of masked copies.",
    ],
    "Writing and mechanics · APA ch. 4–6, PL ch. 3–6": [
      "Review continuity, transitions, paragraph length, concise language, precise comparisons, parallel structure, tense, voice, pronoun references and agreement. Respect self-identification and use specific, inclusive descriptions.",
      pl ? "Check Polish commas, quotation punctuation, dashes, capitalization after colons, journal names and test names. Use Polish abbreviation forms and nonbreaking spaces where required." :
        "Check US spelling, dictionary hyphenation, the serial comma, one space after sentences, quotation punctuation, colons, dashes, slashes, parentheses and brackets.",
      "Define unfamiliar abbreviations on first use and independently in abstracts and visuals. Check units, Latin abbreviations, plurals and italic treatment of key terms, examples and statistical symbols.",
      "Usually spell out numbers below ten. Check numerals for measures, statistics, dates, scales and numbered series. Rephrase numbers at sentence starts. Keep units and rounding consistent.",
      pl ? "Use a decimal comma and leading zero for fractions. Group integers of five or more digits with nonbreaking spaces where appropriate." :
        "Use a decimal point. Omit the leading zero for statistics that cannot exceed one. Check thousands separators and exceptions.",
      "Check sample sizes, degrees of freedom, test statistics, exact probabilities, effect sizes and confidence intervals. Check italic Latin variables, upright Greek symbols, indices, operators, equation punctuation and right-aligned equation numbers.",
      "Use parallel list items. Use parenthesized letters in running text, numbers for ordered steps and bullets for unordered groups. Check capitalization and punctuation for sentences versus fragments.",
    ],
  }
  return {id,version:"v2",sources,checks}
}
