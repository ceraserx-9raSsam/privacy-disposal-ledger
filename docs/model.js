export const TYPES=["기록물","인쇄물","파일","기타"];
export const clean=x=>String(x??"").trim();
export function normalizeDate(v){let t=clean(v);if(!t)return "";if(/^\d{8}$/.test(t))t=t.slice(0,4)+"-"+t.slice(4,6)+"-"+t.slice(6);if(!/^\d{4}-\d{2}-\d{2}$/.test(t))return null;let d=new Date(t+"T00:00:00Z");return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===t?t:null}
export function validateFields(input){
 let name=clean(input.name),type=clean(input.type),typeOther=type==="기타"?clean(input.typeOther):"",created=normalizeDate(input.created),disposed=normalizeDate(input.disposed),reason=clean(input.reason);
 if(!name||name.length>500)throw Error("개인정보파일명을 500자 이내로 입력하세요.");
 if(!TYPES.includes(type))throw Error("자료의 종류를 선택하세요.");
 if(type==="기타"&&(!typeOther||typeOther.length>80))throw Error("기타 자료 종류를 80자 이내로 입력하세요.");
 if(!created||disposed===null)throw Error("유효한 날짜를 입력하세요. (예: 20260303)");
 if(disposed&&disposed<created)throw Error("폐기일은 생성일보다 빠를 수 없습니다.");
 if(reason.length>300)throw Error("폐기사유는 300자 이내로 입력하세요.");
 return {name,type,typeOther,created,disposed,reason};
}
export function displayType(r){return r.type==="기타"?r.typeOther:r.type}
export function legacyType(type){
 let v=clean(type);if(TYPES.includes(v)&&v!=="기타")return {type:v,typeOther:""};
 if(v==="전자파일"||v==="전자문서")return {type:"파일",typeOther:""};
 // 기존 종이문서 값은 모호하므로 원문을 기타로 보존.
 return {type:"기타",typeOther:v||"기타"};
}
export function validYear(year){return /^\d{4}$/.test(String(year))&&Number(year)>=1900&&Number(year)<=2200}
export function outputRows(list,approval){return list.filter(r=>!r.deleted).map(r=>({no:r.no,name:r.name,type:displayType(r),created:r.created,disposed:r.disposed,reason:r.reason,person:r.person,approval:approval||""}))}
export function selectOwner(r,staff){const m=staff.filter(x=>x.active&&x.name===clean(r.person));return m.length===1?m[0].uid:""}
export function migrationPlan(data,staff){
 if(!data||data.format!=="chuja-privacy-disposal"||data.version!==1||!Array.isArray(data.records))throw Error("기존 개인정보 파기대장의 JSON 백업을 선택하세요.");
 if(data.records.length>10000)throw Error("한 번에 10,000건까지 이관할 수 있습니다.");
 let seen=new Set();
 return data.records.map((r,i)=>{
  if(!r||typeof r!=="object")throw Error((i+1)+"번째 기록이 잘못되었습니다.");
  let id=clean(r.id)||("legacy-number-"+clean(r.no));if(seen.has(id))throw Error("중복 기록 ID가 있습니다.");seen.add(id);
  let person=clean(r.person);if(!person||person.length>80)throw Error((i+1)+"번째 처리담당자를 확인하세요.");
  let fields=validateFields({...r,...legacyType(r.type)});
  return {legacyId:id,legacyNo:Number(r.no)||i+1,person,ownerUid:selectOwner(r,staff),...fields};
 }).sort((a,b)=>a.legacyNo-b.legacyNo);
}
