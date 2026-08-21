import http from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import Razorpay from "razorpay";

const ROOT=dirname(fileURLToPath(import.meta.url));
const PORT=Number(process.env.PORT||4173);
const RAZORPAY_KEY_ID=process.env.RAZORPAY_KEY_ID||"";
const RAZORPAY_KEY_SECRET=process.env.RAZORPAY_KEY_SECRET||"";
const RAZORPAY_WEBHOOK_SECRET=process.env.RAZORPAY_WEBHOOK_SECRET||"";
const PAYMENT_CURRENCY=(process.env.PAYMENT_CURRENCY||"USD").toUpperCase();
const razorpay=RAZORPAY_KEY_ID&&RAZORPAY_KEY_SECRET?new Razorpay({key_id:RAZORPAY_KEY_ID,key_secret:RAZORPAY_KEY_SECRET}):null;
const MIME={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8"};

mkdirSync(join(ROOT,".data"),{recursive:true});
const db=new DatabaseSync(join(ROOT,".data","tophuman.db"));
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS payment_orders(
    order_id TEXT PRIMARY KEY,
    profile_json TEXT NOT NULL,
    amount_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',
    payment_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    paid_at TEXT
  );
  CREATE TABLE IF NOT EXISTS humans(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity TEXT NOT NULL,
    display_name TEXT NOT NULL,
    link_url TEXT,
    platform TEXT NOT NULL,
    location TEXT,
    description TEXT,
    image_url TEXT,
    bid_minor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    payment_id TEXT NOT NULL UNIQUE,
    order_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(order_id) REFERENCES payment_orders(order_id)
  );
  CREATE INDEX IF NOT EXISTS humans_rank ON humans(bid_minor DESC,created_at DESC);
`);

const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,`http://${req.headers.host||`localhost:${PORT}`}`);
    if(req.method==="GET"&&url.pathname==="/api/leaderboard")return handleLeaderboard(res);
    if(req.method==="GET"&&url.pathname==="/api/metadata")return await handleMetadata(url,res);
    if(req.method==="POST"&&(url.pathname==="/api/create-order"||url.pathname==="/api/checkout"))return await handleCheckout(req,res);
    if(req.method==="POST"&&(url.pathname==="/api/verify-payment"||url.pathname==="/api/razorpay/verify"))return await handleRazorpayVerification(req,res);
    if(req.method==="POST"&&url.pathname==="/api/razorpay/webhook")return await handleRazorpayWebhook(req,res);
    if(req.method!=="GET")return json(res,405,{error:"Method not allowed"});
    return await serveStatic(url.pathname,res);
  }catch(error){console.error(error);json(res,500,{error:error.message||"Something went wrong"})}
});

function handleLeaderboard(res){
  const rows=db.prepare(`SELECT id,identity,display_name,link_url,platform,location,description,image_url,bid_minor,currency,created_at FROM humans ORDER BY bid_minor DESC,created_at DESC LIMIT 100`).all();
  const entries=rows.map(publicHuman),linked=entries.filter(entry=>entry.linkUrl).length;
  json(res,200,{entries,stats:{paid:entries.length,linked,topBid:entries[0]?.amount||0,currency:PAYMENT_CURRENCY},nextBid:(entries[0]?.amount||0)+1,paymentsConfigured:Boolean(razorpay)});
}

async function handleMetadata(url,res){
  const raw=url.searchParams.get("url");if(!raw)return json(res,400,{error:"A website URL is required"});
  try{
    const fetched=await fetchPublicHtml(raw),html=fetched.html,finalUrl=fetched.url,person=extractPerson(html);
    const title=person?.name||metaName(html,"author")||meta(html,"og:title")||meta(html,"twitter:title")||tagText(html,"title")||new URL(finalUrl).hostname;
    const description=person?.description||meta(html,"og:description")||meta(html,"twitter:description")||metaName(html,"description")||"";
    const personImage=typeof person?.image==="string"?person.image:person?.image?.url;
    const image=absoluteUrl(personImage||meta(html,"og:image")||meta(html,"twitter:image"),finalUrl);
    const favicon=absoluteUrl(linkHref(html,/\b(?:shortcut\s+icon|icon|apple-touch-icon)\b/i)||"/favicon.ico",finalUrl);
    json(res,200,{url:finalUrl,title:decode(title).slice(0,120),description:decode(description).slice(0,300),location:decode(personLocation(person)).slice(0,80),image,favicon});
  }catch(error){json(res,422,{error:error.message||"This website could not be read"})}
}

