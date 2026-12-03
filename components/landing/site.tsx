'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Clock3, MapPin, Menu, Moon, ShieldCheck, Sparkles, Table2, Users, X } from 'lucide-react'
import { business } from '@/lib/mock-data'
import { getSupabaseClient } from '@/lib/supabase'
import { PickleballLoader } from '@/components/ui/pickleball-loader'

export function RallyMark(){return <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 52 52" role="presentation"><defs><linearGradient id="rally-gradient" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--brand-pink)"/><stop offset="1" stopColor="var(--brand-violet)"/></linearGradient><filter id="rally-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.5" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g fill="none" stroke="url(#rally-gradient)" strokeWidth="3.2" strokeLinecap="round" filter="url(#rally-glow)"><path d="M10 12c-4 4-4 10 0 14s10 4 14 0L10 12Z"/><path d="m12 27 13 14"/><path d="M42 12c4 4 4 10 0 14s-10 4-14 0l14-14Z"/><path d="M40 27 27 41"/></g><circle cx="26" cy="19" r="8" fill="url(#rally-gradient)" filter="url(#rally-glow)"/><g fill="var(--brand-background)"><circle cx="23" cy="17" r="1.1"/><circle cx="29" cy="17" r="1.1"/><circle cx="26" cy="22" r="1.1"/></g></svg></span>}
export function BrandLink({admin=false}:{admin?:boolean}){return <Link href="/" className="brand" aria-label="RALLY 7 Castillejos home"><RallyMark/><span className="brand-copy"><strong>RALLY <span className="brand-ball" aria-hidden="true"><i/><i/><i/></span> 7</strong><small>{admin?'COURT ADMINISTRATION':'Castillejos, Zambales · Pickleball Court'}</small></span></Link>}
export function SiteNav(){const [open,setOpen]=useState(false);return <header className="site-nav"><div className="nav-inner"><BrandLink/><button type="button" className="menu-toggle" onClick={()=>setOpen(!open)} aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open}>{open?<X/>:<Menu/>}</button><nav className={open?'nav-links is-open':'nav-links'} aria-label="Main navigation"><Link href="/#courts" onClick={()=>setOpen(false)}>The courts</Link><Link href="/#pricing" onClick={()=>setOpen(false)}>Pricing</Link><Link href="/#how-it-works" onClick={()=>setOpen(false)}>How it works</Link><Link href="/#contact" onClick={()=>setOpen(false)}>Find us</Link><Link className="button button-primary nav-cta" href="/book">Book a court <ArrowUpRight size={16}/></Link></nav></div></header>}
function Hero(){return <section className="hero"><div className="hero-image" role="img" aria-label="Lit pickleball courts at night in Castillejos"/><div className="hero-content"><div className="eyebrow"><span/> YOUR NEW FAVORITE RALLY SPOT</div><h1>Serve.<br/><em>Rally.</em> Repeat.</h1><p className="hero-subheading">7 courts. Open until midnight.</p><p>Good games, great people, and a court with your name on it. Find your rhythm in Castillejos.</p><div className="hero-actions"><Link href="/book" className="button button-primary button-large">Reserve a court <ArrowRight size={17}/></Link><a className="text-link" href="#how-it-works">See how it works <ArrowDown size={15}/></a></div><div className="hero-note"><span className="avatar-stack" aria-hidden="true"><i>7</i><i>R</i><i>!</i></span><span><strong>Seven courts. One rally.</strong><small>Your next game starts here</small></span></div></div><div className="hero-index" aria-hidden="true">01 <i/> 07</div></section>}
function QuickFacts(){return <section className="stats-strip" aria-label="Club details"><div><strong>7</strong><span>Pickleball courts</span></div><div><Clock3 aria-hidden="true"/><span>Open daily<br/><b>6 AM to 12 MN</b></span></div><div><Table2 aria-hidden="true"/><span>Gear up<br/><b>Paddle rental available</b></span></div><div><Sparkles aria-hidden="true"/><span>Easy QR payment<br/><b>Simple checkout</b></span></div></section>}
function CourtsSection(){return <section id="courts" className="section court-intro"><div className="section-kicker">CASTILLEJOS, ZAMBALES</div><div className="split-heading"><h2>Seven courts.<br/>Room for <em>one more rally.</em></h2><p>Pickleball under the lights, court time for your crew, and a welcoming spot to play from first serve to late night.</p></div><div className="court-feature"><div className="court-photo" role="img" aria-label="RALLY 7 courts ready for evening play"><div className="court-photo-label"><span>01 / THE COURTS</span><b>Find your flow.</b></div></div><div className="court-details"><span className="mini-label">PICKLEBALL · {business.racketPlayName.toUpperCase()} COURTS</span><h3>All the space<br/>to play your way.</h3><p>Seven courts, paddle rentals, and enough room for the friendly rivalries that make a great game.</p><Link href="/book" className="text-link">Explore the courts <ArrowRight size={15}/></Link><div className="court-detail-foot"><span><MapPin/> {business.address}</span><span>6 AM — 12 MN</span></div></div></div></section>}
type PublicPricing = { id: string; name: string; description: string; price: number; sort_order: number }
function PricingSection(){
  const supabase=getSupabaseClient()
  const [services,setServices]=useState<PublicPricing[]>([])
  const [extras,setExtras]=useState<{paddle_rental_price:number;pickleballs_price:number}|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  useEffect(()=>{
    if(!supabase){setError('Pricing is temporarily unavailable.');setLoading(false);return}
    let active=true
    const load=async()=>{
      const [serviceResult,settingsResult]=await Promise.all([
        supabase.from('services').select('id,name,description,price,sort_order').eq('is_active',true).order('sort_order').order('name'),
        supabase.from('pricing_settings').select('paddle_rental_price,pickleballs_price').eq('id',true).maybeSingle(),
      ])
      if(!active)return
      if(serviceResult.error||settingsResult.error){setError('Pricing is temporarily unavailable. Please try again later.')}
      else{
        setServices((serviceResult.data??[]) as PublicPricing[])
        setExtras(settingsResult.data as {paddle_rental_price:number;pickleballs_price:number}|null)
        setError('')
      }
      setLoading(false)
    }
    void load()
    const channel=supabase.channel('public-pricing')
      .on('postgres_changes',{event:'*',schema:'public',table:'services'},()=>{void load()})
      .on('postgres_changes',{event:'*',schema:'public',table:'pricing_settings'},()=>{void load()})
      .subscribe()
    return()=>{active=false;void supabase.removeChannel(channel)}
  },[supabase])
  const lowestPrice=Math.min(...services.map((item)=>Number(item.price)))
  return <section id="pricing" className="section pricing-section"><div className="section-head"><div><div className="section-kicker">STRAIGHT-UP PRICING</div><h2>Pick your <em>play.</em></h2></div><p>One easy hourly rate, plus extras if you need them. Everything else is just good company.</p></div>{error&&<p className="availability-warning" role="status">{error}</p>}{loading?<PickleballLoader variant="section" message="Loading current pricing…" />:services.length===0&&!error?<div className="availability-state">Pricing is not configured yet.</div>:<div className="price-grid">{services.map((item,index)=><article className={`price-card ${Number(item.price)===lowestPrice?'price-low':''}`} key={item.id}><div className="price-index">0{index+1} / {String(services.length).padStart(2,'0')}</div><h3>{item.name}</h3><p>{item.description}</p><div className="price-line"><strong>₱{Number(item.price).toLocaleString('en-PH')}</strong><small>/ hour</small></div><Link href="/book" aria-label={`Book ${item.name}`}><ArrowUpRight size={15}/></Link></article>)}</div>}{extras&&<p className="pricing-note">Paddle rental ₱{Number(extras.paddle_rental_price).toLocaleString('en-PH')} each per hour <span/> Pickleballs to keep ₱{Number(extras.pickleballs_price).toLocaleString('en-PH')} each</p>}</section>
}
function HowItWorks(){const rows=[{title:'Choose a rate',copy:'Pick the booking type that suits your group.'},{title:'Add your extras',copy:'Set your session length and gear in a few taps.'},{title:'Pick date and time',copy:'Choose any court or select the one you want.'},{title:'Pay by QR',copy:'Review your booking and try the demo checkout.'}];return <section id="how-it-works" className="section steps-section"><div className="section-kicker">NO FUSS. JUST FUN.</div><div className="split-heading"><h2>Four steps.<br/>Then <em>game on.</em></h2><p>Your next match is just a few taps away. Bring a crew, or come meet one.</p></div><div className="steps-grid">{rows.map((row,index)=><article key={row.title}><span>0{index+1}</span><div><h3>{row.title}</h3><p>{row.copy}</p></div>{index===rows.length-1?<Check aria-hidden="true"/>:<ArrowDown aria-hidden="true"/>}</article>)}</div></section>}
function BookingCallout(){return <section className="cta-band"><div><div className="section-kicker">YOUR COURT IS CALLING</div><h2>Ready to <em>rally?</em></h2><p>Pick your time. We&apos;ll take it from there.</p></div><Link href="/book" className="button button-primary button-large">Book a court <ArrowRight size={17}/></Link><div className="cta-orb" aria-hidden="true"/></section>}
function Footer(){return <footer id="contact" className="footer"><div className="footer-top"><BrandLink/><p>Good games happen here.<br/>See you on court.</p><Link href="/book" className="footer-book">Reserve your court <ArrowUpRight size={15}/></Link></div><div className="footer-details"><span><MapPin/> {business.address}</span><span><Clock3/> {business.hours}</span><span><ShieldCheck/> Seven courts · one good time</span><span className="footer-social"><a href="#contact" aria-label="Instagram social link placeholder">Instagram</a><a href="#contact" aria-label="Facebook social link placeholder">Facebook</a></span></div><div className="footer-bottom"><span>© 2026 RALLY 7 · Castillejos, Zambales</span><span>Rates are in Philippine pesos</span><span>Developed by [Your Name]</span><span>Castillejos · Zambales</span></div></footer>}
export function LandingPage(){return <><SiteNav/><main><Hero/><QuickFacts/><CourtsSection/><PricingSection/><HowItWorks/><BookingCallout/></main><Footer/></>}
