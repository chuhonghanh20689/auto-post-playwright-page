import fs from "node:fs";
import path from "node:path";

type Calendar = { version?: number; timezone?: string; selection?: string; cycleDays?: number; months: Record<string, string[]> };
type CutoffRule =
  | { type: "none" }
  | { type: "fixed"; month: number; day: number; cutoffDaysBefore?: number }
  | { type: "lunar"; month: number; day: number; cutoffDaysBefore?: number };
type RotationState = { campaign: string; startedOn: string; endsOn: string; selectedAt: string };
const PROJECT_ROOT = path.resolve(__dirname, "..");
const CAMPAIGNS_DIR = process.env.SHARED_CAMPAIGNS_DIR?.trim() || path.resolve(__dirname, "..", "..", "campaigns");
const CONFIG_FILE = path.join(__dirname, "config", "campaign-config.json");
const STATE_FILE = path.join(__dirname, "data", "campaign-rotation-state.json");
const CALENDAR_FILE = process.env.SHARED_CAMPAIGN_CALENDAR?.trim() || path.resolve(__dirname, "..", "..", "campaign-calendar.json");
const CUTOFF_FILE = process.env.SHARED_CAMPAIGN_CUTOFF?.trim() || path.resolve(__dirname, "..", "..", "campaign-cutoff.json");
function readJson<T>(file: string): T { return JSON.parse(fs.readFileSync(file, "utf8")) as T; }
function writeJson(file: string, value: unknown): void { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8"); fs.renameSync(tmp, file); }
function dateInZone(date: Date, tz: string): string { const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date); const v = (k: string) => p.find(x => x.type === k)?.value || ""; return `${v("year")}-${v("month")}-${v("day")}`; }
function addDays(iso: string, n: number): string { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function jdFromDate(dd: number, mm: number, yy: number): number { const a = Math.floor((14 - mm) / 12), y = yy + 4800 - a, m = mm + 12 * a - 3; let jd = dd + Math.floor((153*m+2)/5) + 365*y + Math.floor(y/4) - Math.floor(y/100) + Math.floor(y/400) - 32045; if (jd < 2299161) jd = dd + Math.floor((153*m+2)/5) + 365*y + Math.floor(y/4) - 32083; return jd; }
function newMoon(k: number): number { const T=k/1236.85,T2=T*T,T3=T2*T,dr=Math.PI/180; let jd=2415020.75933+29.53058868*k+0.0001178*T2-0.000000155*T3; jd+=0.00033*Math.sin((166.56+132.87*T-0.009173*T2)*dr); const M=359.2242+29.10535608*k-0.0000333*T2-0.00000347*T3, Mpr=306.0253+385.81691806*k+0.0107306*T2+0.00001236*T3, F=21.2964+390.67050646*k-0.0016528*T2-0.00000239*T3; let C=(0.1734-0.000393*T)*Math.sin(M*dr)+0.0021*Math.sin(2*dr*M)-0.4068*Math.sin(Mpr*dr)+0.0161*Math.sin(2*dr*Mpr)-0.0004*Math.sin(3*dr*Mpr)+0.0104*Math.sin(2*dr*F)-0.0051*Math.sin(dr*(M+Mpr))-0.0074*Math.sin(dr*(M-Mpr))+0.0004*Math.sin(dr*(2*F+M))-0.0004*Math.sin(dr*(2*F-M))-0.0006*Math.sin(dr*(2*F+Mpr))+0.0010*Math.sin(dr*(2*F-Mpr))+0.0005*Math.sin(dr*(2*Mpr+M)); const dt=T < -11 ? 0.001+0.000839*T+0.0002261*T2-0.00000845*T3-0.000000081*T*T3 : -0.000278+0.000265*T+0.000262*T2; return jd+C-dt; }
function sunLongitude(jdn: number): number { const T=(jdn-2451545.0)/36525,T2=T*T,dr=Math.PI/180; const M=357.52910+35999.05030*T-0.0001559*T2-0.00000048*T*T2, L0=280.46645+36000.76983*T+0.0003032*T2; let DL=(1.914600-0.004817*T-0.000014*T2)*Math.sin(dr*M)+(0.019993-0.000101*T)*Math.sin(2*dr*M)+0.000290*Math.sin(3*dr*M); let L=(L0+DL)*dr; L-=Math.PI*2*Math.floor(L/(Math.PI*2)); return Math.floor(L/Math.PI*6); }
function getNewMoonDay(k: number, tz: number): number { return Math.floor(newMoon(k)+0.5+tz/24); }
function getSunLongitude(day: number, tz: number): number { return sunLongitude(day-0.5-tz/24); }
function getLunarMonth11(year: number, tz: number): number { const off=jdFromDate(31,12,year)-2415021, k=Math.floor(off/29.530588853), nm=getNewMoonDay(k,tz); return getSunLongitude(nm,tz)>=9?getNewMoonDay(k-1,tz):nm; }
function getLeapMonthOffset(a11: number, tz: number): number { const k=Math.floor(0.5+(a11-2415021.076998695)/29.530588853); let i=1, last=getSunLongitude(getNewMoonDay(k+i,tz),tz); let arc; do { arc=last; i++; last=getSunLongitude(getNewMoonDay(k+i,tz),tz); } while(arc!==last && i<14); return i-1; }
function lunarToSolar(day: number, month: number, year: number, tz=7): string { const a11=month<11?getLunarMonth11(year-1,tz):getLunarMonth11(year,tz), b11=month<11?getLunarMonth11(year,tz):getLunarMonth11(year+1,tz); const k=Math.floor(0.5+(a11-2415021.076998695)/29.530588853); let off=month-11; if(off<0) off+=12; if(b11-a11>365){const leap=getLeapMonthOffset(a11,tz); let leapMonth=leap-2; if(leapMonth<0) leapMonth+=12; if(month>=11 && month<=leapMonth) off++;} const monthStart=getNewMoonDay(k+off,tz); const d=monthStart+day-1; const dt=new Date((d-2440588)*86400000); return dt.toISOString().slice(0,10); }
function cutoffDate(rule: CutoffRule | undefined, year: number, today: string): string | null { if(!rule || rule.type==="none") return null; let event=rule.type==="fixed" ? `${year}-${String(rule.month).padStart(2,"0")}-${String(rule.day).padStart(2,"0")}` : lunarToSolar(rule.day,rule.month,year); if(rule.type==="lunar" && event<today) event=lunarToSolar(rule.day,rule.month,year+1); return addDays(event,-(rule.cutoffDaysBefore||0)); }
function main(): void {
 if(!fs.existsSync(CALENDAR_FILE)) throw new Error(`Không tìm thấy lịch campaign: ${CALENDAR_FILE}`);
 if(!fs.existsSync(CUTOFF_FILE)) throw new Error(`Không tìm thấy lịch cutoff: ${CUTOFF_FILE}`);
 const cal=readJson<Calendar>(CALENDAR_FILE), cutoff=readJson<{timezone?:string;default?:CutoffRule;campaigns:Record<string,CutoffRule>}>(CUTOFF_FILE);
 if(!cal.months || typeof cal.months!=="object") throw new Error("campaign-calendar.json thiếu object months.");
 const tz=cal.timezone||cutoff.timezone||"Asia/Ho_Chi_Minh", today=dateInZone(new Date(),tz), year=Number(today.slice(0,4)), month=String(Number(today.slice(5,7)));
 const raw=cal.months[month]; if(!Array.isArray(raw)||!raw.length) throw new Error(`Tháng ${month} chưa có campaign trong ${CALENDAR_FILE}.`);
 const candidates=[...new Set(raw.map(x=>String(x).trim()).filter(Boolean))];
 for(const id of candidates) if(!fs.existsSync(path.join(CAMPAIGNS_DIR,`${id}.json`))) throw new Error(`Campaign "${id}" không có file ${path.join(CAMPAIGNS_DIR,`${id}.json`)}`);
 const eligible=candidates.filter(id=>{const rule=cutoff.campaigns?.[id]||cutoff.default||{type:"none"}; const stop=cutoffDate(rule,year,today); if(stop && today>=stop){console.log(`⏹ ${id}: đã đến cutoff ${stop}`); return false;} return true;});
 if(!eligible.length) throw new Error(`Không còn campaign hợp lệ cho tháng ${month} sau khi áp dụng cutoff. Kiểm tra campaign-calendar.json và campaign-cutoff.json.`);
 const cycleDays=Math.max(1,Math.floor(cal.cycleDays||4)); let state:RotationState|undefined;
 if(fs.existsSync(STATE_FILE)){try{state=readJson<RotationState>(STATE_FILE);}catch{/* recreate invalid state */}}
 let selected=state?.campaign;
 const stateValid=!!state && eligible.includes(state.campaign) && today>=state.startedOn && today<=state.endsOn;
 if(!stateValid){const previous=state?.campaign; const choices=eligible.length>1?eligible.filter(x=>x!==previous):eligible; selected=choices[Math.floor(Math.random()*choices.length)]; state={campaign:selected,startedOn:today,endsOn:addDays(today,cycleDays-1),selectedAt:new Date().toISOString()}; writeJson(STATE_FILE,state); console.log(`🎲 Bắt đầu chu kỳ ${cycleDays} ngày: ${selected} (${today} → ${state.endsOn})`);}
 else console.log(`🔁 Giữ campaign ${selected} trong chu kỳ đến hết ${state!.endsOn}`);
 const cfg=fs.existsSync(CONFIG_FILE)?readJson<Record<string,unknown>>(CONFIG_FILE):{}; writeJson(CONFIG_FILE,{...cfg,currentCampaign:selected});
 console.log(`📅 Ngày: ${today} (${tz}) | Campaign: ${selected} | Cutoff file: ${CUTOFF_FILE}`);
}
main();
