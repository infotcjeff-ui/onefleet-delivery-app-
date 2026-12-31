"use client";

import { ConsoleToast } from "./console-toast";

import { FormEvent, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AdminConsoleShell } from "@/components/layout/admin-console-shell";
import { ConsoleButton, ConsolePill } from "@/components/layout/admin-console-primitives";
import { useCatalog } from "@/lib/console/catalog";
import { Boxes, Building2, ContactRound, Copy, Eye, FileSpreadsheet, ImageIcon, PackagePlus, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { ResourceExcelImportDialog, type ResourceFieldDef } from "@/components/layout/resource-excel-import-dialog";

type Kind = "warehouse" | "inventory" | "customers";
type Row = { id: string; name: string; type?: string; status?: string; address?: string; manager?: string; phone?: string; code?: string; warehouse?: string; quantity?: number; reserved?: number; safety?: number; unit?: string; weight?: number; sku?: string; barcode?: string; image?: string; email?: string; note?: string; updated: string };

const EAN_L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const EAN_G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"];
const EAN_R = ["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"];
const EAN_PARITY = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];

function Ean13Barcode({ code }: { code: string }) {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 13) {
    return (
      <div className="tw:flex tw:flex-col tw:items-center tw:gap-2">
        <QRCodeSVG value={code} size={132} level="M" includeMargin />
        <span className="tw:font-mono tw:text-sm tw:font-semibold tw:tracking-wider">{code}</span>
      </div>
    );
  }
  const first = Number(digits[0]);
  const parity = EAN_PARITY[first];
  let bits = "101";
  for (let i = 1; i <= 6; i++) {
    const d = Number(digits[i]);
    bits += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  bits += "01010";
  for (let i = 7; i <= 12; i++) {
    bits += EAN_R[Number(digits[i])];
  }
  bits += "101";
  const barWidth = 2;
  const height = 72;
  const svgWidth = bits.length * barWidth + 24;
  return (
    <div className="tw:flex tw:flex-col tw:items-center tw:gap-1.5">
      <svg
        width={svgWidth}
        height={height + 16}
        viewBox={`0 0 ${svgWidth} ${height + 16}`}
        role="img"
        aria-label={`EAN-13 條碼 ${digits}`}
        className="tw:max-w-full tw:h-auto"
      >
        <rect x="0" y="0" width={svgWidth} height={height + 16} fill="#ffffff" />
        {bits.split("").map((b, i) => {
          if (b !== "1") return null;
          const isGuard = i < 3 || (i >= 45 && i < 50) || i >= 92;
          return <rect key={i} x={12 + i * barWidth} y={4} width={barWidth} height={isGuard ? height + 8 : height} fill="#111827" />;
        })}
        <text x={svgWidth / 2} y={height + 14} textAnchor="middle" fontFamily="monospace" fontSize="13" fontWeight="600" fill="#111827" letterSpacing="2">
          {digits}
        </text>
      </svg>
    </div>
  );
}
function generateEan13(): string {
  const digits = ["4", "8", "9"];
  while (digits.length < 12) digits.push(String(Math.floor(Math.random() * 10)));
  const sum = digits.reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  const check = (10 - (sum % 10)) % 10;
  return `${digits.join("")}${check}`;
}
const config = {
  warehouse: { title: "倉庫", caption: "倉庫管理與倉存概況", key: "onefleet_custom_warehouses", icon: Building2, fields: [["name","倉庫名稱","text","必填"],["type","倉庫類型","select","一般倉庫,冷藏倉庫,危險品倉庫"],["address","地址","text","必填"],["manager","負責人","text",""],["phone","電話","tel",""],["status","營運狀態","select","營運中,盤點維修中,關閉"],["code","倉庫代碼","text",""]], tabs:["全部","營運中","盤點維修中","關閉"] },
  inventory: { title: "庫存", caption: "追蹤各倉庫貨品數量與補貨狀態", key: "onefleet_custom_inventory", icon: Boxes, fields: [["name","貨品名稱","text","必填"],["warehouse","存放倉庫","warehouse","必填"],["sku","SKU","text",""],["barcode","國際條碼 (EAN-13)","text","留空自動產生"],["image","貨品圖片網址","url","選填"],["type","分類","select","包裝材料,電子產品,食品,其他"],["quantity","目前數量","number","必填"],["safety","安全庫存量","number",""],["unit","計量單位","text","件"],["weight","重量 (單個，kg)","number","選填"],["note","備註","text",""]], tabs:["全部","低庫存","缺貨"] },
  customers: { title: "客戶", caption: "管理寄件人與收件人名錄", key: "onefleet_custom_customers", icon: ContactRound, fields: [["name","客戶名稱","text","必填"],["type","客戶類型","select","寄件人,收件人,兩者"],["phone","聯絡電話","tel","必填"],["email","電子郵件","email",""],["address","公司／送貨地址","text",""],["note","備註","text",""]], tabs:["全部","寄件人","收件人","兩者"] }
} as const;

