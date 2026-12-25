/* Firebase layer: sign-in by name + 6-digit code, and the same small db/user/assets API the app uses */
import{initializeApp}from'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import{getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,updatePassword}from'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import{initializeFirestore,persistentLocalCache,persistentMultipleTabManager,memoryLocalCache,doc,collection,onSnapshot,setDoc,getDoc,getDocFromServer,getDocs,addDoc,query,orderBy,limit,arrayUnion,arrayRemove}from'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import{FIREBASE_CONFIG}from'./config.js';

window.__fbStage='sdk'; // the Firebase libraries loaded
const app=initializeApp(FIREBASE_CONFIG),auth=getAuth(app);
/* long polling: the streaming connection hangs on some iPhones and networks (Safari, private relay, some carriers);
   a copy of the data kept on the phone opens the app at once next time, and the server brings it up to date */
let fs;
try{fs=initializeFirestore(app,{experimentalForceLongPolling:true,localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})})}
catch(e){fs=initializeFirestore(app,{experimentalForceLongPolling:true,localCache:memoryLocalCache()})}
const $=i=>document.getElementById(i);
const DOMAIN='@estraha.app';
const wrap=s=>({exists:s.exists(),data:()=>s.data()});
const pinOk=p=>/^\d{6}$/.test(p);
const err=e=>({'auth/invalid-credential':'الرقم السري غير صحيح.','auth/wrong-password':'الرقم السري غير صحيح.','auth/too-many-requests':'محاولات كثيرة، انتظر قليلاً ثم حاول مرة أخرى.','auth/network-request-failed':'لا يوجد اتصال بالإنترنت.','auth/requires-recent-login':'لأمانك، اخرج وادخل مرة أخرى ثم غيّر الرقم.','permission-denied':'ليس لديك صلاحية.'}[e?.code]||e?.message||'حدث خطأ.');

let pub=null,justLogged=false;
/* visits: each member's last sign-ins and app opens, readable by the owner only (seen/{uid}) */
function device(){const u=navigator.userAgent,app=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  const d=/iPhone/.test(u)?'آيفون':/iPad/.test(u)?'آيباد':/Android/.test(u)?'أندرويد':/Macintosh/.test(u)?'ماك':/Windows/.test(u)?'ويندوز':'جهاز آخر';
  return d+(app?' · من أيقونة التطبيق':' · من المتصفح')}
async function logVisit(uid){
  const login=justLogged;justLogged=false;const now=Date.now();
  let lastOpen=0;try{lastOpen=Number(localStorage.getItem('estraha.seen.'+uid))||0}catch{}
  if(!login&&now-lastOpen<60e3)return; // the same opening fires more than one event: count it once
  try{localStorage.setItem('estraha.seen.'+uid,String(now))}catch{}
  /* write only: a member never reads these records back, not even his own */
  const v={t:now,k:login?'login':'open',d:device()};
  try{await setDoc(doc(fs,'seen/'+uid),{last:now,lastD:v.d,...(login?{lastLogin:now}:{})},{merge:true});await addDoc(collection(fs,'seen/'+uid+'/v'),v)}catch{}
}
window.__fbSeen=async()=>{const s=await getDocs(collection(fs,'seen'));const o={};s.forEach(d=>o[d.id]=d.data());return o};
window.__fbSeenHist=async uid=>{const s=await getDocs(query(collection(fs,'seen/'+uid+'/v'),orderBy('t','desc'),limit(5)));return s.docs.map(d=>d.data())};
try{const c=JSON.parse(localStorage.getItem('estraha.pub')||'null');if(c&&c.owner){pub=c;fillLogin()}}catch{}
const keepPub=p=>{pub=p;try{localStorage.setItem('estraha.pub',JSON.stringify(p))}catch{}fillLogin()};
fetch('https://firestore.googleapis.com/v1/projects/'+FIREBASE_CONFIG.projectId+'/databases/(default)/documents/pub/members').then(r=>r.ok?r.json():null).then(j=>{
  if(!j||!j.fields||window.__pubLive)return;const F=j.fields,list=(F.list?.arrayValue?.values||[]).map(v=>({id:v.mapValue.fields.id.stringValue,name:v.mapValue.fields.name.stringValue})),login={};
  for(const[k,v] of Object.entries(F.login?.mapValue?.fields||{}))login[k]=v.stringValue;
  keepPub({owner:!!F.owner?.booleanValue,name:F.name?.stringValue||'',list,login})}).catch(()=>{});
