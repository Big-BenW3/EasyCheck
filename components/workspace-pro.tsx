"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Calculator, Check, ChevronDown, Download, Eye, EyeOff, History, ImageUp,
  LogOut, Plus, ScanLine, Search, Table2, TriangleAlert, Upload, X, CircleCheck,
  LoaderCircle
} from "lucide-react";
import { enhanceImage, type EnhancedImage } from "@/lib/imageEnhancer";
import { pdfToPageFiles } from "@/lib/pdfToImages";

type Tab = "scan" | "results" | "cgpa" | "history";
type Match = { subject_or_course:string; credit_unit:number|null; matched_reg_no:string; ca_score:number|null; exam_score:number|null; total_score:number|null; grade:string; image_clarity:"clear"|"slightly_blurry"|"unreadable_blurry"; is_math_valid:boolean; audit_note:string; image_index:number; sourceName?:string; sourceDataUrl?:string };
type Toast = { kind:"success"|"error"|"info"; title:string; message:string };
type CourseOverride = { grade?:string; units?:number; excluded?:boolean };

const spring = { type:"spring" as const, stiffness:400, damping:30 };

// Snapshot of the last signed-in profile (if any) so the workspace opens
// with familiar details before the session check completes.
function readSavedProfile(): { fullName: string; registrationNumber: string } {
  if (typeof window === "undefined") return { fullName: "", registrationNumber: "" };
  try {
    const saved = window.localStorage.getItem("easycheck-profile");
    if (!saved) return { fullName: "", registrationNumber: "" };
    const profile = JSON.parse(saved) as { fullName?: unknown; registrationNumber?: unknown };
    return {
      fullName: typeof profile.fullName === "string" ? profile.fullName : "",
      registrationNumber: typeof profile.registrationNumber === "string" ? profile.registrationNumber : ""
    };
  } catch {
    window.localStorage.removeItem("easycheck-profile");
    return { fullName: "", registrationNumber: "" };
  }
}

