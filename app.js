const $=selector=>document.querySelector(selector);
const modal=$("#claimModal"),form=$("#claimForm"),heroBid=$("#heroBid"),bidInput=$("#bidInput"),toast=$("#toast");
let entries=[],nextBid=1,boardCurrency="USD",currentMetadata={},metadataTimer;

function clean(value){const div=document.createElement("div");div.textContent=String(value??"");return div.innerHTML}
function initials(name){return String(name||"?").trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()||"?"}
function money(value,currency=boardCurrency){return new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(Number(value)||0)}
function currencySymbol(currency=boardCurrency){return new Intl.NumberFormat("en-US",{style:"currency",currency,currencyDisplay:"narrowSymbol"}).formatToParts(0).find(part=>part.type==="currency")?.value||currency}
function timeAgo(value){const seconds=Math.max(1,Math.floor((Date.now()-new Date(value).getTime())/1000));if(seconds<60)return"just now";const minutes=Math.floor(seconds/60);if(minutes<60)return`${minutes} minute${minutes===1?"":"s"} ago`;const hours=Math.floor(minutes/60);if(hours<24)return`${hours} hour${hours===1?"":"s"} ago`;const days=Math.floor(hours/24);return`${days} day${days===1?"":"s"} ago`}

async function loadLeaderboard(){
  try{const response=await fetch("/api/leaderboard"),data=await response.json();if(!response.ok)throw new Error(data.error||"Could not load the leaderboard");entries=data.entries||[];nextBid=data.nextBid||1;boardCurrency=data.stats?.currency||"USD";$("#heroCurrency").textContent=currencySymbol();$("#modalCurrency").textContent=currencySymbol();renderLeaderboard(data.stats||{});syncBid(nextBid)}
  catch(error){$("#leaderboardList").innerHTML=`<div class="empty-board"><span>!</span><strong>Could not load humans.</strong><p>${clean(error.message)}</p></div>`}
}

function renderLeaderboard(stats){
  $("#paidCount").textContent=String(stats.paid||0);$("#linkedCount").textContent=String(stats.linked||0);$("#currentTopBid").textContent=stats.topBid?money(stats.topBid):"—";
  const activity=$("#activityList");activity.innerHTML=entries.length?entries.slice(0,4).map(entry=>`<li><span><b class="tiny-avatar ${avatarColor(entry.id)}">${clean(initials(entry.name).slice(0,1))}</b><strong>${clean(entry.name)}</strong> joined</span><time>${clean(timeAgo(entry.createdAt))}</time></li>`).join(""):`<li class="signal-empty">No paid humans yet.</li>`;
  const list=$("#leaderboardList");
  if(!entries.length){list.innerHTML=`<div class="empty-board"><span>☺</span><strong>No humans yet.</strong><p>The first verified payment becomes the first Top Human.</p><button data-open-modal>Become the first human</button></div>`;return}
  list.innerHTML=entries.map((entry,index)=>humanCard(entry,index)).join("");
}

function humanCard(entry,index){
  const tag=entry.linkUrl?"a":"span",linkAttrs=entry.linkUrl?` href="${clean(entry.linkUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${clean(entry.name)} on ${clean(entry.platform)}"`:"";
  const image=entry.image?` style="background-image:url('${clean(entry.image).replaceAll("'","%27")}')"`:"",imageClass=entry.image?" has-image":"";
  const context=[entry.platform&&entry.platform!=="name"?`<i class="platform-pill">${clean(entry.platform)}</i>`:"",entry.location?`<b class="profile-location">${clean(entry.location)}</b>`:""].filter(Boolean).join("");
  return`<article class="rank-card ${index===0?"top-card":""}"><div class="rank-content"><span class="rank-badge">#${index+1}</span><${tag} class="identity-link"${linkAttrs}><span class="avatar ${index===0?"large ":""}${avatarColor(entry.id)}${imageClass}"${image}>${entry.image?"":clean(initials(entry.name))}</span><span class="person-copy"><strong>${clean(entry.name)}</strong><em>${clean(entry.proof)}</em>${context?`<span class="profile-context">${context}</span>`:""}<small><time>${clean(timeAgo(entry.createdAt))}</time><b>● verified payment</b></small></span></${tag}><span class="price">${clean(money(entry.amount,entry.currency))}</span></div><button class="rank-claim" data-open-modal>claim #1 for <strong>${clean(money(nextBid))}</strong></button></article>`;
}
function avatarColor(id){return["purple","blue","green","coral","sunset"][Number(id||0)%5]}