export function DeliveryResourcePage({ kind }: { kind: Kind }) {
 const meta=config[kind]; const Icon=meta.icon;
 const catalog=useCatalog<Row>(meta.key);
 const warehouses=useCatalog<Row>("onefleet_custom_warehouses");
 const rows=catalog.rows;
 const [tab,setTab]=useState("全部"); const [query,setQuery]=useState(""); const [editing,setEditing]=useState<Row|null>(null); const [creating,setCreating]=useState(false); const [importing,setImporting]=useState(false); const [details,setDetails]=useState<Row|null>(null); const [deleting,setDeleting]=useState<Row|null>(null);
 const [message,setMessage]=useState<{text:string;tone:"success"|"error"}|null>(null);
 const warehouseNames=useMemo(()=>warehouses.rows.map(w=>w.name).filter(Boolean),[warehouses.rows]);
 const importFields:ResourceFieldDef[]=useMemo(()=>meta.fields.map(([key,label,type,options])=>({key,label,type:type as ResourceFieldDef["type"],options:type==="select"?options:undefined,required:options==="必填"})),[meta.fields]);
 async function importRows(items:Record<string,string|number|undefined>[]){
   const now=Date.now();
   const created:Row[]=items.map((values,idx)=>{
     const idSuffix=String(now+idx).slice(-6);
     const row:Row={
       ...(values as Partial<Row>),
       name:String(values.name??""),
       id:kind==="customers"?`CUST${idSuffix.slice(-3)}`:kind==="warehouse"?`OFWH${idSuffix.slice(-3)}`:`ITM-${idSuffix}`,
       updated:new Date().toISOString(),
     };
     if(kind==="inventory"){
       row.quantity=typeof values.quantity==="number"?values.quantity:Number(values.quantity||0);
       row.safety=values.safety!==undefined&&values.safety!==""?Number(values.safety):undefined;
       row.weight=values.weight!==undefined&&values.weight!==""?Number(values.weight):undefined;
       row.unit=values.unit?String(values.unit):"件";
       row.barcode=values.barcode?String(values.barcode).trim()||generateEan13():generateEan13();
     }
     return row;
   });
   return persist([...created,...rows],`已從 Excel 新增 ${created.length} 筆${meta.title}`);
 }
 async function persist(next:Row[], note:string) {
   try { await catalog.save(next); setMessage({text:note,tone:"success"}); return true; }
   catch (error) { setMessage({text:error instanceof Error?error.message:"儲存失敗，請稍後再試。",tone:"error"}); return false; }
 }
 const visible=useMemo(()=>rows.filter(r=>{const matchesTab=tab==="全部"||(kind==="inventory"?(tab==="缺貨"?(r.quantity??0)<=0:tab==="低庫存"?(r.quantity??0)>0&&(r.quantity??0)<=(r.safety??0):true):r.status===tab||r.type===tab); return matchesTab&&(!query||Object.values(r).join(" ").toLowerCase().includes(query.toLowerCase()));}),[rows,tab,query,kind]);
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);const values=Object.fromEntries(data.entries()) as Record<string,string>;const row:Row={...(editing??{} as Row),...values,id:editing?.id??(kind==="customers"?`CUST${String(Date.now()).slice(-3)}`:kind==="warehouse"?`OFWH${String(Date.now()).slice(-3)}`:`ITM-${String(Date.now()).slice(-6)}`),updated:new Date().toISOString()};if(kind==="inventory"){row.quantity=Number(values.quantity||0);row.safety=values.safety?Number(values.safety):undefined;row.weight=values.weight?Number(values.weight):undefined;row.barcode=values.barcode?.trim()||editing?.barcode||generateEan13();}if(await persist(editing?rows.map(r=>r.id===editing.id?row:r):[row,...rows],editing?`已更新${meta.title}`:`已新增${meta.title}`)){setCreating(false);setEditing(null);}}
 const total=rows.length, active=kind==="warehouse"?rows.filter(r=>r.status==="營運中").length:kind==="inventory"?rows.reduce((n,r)=>n+(r.quantity??0),0):rows.filter(r=>r.type==="寄件人"||r.type==="兩者").length;
 const third=kind==="warehouse"?rows.reduce((n,r)=>n+(r.type==="一般倉庫"?1:0),0):kind==="inventory"?rows.filter(r=>(r.quantity??0)>0&&(r.quantity??0)<=(r.safety??0)).length:rows.filter(r=>r.type==="收件人"||r.type==="兩者").length;
 const close=()=>{setCreating(false);setEditing(null);};
  return <AdminConsoleShell title={meta.title} eyebrow="配送單管理" subtitle={meta.caption}><section className="console-page resource-page"><header className="console-page-heading resource-page-tools"><div className="resource-heading"><h2>{meta.title}</h2></div><ConsoleButton onClick={()=>void catalog.refresh()} disabled={!catalog.ready}><RefreshCw size={14}/> 重新整理</ConsoleButton></header>
 {catalog.error && <ConsoleToast tone="error" text={`資料載入失敗：${catalog.error}`} testId="catalog-error" onRetry={() => void catalog.refresh()} />}
 {message && <ConsoleToast {...message} onDismiss={() => setMessage(null)} />}
 <div className="stats-grid resource-stats"><Stat label={kind==="warehouse"?"倉庫總數":kind==="inventory"?"品項數":"客戶總數"} value={total} icon={<Icon size={17}/>}/><Stat label={kind==="warehouse"?"營運中":kind==="inventory"?"總數量":"寄件人"} value={active} icon={<PackagePlus size={17}/>} tone="blue"/><Stat label={kind==="warehouse"?"庫存品項":kind==="inventory"?"低庫存數":"收件人"} value={third} icon={<Boxes size={17}/>} tone="amber"/></div>
 <section className="resource-list"><header className="resource-list-header"><div><h3><Icon size={17}/>{meta.title}列表</h3><small>{visible.length} 筆資料</small></div><div className="tw:flex tw:items-center tw:gap-2"><ConsoleButton onClick={()=>setImporting(true)} disabled={!catalog.ready}><FileSpreadsheet size={15}/> Excel 匯入</ConsoleButton><ConsoleButton primary onClick={()=>setCreating(true)} disabled={!catalog.ready}><Plus size={15}/> 新增{meta.title}</ConsoleButton></div></header><div className="resource-tabs" role="tablist" aria-label={`${meta.title}篩選`}>{meta.tabs.map(t=><button type="button" role="tab" aria-selected={tab===t} className={tab===t?"selected":""} onClick={()=>setTab(t)} key={t}>{t}</button>)}</div><div className="resource-tools"><label className="search-box"><Search size={14}/><input aria-label={`搜尋${meta.title}`} placeholder={kind==="inventory"?"搜尋貨品名稱、SKU、條碼或倉庫":`搜尋${meta.title}名稱、電話或地址`} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" onClick={()=>setQuery("")} aria-label="清除搜尋">×</button>}</label><span className="resource-count">共 {rows.length} 筆</span></div>
 {kind==="inventory"&&warehouses.ready&&warehouses.rows.length===0&&<p className="resource-warning">尚未建立任何倉庫，請先新增倉庫再建立庫存。</p>}
 <div className="resource-table-wrap"><table className="delivery-table resource-table"><thead><tr>{(kind==="warehouse"?["倉庫","地址","負責人","容量／品項","狀態","操作"]:kind==="inventory"?["貨品","倉庫","分類","數量／狀態","SKU","操作"]:["客戶","類型","聯絡電話","電子郵件","地址","操作"]).map(x=><th key={x}>{x}</th>)}</tr></thead><tbody><AnimatePresence initial={false}>{visible.map((r,i)=><motion.tr key={r.id} initial={{opacity:0,y:5}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{delay:Math.min(i*.025,.25)}}><td><button className="resource-name" onClick={()=>setDetails(r)}>{r.name}<small>{r.code||r.sku||r.id}</small></button></td>{kind==="warehouse"?<><td className="resource-secondary">{r.address}</td><td>{r.manager||"—"}<small className="resource-subline">{r.phone}</small></td><td>{rows.filter(x=>x.warehouse===r.name).length} 品項</td><td><ConsolePill tone={r.status==="營運中"?"success":r.status==="關閉"?"danger":"warning"}>{r.status}</ConsolePill></td></>:kind==="inventory"?<><td>{r.warehouse}</td><td>{r.type}</td><td><strong>{r.quantity} {r.unit}</strong><small className="resource-subline">{(r.quantity??0)<=0?"缺貨":(r.quantity??0)<=(r.safety??0)?"低庫存":"充足"} · 安全庫存 {r.safety??"—"}{r.reserved?` · 已保留 ${r.reserved}`:""}</small></td><td>{r.sku||r.id}{r.barcode&&<small className="resource-subline">{r.barcode}</small>}</td></>:<><td><ConsolePill tone={r.type==="寄件人"?"info":r.type==="收件人"?"success":"warning"}>{r.type}</ConsolePill></td><td>{r.phone}</td><td>{r.email||"—"}</td><td className="resource-secondary">{r.address||"—"}</td></>}<td><div className="row-actions"><button title="檢視" aria-label={`檢視${r.name}`} onClick={()=>setDetails(r)}><Eye size={14}/></button><button title="編輯" aria-label={`編輯${r.name}`} onClick={()=>setEditing(r)}><Pencil size={14}/></button><button title={(r.reserved??0)>0?"仍有派單保留，不可刪除":"刪除"} aria-label={`刪除${r.name}`} disabled={(r.reserved??0)>0} onClick={()=>setDeleting(r)}><Trash2 size={14}/></button></div></td></motion.tr>)}</AnimatePresence></tbody></table>{catalog.ready&&visible.length===0&&<div className="dispatch-empty"><Icon size={25}/><strong>{catalog.ready?(query||tab!=="全部"?"沒有符合條件的資料":"名錄還是空的"):"載入中…"}</strong><p>新增資料，開始管理{meta.title}。</p>{catalog.ready&&<ConsoleButton primary onClick={()=>{setQuery("");setTab("全部");if(!query&&tab==="全部")setCreating(true);}}>＋ 新增{meta.title}</ConsoleButton>}</div>}</div><footer className="dispatch-list-footer"><span>顯示 {visible.length} / {rows.length} 筆</span><span>資料儲存於伺服器目錄</span></footer></section>
 {(creating||editing)&&<div className="console-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className="console-modal resource-modal" role="dialog" aria-modal="true" aria-labelledby="resource-form-title"><header><div><h3 id="resource-form-title">{editing?`編輯${meta.title}`:`新增${meta.title}`}</h3><p>請填寫以下資料。</p></div><button onClick={close} aria-label="關閉"><X size={18}/></button></header><form onSubmit={save}><div className="resource-form-grid">{meta.fields.map(([key,label,type,options])=><label key={key}>{label}{type==="select"?<select name={key} defaultValue={editing?.[key as keyof Row] as string||""}><option value="">請選擇</option>{options.split(",").map(o=><option key={o}>{o}</option>)}</select>:type==="warehouse"?<select name={key} defaultValue={editing?.warehouse||""} required={options==="必填"}><option value="">請選擇倉庫</option>{warehouseNames.map(name=><option key={name} value={name}>{name}</option>)}</select>:<input name={key} type={type} defaultValue={editing?.[key as keyof Row] as string||""} required={options==="必填"} min={type==="number"?(key==="quantity"?(editing?.reserved??0):0):undefined} step={type==="number"&&key==="weight"?"any":undefined} placeholder={options==="必填"?"請輸入":"選填"}/>}</label>)}</div>{editing?.reserved?<p className="resource-warning" role="note">此品項有 {editing.reserved} 件被派單保留；「已保留」數量由派單流程自動維護，不可在此修改。</p>:null}<footer><ConsoleButton type="button" onClick={close}>取消</ConsoleButton><ConsoleButton primary type="submit">{editing?"儲存變更":`建立${meta.title}`}</ConsoleButton></footer></form></section></div>}
 {details&&<div className="resource-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setDetails(null);}}><motion.aside className="resource-drawer" initial={{x:"100%"}} animate={{x:0}} exit={{x:"100%"}}><header><div><span className="console-eyebrow">{meta.title}詳情</span><h3>{details.name}</h3><small>{details.id}</small></div><button onClick={()=>setDetails(null)} aria-label="關閉"><X size={18}/></button></header><div className="resource-detail-body">{kind==="inventory"&&(<div className="tw:mb-4 tw:space-y-4"><div className="tw:overflow-hidden tw:rounded-xl tw:border tw:border-slate-200 tw:bg-slate-50">{details.image?<img src={details.image} alt={details.name} className="tw:h-48 tw:w-full tw:object-contain tw:bg-white"/>:<div className="tw:flex tw:h-40 tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:text-slate-400"><ImageIcon size={32}/><span className="tw:text-xs">暫無貨品圖片</span></div>}</div><div className="tw:rounded-xl tw:border tw:border-slate-200 tw:bg-white tw:p-4 tw:text-center"><div className="tw:mb-2 tw:flex tw:items-center tw:justify-center tw:gap-2 tw:text-xs tw:font-medium tw:text-slate-600"><span>司機掃描條碼</span>{(details.barcode||details.sku||details.id)&&<button type="button" title="複製條碼" aria-label="複製條碼" className="tw:inline-flex tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0 tw:text-slate-400 tw:hover:text-slate-700" onClick={()=>{const code=details.barcode||details.sku||details.id;void navigator.clipboard?.writeText(code);setMessage({text:`已複製條碼 ${code}`,tone:"success"});}}><Copy size={13}/></button>}</div><Ean13Barcode code={details.barcode||details.sku||details.id}/><p className="tw:mt-2 tw:text-[11px] tw:text-slate-500">司機掃描此條碼即可檢視貨品資料</p></div></div>)}{Object.entries(details).filter(([k,v])=>k!=="updated"&&k!=="id"&&k!=="image"&&v!==undefined&&v!=="").map(([k,v])=><div className="resource-detail-row" key={k}><span>{fieldLabel(k)}</span><strong>{String(v)}{k==="barcode"&&<button type="button" title="複製條碼" aria-label="複製條碼" className="tw:ml-2 tw:inline-flex tw:align-middle tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0 tw:text-muted-foreground tw:hover:text-foreground" onClick={()=>{void navigator.clipboard?.writeText(String(v));setMessage({text:`已複製條碼 ${v}`,tone:"success"});}}><Copy size={13}/></button>}</strong></div>)}<div className="resource-detail-row"><span>最後更新</span><strong>{details.updated?new Date(details.updated).toLocaleString("zh-HK"):"—"}</strong></div></div><footer><ConsoleButton onClick={()=>{setEditing(details);setDetails(null);}}><Pencil size={14}/> 編輯</ConsoleButton><ConsoleButton primary onClick={()=>setDetails(null)}>關閉</ConsoleButton></footer></motion.aside></div>}
 {deleting&&<div className="console-modal-backdrop"><section className="console-modal delete-modal" role="alertdialog" aria-modal="true"><header><div><h3>確認刪除{meta.title}</h3><p>確定要刪除「{deleting.name}」？此操作無法復原。</p></div><button onClick={()=>setDeleting(null)} aria-label="關閉"><X size={18}/></button></header><footer><ConsoleButton onClick={()=>setDeleting(null)}>取消</ConsoleButton><button className="console-button resource-danger" onClick={async()=>{if(await persist(rows.filter(r=>r.id!==deleting.id),`已刪除${meta.title}`)){setDeleting(null);if(details?.id===deleting.id)setDetails(null);}}}>確認刪除</button></footer></section></div>}
 <ResourceExcelImportDialog open={importing} kind={kind} title={meta.title} fields={importFields} warehouseNames={warehouseNames} onClose={()=>setImporting(false)} onImport={importRows} />
 </section></AdminConsoleShell>;
}
function Stat({label,value,icon,tone=""}:{label:string;value:number;icon:React.ReactNode;tone?:string}){return <article className="dispatch-stat"><span className={`dispatch-stat-icon ${tone}`}>{icon}</span><span><small>{label}</small><strong>{value.toLocaleString("zh-HK")}</strong></span></article>}
function fieldLabel(key:string){return ({type:"類型",status:"狀態",address:"地址",manager:"負責人",phone:"聯絡電話",code:"倉庫代碼",warehouse:"存放倉庫",quantity:"目前數量",reserved:"已保留",safety:"安全庫存量",unit:"計量單位",weight:"重量 (單個，kg)",sku:"SKU",barcode:"國際條碼 (EAN-13)",image:"貨品圖片網址",email:"電子郵件",note:"備註"} as Record<string,string>)[key]||key}
