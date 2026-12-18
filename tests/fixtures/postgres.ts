import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"

export function temporaryPostgres() {
  const temp = mkdtempSync("/tmp/academy-api-")
  const data = join(temp,"data")
  const root = join(temp,"private")
  const run = (binary:string, ...args:string[]) => execFileSync(binary, args, { encoding:"utf8" })
  const pg = (...args:string[]) => run("pg_ctl","-D",data,"-l",join(temp,"pg.log"),"-w",...args)
  const sql = (statement:string) =>
    run("psql","-X","-h",temp,"-p","5432","-U","academy","-d","postgres","-Atc",statement).trim()
  const config = { host:temp, port:5432, user:"academy", database:"postgres", ssl:false }
  try {
    run("initdb","-D",data,"-U","academy","--auth-local=trust","--auth-host=reject","--no-locale","-E","UTF8")
    pg("start","-o",`-k ${temp} -h '' -p 5432`)
  } catch (error) {
    rmSync(temp,{recursive:true,force:true})
    throw error
  }
  return {temp,root,config,sql,pg,stop() {
    pg("stop","-m","fast")
    rmSync(temp,{recursive:true,force:true})
  }}
}
