import {firebaseConfig} from "./firebase-config.js";
import {clean,normalizeDate,validateFields,displayType,validYear,outputRows,migrationPlan} from "./model.js";
import {headers,widths,pages,makeXlsx,printDate,rowLayout,schoolNameForYear} from "./export.js?v=2.4";

const $=id=>document.getElementById(id);
const sdk="https://www.gstatic.com/firebasejs/13.5.1/";
let auth,db,F,A,account=null,profile=null,years=[],staff=[],roster=[],records=[],year="",editing=null,editVersion=null,selected=new Set(),stops=[],recordStop=null,ready=false,viewToken=0,loginToken=0;
const me=()=>profile?.role==="admin";
const SCREEN_PAGE_SIZE=10;let screenPage=1,previewPageIndex=0;
const YEAR="privacyLedgerYears", USERS="privacyLedgerUsers";
const rosterRef=()=>F.doc(db,"privacyLedgerSettings","staffRoster");
const docYear=y=>F.doc(db,YEAR,y);
const docRecord=(y,id)=>F.doc(db,YEAR,y,"records",id);
const docUser=uid=>F.doc(db,USERS,uid);
const yearMeta=()=>years.find(x=>x.year===year);
const outputSchool=()=>schoolNameForYear(year,yearMeta()?.schoolName);
function msg(id,text){$(id).textContent=text||""}
function errText(e){if(e?.code==="permission-denied")return "접근 권한이 없거나 권한이 변경되었습니다. 관리자에게 문의하세요.";if(e?.code==="unavailable")return "네트워크 연결을 확인한 뒤 다시 시도하세요.";return e?.message||"작업을 완료하지 못했습니다."}
function setStatus(text,warning=false){msg("status",text);$("status").classList.toggle("syncwarn",warning)}
function cell(tr,v,className=""){let td=document.createElement("td");td.textContent=String(v??"");if(className)td.className=className;tr.appendChild(td);return td}
function button(label,cb,cls=""){let b=document.createElement("button");b.type="button";b.textContent=label;b.className="small "+cls;b.onclick=cb;return b}
function setOptions(el,options,value){el.replaceChildren();for(let [v,t] of options)el.add(new Option(t,v));if(options.some(([v])=>v===value))el.value=value}
function clearSession(){viewToken++;if(recordStop)recordStop();recordStop=null;for(let fn of stops)fn();stops=[];profile=null;years=[];staff=[];roster=[];records=[];selected.clear();screenPage=1;year="";editing=null;ready=false;for(let d of document.querySelectorAll("dialog[open]"))d.close();$("printRoot").replaceChildren();$("previewRoot").replaceChildren();$("rows").replaceChildren();$("staffList").replaceChildren();$("yearsList").replaceChildren();$("account").hidden=true;$("appScreen").hidden=true;$("authScreen").hidden=false;$("password").value="";$("recordForm").reset();$("search").value="";setOptions($("yearSelect"),[],"");$("saveBtn").disabled=true}
function showSession(){
 $("authScreen").hidden=true;$("appScreen").hidden=false;$("account").hidden=false;
 msg("accountLabel",profile.name+" · "+(me()?"관리자":"교원 공용"));
 $("adminTools").hidden=!me();$("statusFilterWrap").hidden=!me();
 for(let id of ["excel","preview","approvalNote","selectHead","selectCol"])$(id).hidden=!me();
 $("appScreen").classList.toggle("staff-mode",!me());
 $("adminPersonWrap").hidden=!me();$("staffPersonWrap").hidden=me();
 msg("viewLabel",me()?"학교 전체 기록":"공용 계정 기록");
 refreshRoster();
 resetForm();
}
async function onAuth(user){
 let token=++loginToken;clearSession();account=user;
 if(!user)return;
 try{
  let snap=await F.getDocFromServer(docUser(user.uid));
  if(token!==loginToken)return;
  if(!snap.exists()||!snap.data().active||!["admin","staff"].includes(snap.data().role)){msg("loginMessage","이 계정에는 등록된 사용 권한이 없습니다. 관리자에게 문의하세요.");await A.signOut(auth);return}
  const provider=(await A.getIdTokenResult(user)).signInProvider;
  if(token!==loginToken)return;
  if((snap.data().role==="admin"&&provider!=="google.com")||(snap.data().role==="staff"&&provider!=="password")){msg("loginMessage","지정된 로그인 방식으로 다시 접속하세요.");await A.signOut(auth);return}
  profile=snap.data();showSession();
  stops.push(F.onSnapshot(rosterRef(),s=>{if(token!==loginToken)return;roster=Array.isArray(s.data()?.names)?s.data().names.filter(x=>typeof x==="string"):[];refreshRoster();},e=>{if(token!==loginToken)return;roster=[];refreshRoster();setStatus("처리담당자 명단을 확인할 수 없습니다.",true)}));
  stops.push(F.onSnapshot(docUser(user.uid),s=>{
    if(token!==loginToken)return;
    let p=s.data();
    if(!s.exists()||!p.active||p.role!==profile.role||p.name!==profile.name){msg("loginMessage","계정 권한 또는 정보가 변경되었습니다. 다시 로그인하세요.");A.signOut(auth).catch(()=>clearSession())}
  },()=>{msg("loginMessage","계정 권한을 확인할 수 없습니다.");A.signOut(auth).catch(()=>clearSession())}));
  stops.push(F.onSnapshot(F.collection(db,YEAR),{includeMetadataChanges:true},snap=>{
   if(token!==loginToken)return;years=snap.docs.map(d=>({id:d.id,...d.data()})).filter(d=>validYear(d.year)).sort((a,b)=>Number(b.year)-Number(a.year));
   let prior=year,wanted=years.some(y=>y.year===prior)?prior:(years.find(y=>y.year===String(new Date().getFullYear()))?.year||years[0]?.year||"");
   setOptions($("yearSelect"),years.map(x=>[x.year,x.year+"년"]),wanted);$("noYear").hidden=!!wanted;$("layout").hidden=!wanted;
   $("excel").disabled=!wanted||!me();$("preview").disabled=!wanted||!me();
   if(wanted!==prior)selectYear(wanted);else refreshYearList();
  },e=>setStatus(errText(e),true)));
  if(me())stops.push(F.onSnapshot(F.collection(db,USERS),snap=>{if(token!==loginToken)return;staff=snap.docs.map(d=>({uid:d.id,...d.data()})).sort((a,b)=>String(a.name).localeCompare(String(b.name),"ko"));refreshOwners();renderStaff()},e=>msg("staffError",errText(e))));
 }catch(e){if(token!==loginToken)return;msg("loginMessage","계정 권한을 확인하지 못했습니다. 연결 또는 권한 설정을 확인하세요.");await A.signOut(auth).catch(()=>{})}
}
async function init(){
 if(!firebaseConfig.apiKey||!firebaseConfig.projectId||!firebaseConfig.appId||!firebaseConfig.authDomain){$("setupNotice").hidden=false;$("login").disabled=true;$("resetPassword").disabled=true;$("googleLogin").disabled=true;return}
 try{
  const [core,authModule,firestoreModule]=await Promise.all([import(sdk+"firebase-app.js"),import(sdk+"firebase-auth.js"),import(sdk+"firebase-firestore.js")]);
  A=authModule;F=firestoreModule;
  const app=core.initializeApp(firebaseConfig);auth=A.getAuth(app);db=F.getFirestore(app);
  // Browser session only; no durable offline persistence of school records.
  await A.setPersistence(auth,A.browserSessionPersistence);
  A.onAuthStateChanged(auth,onAuth);
 }catch(e){$("setupNotice").hidden=false;msg("loginMessage","Firebase 연결을 시작하지 못했습니다. 설정과 인터넷 연결을 확인하세요.");$("login").disabled=true;$("resetPassword").disabled=true;$("googleLogin").disabled=true}
}
$("googleLogin").onclick=async()=>{if(!auth)return;$("googleLogin").disabled=true;msg("loginMessage","관리자 계정을 확인하는 중…");try{let provider=new A.GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});await A.signInWithPopup(auth,provider)}catch(e){msg("loginMessage",e?.code==="auth/unauthorized-domain"?"Firebase 승인된 도메인에 GitHub Pages 호스트를 추가하세요.":"Google 로그인에 실패했습니다. 관리자 계정 및 팝업 허용 설정을 확인하세요.")}finally{$("googleLogin").disabled=false}};
$("loginForm").onsubmit=async e=>{e.preventDefault();if(!auth)return;$("login").disabled=true;msg("loginMessage","로그인 중…");try{await A.signInWithEmailAndPassword(auth,clean($("email").value),$("password").value);msg("loginMessage","계정 확인 중…")}catch(e){msg("loginMessage","로그인하지 못했습니다. 이메일, 비밀번호 또는 계정 접근 권한을 확인하세요.")}finally{$("password").value="";$("login").disabled=false}};
$("resetPassword").onclick=async()=>{if(!auth)return;let email=clean($("email").value);if(!email||!$("email").checkValidity()){msg("loginMessage","등록된 이메일을 입력하세요.");return}try{await A.sendPasswordResetEmail(auth,email);msg("loginMessage","등록된 이메일인 경우 비밀번호 재설정 메일이 전송됩니다.")}catch(e){msg("loginMessage","재설정 요청을 완료하지 못했습니다. 잠시 후 다시 시도하세요.")}};
$("logout").onclick=()=>A.signOut(auth);
function selectYear(v){
 if(recordStop)recordStop();recordStop=null;
 year=v;editing=null;selected.clear();screenPage=1;records=[];ready=false;resetForm();render();refreshYearList();
 if(!year)return;
 let token=++viewToken;setStatus("연도별 기록 불러오는 중…");const col=F.collection(db,YEAR,year,"records");
 const q=me()?col:F.query(col,F.where("ownerUid","==",account.uid));
 recordStop=F.onSnapshot(q,{includeMetadataChanges:true},snapshot=>{
   if(token!==viewToken)return;
   records=snapshot.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.no-b.no);
   ready=!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites;
   $("saveBtn").disabled=!ready;setStatus(ready?"온라인 동기화 완료":"서버 연결 확인 중…",!ready);render();
 },e=>{if(token!==viewToken)return;records=[];ready=false;render();$("saveBtn").disabled=true;setStatus(errText(e),true)})
}
$("yearSelect").onchange=e=>selectYear(e.target.value);
function typeChanged(){let v=$("type").value==="기타";$("otherWrap").hidden=!v;$("typeOther").required=v}
$("type").onchange=typeChanged;
function ownerChanged(){$("personText").required=me();$("unassignedWrap").hidden=false;refreshRoster()}
function refreshRoster(){
 const select=$("personView"),prior=select.value,old=editing&&records.find(r=>r.id===editing);
 let opts=[["","이름을 선택하세요"],...roster.map(n=>[n,n])];
 if(old?.person&&!roster.includes(old.person))opts.push([old.person,old.person+" (기존 기록)"]);
 setOptions(select,opts,prior);select.required=!me();
 const dl=$("rosterOptions");dl.replaceChildren();for(let n of roster){let opt=document.createElement("option");opt.value=n;dl.append(opt)}
}
function sharedUid(){return staff.find(s=>s.role==="staff"&&s.active)?.uid||""}
$("owner").onchange=ownerChanged;
function refreshOwners(){
 let current=$("owner").value;
 if(!editing&&account)current=sharedUid()||account.uid;
 let options=[["","관리자 전용"],...staff.map(s=>[s.uid,(s.role==="staff"?"교원 공용 기록":"관리자 전용 · "+s.name)+(s.active?"":" (비활성)")])];
 let old=editing&&records.find(x=>x.id===editing);
 if(old?.ownerUid&&!staff.some(s=>s.uid===old.ownerUid))options.push([old.ownerUid,old.person+" (기존 계정)"]);
 setOptions($("owner"),options,current);ownerChanged()
}
function resetForm(){editing=null;editVersion=null;$("recordForm").reset();$("type").value="기록물";$("typeOther").value="";$("reason").value="보유목적 달성";refreshRoster();$("personView").value="";$("personText").value="";if(me()){$("owner").value=sharedUid()||account.uid;refreshOwners()}typeChanged();ownerChanged();msg("formTitle","새 기록 작성");msg("formError","");msg("saveBtn","등록하기");$("saveBtn").disabled=!ready}
$("resetBtn").onclick=resetForm;
function editRecord(id){let r=records.find(x=>x.id===id);if(!r||r.deleted)return;editing=id;editVersion=r.version;for(let key of ["name","type","typeOther","created","disposed","reason"])$(key).value=r[key]||"";typeChanged();if(me()){refreshOwners();$("owner").value=r.ownerUid||"";$("personText").value=r.person;ownerChanged()}refreshRoster();$("personView").value=r.person;msg("formTitle",r.no+"번 기록 수정");msg("saveBtn","수정 저장");msg("formError","");$("name").focus()}
function getOwner(old){
 if(!me()){
  const person=clean($("personView").value);
  if(!person||(!roster.includes(person)&&person!==old?.person))throw Error("실제 처리담당자를 선택하세요.");
  return {ownerUid:account.uid,person};
 }
 const uid=$("owner").value,person=clean($("personText").value);
 if(!person||person.length>80)throw Error("처리담당자 이름을 선택하거나 입력하세요.");
 if(!uid)return {ownerUid:"",person};
 const entry=staff.find(p=>p.uid===uid);
 if(!entry){if(old?.ownerUid===uid&&old.person===person)return {ownerUid:uid,person};throw Error("유효한 계정을 선택하세요.")}
 if(!entry.active&&old?.ownerUid!==uid)throw Error("사용 중인 계정을 선택하세요.");
 if(entry.role==="staff"&&!roster.includes(person)&&!(old?.ownerUid===uid&&old.person===person))throw Error("교원 공용 기록은 명단에 등록된 처리담당자를 선택하세요.");
 return {ownerUid:uid,person};
}
async function addRecord(targetYear,values,replayId=null){
 let ref=replayId?docRecord(targetYear,replayId):F.doc(F.collection(db,YEAR,targetYear,"records"));
 return F.runTransaction(db,async tx=>{
  if(replayId){const existing=await tx.get(ref);if(existing.exists())return false}
  const yRef=docYear(targetYear),snap=await tx.get(yRef);if(!snap.exists())throw Error("해당 연도가 존재하지 않습니다.");
  const no=snap.data().nextNumber;
  tx.set(ref,{...values,no,deleted:false,version:1,createdAt:F.serverTimestamp(),updatedAt:F.serverTimestamp(),createdBy:account.uid,updatedBy:account.uid});
  tx.update(yRef,{nextNumber:no+1,lastRecordId:ref.id});return true;
 })
}
async function updateRecord(targetYear,id,expected,changes){
 await F.runTransaction(db,async tx=>{let ref=docRecord(targetYear,id),s=await tx.get(ref);if(!s.exists())throw Error("기록이 없습니다.");let r=s.data();if(r.version!==expected)throw Error("다른 곳에서 수정된 기록입니다. 목록의 최신 내용을 확인하고 다시 수정하세요.");tx.update(ref,{...changes,version:r.version+1,updatedAt:F.serverTimestamp(),updatedBy:account.uid})})
}
$("recordForm").onsubmit=async e=>{
 e.preventDefault();if(!ready||!year||!profile){msg("formError","온라인 연결을 확인하세요.");return}
 const targetYear=year,old=editing?records.find(r=>r.id===editing):null;
 try{
  if(editing&&!old)throw Error("기록이 더 이상 존재하지 않습니다.");
  let input=Object.fromEntries(["name","type","typeOther","created","disposed","reason"].map(k=>[k,$(k).value])),values={...validateFields(input),...getOwner(old)};
  $("saveBtn").disabled=true;msg("formError","");
  if(old){await updateRecord(targetYear,old.id,editVersion,values)}else await addRecord(targetYear,values);
  if(year===targetYear)resetForm();setStatus("서버에 저장되었습니다.");
 }catch(e){msg("formError",errText(e))}finally{$("saveBtn").disabled=!ready}
};
async function markDeleted(r,deleted){if(!ready||!me())return;if(!confirm(deleted?"이 기록을 삭제 처리하시겠습니까? 관리자만 복원할 수 있습니다.":"이 기록을 다시 활성화하시겠습니까?"))return;try{await updateRecord(year,r.id,r.version,{deleted});selected.delete(r.id);if(editing===r.id)resetForm()}catch(e){alert(errText(e))}}
function filtered(){
 let q=clean($("search").value).toLowerCase(),t=$("typeFilter").value,s=me()?$("statusFilter").value:"active";
 return records.filter(r=>(s==="all"||(s==="active"&&!r.deleted)||(s==="deleted"&&r.deleted)||(s==="unassigned"&&!r.deleted&&!r.ownerUid))&&(!t||r.type===t)&&(!q||[r.no,r.name,displayType(r),r.person,r.reason,r.created,r.disposed].join(" ").toLowerCase().includes(q)))
}
function render(){
 const all=filtered();screenPage=Math.min(Math.max(1,screenPage),Math.max(1,Math.ceil(all.length/SCREEN_PAGE_SIZE)));
 const list=all.slice((screenPage-1)*SCREEN_PAGE_SIZE,screenPage*SCREEN_PAGE_SIZE),tb=$("rows");tb.replaceChildren();
 for(let r of list){
  const tr=document.createElement("tr");if(r.deleted)tr.className="record-disabled";
  if(me()){const td=cell(tr,""),cb=document.createElement("input");cb.type="checkbox";cb.checked=selected.has(r.id);cb.disabled=!!r.deleted;cb.setAttribute("aria-label",r.no+"번 선택");cb.onchange=()=>{cb.checked?selected.add(r.id):selected.delete(r.id);summary()};td.append(cb)}
  cell(tr,r.no);cell(tr,r.name);cell(tr,displayType(r));cell(tr,r.created);cell(tr,r.disposed);cell(tr,r.reason);let p=cell(tr,r.person);if(me()&&!r.ownerUid){let span=document.createElement("div");span.textContent="미배정";span.className="compact-label";p.append(span)}
  let actions=cell(tr,"","row-actions");if(r.deleted){if(me())actions.append(button("복원",()=>markDeleted(r,false)))}else{actions.append(button("수정",()=>editRecord(r.id)));if(me())actions.append(button("삭제",()=>markDeleted(r,true),"danger"))}tb.append(tr)
 }
 if(!list.length){let tr=document.createElement("tr"),td=cell(tr,ready?"등록된 기록이 없습니다.":"기록을 불러오는 중입니다.","empty");td.colSpan=me()?9:8;tb.append(tr)}
 msg("count",records.filter(r=>!r.deleted).length+"건");summary();
}
function screenRows(){return filtered().slice((screenPage-1)*SCREEN_PAGE_SIZE,screenPage*SCREEN_PAGE_SIZE)}
function summary(){
 const all=filtered(),list=screenRows().filter(r=>!r.deleted),count=all.length,total=Math.max(1,Math.ceil(count/SCREEN_PAGE_SIZE));
 $("allCheck").checked=list.length>0&&list.every(r=>selected.has(r.id));$("allCheck").indeterminate=list.some(r=>selected.has(r.id))&&!$("allCheck").checked;
 msg("summary","총 "+count+"건"+(count?" · "+((screenPage-1)*SCREEN_PAGE_SIZE+1)+"–"+Math.min(screenPage*SCREEN_PAGE_SIZE,count)+"번 표시":"")+(me()?" · 선택 "+selected.size+"건":""));
 msg("pageLabel",screenPage+" / "+total);$("prevPage").disabled=screenPage<=1;$("nextPage").disabled=screenPage>=total;
}
$("prevPage").onclick=()=>{if(screenPage>1){screenPage--;render()}};
$("nextPage").onclick=()=>{if(screenPage*SCREEN_PAGE_SIZE<filtered().length){screenPage++;render()}};
$("allCheck").onchange=e=>{if(!me())return;for(let r of screenRows().filter(r=>!r.deleted))e.target.checked?selected.add(r.id):selected.delete(r.id);render()};
function filterChanged(){screenPage=1;render()}
$("search").oninput=filterChanged;$("typeFilter").onchange=filterChanged;$("statusFilter").onchange=filterChanged;
function loadYearSettings(y){let m=years.find(x=>x.year===String(y));$("yearInput").value=y;$("approvalInput").value=m?.approver||"";$("schoolInput").value=schoolNameForYear(y,m?.schoolName)}
function refreshYearList(){let tb=$("yearsList");tb.replaceChildren();for(let y of years){let tr=document.createElement("tr");cell(tr,y.year);cell(tr,schoolNameForYear(y.year,y.schoolName));cell(tr,y.approver);cell(tr,"").append(button("설정",()=>loadYearSettings(y.year)));tb.append(tr)}}
$("annualSettings").onclick=()=>{loadYearSettings(yearMeta()?.year||new Date().getFullYear());msg("yearError","");refreshYearList();$("yearDialog").showModal()};
$("yearInput").oninput=()=>{let y=$("yearInput").value,m=years.find(x=>x.year===y);$("approvalInput").value=m?.approver||"";$("schoolInput").value=schoolNameForYear(y,m?.schoolName)};
$("yearForm").onsubmit=async e=>{
 e.preventDefault();if(!me())return;
 let y=clean($("yearInput").value),approver=clean($("approvalInput").value),schoolName=clean($("schoolInput").value);
 if(!validYear(y)||!approver||approver.length>80||!schoolName||schoolName.length>50){msg("yearError","생성년도, 학교명(50자 이내), 결재담당자 이름을 확인하세요.");return}
 try{await F.runTransaction(db,async tx=>{let ref=docYear(y),s=await tx.get(ref);if(s.exists())tx.update(ref,{approver,schoolName});else tx.set(ref,{year:y,approver,schoolName,nextNumber:1,lastRecordId:""})});$("yearDialog").close();setStatus(y+"년 대장 설정 저장됨");if(years.some(x=>x.year===y)){$("yearSelect").value=y;selectYear(y)}}catch(e){msg("yearError",errText(e))}
};
function renderStaff(){let tb=$("staffList");tb.replaceChildren();for(let s of staff){let tr=document.createElement("tr");cell(tr,s.name);cell(tr,s.role==="admin"?"관리자":"교원 공용");cell(tr,s.active?"사용":"접근 차단");cell(tr,"").append(button("수정",()=>{for(let [id,v] of [["staffUid",s.uid],["staffName",s.name],["staffRole",s.role],["staffActive",String(s.active)]])$(id).value=v;msg("staffError","")}));tb.append(tr)}}
$("staffSettings").onclick=()=>{$("staffForm").reset();$("rosterNames").value=roster.join("\n");msg("rosterError","");msg("staffError","");renderStaff();$("staffDialog").showModal()};
$("rosterForm").onsubmit=async e=>{e.preventDefault();if(!me())return;let names=[...new Set($("rosterNames").value.split(/[\n,;]+/).map(clean).filter(Boolean))];if(names.length>100||names.some(n=>n.length>80)){msg("rosterError","성명은 80자, 명단은 100명 이내로 작성하세요.");return}try{await F.setDoc(rosterRef(),{names});msg("rosterError","처리담당자 명단을 저장했습니다.")}catch(e){msg("rosterError",errText(e))}};

