import type { Pool, PoolClient } from "pg"

// Integer nanodollars throughout. Rates are nanodollars per token.
export type Pricing = {version:string,input:number,cached:number,output:number,write?:number}
export type Limits = {revision?:number,document?:number,daily?:number}
type Tokens = {input:number,cached:number,output:number}
type Entry = {step:string,kind:"local"|"offline"|"cache"|"openai",model?:string,
  pricing?:Pricing,reserve?:number,limits?:Limits}

export async function beginStep(db:PoolClient,lease:string,entry:Entry,mode:string) {
  const {step,kind,model,pricing,limits={},reserve=0} = entry
  const paid = kind==="openai"
  // Serialize budget checks and reservations, never the network operation.
  if (paid) await db.query("SELECT pg_advisory_xact_lock(780016)")
  const job = (await db.query(`
    SELECT r.id,r.session_id,r.attempts,(clock_timestamp() AT TIME ZONE 'UTC')::date::text AS day
    FROM revisions r JOIN sessions s ON s.id=r.session_id
    WHERE lease=$1 AND lease_until>clock_timestamp() AND NOT revoked AND expires_at>clock_timestamp()
      AND (r.parent_id IS NULL OR paid_order(s.id,$2))
    FOR UPDATE OF s,r`,[lease,mode])).rows[0]
  if (!job) throw Error("Unavailable")
  let blocked = false
  if (paid && Object.keys(limits).length) {
    const spent = (await db.query(`
      SELECT (SELECT sum(cost+reserved) FROM usage_days WHERE day=$1) AS daily,
        (SELECT sum(cost+reserved) FROM usage_days WHERE session_id=$2) AS document,
        (SELECT sum(coalesce(cost,0)+reserved) FROM usage_steps WHERE revision_id=$3) AS revision,
        EXISTS(SELECT FROM usage_days WHERE day=$1 AND unpriced) AS daily_unknown,
        EXISTS(SELECT FROM usage_days WHERE session_id=$2 AND unpriced) AS document_unknown,
        EXISTS(SELECT FROM usage_steps WHERE revision_id=$3 AND kind='openai'
          AND cost IS NULL AND pricing IS NULL) AS revision_unknown`,
      [job.day,job.session_id,job.id])).rows[0]
    blocked = !pricing || Object.entries(limits).some(([scope,limit])=>spent[scope+"_unknown"] ||
      Number(spent[scope])+reserve>limit)
  }
  const charge = paid && !blocked
  const held = charge ? reserve : 0
  const id = (await db.query(`
    INSERT INTO usage_steps(revision_id,attempt,step,kind,model,pricing,outcome,reserved,cost)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [job.id,job.attempts,step,kind,model,pricing,blocked?"blocked":"pending",held,charge?null:0])).rows[0].id
  const daily = (await db.query(`
    INSERT INTO usage_days(day,session_id,calls,unknown_calls,reserved,unpriced) VALUES($1,$2,$3,$3,$4,$5)
    ON CONFLICT(day,session_id) DO UPDATE SET calls=usage_days.calls+$3,
      unknown_calls=usage_days.unknown_calls+$3,reserved=usage_days.reserved+$4,
      unpriced=usage_days.unpriced OR $5 RETURNING id`,
    [job.day,job.session_id,Number(charge),held,charge && !pricing])).rows[0].id
  return {id,daily,blocked,held,pricing,paid}
}

export async function finishStep(db:PoolClient,ticket:Awaited<ReturnType<typeof beginStep>>,
  ok:boolean,tokens?:Tokens & {writes?:number}) {
  const {id,daily,held,pricing,paid} = ticket
  const writes = tokens?.writes??0
  const cost = !paid ? 0 : pricing && tokens ?
    (tokens.input-tokens.cached-writes)*pricing.input+tokens.cached*pricing.cached+
    writes*(pricing.write??pricing.input)+tokens.output*pricing.output : null
  const release = cost===null ? 0 : held
  // Detailed rows can disappear during a call. Still settle its anonymous daily total.
  if (paid) await db.query(`
    UPDATE usage_days SET input=input+$2,cached=cached+$3,output=output+$4,
      cost=cost+$5,reserved=reserved-$6,unknown_calls=unknown_calls-$7,cache_writes=cache_writes+$8 WHERE id=$1`,
    [daily,tokens?.input??0,tokens?.cached??0,tokens?.output??0,cost??0,release,Number(cost!==null),writes])
  await db.query(`
    UPDATE usage_steps SET outcome=$2,input=$3,cached=$4,output=$5,cost=$6,reserved=reserved-$7,cache_writes=$8
    WHERE id=$1 AND outcome='pending'`,
    [id,ok?"success":"failed",tokens?.input,tokens?.cached,tokens?.output,cost,release,tokens?writes:null])
}

export type Totals = Tokens & {writes:number,cost:number,reserved:number,calls:number,unknown:number}
type Step = {step:string,attempt:number,started:string,kind:Entry["kind"],outcome:string,
  model:string|null,pricing:Pricing|null,input:number|null,cached:number|null,writes:number|null,output:number|null,
  cost:number|null,reserved:number}
type Revision = {id:string,state:string,current:boolean,initial:boolean,attempts:number,steps:Step[]}
function summarize(steps:Step[]):Totals {
  const total = {input:0,cached:0,writes:0,output:0,calls:0,unknown:0,cost:0,reserved:0}
  for (const step of steps) {
    if (step.kind!=="openai" || step.outcome==="blocked") continue
    total.calls++
    if (step.cost===null) total.unknown++
    for (const key of ["input","cached","writes","output","cost","reserved"] as const) total[key]+=step[key]??0
  }
  return total
}

export async function usageReport(db:Pool,jobId?:string) {
  const days = (await db.query<Totals & {day:string,documents:number}>(`
    SELECT day::text,count(*)::int AS documents,sum(calls)::int AS calls,
      sum(unknown_calls)::int AS unknown,sum(input)::float8 AS input,sum(cached)::float8 AS cached,
      sum(cache_writes)::float8 AS writes,sum(output)::float8 AS output,sum(cost)::float8 AS cost,sum(reserved)::float8 AS reserved
    FROM usage_days WHERE day >= (now() AT TIME ZONE 'UTC')::date-29
    GROUP BY day ORDER BY day DESC`)).rows
  if (!jobId) return {days}
  const revisions = (await db.query<Revision>(`
    SELECT r.id,r.state,r.attempts,r.id IS NOT DISTINCT FROM s.current_id AS current,r.parent_id IS NULL AS initial,
      coalesce(json_agg(json_build_object('step',u.step,'attempt',u.attempt,'started',u.started,
        'kind',u.kind,'model',u.model,'pricing',u.pricing,'outcome',
        CASE WHEN u.outcome='pending' AND (u.attempt<r.attempts OR r.lease IS NULL
          OR r.lease_until<=clock_timestamp()) THEN 'interrupted' ELSE u.outcome END,'input',u.input,
        'cached',u.cached,'writes',u.cache_writes,'output',u.output,'cost',u.cost,'reserved',u.reserved)
        ORDER BY u.id) FILTER(WHERE u.id IS NOT NULL),'[]') AS steps
    FROM revisions target JOIN sessions s ON s.id=target.session_id
    JOIN revisions r ON r.session_id=s.id LEFT JOIN usage_steps u ON u.revision_id=r.id
    WHERE target.id=$1 AND NOT revoked AND expires_at>clock_timestamp()
    GROUP BY r.id,s.current_id ORDER BY r.created_at,r.id`,[jobId])).rows
  if (!revisions.length) throw Error("Unavailable")
  const all = revisions.flatMap(r=>r.steps)
  const byTask = (["structure","requirements","resolve"] as const).map(step=>({
    step,total:summarize(all.filter(s=>s.step===step)),
  })).filter(group=>group.total.calls>0)
  return {days,total:summarize(all),byTask,
    revisions:revisions.map(r=>({...r,total:summarize(r.steps),
      missing:r.attempts>new Set(r.steps.map(s=>s.attempt)).size}))}
}
