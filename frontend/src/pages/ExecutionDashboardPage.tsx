import {useState, useEffect} from "react";
import {Activity,ArrowRight,ChevronDown,ChevronRight,Check,CircleAlert,Clock3,Download,FlaskConical,History,Play,Search,Settings2,X,ChartNoAxesCombined} from "lucide-react";
import type {RunExecuteResponse,RunBatchSummary,DeclarativeTestSpec,ExecutionResult} from "../types/contracts";
import sampleData from "../sample.json";

const sample = sampleData as unknown as RunExecuteResponse;
const examples: Record<string,string> = {tc_01:"Đặt hàng từ giỏ đang mở",tc_02:"Cập nhật số lượng ở biên trên (99)",tc_03:"Từ chối số lượng bằng 0"};
const filters = ["ALL","PASS","FAIL","ERROR"] as const;
const labels = ["Tất cả","Pass","Fail","Error"];
type Props = {
  targetBaseUrl:string; onChangeTargetBaseUrl:(url:string)=>void;
  runBatches:RunBatchSummary[]; activeRun:RunExecuteResponse|null; tests:DeclarativeTestSpec[];
  running:boolean; onSelectBatch:(id:string)=>void; onRunAllTests:()=>Promise<void>;
  onPrepare:()=>void; onReview:()=>void; specName:string;
};
function exportRun(run:RunExecuteResponse,demo:boolean){
  // Export metrics only. Headers and payloads can contain secrets.
  const rows=run.results.map(r=>[r.test_id,r.overall_status,r.tiers.http_status.expected,
    r.tiers.http_status.actual,r.tiers.response_schema.passed,r.tiers.business_state.passed,r.teardown_status,r.latency_ms]);
  const csv=[["test_id","status","expected","actual","schema","business","teardown","ms"],...rows]
    .map(row=>row.map(cell=>'"'+String(cell??"").replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(",")).join("\r\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  link.download=(demo?"DEMO-":"")+run.run_batch_id+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
function JsonBox({title,data}:{title:string;data:unknown}){
  return <div><strong>{title}</strong><pre>{JSON.stringify(data,(key,val)=>
    /authorization|token|password|secret|cookie|api[-_]?key/i.test(key)?"••••":val,2)??"—"}</pre></div>
}
function Detail({result:r}:{result:ExecutionResult}){
  const {http_status:h,response_schema:s,business_state:b}=r.tiers;
  return <div className="detail">
    <div className="checks">
      <div><strong>T1 · HTTP Status</strong><p>Kỳ vọng {h.expected} · Thực tế {h.actual??"—"}</p></div>
      <div><strong>T2 · Response Schema</strong><p>{s.errors.join(" · ")||"Không ghi nhận lỗi schema."}</p></div>
      <div><strong>T3 · Business State</strong><p>{b.detail||"Không có đối chiếu bổ sung."}</p></div>
    </div>
    <div className="payload"><JsonBox title="Request Sent" data={r.request_sent}/><JsonBox title="Response Received" data={r.response_received}/></div>
  </div>
}
export function ExecutionDashboardPage(p:Props){
  const [preview,setPreview]=useState(false);
  const [config,setConfig]=useState(false);
  const [filter,setFilter]=useState<typeof filters[number]>("ALL");
  const [query,setQuery]=useState("");
  const [open,setOpen]=useState("");
  const offline=location.protocol==="file:";
  const demo=preview||!p.activeRun;
  const run=demo?sample:p.activeRun!;
  const {summary:s,results}=run;
  const counts=[s.total,s.passed,s.failed,s.errors];
  const pct=(n:number)=>s.total?Math.round(n/s.total*1000)/10:0;
  const pass=pct(s.passed);
  const cover=[
    ["Test chạy được",s.executable_test_rate_pct??pct(s.total-(s.setup_errors??s.errors)),"#7254ed"],
    ["Endpoint Coverage",s.endpoint_coverage_pct,"#3386ef"],
    ["Method Coverage",s.method_coverage_pct,"#12b49c"]
  ] as const;
  const avg=results.length?Math.round(results.reduce((sum,r)=>sum+r.latency_ms,0)/results.length):0;
  const names=new Map(p.tests.map(t=>[t.test_id,t.title]));
  const rows=results.map(r=>({
    r, title:(demo?examples[r.test_id]:names.get(r.test_id))||r.test_id,
    method:String(r.request_sent?.method??"—"),
    path:String(r.request_sent?.url??"").replace(/^https?:\/\/[^/]+/,"")
  })).filter(({r,title,method,path})=>(filter==="ALL"||r.overall_status===filter)&&
      [title,method,path,r.test_id,r.teardown_status,r.failure_category].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(()=>{setFilter("ALL");setOpen("");setQuery("")},[run.run_batch_id]);
  useEffect(()=>{setPreview(false)},[p.activeRun]);
  return <div className="dash">
    <div className="heading">
      <div><h1>Execution Dashboard</h1>
        <p>{demo?"MiniShop V1":p.specName} <span> / </span>{demo?"Báo cáo mẫu · Không gửi request":run.run_batch_id}</p></div>
      <div className="tools">
        {!offline&&<button className="soft" aria-expanded={config} onClick={()=>setConfig(!config)}><Settings2 size={16}/>Cấu hình</button>}
        <button className="soft" onClick={()=>exportRun(run,demo)}><Download size={16}/>Xuất CSV</button>
        {offline?<button className="primary" onClick={()=>{setFilter("FAIL");setQuery("");setOpen("tc_03")}}>Xem test lỗi <ArrowRight size={16}/></button>:p.tests.length?<button disabled={p.running} className="primary" onClick={p.onRunAllTests}><Play size={15} fill="currentColor"/>{p.running?"Đang chạy…":"Chạy toàn bộ ("+p.tests.length+")"}</button>:
        <button className="primary" onClick={p.onPrepare}><FlaskConical size={16}/>Tạo test case<ArrowRight size={16}/></button>}
      </div>
    </div>
    {config&&<div className="card config"><label>Target Backend V1 URL<input type="url" value={p.targetBaseUrl} onChange={e=>p.onChangeTargetBaseUrl(e.target.value)}/></label>
      <button className="soft" onClick={p.onReview}>Chọn test trong Studio</button></div>}
    <div className="overview">
      <section className="score card">
        <div className="cap"><h2><Activity size={18}/>Kết quả kiểm thử</h2>
          <span className="mode">{demo?"DỮ LIỆU MẪU":"ĐÃ THỰC THI"}</span>
        </div>
        <div className="scorebody">
          <div className="ring" style={{background:s.total?`conic-gradient(#46e2bb 0 ${pass}%,#ff8095 ${pass}% ${pct(s.passed+s.failed)}%,#ffcc6c 0)`:"#45465e"}}>
            <div><b>{pass}%</b><span>Tỷ lệ đạt</span></div>
          </div>
          <div className="stats">
            {["Tổng số test","Pass","Fail","Error"].map((name,i)=>
              <button key={name} onClick={()=>setFilter(filters[i])}><i/>{name}<b>{counts[i]}</b></button>)}
          </div>
        </div>
      </section>
      <section className="coverage card">
        <div className="cap"><h2><ChartNoAxesCombined size={19}/>Độ phủ & hiệu suất</h2>
        <span title="Thời gian phản hồi trung bình của request chính"><Clock3 size={14}/>{avg} ms TB</span></div>
        {cover.map(([label,v,color])=><div className="metric" key={label}><div>{label}<b>{v}%</b></div>
          <div className="track"><div style={{width:Math.max(0,Math.min(100,v))+"%",background:color}}/></div></div>)}
      </section>
    </div>
    <section className="card log">
      <div className="cap"><h2>Chi tiết kiểm thử <small>{rows.length}</small></h2>
        {p.runBatches.length>0&&<label className="history"><History size={16}/>
          <select aria-label="Lịch sử chạy" value={demo?"":run.run_batch_id} onChange={e=>{
            if(!e.target.value)setPreview(true);
            else {setPreview(false);if(e.target.value!==p.activeRun?.run_batch_id)p.onSelectBatch(e.target.value)}
          }}>
            <option value="">Báo cáo mẫu</option>
            {p.runBatches.map(b=><option key={b.run_batch_id} value={b.run_batch_id}>{b.run_batch_id} · {b.passed}/{b.total} PASS</option>)}
          </select></label>}
      </div>
      <div className="bar">
        <div className="seg">{filters.map((f,i)=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{labels[i]} <b>{counts[i]}</b></button>)}</div>
        <label className="find"><Search size={16}/><input type="search" placeholder="Tìm tên test, API, ID…" aria-label="Tìm kết quả" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      </div>
      <div className="rline rhead"><span>Test case</span><span>Kết quả</span><span>HTTP</span><span>Schema</span><span>Business</span><span>Teardown</span><span>Thời gian</span></div>
      {rows.map(({r,title,method,path})=>{
        const key=r.test_id, show=open===key, t=r.tiers, h=t.http_status;
        return <div key={key} className="entry">
          <button aria-expanded={show} className="rline data" onClick={()=>setOpen(show?"":key)}>
            <span className="testname">{show?<ChevronDown/>:<ChevronRight/>}
              <span><strong>{title}</strong><code title={path}><b className={method}>{method}</b>{path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi,"{id}")}</code></span>
            </span>
            <span><b className={"pill "+r.overall_status} title={r.failure_category}>{r.overall_status}</b></span>
            <span className={h.passed?"good":"bad"} title="Thực tế / Kỳ vọng">{h.actual??"—"} / {h.expected}</span>
            {[t.response_schema,t.business_state].map((v,i)=><span className="tick" key={i}>{r.overall_status==="ERROR"?"—":v.passed?<Check aria-label="Đạt"/>:<X aria-label="Không đạt"/>}</span>)}
            <span className={"cleanup "+r.teardown_status}>{r.teardown_status}</span>
            <span className="time">{r.latency_ms} ms</span>
          </button>
          {show&&<Detail result={r}/>}
        </div>
      })}
      {!rows.length&&<div className="nothing"><CircleAlert size={18}/>Không có kết quả phù hợp. <button onClick={()=>{setFilter("ALL");setQuery("")}}>Xóa bộ lọc</button></div>}
    </section>
  </div>
}
