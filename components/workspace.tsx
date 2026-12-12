"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Calculator, ChevronRight, Download, Eye, EyeOff, History, ImageUp, Plus, ScanLine, Table2, Upload, X } from "lucide-react";
import { enhanceImage, type EnhancedImage } from "@/lib/imageEnhancer";

type Props = { initialUser: { fullName: string; registrationNumber: string } | null };
type Tab = "scan" | "results" | "cgpa" | "history";

const spring = { type: "spring" as const, stiffness: 400, damping: 30 };

export default function Workspace({ initialUser }: Props) {
  const [tab, setTab] = useState<Tab>("scan");
  const [authOpen, setAuthOpen] = useState(!initialUser);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [showReg, setShowReg] = useState(false);
  const [fullName, setFullName] = useState(initialUser?.fullName ?? "Amina Okafor");
  const [regNumber, setRegNumber] = useState(initialUser?.registrationNumber ?? "20211234561");
  const [images, setImages] = useState<EnhancedImage[]>([]);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [scale, setScale] = useState<5 | 4>(5);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFiles(files: FileList | null) {
    if (!files) return;
    const selected = [...files].filter(file => file.type.startsWith("image/")).slice(0, 60);
    const enhanced = await Promise.all(selected.map(file => enhanceImage(file)));
    setImages(enhanced);
  }

  async function submitAuth() {
    const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fullName, registrationNumber: regNumber }) });
    if (response.ok) setAuthOpen(false);
  }

  function startScan() {
    if (!images.length) return;
    setScanning(true);
    setProgress(8);
    let value = 8;
    const timer = window.setInterval(() => {
      value = Math.min(100, value + 7);
      setProgress(value);
      if (value >= 100) { window.clearInterval(timer); window.setTimeout(() => { setScanning(false); setTab("results"); }, 500); }
    }, 220);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" type="button" onClick={() => setTab("scan")}><span className="brand-mark"><span /></span><span>EasyCheck</span></button>
        <nav className="desktop-tabs" aria-label="Primary navigation">
          {([ ["scan", "Scan", ScanLine], ["results", "Results", Table2], ["cgpa", "CGPA", Calculator], ["history", "History", History] ] as const).map(([id, label, Icon]) => (
            <motion.button whileTap={{ scale: .97 }} className={`tab ${tab === id ? "is-active" : ""}`} key={id} type="button" onClick={() => setTab(id)}><Icon /><span>{label}</span></motion.button>
          ))}
        </nav>
        <button className="profile-button" type="button"><span className="avatar">AO</span><span className="profile-copy"><strong>{fullName}</strong><small>{regNumber}</small></span></button>
      </header>

      <main className="workspace">
        <AnimatePresence mode="wait">
          {tab === "scan" && <motion.section key="scan" className="view-enter" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={spring}>
            <div className="section-heading"><div><p className="eyebrow">Result workspace</p><h1>Scan result sheets</h1></div><button className="quiet-button" type="button">Reset</button></div>
            <div className="scan-layout"><div>
              <button className="dropzone" type="button" onClick={() => inputRef.current?.click()}><input ref={inputRef} hidden type="file" accept="image/*" multiple onChange={event => handleFiles(event.target.files)} /><span className="dropzone-icon"><ImageUp /></span><span className="dropzone-copy"><strong>Upload Result Sheets</strong><small>Drop photos here or <u>browse files</u></small></span><span className="dropzone-meta">60+ images · JPG, PNG, HEIC</span></button>
              {images.length > 0 && <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring} style={{ marginTop: 10, display:"flex", justifyContent:"space-between", alignItems:"center", border:"1px solid var(--line)", borderRadius:13, background:"var(--surface)", padding:10 }}><div><strong style={{fontSize:12.5}}>{images.length} selected</strong></div><button className="primary-button" type="button" onClick={startScan}><ScanLine />Start scanning</button></motion.div>}
              {scanning && <div style={{ marginTop:10, border:"1px solid var(--line)", borderRadius:13, background:"var(--surface)", padding:14 }}><div style={{display:"flex",justifyContent:"space-between",fontSize:12}}><strong>Scanning batch</strong><span>{progress}%</span></div><div style={{height:5,borderRadius:5,background:"var(--surface-2)",marginTop:12,overflow:"hidden"}}><motion.div animate={{ width:`${progress}%` }} style={{height:"100%",background:"var(--accent)",borderRadius:5}} /></div></div>}
              {images.length > 0 && <div style={{marginTop:22}}><div className="file-grid">{images.slice(0,12).map((image,index) => <motion.div className="file-card" key={image.name} initial={{opacity:0,scale:.94,y:5}} animate={{opacity:1,scale:1,y:0}} transition={{...spring,delay:index*.045}}><img src={image.dataUrl} alt={image.name} /></motion.div>)}</div></div>}
            </div><aside><div className="rail-card"><strong>Scan health</strong><div style={{height:126,display:"grid",placeItems:"center",margin:"18px 0",borderRadius:"50%",background:"conic-gradient(var(--accent) 0 331deg,var(--surface-2) 331deg)"}}><div style={{textAlign:"center"}}><strong style={{fontFamily:"var(--font-mono)",fontSize:25}}>92</strong><div style={{color:"var(--muted)",fontSize:9}}>quality</div></div></div></div></aside></div>
          </motion.section>}

          {tab === "results" && <motion.section key="results" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}>
            <div className="section-heading"><div><p className="eyebrow">Audit review</p><h1>Extracted results</h1></div><div style={{display:"flex",gap:8}}><button className="quiet-button" type="button"><Download />Export</button><button className="primary-button" type="button"><Plus />Add verified to CGPA</button></div></div>
            <div className="filterbar"><label className="search-field"><span>⌕</span><input placeholder="Search course or code" /></label><div className="filter-pills"><button className="filter-pill is-active" type="button">All</button><button className="filter-pill" type="button">Verified</button><button className="filter-pill" type="button">Math error</button><button className="filter-pill" type="button">Blurry</button></div></div>
            <div className="table-shell"><table><thead><tr><th>Subject / course</th><th>Breakdown</th><th>Status</th><th>Source</th><th /></tr></thead><tbody>{[{code:"PHY103",name:"General Physics II",ca:28,exam:52,total:80,grade:"A",status:"verified"},{code:"MTH102",name:"Linear Algebra",ca:25,exam:47,total:72,grade:"A",status:"verified"},{code:"GST111",name:"Communication in English",ca:21,exam:43,total:64,grade:"B",status:"verified"},{code:"CHM101",name:"General Chemistry I",ca:18,exam:36,total:54,grade:"C",status:"verified"},{code:"CSC101",name:"Introduction to Computing",ca:20,exam:39,total:59,grade:"C",status:"math"},{code:"BIO101",name:"General Biology I",ca:null,exam:null,total:null,grade:"—",status:"blurry"}].map((row,index)=><tr key={row.code}><td><div className="course-cell"><span style={{width:34,height:34,display:"grid",placeItems:"center",borderRadius:9,background:"var(--surface-2)",fontFamily:"var(--font-mono)",fontSize:9}}>{String(index+1).padStart(2,"0")}</span><span className="course-copy"><strong>{row.code}</strong><small>{row.name}</small></span></div></td><td>{row.ca??"—"} / {row.exam??"—"} / {row.total??"—"} · <strong>{row.grade}</strong></td><td><span className={`status-badge ${row.status}`}>{row.status === "verified" ? "Verified" : row.status === "math" ? "Math Error" : "Blurry Image"}</span></td><td><motion.button whileTap={{scale:.97}} className="quiet-button" type="button" onClick={()=>setSourceOpen(true)} style={{height:34}}>View photo</motion.button></td><td><motion.button whileTap={{scale:.97}} className="primary-button" disabled={row.status!=="verified"} type="button" style={{width:34,height:34,padding:0}}><Plus /></motion.button></td></tr>)}</tbody></table></div>
          </motion.section>}

          {tab === "cgpa" && <motion.section key="cgpa" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}>
            <div className="section-heading"><div><p className="eyebrow">Grade calculator</p><h1>CGPA overview</h1></div><div className="scale-switch"><button className={scale===5?"is-active":""} type="button" onClick={()=>setScale(5)}>5.0 scale</button><button className={scale===4?"is-active":""} type="button" onClick={()=>setScale(4)}>4.0 scale</button></div></div>
            <div className="cgpa-layout"><div><div className="cgpa-summary"><div><span>Final CGPA</span><strong>4.28</strong><small>Second Class Upper</small></div><div className="summary-metrics"><span><small>Credit units</small><strong>18</strong></span><span><small>Grade points</small><strong>77.00</strong></span></div></div><div className="table-shell" style={{marginTop:10}}><table><thead><tr><th>Course</th><th>Grade</th><th>Units</th><th>Points</th><th /></tr></thead><tbody>{["PHY103","MTH102","GST111","CHM101"].map((course,index)=><tr key={course}><td><strong>{course}</strong></td><td><select defaultValue={index<2?"A":index===2?"B":"C"}><option>A</option><option>B</option><option>C</option><option>D</option><option>E</option><option>F</option></select></td><td><input defaultValue={index===2?2:3} type="number" min="1" max="12" /></td><td>{(index<2?15:index===2?8:9).toFixed(2)}</td><td><X /></td></tr>)}</tbody></table></div></div><aside className="rail-card"><strong>Grade guide</strong></aside></div>
          </motion.section>}

          {tab === "history" && <motion.section key="history" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}><div className="section-heading"><div><p className="eyebrow">Saved activity</p><h1>Scan history</h1></div></div><div className="table-shell"><div style={{padding:18,display:"flex",justifyContent:"space-between",alignItems:"center",borderBottom:"1px solid var(--line)"}}><span><strong>12-page first semester scan</strong><small style={{display:"block",color:"var(--muted)",marginTop:4}}>Today · 6 subjects found</small></span><ChevronRight /></div></div></motion.section>}
        </AnimatePresence>
      </main>

      <nav className="mobile-nav">{([ ["scan","Scan",ScanLine],["results","Results",Table2],["cgpa","CGPA",Calculator],["history","History",History] ] as const).map(([id,label,Icon])=><motion.button whileTap={{scale:.96}} key={id} className={tab===id?"is-active":""} type="button" onClick={()=>setTab(id)}><Icon /><span>{label}</span></motion.button>)}</nav>

      <AnimatePresence>{authOpen && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={{duration:.2,ease:"easeOut"}}><motion.div className="auth-card" role="dialog" aria-modal="true" initial={{opacity:0,y:14,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:8,scale:.98}} transition={spring}><strong style={{fontSize:16}}>EasyCheck</strong><div style={{margin:"28px 0 18px"}}><p className="eyebrow">Student workspace</p><h1 style={{fontSize:28}}>{authMode=== "login"?"Welcome back":"Create workspace"}</h1></div><label style={{display:"grid",gap:7,marginBottom:12,color:"var(--muted)",fontSize:12}}><span>Full name</span><input value={fullName} onChange={event=>setFullName(event.target.value)} style={{height:44,border:"1px solid var(--line)",borderRadius:10,padding:"0 12px"}} /></label><label style={{display:"grid",gap:7,color:"var(--muted)",fontSize:12}}><span>Registration number</span><div style={{position:"relative"}}><input value={regNumber} type={showReg?"text":"password"} inputMode="numeric" maxLength={11} onChange={event=>setRegNumber(event.target.value.replace(/\D/g,""))} style={{width:"100%",height:44,border:"1px solid var(--line)",borderRadius:10,padding:"0 48px 0 12px",fontFamily:"var(--font-mono)"}} /><motion.button whileTap={{scale:.9}} type="button" onClick={()=>setShowReg(value=>!value)} style={{position:"absolute",right:6,top:6,width:32,height:32,border:0,borderRadius:8,background:"transparent"}}>{showReg?<EyeOff />:<Eye />}</motion.button></div></label><button className="primary-button" type="button" onClick={submitAuth} style={{width:"100%",marginTop:18}}>{authMode=== "login"?"Continue":"Create workspace"}</button><button type="button" onClick={()=>setAuthMode(mode=>mode=== "login"?"register":"login")} style={{width:"100%",marginTop:12,border:0,background:"transparent",color:"var(--accent-strong)",fontSize:11.5}}>{authMode=== "login"?"Create workspace":"Sign in"}</button></motion.div></motion.div>}</AnimatePresence>

      <AnimatePresence>{sourceOpen && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}><motion.div className="auth-card" initial={{opacity:0,y:12,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:8,scale:.98}} transition={spring}><div style={{display:"flex",justifyContent:"space-between"}}><strong>PHY103 · Page 4</strong><button type="button" onClick={()=>setSourceOpen(false)}><X /></button></div><div style={{minHeight:360,display:"grid",placeItems:"center",margin:"16px 0",borderRadius:12,background:"oklch(.91 .012 95)"}}><strong>Result sheet preview</strong></div><button className="primary-button" type="button" onClick={()=>setSourceOpen(false)} style={{width:"100%"}}>Add this course</button></motion.div></motion.div>}</AnimatePresence>
    </div>
  );
}