function parseIdentity(value){
  const raw=value.trim();if(!raw)return{raw:"",linkUrl:"",platform:"name",suggestedName:"",fetchWebsite:false};
  if(/^@[\w.]{1,30}$/.test(raw)){const handle=raw.slice(1);return{raw,linkUrl:`https://x.com/${handle}`,platform:"X",suggestedName:raw,fetchWebsite:false}}
  const prefixed=raw.match(/^(x|twitter|ig|instagram|linkedin):\s*@?([\w.-]+)$/i);if(prefixed){const type=prefixed[1].toLowerCase(),handle=prefixed[2];if(type==="ig"||type==="instagram")return{raw,linkUrl:`https://instagram.com/${handle}`,platform:"Instagram",suggestedName:`@${handle}`,fetchWebsite:false};if(type==="linkedin")return{raw,linkUrl:`https://linkedin.com/in/${handle}`,platform:"LinkedIn",suggestedName:handle.replaceAll("-"," "),fetchWebsite:false};return{raw,linkUrl:`https://x.com/${handle}`,platform:"X",suggestedName:`@${handle}`,fetchWebsite:false}}
  const looksUrl=/^(https?:\/\/|www\.)/i.test(raw)||(!raw.includes(" ")&&raw.includes("."));if(!looksUrl)return{raw,linkUrl:"",platform:"name",suggestedName:raw,fetchWebsite:false};
  try{const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw.replace(/^www\./i,"")}`),host=url.hostname.toLowerCase().replace(/^www\./,""),parts=url.pathname.split("/").filter(Boolean),handle=parts.at(-1)||host;if(host==="x.com"||host==="twitter.com")return{raw,linkUrl:url.href,platform:"X",suggestedName:`@${handle}`,fetchWebsite:false};if(host==="instagram.com")return{raw,linkUrl:url.href,platform:"Instagram",suggestedName:`@${handle}`,fetchWebsite:false};if(host==="linkedin.com")return{raw,linkUrl:url.href,platform:"LinkedIn",suggestedName:decodeURIComponent(handle).replaceAll("-"," "),fetchWebsite:false};return{raw,linkUrl:url.href,platform:"Website",suggestedName:host,fetchWebsite:true}}
  catch{return{raw,linkUrl:"",platform:"name",suggestedName:raw,fetchWebsite:false}}
}

function openClaim(identity=""){
  form.reset();currentMetadata={};$("#metadataPreview").hidden=true;setStatus("");$("#charCount").textContent="0";$("#identityInput").value=identity;syncBid(nextBid);modal.showModal();
  if(identity)handleIdentity(identity);setTimeout(()=>$(identity?"#locationInput":"#identityInput").focus(),100);
}
document.addEventListener("click",event=>{if(event.target.closest("[data-open-modal]"))openClaim()});
$("#quickClaim").addEventListener("submit",event=>{event.preventDefault();openClaim($("#quickIdentity").value.trim())});
modal.addEventListener("click",event=>{if(event.target===modal)modal.close()});
$("#identityInput").addEventListener("input",event=>{clearTimeout(metadataTimer);metadataTimer=setTimeout(()=>handleIdentity(event.target.value),500)});
$("#identityInput").addEventListener("blur",event=>{clearTimeout(metadataTimer);if(event.target.value)handleIdentity(event.target.value)});
$("#proofInput").addEventListener("input",event=>$("#charCount").textContent=event.target.value.length);

async function handleIdentity(value){
  const identity=parseIdentity(value);currentMetadata={};$("#metadataPreview").hidden=true;if(!identity.raw)return setStatus("");if(!$("#nameInput").value)$("#nameInput").value=identity.suggestedName;
  if(identity.fetchWebsite)return loadMetadata(identity);
  if(identity.linkUrl){showPreview({title:identity.suggestedName,description:`${identity.platform} profile`,url:identity.linkUrl},identity.platform);setStatus(`${identity.platform} link detected. It will be clickable on the leaderboard.`,"success")}
  else setStatus("Name detected. Add a website or social profile if you want a clickable entry.");
}

async function loadMetadata(identity){
  $(".website-field").classList.add("loading");setStatus("Reading the public website…");
  try{const response=await fetch(`/api/metadata?url=${encodeURIComponent(identity.linkUrl)}`),data=await response.json();if(!response.ok)throw new Error(data.error||"Could not read this website");currentMetadata=data;showPreview(data,"Website");if(!$("#nameInput").value||$("#nameInput").value===identity.suggestedName)$("#nameInput").value=(data.title||identity.suggestedName).slice(0,60);if(!$("#locationInput").value&&data.location)$("#locationInput").value=data.location.slice(0,60);if(!$("#proofInput").value&&data.description){$("#proofInput").value=data.description.slice(0,160);$("#charCount").textContent=$("#proofInput").value.length}setStatus("Website details imported. Every field remains editable.","success")}
  catch(error){showPreview({title:identity.suggestedName,description:"Personal website",url:identity.linkUrl},"Website");setStatus(`${error.message}. The link will still work; fill any details you want manually.`,"error")}
  finally{$(".website-field").classList.remove("loading")}
}
function showPreview(data,platform){const preview=$("#metadataPreview"),image=$("#previewImage");preview.hidden=false;$("#previewTitle").textContent=data.title||"Public profile";$("#previewDescription").textContent=data.description||`${platform} profile`;$("#previewUrl").textContent=new URL(data.url).hostname.replace(/^www\./,"");image.textContent=initials(data.title);image.style.backgroundImage="";if(data.image||data.favicon){image.textContent="";image.style.backgroundImage=`url("${(data.image||data.favicon).replaceAll('"','%22')}")`}}
function setStatus(message,type=""){const status=$("#metadataStatus");status.textContent=message;status.className=`metadata-status ${type}`}

function syncBid(value){const safe=Math.max(nextBid,Number(value)||nextBid);heroBid.value=safe;heroBid.style.width=`${Math.max(1,String(safe).length)*.72}em`;bidInput.value=safe;$("#confirmAmount").textContent=money(safe)}
$("#minusBid").addEventListener("click",()=>syncBid(Number(heroBid.value)-1));$("#plusBid").addEventListener("click",()=>syncBid(Number(heroBid.value)+1));heroBid.addEventListener("input",()=>syncBid(heroBid.value));
$("#themeToggle").addEventListener("click",()=>{document.body.classList.toggle("dark");$("#themeToggle").textContent=document.body.classList.contains("dark")?"☀":"◔"});

form.addEventListener("submit",async event=>{
  event.preventDefault();if(!form.reportValidity())return;const identity=parseIdentity($("#identityInput").value),profile={identity:identity.raw,name:$("#nameInput").value.trim(),location:$("#locationInput").value.trim(),proof:$("#proofInput").value.trim(),metadata:currentMetadata,amount:Number(bidInput.value)*100};
  const button=$(".confirm-button"),label=button.querySelector("span").textContent;button.disabled=true;button.querySelector("span").textContent="Opening Razorpay…";
  try{const response=await fetch("/api/create-order",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(profile)}),data=await response.json();if(!response.ok){if(data.nextBid){nextBid=data.nextBid;syncBid(nextBid)}throw new Error(data.error||"Checkout could not start")}if(data.provider==="razorpay"){await launchRazorpay(data,profile);await paymentComplete()}}
  catch(error){setStatus(error.message,"error")}
  finally{button.disabled=false;button.querySelector("span").textContent=label}
});

function launchRazorpay(checkout,profile){if(!window.Razorpay)return Promise.reject(new Error("Razorpay Checkout was blocked. Allow checkout.razorpay.com and try again."));return new Promise((resolve,reject)=>{let settled=false;const finish=(fn,value)=>{if(settled)return;settled=true;fn(value)},instance=new Razorpay({key:checkout.key_id,amount:checkout.amount,currency:checkout.currency,order_id:checkout.order_id,name:"tophuman.lol",description:checkout.description,prefill:{name:profile.name},theme:{color:"#d87559"},retry:{enabled:true,max_count:3},handler:async payment=>{try{const response=await fetch("/api/verify-payment",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payment)}),result=await response.json();if(!response.ok||!result.paid)throw new Error(result.error||"Payment could not be verified");finish(resolve,result.profile)}catch(error){finish(reject,error)}},modal:{confirm_close:true,ondismiss:()=>finish(reject,new Error("Payment was cancelled"))}});instance.on("payment.failed",response=>finish(reject,new Error(response.error?.description||"Payment failed")));instance.open()})}
async function paymentComplete(){modal.close();form.reset();$("#quickIdentity").value="";await loadLeaderboard();$("#leaderboard").scrollIntoView({behavior:"smooth"});toast.querySelector("small").textContent="Verified payment. Your human is now public.";toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),4500)}

let online=2692;setInterval(()=>{$("#onlineCount").textContent=(online+=Math.floor(Math.random()*5)-1).toLocaleString("en-US")},3200);
loadLeaderboard();