async function handleCheckout(req,res){
  let profile;
  try{profile=validateProfile(await readJson(req))}catch(error){return json(res,400,{error:error.message||"Invalid order request"})}
  const nextBid=getNextBid();
  if(profile.amount<nextBid)return json(res,409,{error:`The top bid moved. Bid at least ${formatMoney(nextBid,PAYMENT_CURRENCY)}.`,nextBid});
  if(!razorpay)return json(res,503,{error:"Payments are not configured yet. Add Razorpay test keys to accept real humans.",code:"PAYMENTS_NOT_CONFIGURED"});
  let order;
  try{order=await razorpay.orders.create({amount:profile.amountMinor,currency:PAYMENT_CURRENCY,receipt:`th_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`,notes:{identity:profile.identity.slice(0,250),name:profile.name,platform:profile.platform,link:(profile.linkUrl||"").slice(0,250)}})}
  catch(error){const status=Number(error.statusCode||error.status||error.error?.statusCode);return json(res,status===401?401:500,{error:status===401?"Razorpay authentication failed. Check the server credentials.":"Razorpay could not create the order. Try again."})}
  db.prepare(`INSERT INTO payment_orders(order_id,profile_json,amount_minor,currency) VALUES(?,?,?,?)`).run(order.id,JSON.stringify(profile),order.amount,order.currency);
  json(res,200,{provider:"razorpay",key_id:RAZORPAY_KEY_ID,order_id:order.id,amount:order.amount,currency:order.currency,name:profile.name,description:"One-time Top Human leaderboard placement"});
}