onSnapshot(doc(fs,'pub/members'),s=>{window.__pubLive=1;keepPub(s.exists()?s.data():null)},()=>{});

function fillLogin(){
  $('lgWait').hidden=true;const setup=!pub||!pub.owner;
  $('lgSetup').hidden=!setup;$('lgForm').hidden=setup;
  if(setup)return;
  $('lgName').textContent=pub.name||'الاستراحة';
  const sel=$('lgWho'),cur=sel.value||localStorage.getItem('estraha.who')||'';
  const list=(pub.list||[]).filter(m=>pub.login?.[m.id]);
  sel.innerHTML='<option value="">اختر اسمك</option>'+list.map(m=>'<option value="'+m.id.replace(/"/g,'')+'">'+m.name.replace(/</g,'&lt;')+'</option>').join('');
  sel.value=list.some(m=>m.id===cur)?cur:'';
  try{if(localStorage.getItem('estraha.stale')){localStorage.removeItem('estraha.stale');$('lgErr').textContent='تغيّر رقمك السري، ادخل بالرقم الجديد الذي وصلك.';$('lgErr').hidden=false}}catch{}
}
$('lgForm').onsubmit=async e=>{
  e.preventDefault();const mid=$('lgWho').value,pin=$('lgPin').value.trim();
  $('lgErr').hidden=true;
  if(!mid)return showErr('اختر اسمك.');if(!pinOk(pin))return showErr('الرقم السري 6 أرقام.');
  $('lgBtn').disabled=true;
  try{justLogged=true;await signInWithEmailAndPassword(auth,pub.login[mid],pin);try{localStorage.setItem('estraha.who',mid)}catch{}}
  catch(x){justLogged=false;showErr(err(x))}
  $('lgBtn').disabled=false;
};
const showErr=t=>{$('lgErr').textContent=t;$('lgErr').hidden=false};

/* first run: the owner loads the data file, picks his name and sets his code */
let seed=null;
$('suFile').onchange=async()=>{
  const f=$('suFile').files[0];if(!f)return;
  try{seed=JSON.parse(await f.text());const ms=seed.adm?.members?.v||[];
    $('suWho').innerHTML=ms.map(m=>'<option value="'+m.id+'">'+String(m.name).replace(/</g,'&lt;')+'</option>').join('');$('suWhoRow').hidden=false}
  catch{seed=null;$('suErr').textContent='الملف غير صالح.';$('suErr').hidden=false}
};
$('suGo').onclick=async()=>{
  const pin=$('suPin').value.trim(),pin2=$('suPin2').value.trim(),e=t=>{$('suErr').textContent=t;$('suErr').hidden=false};
  if(!seed)return e('اختر ملف البيانات أولاً.');if(!pinOk(pin))return e('الرقم السري 6 أرقام.');if(pin!==pin2)return e('الرقمان غير متطابقين.');
  const mid=$('suWho').value;$('suGo').disabled=true;
  try{
    const email=mid+'-'+Date.now().toString(36)+DOMAIN;
    const {user}=await createUserWithEmailAndPassword(auth,email,pin);
    await setDoc(doc(fs,'admin/owner'),{uid:user.uid});
    await setDoc(doc(fs,'admin/access'),{uids:[user.uid]});
    const at=Date.now(),adm={...(seed.adm||{})};
    for(const k of Object.keys(adm))if(k.startsWith('link.')||k.startsWith('rej.'))delete adm[k];
    adm['link.'+mid]={v:user.uid,at};
    await setDoc(doc(fs,'admin/ops'),{adm});
    await setDoc(doc(fs,'admin/admins'),{mids:seed.admins||[]});
    const ms=adm.members?.v||[];
    await setDoc(doc(fs,'pub/members'),{owner:true,name:adm['set.name']?.v||'الاستراحة',list:ms.map(m=>({id:m.id,name:m.name})),login:{[mid]:email}});
    try{localStorage.setItem('estraha.who',mid)}catch{}
  }catch(x){e(err(x));$('suGo').disabled=false}
};

/* app API */
let ownerUid=null,ready=null;
const db={
  doc:p=>({onSnapshot:(cb,eb)=>onSnapshot(doc(fs,p),s=>cb(wrap(s)),eb),set:d=>setDoc(doc(fs,p),d),get:async()=>wrap(await getDoc(doc(fs,p)))}),
  collection:c=>({onSnapshot:(cb,eb)=>onSnapshot(collection(fs,c),s=>cb({docs:s.docs.map(d=>({id:d.id,data:()=>d.data()}))}),eb)})
};
const user={isOwner:async()=>!!ownerUid&&ownerUid===auth.currentUser?.uid,id:async()=>auth.currentUser?.uid||null,profiles:async()=>({})};
const assets={upload:async blob=>{
  const data=await new Promise((r,j)=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.onerror=j;fr.readAsDataURL(blob)});
  if(data.length>850000)throw new Error('الصورة كبيرة جداً، صوّرها من مسافة أقرب أو بدقة أقل.');
  const id='pf'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  await setDoc(doc(fs,'proofs/'+id),{data,by:auth.currentUser.uid,at:Date.now()});return{id}}};
const proofCache={};
window.__proof=id=>proofCache[id]||(proofCache[id]=getDoc(doc(fs,'proofs/'+id)).then(s=>s.exists()?s.data().data:''));

/* owner tools: make or replace a member's code, keep the login list in sync */
const second=initializeApp(FIREBASE_CONFIG,'second'),auth2=getAuth(second);
window.__fbNewLogin=async(mid,oldUid)=>{
  const pin=String(Math.floor(100000+Math.random()*900000)),email=mid+'-'+Date.now().toString(36)+DOMAIN;
  const {user:u}=await createUserWithEmailAndPassword(auth2,email,pin);await signOut(auth2);
  await setDoc(doc(fs,'admin/access'),{uids:arrayUnion(u.uid)},{merge:true});
  if(oldUid&&oldUid!==ownerUid)await setDoc(doc(fs,'admin/access'),{uids:arrayRemove(oldUid)},{merge:true});
  await setDoc(doc(fs,'pub/members'),{login:{[mid]:email}},{merge:true});
  return{uid:u.uid,pin};
};
window.__fbSyncNames=(name,list)=>setDoc(doc(fs,'pub/members'),{name,list},{merge:true});
window.__fbLogins=()=>pub?.login||{};
window.__fbChangePin=async pin=>{if(!pinOk(pin))throw new Error('الرقم السري 6 أرقام.');try{await updatePassword(auth.currentUser,pin)}catch(x){throw new Error(err(x))}};
window.__fbToken=()=>auth.currentUser?auth.currentUser.getIdToken():Promise.resolve(null);
window.__fbSignOut=()=>signOut(auth).then(()=>location.reload());

onAuthStateChanged(auth,async u=>{
  $('login').hidden=!!u;document.body.classList.toggle('locked',!u);
  if(!u)return;
  window.__fbStage='in';
  try{const o=await getDoc(doc(fs,'admin/owner'));ownerUid=o.exists()?o.data().uid:null}catch{ownerUid=null}
  window.__fbResolve(n=>n==='db'?db:n==='user'?user:n==='assets'?assets:null);
  logVisit(u.uid);
  checkAccess(u);
});
/* an account replaced by a new code (old one taken off the members list) signs out by itself, so no phone stays stuck on it.
   Only on a clear answer from the server: the owner exists, and this account is neither the owner nor on the list.
   No connection, a cached copy or any error: nothing happens. */
let accessAt=0;
async function checkAccess(u){
  if(!u||Date.now()-accessAt<5*60e3)return;accessAt=Date.now();
  try{
    const [o,a]=await Promise.all([getDocFromServer(doc(fs,'admin/owner')),getDocFromServer(doc(fs,'admin/access'))]);
    if(!o.exists()||!a.exists())return;
    const uids=a.data().uids;if(!Array.isArray(uids)||!uids.length)return;
    if(u.uid===o.data().uid||uids.includes(u.uid))return;
    if(auth.currentUser?.uid!==u.uid)return;
    try{localStorage.setItem('estraha.stale','1')}catch{}
    await signOut(auth);location.reload();
  }catch{}
}
/* an app kept open in the background (home-screen icon) comes back without reloading: count that as an open too */
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&auth.currentUser){logVisit(auth.currentUser.uid);checkAccess(auth.currentUser)}});
addEventListener('pageshow',e=>{if(e.persisted&&auth.currentUser)logVisit(auth.currentUser.uid)});