export default function WorkspacePro() {
  const [tab,setTab] = useState<Tab>("scan");
  const [authOpen,setAuthOpen] = useState(true);
  const [authMode,setAuthMode] = useState<"login"|"register">("login");
  const [showReg,setShowReg] = useState(false);
  const [authBusy,setAuthBusy] = useState(false);
  const [authError,setAuthError] = useState("");
  const [fullName,setFullName] = useState(() => readSavedProfile().fullName);
  const [regNumber,setRegNumber] = useState(() => readSavedProfile().registrationNumber);
  const [profileOpen,setProfileOpen] = useState(false);
  const [images,setImages] = useState<EnhancedImage[]>([]);
  const [matches,setMatches] = useState<Match[]>([]);
  const [scanning,setScanning] = useState(false);
  const [progress,setProgress] = useState(0);
  const [progressTitle,setProgressTitle] = useState("Preparing pages");
  const [uploading,setUploading] = useState(false);
  const [uploadStage,setUploadStage] = useState("");
  const [uploadDone,setUploadDone] = useState(0);
  const [uploadTotal,setUploadTotal] = useState(0);
  const [sourceOpen,setSourceOpen] = useState(false);
  const [sourceMatch,setSourceMatch] = useState<Match|null>(null);
  const [scale,setScale] = useState<5|4>(5);
  const [toast,setToast] = useState<Toast|null>(null);
  const [filter,setFilter] = useState("all");
  const [query,setQuery] = useState("");
  const [courseUnits,setCourseUnits] = useState<Record<string,number>>({});
  const [addedCourses,setAddedCourses] = useState<Record<string,boolean>>({});
  const [courseGrades,setCourseGrades] = useState<Record<string,string>>({});
  const [cgpaLoaded,setCgpaLoaded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number|null>(null);

  useEffect(() => {
    fetch("/api/auth/me").then(r=>r.json()).then((data) => {
      if(data.user){
        setFullName(data.user.fullName); setRegNumber(data.user.registrationNumber); setAuthOpen(false);
        loadPersisted();
      }
      else { setAuthOpen(true); setCgpaLoaded(true); }
    }).catch(()=>{ setAuthOpen(true); setCgpaLoaded(true); });
  },[]);

  // Persist CGPA scale + per-course overrides (debounced) so GPA survives a refresh.
  useEffect(() => {
    if(!cgpaLoaded||authOpen||!regNumber) return;
    const timer=window.setTimeout(()=>{
      fetch("/api/gpa-settings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({scale,overrides:collectOverrides()})}).catch(()=>{});
    },500);
    return ()=>window.clearTimeout(timer);
  },[cgpaLoaded,authOpen,regNumber,scale,courseGrades,courseUnits,addedCourses]);

  // Focus-safe dialog close: Escape dismisses the source-photo modal.
  useEffect(() => {
    if(!sourceOpen) return;
    function onKey(event:KeyboardEvent){ if(event.key==="Escape") setSourceOpen(false); }
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[sourceOpen]);

  function applyOverrides(overrides:Record<string,CourseOverride>) {
    const units:Record<string,number>={}; const grades:Record<string,string>={}; const added:Record<string,boolean>={};
    Object.entries(overrides||{}).forEach(([course,o])=>{
      if(typeof o?.units==="number") units[course]=o.units;
      if(typeof o?.grade==="string") grades[course]=o.grade;
      if(o?.excluded===true) added[course]=false;
    });
    if(Object.keys(units).length) setCourseUnits(units);
    if(Object.keys(grades).length) setCourseGrades(grades);
    if(Object.keys(added).length) setAddedCourses(added);
  }

  function loadPersisted() {
    // Restore the latest saved scan + CGPA settings from Neon (refresh persistence).
    Promise.all([
      fetch("/api/scan-results").then(r=>r.ok?r.json():{matches:[]}).catch(()=>({matches:[]})),
      fetch("/api/gpa-settings").then(r=>r.ok?r.json():null).catch(()=>null)
    ]).then(([scanData,gpaData])=>{
      if(Array.isArray(scanData?.matches)) setMatches(scanData.matches as Match[]);
      applyOverrides((gpaData?.overrides||{}) as Record<string,CourseOverride>);
      setScale(gpaData?.scale===4?4:5);
      setCgpaLoaded(true);
    });
  }

  function collectOverrides():Record<string,CourseOverride> {
    const overrides:Record<string,CourseOverride>={};
    const courses=new Set([...Object.keys(courseGrades),...Object.keys(courseUnits),...Object.keys(addedCourses)]);
    courses.forEach(course=>{
      const o:CourseOverride={};
      if(courseGrades[course]) o.grade=courseGrades[course];
      if(courseUnits[course]) o.units=courseUnits[course];
      if(addedCourses[course]===false) o.excluded=true;
      if(Object.keys(o).length) overrides[course]=o;
    });
    return overrides;
  }

  function notify(toastValue:Toast) {
    setToast(toastValue);
    if(toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current=window.setTimeout(()=>setToast(null),3600);
  }

  async function handleFiles(files:FileList|null) {
    if(!files||uploading||scanning) return;
    const selected=[...files].filter(file=>file.type.startsWith("image/")||file.type=== "application/pdf").slice(0,60);
    if(!selected.length){ notify({kind:"error",title:"No supported files",message:"Choose PDF, JPG, or PNG result sheets."}); return; }
    if(selected.length!==files.length) notify({kind:"info",title:"Upload limit applied",message:"EasyCheck uses the first 60 supported files."});
    setUploading(true);
    setUploadDone(0);
    setUploadTotal(selected.length);
    try {
      setUploadStage("Reading files…");
      const pageFiles:File[]=[];
      for(let i=0;i<selected.length;i++){
        const file=selected[i];
        setUploadStage(file.type=== "application/pdf"?`Rendering PDF ${i+1} of ${selected.length}…`:`Reading image ${i+1} of ${selected.length}…`);
        if(file.type=== "application/pdf"){
          const pages=await pdfToPageFiles(file);
          pageFiles.push(...pages.map(page=>page.file));
        } else pageFiles.push(file);
        setUploadDone(i+1);
      }
      if(pageFiles.length>60) pageFiles.splice(60);
      setUploadTotal(pageFiles.length);
      setUploadDone(0);
      setUploadStage(`Enhancing ${pageFiles.length} page${pageFiles.length===1?"":"s"}…`);
      // Enhance in small parallel chunks so the progress bar stays alive.
      const enhanced:EnhancedImage[]=[];
      const CHUNK=6;
      for(let i=0;i<pageFiles.length;i+=CHUNK){
        const chunk=await Promise.all(pageFiles.slice(i,i+CHUNK).map(file=>enhanceImage(file)));
        enhanced.push(...chunk);
        setUploadDone(Math.min(i+CHUNK,pageFiles.length));
      }
      setImages(enhanced);
      const blurry=enhanced.filter(image=>image.likelyBlurry).length;
      notify(blurry ? {kind:"error",title:`${blurry} page${blurry===1?"":"s"} may be blurry`,message:"Blurry pages will be blocked from verified GPA."} : {kind:"success",title:"Pages prepared",message:`${enhanced.length} page${enhanced.length===1?"":"s"} ready for scanning.`});
    } catch(error) {
      notify({kind:"error",title:"File processing failed",message:error instanceof Error?error.message:"Try smaller PDF, JPG, or PNG files."});
    } finally {
      // Clear the input so the same file can be picked again.
      if(inputRef.current) inputRef.current.value="";
      setUploading(false);
      setUploadStage("");
    }
  }

  async function submitAuth() {
    setAuthError("");
    if(fullName.trim().length<2){ setAuthError("Enter your full name."); return; }
    if(!/^\d{11}$/.test(regNumber)){ setAuthError("Registration number must contain exactly 11 digits."); return; }
    setAuthBusy(true);
    try {
      const response=await fetch(authMode=== "login"?"/api/auth/login":"/api/auth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fullName:fullName.trim(),registrationNumber:regNumber})});
      const data=await response.json();
      if(!response.ok){ setAuthError(data.error||"Unable to continue."); return; }
      setFullName(data.user.fullName); setRegNumber(data.user.registrationNumber); setAuthOpen(false);
      loadPersisted();
      window.localStorage.setItem("easycheck-profile",JSON.stringify({fullName:data.user.fullName,registrationNumber:data.user.registrationNumber}));
      notify({kind:"success",title:authMode=== "login"?"Welcome back":"Workspace created",message:"Your session is now active."});
    } catch { setAuthError("Connection failed. Check your internet and try again."); }
    finally { setAuthBusy(false); }
  }

  async function logout() {
    await fetch("/api/auth/logout",{method:"POST"});
    setFullName(""); setRegNumber(""); setProfileOpen(false); setAuthMode("login"); setAuthOpen(true); notify({kind:"info",title:"Signed out",message:"Your scanned results remain saved."});
    window.localStorage.removeItem("easycheck-profile");
  }

  async function startScan() {
    if(!images.length){ notify({kind:"error",title:"No pages selected",message:"Upload at least one result-sheet image first."}); return; }
    if(!regNumber){ notify({kind:"error",title:"Registration number missing",message:"Sign in before starting a scan."}); setAuthOpen(true); return; }
    setScanning(true); setProgress(4); setProgressTitle("Enhancing & validating pages");

    const batches:EnhancedImage[][]=[];
    for(let i=0;i<images.length;i+=4) batches.push(images.slice(i,i+4));
    const found:Match[]=[];
    let completed=0;

    const sleep=(ms:number)=>new Promise(resolve=>window.setTimeout(resolve,ms));

    try {
      // Phase 1: submit all batches. POST returns 202 { batchId } immediately —
      // inference runs server-side and we poll below, so slow VLM calls can't
      // time out the request the way a blocking await would.
      const submitted:{batch:EnhancedImage[];batchId:string;globalIndex:number}[]=[];
      for(let i=0;i<batches.length;i+=2) {
        const group=batches.slice(i,i+2);
        setProgressTitle(`Submitting batches ${i+1}-${Math.min(i+2,batches.length)} of ${batches.length}`);
        const ids=await Promise.all(group.map(async(batch,index)=>{
          const response=await fetch("/api/scan-results",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({regNumber,images:batch.map((image)=>({...image,dataUrl:image.dataUrl}))})});
          const data=await response.json().catch(()=>({}));
          if(!response.ok){ throw new Error(typeof data?.error=== "string"?data.error:"Batch scan failed"); }
          if(!data?.batchId){ throw new Error("Scan queue did not accept this batch."); }
          return {batch,batchId:data.batchId as string,globalIndex:i+index};
        }));
        submitted.push(...ids);
      }

      // Phase 2: poll each batch until completed/failed (3s interval).
      // Deadline scales with batch count — 60 pages = 15 batches needs far
      // more than a flat 6 minutes of model time.
      const deadline=Date.now()+Math.max(6*60*1000,submitted.length*150*1000);
      const pollStart=Date.now();
      const settled=new Set<string>();
      setProgressTitle(`Scanning batches 1-${batches.length} of ${batches.length}`);
      while(settled.size<submitted.length){
        if(Date.now()>deadline) throw new Error(`Scan timed out with ${submitted.length-settled.size} of ${submitted.length} batches pending. Try fewer pages per scan.`);
        await sleep(3000);
        if(settled.size<submitted.length) setProgressTitle(`Waiting on model… ${Math.floor((Date.now()-pollStart)/1000)}s (${settled.size}/${submitted.length} done)`);
        for(const item of submitted){
          if(settled.has(item.batchId)) continue;
          const poll=await fetch(`/api/scan-results?batchId=${encodeURIComponent(item.batchId)}`);
          const data=await poll.json().catch(()=>({}));
          if(!poll.ok) throw new Error(typeof data?.error=== "string"?data.error:"Batch scan failed");
          if(data.status=== "completed"){
            settled.add(item.batchId);
            completed+=item.batch.length;
            setProgress(Math.round((completed/images.length)*92));
            setProgressTitle(`Scanning batches ${settled.size} of ${submitted.length} done`);
            found.push(...(data.matches||[]).map((match:Match)=>({...match,image_index:match.image_index+(item.globalIndex*4),sourceName:item.batch[match.image_index]?.name,sourceDataUrl:item.batch[match.image_index]?.dataUrl})) as Match[]);
          } else if(data.status=== "failed"){
            throw new Error(typeof data?.error=== "string"?data.error:"Batch scan failed");
          }
        }
      }

      const merged=new Map<string,Match>();
      found.forEach(match=>{
        const key=match.subject_or_course.trim().toLowerCase();
        const current=merged.get(key);
        if(!current) merged.set(key,match);
        else if(JSON.stringify(current)!==JSON.stringify(match)) merged.set(key,{...match,audit_note:"Duplicate course found with conflicting scores — review required",is_math_valid:false});
      });
      const unique=[...merged.values()];
      setMatches(unique); setProgress(100); setProgressTitle("Audit complete");
      notify({kind:"success",title:"Scan complete",message:`${unique.length} course${unique.length===1?"":"s"} found and saved for audit.`});
      window.setTimeout(()=>setTab("results"),650);
    } catch(error) {
      const raw = error instanceof Error ? error.message : "The batch could not be scanned.";
      // Safety net: backend already sends short messages, but clamp anything
      // unexpected so it can never overflow the toast card.
      const safe = raw.replace(/\s+/g, " ").trim().slice(0, 160);
      notify({kind:"error",title:"Scan stopped",message:safe || "The batch could not be scanned."});
    } finally { setScanning(false); }
  }

  const usableMatches=useMemo(()=>matches.filter(match=>match.image_clarity!=="unreadable_blurry"),[matches]);
  const filteredMatches=usableMatches.filter(match=>{
    const status=match.image_clarity.includes("blurry")?"blurry":!match.is_math_valid?"math":"verified";
    return (filter=== "all"||status===filter)&&`${match.subject_or_course} ${match.matched_reg_no}`.toLowerCase().includes(query.toLowerCase());
  });

  const gradePoint=(grade:string)=>scale===5?({A:5,B:4,C:3,D:2,E:1,F:0}[grade]??0):({A:4,B:3,C:2,D:1,E:0.5,F:0}[grade]??0);
  const cgpaCourses=matches.filter(match=>match.is_math_valid&&match.image_clarity==="clear"&&(addedCourses[match.subject_or_course]!==false));
  const cgpaValues=cgpaCourses.map(match=>{const grade=courseGrades[match.subject_or_course]||match.grade;const units=courseUnits[match.subject_or_course]||match.credit_unit||3;return{match,grade,units,points:gradePoint(grade)*units};});
  const totalUnits=cgpaValues.reduce((sum,row)=>sum+row.units,0);
  const totalPoints=cgpaValues.reduce((sum,row)=>sum+row.points,0);
  const cgpa=totalUnits?totalPoints/totalUnits:0;

  function openSource(match:Match){ setSourceMatch(match); setSourceOpen(true); }

  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" type="button" onClick={()=>setTab("scan")}><span className="brand-mark"><span /></span><span>EasyCheck</span></button>
      <nav className="desktop-tabs" aria-label="Primary navigation">
        {([ ["scan","Scan",ScanLine],["results","Results",Table2],["cgpa","CGPA",Calculator],["history","History",History] ] as const).map(([id,label,Icon])=><motion.button whileTap={{scale:.97}} key={id} className={`tab ${tab===id?"is-active":""}`} type="button" onClick={()=>setTab(id)}><Icon /><span>{label}</span>{id=== "results"&&matches.length>0?<b>{matches.length}</b>:null}</motion.button>)}
      </nav>
      <div className="profile-menu"><button className="profile-button" type="button" onClick={()=>setProfileOpen(value=>!value)} aria-expanded={profileOpen}><span className="avatar">{fullName ? fullName.split(" ").map(v=>v[0]).join("").slice(0,2).toUpperCase():"EC"}</span><span className="profile-copy"><strong>{fullName||"Student workspace"}</strong><small>{regNumber||"Not signed in"}</small></span><ChevronDown /></button>
        <AnimatePresence>{profileOpen&&<motion.div className="profile-popover" role="dialog" initial={{opacity:0,y:-6,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:-4,scale:.98}} transition={spring}><button className="logout-button" type="button" onClick={logout}><LogOut />Log out</button></motion.div>}</AnimatePresence>
      </div>
    </header>

    <main className="workspace">
      <AnimatePresence mode="wait">
        {tab=== "scan"&&<motion.section key="scan" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}>
          <div className="section-heading"><div><p className="eyebrow">Result workspace</p><h1>Scan result sheets</h1></div><button className="quiet-button" type="button" disabled={uploading||scanning} onClick={()=>{setImages([]);setMatches([]);setProgress(0)}}>Reset</button></div>
          <div className="scan-layout"><div>
            <motion.button className={`dropzone ${uploading?"is-busy":""}`} type="button" whileTap={uploading||scanning?undefined:{scale:.995}} disabled={uploading||scanning} aria-busy={uploading} onClick={()=>inputRef.current?.click()} onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();handleFiles(event.dataTransfer.files)}}>
              <input ref={inputRef} hidden type="file" accept="application/pdf,image/*" multiple onChange={event=>handleFiles(event.target.files)} />
              <span className="dropzone-icon">{uploading?<LoaderCircle className="spin" />:<ImageUp />}</span><span className="dropzone-copy"><strong>{uploading?"Uploading pages…":"Upload Result Sheets"}</strong><small>{uploading?(uploadStage||"Working on your files…"):<span>Drop photos here or <u>browse files</u></span>}</small></span><span className="dropzone-meta">Up to 60 files · PDF, JPG, PNG, HEIC</span>
            </motion.button>
            {uploading&&<motion.div className="upload-progress" role="status" aria-live="polite" initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} transition={spring}><div className="progress-head"><span><LoaderCircle className="spin" />{uploadStage||"Uploading…"}</span><strong>{uploadTotal?Math.round((uploadDone/uploadTotal)*100):0}%</strong></div><div className="progress-track"><motion.span animate={{width:`${uploadTotal?Math.round((uploadDone/uploadTotal)*100):0}%`}} transition={{duration:.28,ease:"easeOut"}} /></div><div className="file-grid upload-skeleton">{Array.from({length:6}).map((_,skeletonIndex)=><div key={skeletonIndex} className="skeleton-card" />)}</div></motion.div>}
            {images.length>0&&!uploading&&<motion.div className="selected-strip" initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} transition={spring}><span><strong>{images.length} selected</strong><small>{images.filter(image=>image.likelyBlurry).length} may need review</small></span><button className="primary-button" type="button" disabled={scanning} onClick={startScan}>{scanning?<LoaderCircle className="spin" />:<ScanLine />}<span>{scanning?"Scanning":"Start scanning"}</span></button></motion.div>}
            {scanning&&<div className="scan-progress"><div className="progress-head"><span><b className="status-dot" />{progressTitle}</span><strong>{progress}%</strong></div><div className="progress-track"><motion.span animate={{width:`${progress}%`}} transition={{duration:.28,ease:"easeOut"}} /></div></div>}
            {images.length>0&&!uploading&&<div className="recent-files"><div className="subhead"><span>Prepared pages</span><span>{images.length} pages</span></div><div className="file-grid">{images.slice(0,12).map((image,index)=><motion.div className="file-card" key={`${image.name}-${index}`} initial={{opacity:0,scale:.94,y:5}} animate={{opacity:1,scale:1,y:0}} transition={{...spring,delay:index*.035}}><img src={image.dataUrl} alt={image.name}/><span className={`file-card-status ${image.likelyBlurry?"warn":""}`}>{image.likelyBlurry?<TriangleAlert />:<Check />}</span></motion.div>)}{images.length>12&&<div className="more-tile"><strong>+{images.length-12}</strong><small>more</small></div>}</div></div>}
          </div><aside><div className="rail-card"><div className="rail-head"><strong>Scan health</strong><span className="live-label"><b />Ready</span></div><div className="health-ring"><div><strong>{images.length?Math.round(92-Math.max(0,...images.map(image=>image.likelyBlurry?18:0))):92}</strong><small>quality</small></div></div><div className="health-list"><div><span><CircleCheck />Clear pages</span><strong>{images.filter(image=>!image.likelyBlurry).length}</strong></div><div><span><TriangleAlert />Review needed</span><strong>{images.filter(image=>image.likelyBlurry).length}</strong></div></div></div></aside></div>
        </motion.section>}

        {tab=== "results"&&<motion.section key="results" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}>
          <div className="section-heading"><div><p className="eyebrow">Audit review</p><h1>Extracted results</h1></div><div className="heading-actions"><button className="quiet-button" type="button" onClick={()=>notify({kind:"success",title:"Export prepared",message:"CSV export is ready for the full production build."})}><Download />Export</button><button className="primary-button" type="button" onClick={()=>{matches.filter(match=>match.is_math_valid&&match.image_clarity=== "clear").forEach(match=>setAddedCourses(value=>({...value,[match.subject_or_course]:true})));notify({kind:"success",title:"Added verified courses",message:"Courses are now ready in the CGPA calculator."});setTab("cgpa")}}><Plus />Add verified to CGPA</button></div></div>
          <div className="filterbar"><label className="search-field"><Search /><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search course or code" /></label><div className="filter-pills">{([ ["all","All"],["verified","Verified"],["math","Math error"],["blurry","Blurry"] ] as const).map(([id,label])=><button key={id} className={`filter-pill ${filter===id?"is-active":""}`} type="button" onClick={()=>setFilter(id)}>{label}</button>)}</div></div>
          <div className="table-shell"><table><thead><tr><th>Subject / course</th><th>Breakdown</th><th>Status</th><th>Source</th><th><span className="sr-only">Add to CGPA</span></th></tr></thead><tbody>{filteredMatches.map((match,index)=>{const status=match.image_clarity.includes("blurry")?"blurry":!match.is_math_valid?"math":"verified";return <tr key={`${match.subject_or_course}-${index}`}><td><div className="course-cell"><span className="course-index">{String(index+1).padStart(2,"0")}</span><span className="course-copy"><strong>{match.subject_or_course}</strong><small>Reg {match.matched_reg_no}</small></span></div></td><td><div className="score-grid"><span><small>CA</small><strong>{match.ca_score??"—"}</strong></span><span><small>EXAM</small><strong>{match.exam_score??"—"}</strong></span><span><small>TOTAL</small><strong>{match.total_score??"—"}</strong></span><span><small>GRADE</small><strong>{match.grade||"—"}</strong></span></div></td><td><span className={`status-badge ${status}`}>{status=== "verified"?<CircleCheck />:<TriangleAlert />}{status=== "verified"?"Verified":status=== "math"?"Math Error":"Blurry Image"}</span></td><td><button className="source-button" type="button" onClick={()=>openSource(match)}><Upload />View photo</button></td><td><button className="row-check" type="button" disabled={status!=="verified"} onClick={()=>{setAddedCourses(value=>({...value,[match.subject_or_course]:value[match.subject_or_course]===false?true:false}));notify({kind:"success",title:"CGPA updated",message:`${match.subject_or_course} added to GPA.`})}}><Plus /></button></td></tr>})}</tbody></table>{filteredMatches.length===0&&<div className="empty-state"><Search /><strong>{matches.length?"No courses match this view":"No extracted results yet"}</strong><p>{matches.length?"Try another filter or search term.":"Upload and scan result sheets to populate this table."}</p>{matches.length===0&&<button className="primary-button" type="button" onClick={()=>setTab("scan")}>Go to upload</button>}</div>}</div>
        </motion.section>}

        {tab=== "cgpa"&&<motion.section key="cgpa" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}>
          <div className="section-heading"><div><p className="eyebrow">Grade calculator</p><h1>CGPA overview</h1></div><div className="scale-switch"><button className={scale===5?"is-active":""} type="button" onClick={()=>setScale(5)}>5.0 scale</button><button className={scale===4?"is-active":""} type="button" onClick={()=>setScale(4)}>4.0 scale</button></div></div>
          <div className="cgpa-layout"><div><div className="cgpa-summary"><div><span>Final CGPA</span><strong>{cgpa.toFixed(2)}</strong><small>{cgpa>=4.5?"First Class":cgpa>=3.5?"Second Class Upper":cgpa>=2.4?"Second Class Lower":cgpa>=1.5?"Third Class":cgpa>0?"Pass":"No verified courses"}</small></div><div className="summary-metrics"><span><small>Credit units</small><strong>{totalUnits}</strong></span><span><small>Grade points</small><strong>{totalPoints.toFixed(2)}</strong></span></div></div>
          <div className="cgpa-table-shell"><table><thead><tr><th>Course</th><th>Grade</th><th>Units</th><th>Points</th><th><span className="sr-only">Remove</span></th></tr></thead><tbody>{cgpaValues.map(row=><tr key={row.match.subject_or_course}><td><div className="course-copy"><strong>{row.match.subject_or_course}</strong><small>{row.match.sourceName||"Extracted course"}</small></div></td><td><select className="grade-select" value={row.grade} onChange={event=>setCourseGrades(value=>({...value,[row.match.subject_or_course]:event.target.value}))}>{["A","B","C","D","E","F"].map(grade=><option key={grade}>{grade}</option>)}</select></td><td><input className="unit-input" type="number" min="1" max="12" value={row.units} onChange={event=>setCourseUnits(value=>({...value,[row.match.subject_or_course]:Math.max(1,Math.min(12,Number(event.target.value)||1))}))}/></td><td className="points-cell">{row.points.toFixed(2)}</td><td><button className="remove-course" type="button" onClick={()=>{setAddedCourses(value=>({...value,[row.match.subject_or_course]:false}));notify({kind:"info",title:"Course removed",message:`${row.match.subject_or_course} removed from the CGPA.`})}}><X /></button></td></tr>)}</tbody></table>{cgpaValues.length===0&&<div className="empty-state"><Calculator /><strong>No verified courses</strong><p>Add verified results before calculating a GPA.</p><button className="primary-button" type="button" onClick={()=>setTab("results")}>Review results</button></div>}</div></div>
          <aside className="grade-guide"><div className="subhead"><span>Grade guide</span><span>{scale}.0</span></div>{(scale===5?[["A","70–100",5],["B","60–69",4],["C","50–59",3],["D","45–49",2],["E","40–44",1],["F","0–39",0]]:[["A","70–100",4],["B","60–69",3],["C","50–59",2],["D","45–49",1],["E","40–44",0.5],["F","0–39",0]]).map(([grade,range,point])=><div className="guide-row" key={String(grade)}><b>{grade}</b><span>{range}</span><strong>{point}</strong></div>)}</aside></div>
        </motion.section>}

        {tab=== "history"&&<motion.section key="history" className="view-enter" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={spring}><div className="section-heading"><div><p className="eyebrow">Saved activity</p><h1>Scan history</h1></div></div><div className="history-list"><button className="history-row" type="button" onClick={()=>setTab("scan")}><span className="history-icon"><ImageUp /></span><span><strong>{matches.length?`${images.length}-page result scan`:"No scans saved yet"}</strong><small>{matches.length?`${matches.length} courses found today`:"Start a result-sheet scan"}</small></span><b>{matches.length?"Today":"—"}</b><ChevronDown /></button></div></motion.section>}
      </AnimatePresence>
    </main>

    <nav className="mobile-nav">{([ ["scan","Scan",ScanLine],["results","Results",Table2],["cgpa","CGPA",Calculator],["history","History",History] ] as const).map(([id,label,Icon])=><motion.button whileTap={{scale:.96}} key={id} className={tab===id?"is-active":""} type="button" onClick={()=>setTab(id)}><Icon /><span>{label}</span></motion.button>)}</nav>

    <AnimatePresence>{authOpen&&<motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}><motion.div className="auth-card" role="dialog" aria-modal="true" initial={{opacity:0,y:14,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:8,scale:.98}} transition={spring}><div className="auth-brand"><span className="brand-mark"><span /></span><strong>EasyCheck</strong></div><div className="auth-copy"><p className="eyebrow">Student workspace</p><h2>{authMode=== "login"?"Welcome back":"Create workspace"}</h2><p>{authMode=== "login"?"Enter your name and registration number to continue.":"Create a private workspace with your name and registration number."}</p></div><label>Full name<input value={fullName} autoComplete="name" onChange={event=>setFullName(event.target.value)} placeholder="Amina Okafor" /></label><label>Registration number<div className="password-field"><input value={regNumber} type={showReg?"text":"password"} inputMode="numeric" maxLength={11} autoComplete="username" onChange={event=>setRegNumber(event.target.value.replace(/\D/g,""))}/><button type="button" onClick={()=>setShowReg(value=>!value)} aria-label={showReg?"Hide registration number":"Reveal registration number"}>{showReg?<EyeOff />:<Eye />}</button></div><span className="field-count">{regNumber.length}/11 digits</span></label>{authError&&<motion.div className="field-error" role="alert" initial={{opacity:0,y:-3}} animate={{opacity:1,y:0}}><TriangleAlert />{authError}</motion.div>}<button className="auth-submit" type="button" disabled={authBusy} onClick={submitAuth}>{authBusy?<LoaderCircle className="spin" />:null}<span>{authBusy?"Checking":"Continue"}</span></button><div className="auth-switch"><span>{authMode=== "login"?"New to EasyCheck?":"Already registered?"}</span><button type="button" onClick={()=>{setAuthMode(mode=>mode=== "login"?"register":"login");setAuthError("")}}>{authMode=== "login"?"Create workspace":"Sign in"}</button></div></motion.div></motion.div>}</AnimatePresence>

    <AnimatePresence>{sourceOpen&&sourceMatch&&<motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={event=>{if(event.target===event.currentTarget)setSourceOpen(false)}}><motion.div className="source-card" role="dialog" aria-modal="true" initial={{opacity:0,y:12,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:8,scale:.98}} transition={spring}><div className="source-head"><div><small>{sourceMatch.subject_or_course} · Page {sourceMatch.image_index+1}</small><strong>{sourceMatch.sourceName||"Source photo"}</strong></div><button type="button" onClick={()=>setSourceOpen(false)} aria-label="Close"><X /></button></div><div className="source-canvas">{sourceMatch.sourceDataUrl?<img className="source-photo" src={sourceMatch.sourceDataUrl} alt={`Uploaded page for ${sourceMatch.subject_or_course}`} />:<div className="mock-sheet"><div className="sheet-head"><b>UNIVERSITY RESULT</b><small>2025/2026 · 1st Semester</small></div><div className="sheet-grid"><strong>{sourceMatch.subject_or_course}</strong><dl><div><dt>CA</dt><dd>{sourceMatch.ca_score??"—"}</dd></div><div><dt>Exam</dt><dd>{sourceMatch.exam_score??"—"}</dd></div><div><dt>Total</dt><dd>{sourceMatch.total_score??"—"}</dd></div><div><dt>Grade</dt><dd>{sourceMatch.grade||"—"}</dd></div></dl></div><small className="source-fallback-note">Local capture unavailable after refresh — re-upload this page to view the original photo.</small></div>}</div><div className="source-foot"><span className={sourceMatch.image_clarity=== "clear"?"clarity-good":"clarity-warning"}>{sourceMatch.image_clarity=== "clear"?<CircleCheck />:<TriangleAlert />}{sourceMatch.audit_note}</span><button className="primary-button" type="button" disabled={!sourceMatch.is_math_valid||sourceMatch.image_clarity!== "clear"} onClick={()=>{setAddedCourses(value=>({...value,[sourceMatch.subject_or_course]:true}));setSourceOpen(false);notify({kind:"success",title:"Added to CGPA",message:`${sourceMatch.subject_or_course} is ready for GPA calculation.`})}}>Add this course</button></div></motion.div></motion.div>}</AnimatePresence>

    <AnimatePresence>{toast&&<motion.div className={`toast toast-${toast.kind}`} role="status" aria-live="polite" initial={{opacity:0,y:20,scale:.96}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:10,scale:.98}} transition={spring}><span className="toast-icon">{toast.kind=== "success"?<CircleCheck />:toast.kind=== "error"?<TriangleAlert />:<ScanLine />}</span><span><strong>{toast.title}</strong><small>{toast.message}</small></span><button type="button" onClick={()=>setToast(null)} aria-label="Dismiss"><X /></button></motion.div>}</AnimatePresence>
  </div>;
}