async function handleRazorpayVerification(req,res){
  if(!razorpay)return json(res,503,{error:"Razorpay is not configured"});
  const body=await readJson(req),orderId=String(body.razorpay_order_id||""),paymentId=String(body.razorpay_payment_id||""),signature=String(body.razorpay_signature||"");
  if(!/^order_/.test(orderId)||!/^pay_/.test(paymentId)||!/^[a-f0-9]{64}$/i.test(signature))return json(res,400,{error:"Invalid Razorpay response"});
  const expected=createHmac("sha256",RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");if(!secureEqualHex(expected,signature))return json(res,400,{error:"Payment signature verification failed"});
  const localOrder=db.prepare(`SELECT * FROM payment_orders WHERE order_id=?`).get(orderId);if(!localOrder)return json(res,404,{error:"Payment order was not found"});
  const [order,payment]=await Promise.all([razorpay.orders.fetch(orderId),razorpay.payments.fetch(paymentId)]);if(payment.order_id!==order.id||Number(order.amount)!==Number(localOrder.amount_minor))return json(res,400,{error:"Payment does not match this order"});
  let confirmed=payment;if(payment.status==="authorized")confirmed=await razorpay.payments.capture(paymentId,order.amount,order.currency);if(confirmed.status!=="captured")return json(res,409,{error:"Payment has not been captured yet"});
  json(res,200,{paid:true,profile:finalizePaidOrder(orderId,paymentId)});
}

async function handleRazorpayWebhook(req,res){
  const raw=await readRaw(req,1_000_000),signature=String(req.headers["x-razorpay-signature"]||"");if(!RAZORPAY_WEBHOOK_SECRET)return json(res,503,{error:"Webhook secret is not configured"});
  const expected=createHmac("sha256",RAZORPAY_WEBHOOK_SECRET).update(raw).digest("hex");if(!secureEqualHex(expected,signature))return json(res,401,{error:"Invalid webhook signature"});
  const event=JSON.parse(raw);if(event.event==="payment.captured"){const payment=event.payload?.payment?.entity;if(payment?.order_id&&payment?.id){try{finalizePaidOrder(payment.order_id,payment.id)}catch(error){console.error("Webhook fulfillment:",error.message)}}}
  json(res,200,{received:true});
}

function finalizePaidOrder(orderId,paymentId){
  const existing=db.prepare(`SELECT * FROM humans WHERE payment_id=?`).get(paymentId);if(existing)return publicHuman(existing);
  const order=db.prepare(`SELECT * FROM payment_orders WHERE order_id=?`).get(orderId);if(!order)throw new Error("Unknown paid order");
  const profile=JSON.parse(order.profile_json),image=profile.metadata?.image||profile.metadata?.favicon||"";
  db.exec("BEGIN IMMEDIATE");
  try{
    db.prepare(`INSERT INTO humans(identity,display_name,link_url,platform,location,description,image_url,bid_minor,currency,payment_id,order_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(profile.identity,profile.name,profile.linkUrl||null,profile.platform,profile.location||null,profile.proof||null,image||null,order.amount_minor,order.currency,paymentId,orderId);
    db.prepare(`UPDATE payment_orders SET status='paid',payment_id=?,paid_at=CURRENT_TIMESTAMP WHERE order_id=?`).run(paymentId,orderId);db.exec("COMMIT");
  }catch(error){db.exec("ROLLBACK");throw error}
  return publicHuman(db.prepare(`SELECT * FROM humans WHERE payment_id=?`).get(paymentId));
}

function validateProfile(body){
  const text=(value,max)=>String(value||"").trim().slice(0,max),identity=normalizeIdentity(text(body.identity,240));
  const amountMinor=Number(body.amount),profile={identity:identity.raw,name:text(body.name,60)||identity.suggestedName,linkUrl:identity.linkUrl,platform:identity.platform,location:text(body.location,60),proof:text(body.proof,160),metadata:body.metadata&&typeof body.metadata==="object"?body.metadata:{},amountMinor,amount:amountMinor/100};
  if(!profile.identity||!profile.name)throw new Error("A public identity and display name are required");if(!Number.isSafeInteger(amountMinor)||amountMinor<100||amountMinor>100_000_000)throw new Error("Amount must be at least 100 paise");return profile;
}

function normalizeIdentity(value){
  const raw=value.trim();if(!raw)return{raw:"",linkUrl:"",platform:"name",suggestedName:""};
  if(/^@[\w.]{1,30}$/.test(raw)){const handle=raw.slice(1);return{raw,linkUrl:`https://x.com/${handle}`,platform:"X",suggestedName:raw}}
  const prefixed=raw.match(/^(x|twitter|ig|instagram|linkedin):\s*@?([\w.-]+)$/i);
  if(prefixed){
    const type=prefixed[1].toLowerCase(),handle=prefixed[2];
    if(type==="ig"||type==="instagram")return{raw,linkUrl:`https://instagram.com/${handle}`,platform:"Instagram",suggestedName:`@${handle}`};
    if(type==="linkedin")return{raw,linkUrl:`https://linkedin.com/in/${handle}`,platform:"LinkedIn",suggestedName:handle.replaceAll("-"," ")};
    return{raw,linkUrl:`https://x.com/${handle}`,platform:"X",suggestedName:`@${handle}`};
  }
  const looksUrl=/^(https?:\/\/|www\.)/i.test(raw)||(!raw.includes(" ")&&raw.includes("."));if(!looksUrl)return{raw,linkUrl:"",platform:"name",suggestedName:raw};
  const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw.replace(/^www\./i,"")}`);if(!["http:","https:"].includes(url.protocol))throw new Error("Only public http(s) links are supported");
  const host=url.hostname.toLowerCase().replace(/^www\./,""),parts=url.pathname.split("/").filter(Boolean),handle=parts.at(-1)||host;
  if(host==="x.com"||host==="twitter.com")return{raw,linkUrl:url.href,platform:"X",suggestedName:`@${handle}`};
  if(host==="instagram.com")return{raw,linkUrl:url.href,platform:"Instagram",suggestedName:`@${handle}`};
  if(host==="linkedin.com")return{raw,linkUrl:url.href,platform:"LinkedIn",suggestedName:decodeURIComponent(handle).replaceAll("-"," ")};
  return{raw,linkUrl:url.href,platform:"Website",suggestedName:host};
}

function publicHuman(row){return{id:Number(row.id),identity:row.identity,name:row.display_name,linkUrl:row.link_url||"",platform:row.platform,location:row.location||"",proof:row.description||"",image:row.image_url||"",amount:Number(row.bid_minor)/100,currency:row.currency,createdAt:`${row.created_at.replace(" ","T")}Z`}}
function getNextBid(){const row=db.prepare(`SELECT bid_minor FROM humans ORDER BY bid_minor DESC,created_at DESC LIMIT 1`).get();return row?Math.floor(Number(row.bid_minor)/100)+1:1}
function formatMoney(amount,currency){return new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(amount)}

async function fetchPublicHtml(input){let current=new URL(/^https?:\/\//i.test(input)?input:`https://${input}`);for(let redirects=0;redirects<4;redirects++){await assertPublicUrl(current);const response=await fetch(current,{redirect:"manual",headers:{"user-agent":"TopHumanMetadataBot/1.0 (+https://tophuman.lol)",accept:"text/html,application/xhtml+xml"},signal:AbortSignal.timeout(7000)});if(response.status>=300&&response.status<400&&response.headers.get("location")){current=new URL(response.headers.get("location"),current);continue}if(!response.ok)throw new Error(`Website responded with ${response.status}`);const type=response.headers.get("content-type")||"";if(!type.includes("text/html")&&!type.includes("application/xhtml+xml"))throw new Error("That URL is not an HTML website");return{html:await limitedText(response,1_000_000),url:current.href}}throw new Error("The website redirected too many times")}
async function assertPublicUrl(url){if(!["http:","https:"].includes(url.protocol)||url.username||url.password)throw new Error("Enter a public http(s) website");const host=url.hostname.toLowerCase();if(host==="localhost"||host.endsWith(".local"))throw new Error("Local websites cannot be imported");const records=isIP(host)?[{address:host}]:await lookup(host,{all:true});if(!records.length||records.some(({address})=>isPrivateAddress(address)))throw new Error("Private network addresses cannot be imported")}
function isPrivateAddress(address){if(address.includes(":")){const value=address.toLowerCase();return value==="::1"||value.startsWith("fc")||value.startsWith("fd")||/^fe[89ab]/.test(value)||value.startsWith("::ffff:127.")||value.startsWith("::ffff:10.")||value.startsWith("::ffff:192.168.")}const[a,b]=address.split(".").map(Number);return a===10||a===127||a===0||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a>=224}
async function limitedText(response,max){const reader=response.body.getReader();let size=0,chunks=[];while(true){const{done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){reader.cancel();throw new Error("Website HTML is too large")}chunks.push(value)}const merged=new Uint8Array(size);let offset=0;for(const chunk of chunks){merged.set(chunk,offset);offset+=chunk.length}return new TextDecoder().decode(merged)}
function meta(html,property){return attrContent(html,"property",property)}function metaName(html,name){return attrContent(html,"name",name)}
function attrContent(html,attr,value){const tags=html.match(/<meta\b[^>]*>/gi)||[];for(const tag of tags){const attrs=parseAttrs(tag);if((attrs[attr]||"").toLowerCase()===value.toLowerCase())return attrs.content||""}return""}
function linkHref(html,relPattern){const tags=html.match(/<link\b[^>]*>/gi)||[];for(const tag of tags){const attrs=parseAttrs(tag);if(relPattern.test(attrs.rel||""))return attrs.href||""}return""}
function tagText(html,tag){const match=html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`,"i"));return match?match[1].replace(/<[^>]+>/g,"").trim():""}
function extractPerson(html){const scripts=[...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];for(const match of scripts){try{const root=JSON.parse(match[1]),queue=Array.isArray(root)?[...root]:[root];while(queue.length){const item=queue.shift();if(!item||typeof item!=="object")continue;const types=Array.isArray(item["@type"])?item["@type"]:[item["@type"]];if(types.some(type=>String(type).toLowerCase()==="person"))return item;for(const value of Object.values(item))if(value&&typeof value==="object")queue.push(...(Array.isArray(value)?value:[value]))}}catch{}}return null}
function personLocation(person){const address=person?.address;if(typeof address==="string")return address;if(!address||typeof address!=="object")return"";return[address.addressLocality,address.addressRegion,address.addressCountry].filter(Boolean).join(", ")}
function parseAttrs(tag){const attrs={};for(const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[match[1].toLowerCase()]=match[2]??match[3]??match[4]??"";return attrs}
function decode(value){return value.replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/\s+/g," ").trim()}
function absoluteUrl(value,base){if(!value)return"";try{return new URL(value,base).href}catch{return""}}
async function serveStatic(pathname,res){const requested=pathname==="/"?"index.html":pathname.replace(/^\//,"");const safe=normalize(requested);if(safe.startsWith("..")||!["index.html","styles.css","app.js"].includes(safe))return json(res,404,{error:"Not found"});const body=await readFile(join(ROOT,safe));res.writeHead(200,{"content-type":MIME[extname(safe)]||"application/octet-stream","cache-control":"no-store"});res.end(body)}
async function readJson(req){const raw=await readRaw(req,50_000);try{return JSON.parse(raw||"{}") }catch{throw new Error("Invalid JSON")}}
async function readRaw(req,max){let body="";for await(const chunk of req){body+=chunk;if(body.length>max)throw new Error("Request too large")}return body}
function secureEqualHex(expected,received){try{const a=Buffer.from(expected,"hex"),b=Buffer.from(received,"hex");return a.length===b.length&&timingSafeEqual(a,b)}catch{return false}}
function json(res,status,payload){res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(payload))}

server.listen(PORT,()=>console.log(`Top Human running at http://localhost:${PORT} · SQLite · ${razorpay?`Razorpay ${PAYMENT_CURRENCY}`:"payments not configured"}`));