$("staffReset").onclick=()=>{$("staffForm").reset();msg("staffError","")};
$("staffForm").onsubmit=async e=>{
 e.preventDefault();if(!me())return;let uid=clean($("staffUid").value),name=clean($("staffName").value),role=$("staffRole").value,active=$("staffActive").value==="true";
 if(!uid||uid.includes("/")||uid.length>128||!name||name.length>80){msg("staffError","UID와 성명을 확인하세요.");return}
 if(active&&staff.some(s=>s.uid!==uid&&s.role===role&&s.active)){msg("staffError","사용 중인 "+(role==="staff"?"교원 공용":"관리자")+" 계정이 이미 등록되어 있습니다. 먼저 기존 계정의 접근 권한을 해제하세요.");return}
 if(uid===account.uid&&(!active||role!=="admin")){msg("staffError","현재 로그인한 관리자 자신의 권한은 해제할 수 없습니다.");return}
 try{await F.setDoc(docUser(uid),{name,role,active});$("staffForm").reset();msg("staffError","계정 정보가 저장되었습니다.")}catch(e){msg("staffError",errText(e))}
};
for(let b of document.querySelectorAll("[data-close]"))b.onclick=()=>$(b.dataset.close).close();
$("migrate").onclick=()=>{if(!me()||!year||!ready){alert("관리자로 로그인하고 연도를 선택한 뒤 이관하세요.");return}$("migrateFile").click()};
async function legacyDocId(id){let bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id));return "legacy_"+Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,"0")).join("")}
$("migrateFile").onchange=async e=>{let file=e.target.files[0];if(!file)return;let targetYear=year,done=0,skipped=0;try{
 if(!ready||!me())throw Error("관리자 온라인 상태에서 진행하세요.");
 let list=migrationPlan(JSON.parse((await file.text()).replace(/^\uFEFF/,"")),[]);
 const uid=sharedUid();list=list.map(r=>({...r,ownerUid:uid&&roster.includes(r.person)?uid:""}));
 if(!confirm(targetYear+"년 대장에 기존 "+list.length+"건을 이관합니다. 처리담당자 명단에 없는 기록은 관리자에게만 표시됩니다. 계속할까요?"))return;
 $("migrate").disabled=true;
 for(let r of list){
  if(year!==targetYear||!me())throw Error("연도 또는 계정이 변경되어 이관을 중단했습니다.");
  let {legacyId,legacyNo,...values}=r;
  let added=await addRecord(targetYear,values,await legacyDocId(legacyId));added?done++:skipped++;
  setStatus("이관 진행 "+(done+skipped)+"/"+list.length);
 }
 alert("이관 완료: 추가 "+done+"건, 기존 이관 기록 "+skipped+"건 건너뜀.");
 }catch(err){alert("이관 중단: "+errText(err)+" / 추가 "+done+"건. 같은 파일을 다시 선택하면 완료된 기록은 중복 등록되지 않습니다.")}finally{e.target.value="";$("migrate").disabled=false}};
