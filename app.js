const DEFAULT_HUMAN={name:"Maya Kapoor",location:"Mumbai, India",proof:"Calls her parents back, returns shopping carts, and makes an excellent dal.",amount:47,previous:"Leo Winters",startedAt:Date.now()-4*60*60*1000};
const $=(selector)=>document.querySelector(selector);
const modal=$("#claimModal"),form=$("#claimForm"),heroBid=$("#heroBid"),bidInput=$("#bidInput"),toast=$("#toast");
let human=readHuman();

function readHuman(){try{return JSON.parse(localStorage.getItem("topHuman"))||DEFAULT_HUMAN}catch{return DEFAULT_HUMAN}}
function initials(name){return name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()}
function clean(value){const div=document.createElement("div");div.textContent=value;return div.innerHTML}
function money(value){return `$${Number(value).toLocaleString("en-US")}`}

function render(){const next=human.amount+1;$("#topName").textContent=human.name;$("#topProof").textContent=human.proof;$("#topAmount").textContent=money(human.amount);$("#topAvatar").textContent=initials(human.name);$("#nextBid").textContent=money(next);heroBid.min=next;heroBid.value=next;bidInput.min=next;bidInput.value=next;$("#confirmAmount").textContent=money(next)}
function updateReign(){const ms=Math.max(0,Date.now()-human.startedAt),hours=Math.floor(ms/3600000),minutes=Math.floor(ms/60000);$("#reignTime").textContent=hours?`${hours} hour${hours===1?"":"s"} ago`:`${Math.max(1,minutes)} minutes ago`}
function syncBid(value){const safe=Math.max(human.amount+1,Number(value)||human.amount+1);heroBid.value=safe;bidInput.value=safe;$("#confirmAmount").textContent=money(safe)}

$("#minusBid").addEventListener("click",()=>syncBid(Number(heroBid.value)-1));
$("#plusBid").addEventListener("click",()=>syncBid(Number(heroBid.value)+1));
heroBid.addEventListener("input",()=>syncBid(heroBid.value));
$("#themeToggle").addEventListener("click",()=>{document.body.classList.toggle("dark");$("#themeToggle").textContent=document.body.classList.contains("dark")?"☀":"◔"});
$("#proofInput").addEventListener("input",event=>$("#charCount").textContent=event.target.value.length);

function openClaim(name=""){render();$("#nameInput").value=name;syncBid(heroBid.value);modal.showModal();setTimeout(()=>$(name?"#locationInput":"#nameInput").focus(),100)}
document.querySelectorAll("[data-open-modal]").forEach(button=>button.addEventListener("click",()=>openClaim()));
$("#quickClaim").addEventListener("submit",event=>{event.preventDefault();openClaim($("#quickName").value.trim())});
modal.addEventListener("click",event=>{if(event.target===modal)modal.close()});

form.addEventListener("submit",event=>{event.preventDefault();if(!form.reportValidity())return;const amount=Number(bidInput.value);if(amount<=human.amount){bidInput.setCustomValidity(`Bid at least ${money(human.amount+1)}`);bidInput.reportValidity();return}bidInput.setCustomValidity("");const old={...human};human={name:$("#nameInput").value.trim(),location:$("#locationInput").value.trim(),proof:$("#proofInput").value.trim(),amount,previous:old.name,startedAt:Date.now()};localStorage.setItem("topHuman",JSON.stringify(human));addPrevious(old);render();updateReign();modal.close();form.reset();$("#quickName").value="";$("#charCount").textContent="0";$("#leaderboard").scrollIntoView({behavior:"smooth"});toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),3500)});

function addPrevious(previous){const wrapper=document.createElement("article");wrapper.className="rank-card";wrapper.innerHTML=`<button class="rank-content" data-open-modal><span class="rank-badge">#2</span><span class="avatar sunset">${initials(previous.name)}</span><span class="person-copy"><strong>${clean(previous.name)}</strong><em>${clean(previous.proof)}</em><small><time>just now</time><b>● 0 views</b></small></span><span class="price">${money(previous.amount)}</span></button><button class="rank-claim" data-open-modal>claim this rank for <strong>${money(previous.amount+1)}</strong></button>`;document.querySelectorAll("#hallList .rank-badge").forEach(badge=>badge.textContent=`#${Number(badge.textContent.slice(1))+1}`);$("#hallList").prepend(wrapper);wrapper.querySelectorAll("[data-open-modal]").forEach(button=>button.addEventListener("click",()=>openClaim()));const row=document.createElement("li");row.innerHTML=`<span><b class="tiny-avatar coral">${initials(previous.name).slice(0,1)}</b><strong>${clean(previous.name)}</strong> left #1</span><time>just now</time>`;$("#activityList").prepend(row)}

let online=2692;setInterval(()=>{$("#onlineCount").textContent=(online+=Math.floor(Math.random()*5)-1).toLocaleString("en-US")},3200);
render();updateReign();setInterval(updateReign,60000);
