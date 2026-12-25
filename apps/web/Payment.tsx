import { useEffect, useState } from "react"
import { ExternalLink } from "lucide-react"
import * as api from "./client.ts"

const price = ([currency,amount]:[string,number]) => (amount/100).toFixed(2)+" "+currency

export function Offer({catalog}:{catalog:api.Catalog|null|undefined}) {
  if (!catalog) return <div className="offer">{catalog===null
    ? "Prices unavailable. You can still preview for free." : "Checking prices…"}</div>
  const options = Object.entries(catalog.prices)
  return <div className="offer">
    <strong>Free formatting, report and watermarked previews.</strong>{" "}
    {options.length ? <>Unlock clean Word and PDF files and 10 follow-up requests for{" "}
      <strong>{options.map(price).join(" or ")}</strong> per document. Stripe test mode only.</>
      : "Checkout is disabled. Downloads and follow-up requests require payment."}
  </div>
}

const notices = {
  locked:"",
  open:"Checkout incomplete. If you cancelled, you can resume the same checkout.",
  pending:"Payment pending. We’ll check automatically. Please don’t pay again.",
  expired:"Checkout expired. You can try again.",
  failed:"Payment failed. You can try again.",
  paid:"Payment confirmed. Updating access…",
  refunded:"Payment refunded. Downloads and changes are locked.",
}

export function Checkout({paid,token,catalog,expiresAt,refresh}:{
  paid:boolean,token:string,catalog:api.Catalog|null|undefined,expiresAt:string,refresh:()=>void
}) {
  const [payment,setPayment] = useState<api.Payment>()
  const [currency,setCurrency] = useState("")
  const [opening,setOpening] = useState(false)
  const [checking,setChecking] = useState(false)
  const [checkoutError,setCheckoutError] = useState("")
  const [issue,setIssue] = useState("")
  const [retry,setRetry] = useState(0)
  const disabled = catalog && !Object.keys(catalog.prices).length
  const status = payment?.status

  useEffect(()=>{
    if (disabled || opening || !catalog) return
    let stale = false
    setChecking(true)
    api.payment(token).then(result=>{
      if (stale) return
      setPayment(result)
      setIssue("")
      if ((result.status==="paid")!==paid) refresh()
    }).catch(()=>{
      if (!stale) setIssue("We couldn’t verify payment. Check again before paying.")
    }).finally(()=>{ if (!stale) setChecking(false) })
    return ()=>{ stale = true }
  },[token,catalog,retry,opening,disabled,refresh,paid])

  useEffect(()=>{
    function check() {
      if (!document.hidden) setRetry(n=>n+1)
    }
    function restore(event:PageTransitionEvent) {
      if (!event.persisted) return
      setOpening(false)
      check()
    }
    window.addEventListener("pageshow",restore)
    document.addEventListener("visibilitychange",check)
    const interval = status==="pending" ? setInterval(check,15000) : undefined
    return ()=>{
      clearInterval(interval)
      window.removeEventListener("pageshow",restore)
      document.removeEventListener("visibilitychange",check)
    }
  },[status])

  if (disabled || paid) return null
  if (!catalog) return <p>{catalog===null ? "Checkout unavailable. Reload to check prices." : "Checking prices…"}</p>

  const options = Object.entries(payment?.prices ?? {})
  const selected = options.find(([key])=>key===currency) ?? options[0]
  const payable = status==="locked" || status==="open" || status==="failed" || status==="expired"
  const tooLate = status!=="open" && Date.parse(expiresAt)-Date.now()<=31*60_000
  async function begin(currency:string) {
    setCheckoutError("")
    setOpening(true)
    try { await api.checkout(token,currency) }
    catch {
      setOpening(false)
      setCheckoutError("We couldn’t open Stripe. If you already paid, check payment before trying again.")
    }
  }
  return <div className="checkout">
    {status && notices[status] && <strong role="status">{notices[status]}</strong>}
    {(issue || (checkoutError && payable)) && <span role="alert">{issue || checkoutError}</span>}
    {selected && payable && (options.length>1
      ? <select aria-label="Currency" value={selected[0]} onChange={e=>setCurrency(e.target.value)}
          disabled={checking || opening}>
          {options.map(option=><option key={option[0]} value={option[0]}>{price(option)}</option>)}
        </select>
      : <strong>{price(selected)}</strong>)}
    <p>Use this browser profile until {new Date(expiresAt).toLocaleString(undefined,
      {dateStyle:"medium",timeStyle:"short"})} (local time). Deletion ends access.</p>
    <p>Stripe test mode. No real charge. For help or refunds, contact{" "}
      {catalog.supportEmail ? <a href={"mailto:"+catalog.supportEmail}>{catalog.supportEmail}</a> : "the sandbox operator"}.
      A full refund ends paid access.</p>
    {selected && payable && (tooLate ? <p>Too little time remains to start checkout.</p> :
      <button className="primary" disabled={checking || opening || !!issue} onClick={()=>begin(selected[0])}>
        {opening ? "Opening Stripe…" : status==="open" ? "Resume checkout" : status==="locked" ? "Unlock with Stripe" : "Try again"}
        <ExternalLink size={16} aria-hidden/>
      </button>)}
    {status!=="refunded" && <button className="quiet" disabled={checking || opening} onClick={()=>setRetry(n=>n+1)}>
      {checking ? "Checking payment…" : "Check payment"}
    </button>}
  </div>
}