function scopeRecords(){let s=$("scope").value;return s==="selected"?records.filter(r=>selected.has(r.id)&&!r.deleted):s==="filtered"?filtered().filter(r=>!r.deleted):records.filter(r=>!r.deleted)}
function printData(){return outputRows(scopeRecords(),yearMeta()?.approver)}
function createPrint(list,root,date){
 root.replaceChildren();const wsum=widths.reduce((a,b)=>a+b,0),groups=pages(list);
 for(let [i,group] of groups.entries()){
  let wrap=document.createElement("section");wrap.className="sheet";
  let heading=document.createElement("h2");heading.className="print-title";heading.textContent="개인정보 파기대장";wrap.append(heading);
  let subtitle=document.createElement("div");subtitle.className="print-year";let acad=document.createElement("span");acad.textContent=year+"학년도";let school=document.createElement("span");school.className="print-school";school.textContent=outputSchool();subtitle.append(acad,school);wrap.append(subtitle);
  let table=document.createElement("table");table.className="ledger-print-table";let cg=document.createElement("colgroup");
  for(let w of widths){let c=document.createElement("col");c.style.width=(100*w/wsum)+"%";cg.append(c)}table.append(cg);
  let thead=document.createElement("thead"),tr=document.createElement("tr");for(let h of headers){let th=document.createElement("th");th.textContent=h;tr.append(th)}thead.append(tr);table.append(thead);
  let tb=document.createElement("tbody");
  for(let r of group){let tr=document.createElement("tr"),layout=rowLayout(r);tr.style.height=layout.height+"pt";for(let v of [r.no,r.name,r.type,r.created,r.disposed,r.reason,r.person,r.approval]){let td=cell(tr,String(v??"").replace(/\s+/g," "));td.style.fontSize=layout.font+"pt"}tb.append(tr)}table.append(tb);wrap.append(table);
  if(i===groups.length-1&&list.length){
   let bottom=document.createElement("div");bottom.className="print-approval";
   let d=document.createElement("div");d.className="print-date";d.textContent=date;bottom.append(d);
   let sign=document.createElement("table");sign.className="approval-table";sign.setAttribute("aria-label","결재란");let signCols=document.createElement("colgroup");for(let w of [13,29,29,29]){let c=document.createElement("col");c.style.width=w+"%";signCols.append(c)}sign.append(signCols);
   let body=document.createElement("tbody"),top=document.createElement("tr"),label=cell(top,"결\n재","approval-label");label.rowSpan=2;for(let title of ["담당자","교감","교장"]){let th=document.createElement("th");th.textContent=title;top.append(th)}let signature=document.createElement("tr");for(let j=0;j<3;j++)cell(signature,"");body.append(top,signature);sign.append(body);bottom.append(sign);wrap.append(bottom);
  }
  root.append(wrap)
 }return groups.length
}
function showPreviewPage(){
 let sheets=[...$("previewRoot").children],total=sheets.length;previewPageIndex=Math.max(0,Math.min(previewPageIndex,Math.max(total-1,0)));
 sheets.forEach((node,i)=>node.hidden=i!==previewPageIndex);
 msg("previewPage",(previewPageIndex+1)+" / "+Math.max(1,total));$("previewPrev").disabled=previewPageIndex===0;$("previewNext").disabled=previewPageIndex>=total-1;
 $("previewRoot").scrollTop=0;
}
$("previewPrev").onclick=()=>{previewPageIndex--;showPreviewPage()};$("previewNext").onclick=()=>{previewPageIndex++;showPreviewPage()};
function preview(){if(!me())return;let data=printData(),count=createPrint(data,$("previewRoot"),printDate());previewPageIndex=0;showPreviewPage();msg("previewInfo",year+"학년도 · "+data.length+"건 / "+count+"쪽");$("printBtn").disabled=!data.length;$("printExcel").disabled=!data.length}
function openPreview(){if(!me()||!ready||!year)return;setOptions($("scope"), [["all","전체 기록"],["filtered","검색 결과"],["selected","선택 기록"]],selected.size?"selected":"all");preview();$("printDialog").showModal()}
$("preview").onclick=openPreview;$("excel").onclick=openPreview;$("scope").onchange=preview;
$("printBtn").onclick=()=>{if(!me()||!ready)return;const list=printData();if(!list.length)return;createPrint(list,$("printRoot"),printDate());$("printDialog").close();window.print()};
window.addEventListener("afterprint",()=>$("printRoot").replaceChildren());
function download(blob,name){let a=document.createElement("a"),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000)}
$("printExcel").onclick=()=>{if(!me()||!ready)return;let a=printData();if(a.length)download(makeXlsx(a,year,printDate(),outputSchool()),year+"년_개인정보_파기대장.xlsx")};
init();
