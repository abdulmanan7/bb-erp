/* ═══════════════════════════════════════════════════
   BB BUILDERS ERP
   Backend: CodeIgniter 4 REST API + MySQL
   Export: JSON backup + Excel + PDF
═══════════════════════════════════════════════════ */

/* ── API ── */
// Tries pretty URLs first, then index.php/api/… for hosts without mod_rewrite
const API_BASES=['api/','index.php/api/'];
let API_BASE='api/'; // updated to whichever base works (for <img>/<a> URLs)
async function api(path,method='GET',body,quiet=false){
  const opt={method};
  if(body!==undefined){opt.headers={'Content-Type':'application/json'};opt.body=JSON.stringify(body);}
  let res=null;
  for(const base of API_BASES){
    try{res=await fetch(base+path,opt);}catch(e){res=null;continue;}
    if(res.status===404)continue;
    API_BASE=base;
    break;
  }
  if(!res||res.status===404){if(!quiet)toast('Cannot reach server API. Check .htaccess/mod_rewrite.','error');return null;}
  const data=await res.json().catch(()=>({}));
  if(res.status===401){if(!quiet){session=null;route='login';render();}return null;}
  if(!res.ok){if(!quiet)toast(data.error||'Request failed.','error');return null;}
  return data;
}
async function loadState(){const s=await api('state');if(s)db=s;}
function readFileData(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file);});}

/* ── LOCAL STATE ── */
function defaultSettings(){
  return{companyName:'BB Builders',tagline:'Construction & Development',address:'',phone:'',email:'',logo:'',
    primary:'#0b2e4f',secondary:'#e0952e',adminUser:'BBAccounts',currency:'Rs',taxRate:0,
    invoiceFooter:'Thank you for your business!'};
}
let db={settings:defaultSettings(),employees:[],heads:[],vouchers:[],payments:[],spendings:[],projects:[],invoices:[],salary:[]};

/* ── SESSION ── */
let session=null;
let route='login';
let printReturnRoute=null;
let printContent='',printFilename='',autoPdf=false;
let tempInvoiceItems=[];
let currentReportRows=[];
let reportMeta={from:'',to:''};

/* ── HELPERS ── */
function money(n){return (db.settings.currency||'Rs')+' '+Number(n||0).toLocaleString('en-PK');}
function dateStr(d){if(!d||d==='-')return '-';const dt=new Date(d);return isNaN(dt)?d:dt.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});}
function initials(n){return(n||'BB').split(' ').filter(Boolean).map(w=>w[0]).join('').substring(0,2).toUpperCase();}
/* Attendance and salary skip the CEO. keepId keeps someone already chosen on an existing record. */
function staffEmployees(keepId){return db.employees.filter(e=>e.mobileRole!=='ceo'||e.id===keepId);}
function currentEmployee(){return db.employees.find(e=>e.id===session?.id);}
function applyTheme(){
  document.documentElement.style.setProperty('--primary',db.settings.primary||'#0b2e4f');
  document.documentElement.style.setProperty('--secondary',db.settings.secondary||'#e0952e');
}
function recordCount(){return db.heads.length+db.vouchers.length+db.invoices.length+db.salary.length+db.employees.length;}

/* ── TOAST ── */
function toast(msg,type='success'){
  const wrap=document.getElementById('toastWrap');
  if(!wrap)return;
  const el=document.createElement('div');
  el.className='toast-item';
  const bg=type==='success'?'#1e8449':type==='warn'?'#b7791f':'#c0392b';
  el.style.cssText=`background:${bg};color:#fff;padding:12px 18px;border-radius:10px;font-size:14px;font-weight:600;box-shadow:0 4px 15px rgba(0,0,0,.25);pointer-events:auto;max-width:320px;display:flex;align-items:center;gap:9px;`;
  const icon=document.createElement('i');
  icon.className='fa-solid '+(type==='success'?'fa-circle-check':type==='warn'?'fa-triangle-exclamation':'fa-circle-xmark');
  el.appendChild(icon);
  el.appendChild(document.createTextNode(msg));
  wrap.appendChild(el);
  setTimeout(()=>el.remove(),3500);
}

/* ── MODAL ── */
function showModal(html){document.getElementById('modalBox').innerHTML=html;document.getElementById('modalOverlay').classList.remove('hidden');}
function closeModal(){document.getElementById('modalOverlay').classList.add('hidden');document.getElementById('modalBox').innerHTML='';}

/* ── DOC HEADER ── */
function docHeader(sub=''){
  const s=db.settings;
  const logo=s.logo?`<img src="${s.logo}" style="width:72px;height:72px;object-fit:contain;border-radius:8px;">`
    :`<div style="width:72px;height:72px;border-radius:50%;background:linear-gradient(135deg,${s.primary},${s.secondary});color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:24px;">${initials(s.companyName)}</div>`;
  return `<div class="doc-header">${logo}<div style="flex:1"><h1>${s.companyName}</h1><p>${s.tagline||''}</p><p>${s.address||''}${s.phone?' | '+s.phone:''}${s.email?' | '+s.email:''}</p></div>${sub?`<div style="text-align:right;font-size:13px;color:#888">${sub}</div>`:''}</div>`;
}

function sideLogo(){
  const s=db.settings;
  const logo=s.logo?`<img src="${s.logo}" style="width:56px;height:56px;object-fit:contain;border-radius:50%;background:#fff;padding:3px;">`:`<div class="logo-circle">${initials(s.companyName)}</div>`;
  return `<div class="sidebar-logo">${logo}<h3>${s.companyName}</h3><p>${s.tagline||''}</p></div>`;
}

/* ═══════════════════════════════════════════════════
   AUTH
═══════════════════════════════════════════════════ */
function renderLogin(){
  const s=db.settings;
  const logo=s.logo?`<img src="${s.logo}" style="width:70px;border-radius:10px;">`
    :`<div style="width:70px;height:70px;border-radius:50%;background:linear-gradient(135deg,${s.primary},${s.secondary});color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;margin:0 auto;font-size:24px;">${initials(s.companyName)}</div>`;
  return `<div class="login-wrap"><div class="login-card">
    ${logo}<h2>${s.companyName}</h2><p class="sub">${s.tagline||'ERP System'}</p>
    <form onsubmit="doLogin(event)">
      <label>Username</label><input id="lUser" placeholder="Enter username" autocomplete="username" required>
      <label style="margin-top:14px">Password</label><input id="lPass" type="password" placeholder="Enter password" required>
      <button class="btn-primary" type="submit"><i class="fa-solid fa-right-to-bracket"></i> Login</button>
      <p id="loginErr" style="color:#c0392b;font-size:13px;margin-top:12px;min-height:18px"></p>
    </form>
    <p style="font-size:11px;color:#bbb;margin-top:20px">BB Builders ERP • Powered by MySQL</p>
  </div></div>`;
}

async function doLogin(e){
  e.preventDefault();
  const u=document.getElementById('lUser').value.trim();
  const p=document.getElementById('lPass').value;
  const r=await api('login','POST',{username:u,password:p},true);
  if(r&&r.user){session=r.user;await loadState();route=resolveRoute(session.role);syncUrl(route);sessionStorage.setItem('bb_route',route);render();toast(`Welcome, ${session.name}!`);}
  else{document.getElementById('loginErr').textContent='Invalid username or password.';}
}

async function logout(){
  if(!confirm('Logout?'))return;
  await api('logout','POST',{},true);
  session=null;route='login';sessionStorage.removeItem('bb_route');render();
}

/* ═══════════════════════════════════════════════════
   SHELL
═══════════════════════════════════════════════════ */
function shell(content){
  const navAdmin=[
    {r:'dashboard',icon:'<i class="fa-solid fa-gauge-high"></i>',label:'Dashboard',sec:'MAIN'},
    {r:'heads',icon:'<i class="fa-solid fa-folder-tree"></i>',label:'Account Heads',sec:'ACCOUNTING'},
    {r:'payments',icon:'<i class="fa-solid fa-file-signature"></i>',label:'Payments'},
    {r:'vouchers',icon:'<i class="fa-solid fa-receipt"></i>',label:'Vouchers'},
    {r:'spending',icon:'<i class="fa-solid fa-wallet"></i>',label:'Spending'},
    {r:'invoices',icon:'<i class="fa-solid fa-file-invoice"></i>',label:'Invoices'},
    {r:'reports',icon:'<i class="fa-solid fa-chart-line"></i>',label:'Reports'},
    {r:'employees',icon:'<i class="fa-solid fa-users"></i>',label:'Employees',sec:'HR'},
    {r:'salary',icon:'<i class="fa-solid fa-money-bill-wave"></i>',label:'Salary Slips'},
    {r:'leaves',icon:'<i class="fa-solid fa-calendar-check"></i>',label:'Leave Requests'},
    {r:'projects',icon:'<i class="fa-solid fa-diagram-project"></i>',label:'Projects',sec:'FIELD'},
    {r:'attendance',icon:'<i class="fa-solid fa-location-dot"></i>',label:'Live Attendance'},
    {r:'attreport',icon:'<i class="fa-solid fa-clock"></i>',label:'Attendance Report'},
    {r:'announcements',icon:'<i class="fa-solid fa-bullhorn"></i>',label:'Announcements',sec:'COMMUNICATION'},
    {r:'settings',icon:'<i class="fa-solid fa-gear"></i>',label:'Settings',sec:'SYSTEM'},
  ];
  const navEmp=[{r:'add',icon:'<i class="fa-solid fa-circle-plus"></i>',label:'Add Entry',sec:'ENTRIES'},{r:'payments',icon:'<i class="fa-solid fa-file-signature"></i>',label:'Payments'},{r:'mine',icon:'<i class="fa-solid fa-clipboard-list"></i>',label:'My Entries'},{r:'spending',icon:'<i class="fa-solid fa-wallet"></i>',label:'Spending'}];
  const nav=session.role==='admin'?navAdmin:navEmp;
  let lastSec='';
  const navHtml=nav.map(item=>{
    let sec='';
    if(item.sec&&item.sec!==lastSec){sec=`<div class="nav-section">${item.sec}</div>`;lastSec=item.sec;}
    return `${sec}<a class="${route===item.r?'active':''}" onclick="navigate('${item.r}')"><span class="nav-icon">${item.icon}</span>${item.label}</a>`;
  }).join('');
  return `<div class="app-shell">
    <aside class="sidebar">
      ${sideLogo()}
      <nav>${navHtml}</nav>
      <div class="storage-bar">
        <div class="storage-dot" style="background:#1e8449"></div>
        <span style="color:#5d7a96;font-size:11px" id="storageInfo">${recordCount()} records</span>
      </div>
      <button class="btn-logout" onclick="logout()"><i class="fa-solid fa-right-from-bracket"></i> Logout — ${session.name}</button>
    </aside>
    <main class="content">${content}</main>
  </div>`;
}

const ROUTES={admin:['dashboard','heads','employees','payments','vouchers','spending','invoices','salary','reports','settings','projects','attendance','attreport','leaves','announcements'],staff:['add','payments','mine','spending']};
function defaultPage(role){return role==='admin'?'dashboard':'add';}
function routeFromUrl(){
  const seg=location.pathname.split('/').filter(Boolean).pop();
  return (ROUTES.admin.includes(seg)||ROUTES.staff.includes(seg))?seg:null;
}
function resolveRoute(role){
  const u=routeFromUrl();
  return u&&ROUTES[role].includes(u)?u:savedRoute(role);
}
function syncUrl(r,replace=true){
  try{history[replace?'replaceState':'pushState']({},'',r===defaultPage(session?.role)?'.':r);}catch(e){}
}
function navigate(r){route=r;syncUrl(r,false);sessionStorage.setItem('bb_route',r);if(REMOTE_LOADERS[r])invalidateRemote(r);render();}
window.addEventListener('popstate',()=>{
  const r=routeFromUrl();
  if(r&&session&&ROUTES[session.role].includes(r)){route=r;sessionStorage.setItem('bb_route',r);render();}
});
function savedRoute(role){
  const allowed=ROUTES[role]||ROUTES.staff;
  const r=sessionStorage.getItem('bb_route');
  return allowed.includes(r)?r:defaultPage(role);
}

/* ═══════════════════════════════════════════════════
   DASHBOARD
═══════════════════════════════════════════════════ */
let dashFrom='',dashTo='';
function dashRange(){
  const now=new Date();
  return {
    from:dashFrom||`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`,
    to:dashTo||now.toISOString().slice(0,10),
  };
}
function applyDashRange(){
  dashFrom=document.getElementById('dashFrom').value;
  dashTo=document.getElementById('dashTo').value;
  render();
}

function renderDashboard(){
  const now=new Date();
  const {from,to}=dashRange();
  const tm=db.vouchers.filter(v=>v.date>=from&&v.date<=to);
  const inc=tm.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=tm.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const aInc=db.vouchers.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const aExp=db.vouchers.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const hAgg={};
  tm.forEach(v=>{if(!hAgg[v.headId])hAgg[v.headId]={inc:0,exp:0};if(v.type==='Receipt')hAgg[v.headId].inc+=v.amount;else hAgg[v.headId].exp+=v.amount;});
  const hRows=Object.entries(hAgg).map(([hid,d])=>({id:hid,name:(db.heads.find(x=>x.id===hid)||{name:'—'}).name,...d})).sort((a,b)=>(b.inc+b.exp)-(a.inc+a.exp));
  const maxAct=Math.max(1,...hRows.map(r=>r.inc+r.exp));
  return shell(`
    <div class="page-header">
      <h2><i class="fa-solid fa-gauge-high"></i> Dashboard</h2>
      <span style="font-size:13px;color:#888">${now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span>
    </div>
    ${db.heads.length===0?`<div style="background:#fff8e6;border:1px solid #ffd97d;border-radius:8px;padding:14px 18px;margin-bottom:20px;font-size:14px;color:#9a6800">
      <i class="fa-solid fa-triangle-exclamation"></i> No account heads yet — <a onclick="navigate('heads')" style="cursor:pointer;font-weight:700;color:var(--primary)">Add your first head</a> to start recording transactions.
    </div>`:''}
    <div class="page-title-bar" style="padding:12px 18px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span style="font-size:11.5px;font-weight:700;color:#5b6b7d;letter-spacing:.5px"><i class="fa-solid fa-calendar-days"></i> RANGE</span>
        <input type="date" id="dashFrom" value="${from}" style="width:auto;margin-top:0" onchange="applyDashRange()">
        <span style="color:#8896a6">→</span>
        <input type="date" id="dashTo" value="${to}" style="width:auto;margin-top:0" onchange="applyDashRange()">
        <button class="link-btn" onclick="dashFrom='';dashTo='';render()"><i class="fa-solid fa-rotate-left"></i> This month</button>
        <button class="btn-secondary" style="padding:7px 14px;font-size:13px;margin-left:auto" onclick="exportDashPdf()"><i class="fa-solid fa-file-pdf"></i> PDF</button>
      </div>
    </div>
    <div class="summary-cards">
      <div class="s-card income" style="cursor:pointer" title="View receipts" onclick="viewTypeVouchers('Receipt')"><div class="label">Cash In</div><div class="value">${money(inc)}</div></div>
      <div class="s-card expense" style="cursor:pointer" title="View payments" onclick="viewTypeVouchers('Payment')"><div class="label">Cash Out</div><div class="value">${money(exp)}</div></div>
      <div class="s-card net" style="cursor:pointer" title="View all vouchers in range" onclick="viewTypeVouchers('All')"><div class="label">Net</div><div class="value">${money(inc-exp)}</div></div>
      <div class="s-card neutral" style="cursor:pointer" title="View all vouchers" onclick="viewTypeVouchers('All','','')"><div class="label">Overall Balance</div><div class="value">${money(aInc-aExp)}</div></div>
    </div>
    <div class="quick-actions">
      <button class="btn-primary" onclick="voucherForm()"><i class="fa-solid fa-receipt"></i> New Voucher</button>
      <button class="btn-secondary" onclick="navigate('invoices');setTimeout(invoiceForm,50)"><i class="fa-solid fa-file-invoice"></i> New Invoice</button>
      <button class="btn-secondary" onclick="navigate('salary');setTimeout(salaryForm,50)"><i class="fa-solid fa-money-bill-wave"></i> New Salary Slip</button>
      <button class="btn-secondary" onclick="navigate('reports')"><i class="fa-solid fa-chart-line"></i> Reports</button>
    </div>
    <div class="dash-grid">
      <div class="page-title-bar" style="display:block;padding:18px 20px;margin-bottom:0">
        <strong style="font-size:13.5px;color:var(--primary)"><i class="fa-solid fa-chart-pie" style="color:var(--secondary)"></i> Cash In vs Cash Out</strong>
        ${inc+exp>0?`<div style="position:relative;height:210px;margin-top:12px">
          <canvas id="dashChart"></canvas>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none">
            <span style="font-size:10px;font-weight:700;color:#8896a6;letter-spacing:1px">NET</span>
            <strong style="font-size:18px;color:${inc-exp<0?'var(--danger)':'var(--primary)'}">${money(inc-exp)}</strong>
          </div></div>
          <div style="display:flex;justify-content:center;gap:18px;margin-top:12px;font-size:12px;color:#5b6b7d">
            <span><i class="fa-solid fa-circle" style="color:#1e8449;font-size:9px"></i> Cash In ${money(inc)}</span>
            <span><i class="fa-solid fa-circle" style="color:#c0392b;font-size:9px"></i> Cash Out ${money(exp)}</span>
          </div>`
        :'<p style="font-size:13px;color:#8896a6;padding:40px 0;text-align:center">No activity in this range.</p>'}
      </div>
      <div class="page-title-bar" style="display:block;padding:0;margin-bottom:0;overflow:hidden">
        <table class="list-table" style="box-shadow:none;border:none">
          <thead><tr><th colspan="2">Head-wise — ${dateStr(from)} → ${dateStr(to)}</th><th style="text-align:right">Cash In</th><th style="text-align:right">Cash Out</th></tr></thead>
          <tbody>${hRows.map(r=>`<tr style="cursor:pointer" title="View vouchers" onclick="viewHeadVouchers('${r.id}')"><td><strong>${r.name}</strong></td>
            <td style="width:34%"><div class="hbar"><div style="width:${Math.round((r.inc+r.exp)/maxAct*100)}%"></div></div></td>
            <td style="text-align:right;white-space:nowrap;color:#1e8449;font-weight:600">${r.inc?money(r.inc):''}</td>
            <td style="text-align:right;white-space:nowrap;color:#c0392b;font-weight:600">${r.exp?money(r.exp):''}</td></tr>`).join('')
            ||'<tr class="empty-row"><td colspan="4">No activity in this range.</td></tr>'}
          </tbody>
          ${hRows.length?`<tfoot><tr><td colspan="2" style="font-weight:800">TOTAL</td><td style="text-align:right;font-weight:800;white-space:nowrap;color:#1e8449">${money(inc)}</td><td style="text-align:right;font-weight:800;white-space:nowrap;color:#c0392b">${money(exp)}</td></tr></tfoot>`:''}
        </table>
      </div>
    </div>`);
}

function viewHeadVouchers(headId){
  const {from,to}=dashRange();
  vf={q:'',type:'All',heads:[headId],sub:'All',by:'All',from,to,page:1,perPage:vf.perPage};
  navigate('vouchers');
}
function viewTypeVouchers(type,from,to){
  const r=dashRange();
  vf={q:'',type:type==='All'?'All':type,heads:[],sub:'All',by:'All',from:from===undefined?r.from:from,to:to===undefined?r.to:to,page:1,perPage:vf.perPage};
  navigate('vouchers');
}

let dashChart=null;
function drawDashChart(){
  const cv=document.getElementById('dashChart');
  if(!cv||typeof Chart==='undefined')return;
  if(dashChart){dashChart.destroy();dashChart=null;}
  const {from,to}=dashRange();
  const tm=db.vouchers.filter(v=>v.date>=from&&v.date<=to);
  const inc=tm.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=tm.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  dashChart=new Chart(cv,{type:'doughnut',
    data:{labels:['Cash In','Cash Out'],datasets:[{data:[inc,exp],backgroundColor:['#1e8449','#c0392b'],borderWidth:2,borderColor:'#fff',hoverOffset:6}]},
    options:{maintainAspectRatio:false,cutout:'70%',plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>' '+c.label+': '+money(c.parsed)}}}}});
}

function exportDashPdf(){
  const {from,to}=dashRange();
  const tm=db.vouchers.filter(v=>v.date>=from&&v.date<=to);
  const inc=tm.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=tm.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const hAgg={};
  tm.forEach(v=>{if(!hAgg[v.headId])hAgg[v.headId]={inc:0,exp:0};if(v.type==='Receipt')hAgg[v.headId].inc+=v.amount;else hAgg[v.headId].exp+=v.amount;});
  const hRows=Object.entries(hAgg).map(([hid,d])=>({name:(db.heads.find(x=>x.id===hid)||{name:'—'}).name,...d})).sort((a,b)=>(b.inc+b.exp)-(a.inc+a.exp));
  printFilename=`Dashboard-${from}-to-${to}`;
  printContent=`<div id="docArea" class="doc">${docHeader()}
    <h3 style="text-align:center;color:var(--primary)">DASHBOARD SUMMARY</h3>
    <p style="text-align:center;color:#888;margin-bottom:18px">${dateStr(from)} — ${dateStr(to)}</p>
    <div class="summary-cards">
      <div class="s-card income"><div class="label">Cash In</div><div class="value">${money(inc)}</div></div>
      <div class="s-card expense"><div class="label">Cash Out</div><div class="value">${money(exp)}</div></div>
      <div class="s-card net"><div class="label">Net</div><div class="value">${money(inc-exp)}</div></div>
    </div>
    <h4 style="margin:14px 0 8px;color:var(--primary)">Head-wise Summary</h4>
    <table class="doc-table"><thead><tr><th>Account Head</th><th>Cash In</th><th>Cash Out</th></tr></thead>
    <tbody>${hRows.map(r=>`<tr><td>${r.name}</td><td style="white-space:nowrap">${money(r.inc)}</td><td style="white-space:nowrap">${money(r.exp)}</td></tr>`).join('')
      ||'<tr><td colspan="3" style="text-align:center;color:#999">No activity in this range.</td></tr>'}
    ${hRows.length?`<tr style="background:#f0f3f7"><td style="font-weight:800">TOTAL</td><td style="font-weight:800;white-space:nowrap">${money(inc)}</td><td style="font-weight:800;white-space:nowrap">${money(exp)}</td></tr>`:''}</tbody></table>
    <p style="text-align:center;font-size:11px;color:#bbb;margin-top:20px">Generated by ${db.settings.companyName} ERP • ${new Date().toLocaleString()}</p>
  </div>`;
  printReturnRoute=route;route='print';render();
  setTimeout(()=>downloadPDF('docArea',`${printFilename}.pdf`),350);
}

/* ═══════════════════════════════════════════════════
   ACCOUNT HEADS
═══════════════════════════════════════════════════ */
let hf={q:'',type:'All',group:'All'};
function filteredHeads(){
  const q=hf.q.toLowerCase();
  return db.heads.filter(h=>{
    if(hf.type!=='All'&&h.type!==hf.type)return false;
    if(hf.group!=='All'&&h.group!==hf.group)return false;
    if(q&&!(`${h.name} ${h.group||''} ${(db.subHeads||[]).filter(s=>s.headId===h.id).map(s=>s.name).join(' ')}`.toLowerCase().includes(q)))return false;
    return true;
  });
}
function renderHeadsPage(){
  const rows=filteredHeads();
  const groups=[...new Set(db.heads.map(h=>h.group).filter(Boolean))].sort();
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-folder-tree"></i> Account Heads</h2><button class="btn-primary" onclick="headForm()"><i class="fa-solid fa-plus"></i> Add Head</button></div>
    <div class="page-title-bar" style="padding:12px 18px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <input id="hfQ" placeholder="Search head, group or sub-head…" value="${hf.q.replace(/"/g,'&quot;')}" style="flex:1;min-width:180px;margin-top:0" oninput="hf.q=this.value;render()">
        <select style="width:auto;min-width:110px;margin-top:0" onchange="hf.type=this.value;render()"><option value="All">All Types</option><option value="Expense" ${hf.type==='Expense'?'selected':''}>Expense</option><option value="Income" ${hf.type==='Income'?'selected':''}>Income</option></select>
        <select style="width:auto;min-width:120px;margin-top:0" onchange="hf.group=this.value;render()"><option value="All">All Groups</option>${groups.map(g=>`<option ${hf.group===g?'selected':''}>${g}</option>`).join('')}</select>
        <button class="btn-secondary" onclick="hf={q:'',type:'All',group:'All'};render()"><i class="fa-solid fa-arrow-rotate-left"></i> Reset</button>
        <span style="font-size:12px;color:#8896a6;margin-left:auto">${rows.length} head${rows.length===1?'':'s'}</span>
      </div>
    </div>
    <table class="list-table">
      <thead><tr><th>Head Name</th><th>Type</th><th>Group</th><th>Total Activity</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(h=>{
        const vol=db.vouchers.filter(v=>v.headId===h.id).reduce((s,v)=>s+v.amount,0);
        const subs=(db.subHeads||[]).filter(s=>s.headId===h.id);
        const badge=h.type==='Expense'?'<span class="badge badge-expense">Expense</span>':'<span class="badge badge-income">Income</span>';
        return `<tr><td><strong>${h.name}</strong>${subs.length?`<div style="margin-top:4px">${subs.map(s=>`<span class="badge badge-neutral" style="margin:1px;font-size:10px">${s.name}</span>`).join('')}</div>`:''}</td><td>${badge}</td><td>${h.group?`<span class="badge badge-neutral">${h.group}</span>`:'—'}</td><td><strong>${money(vol)}</strong></td>
        <td><button class="link-btn" onclick="headForm('${h.id}')"><i class="fa-solid fa-pen-to-square"></i> Edit</button> <button class="link-btn danger" onclick="deleteHead('${h.id}')"><i class="fa-solid fa-trash"></i> Delete</button></td></tr>`;
      }).join('')||'<tr class="empty-row"><td colspan="5">No heads match the filters.</td></tr>'}</tbody>
    </table>`);
}

function subHeadRow(id,name){
  return `<div style="display:flex;gap:8px;margin-top:6px;align-items:center"><input class="subName" data-id="${id||''}" value="${name||''}" placeholder="Sub-head name" style="margin-top:0"><button type="button" class="link-btn danger" onclick="this.parentElement.remove()"><i class="fa-solid fa-trash"></i></button></div>`;
}
function addSubHeadRow(){
  document.getElementById('subList').insertAdjacentHTML('beforeend',subHeadRow('',''));
  document.querySelector('#subList .subName:last-of-type')?.focus();
}

function headForm(id){
  const h=id?db.heads.find(x=>x.id===id):{name:'',type:'Expense',group:''};
  const subs=id?(db.subHeads||[]).filter(s=>s.headId===id):[];
  showModal(`<div class="modal-header"><h3>${id?'Edit':'Add'} Account Head</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <p style="font-size:13px;color:#888;margin-bottom:4px">e.g. "Project Alpha", "Office Rent", "Client Payments"</p>
    <form onsubmit="saveHead(event,'${id||''}')">
      <label>Head Name *</label><input id="fName" value="${h.name||''}" required placeholder="e.g. Project Alpha">
      <label>Type *</label>
      <select id="fType">
        <option value="Expense" ${h.type==='Expense'?'selected':''}>Expense → creates Payment Voucher</option>
        <option value="Income"  ${h.type==='Income'?'selected':''}>Income → creates Receipt Voucher</option>
      </select>
      <label>Group / Category</label>
      <input id="fGroup" value="${h.group||''}" placeholder="e.g. Projects, Admin, HR">
      <label>Sub-Heads <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional — e.g. Kitchen, Stationery)</span></label>
      <div id="subList">${subs.map(s=>subHeadRow(s.id,s.name)).join('')}</div>
      <button type="button" class="btn-secondary" style="margin-top:8px;padding:7px 14px;font-size:12.5px" onclick="addSubHeadRow()"><i class="fa-solid fa-plus"></i> Add Sub-Head</button>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save Head</button>
      </div>
    </form>`);
}

async function saveHead(e,id){
  e.preventDefault();
  const data={name:document.getElementById('fName').value.trim(),type:document.getElementById('fType').value,group:document.getElementById('fGroup').value.trim(),
    subHeads:[...document.querySelectorAll('#subList .subName')].map(i=>({id:i.dataset.id||undefined,name:i.value.trim()})).filter(s=>s.name)};
  if(!data.name){toast('Head name required.','error');return;}
  if(!await api('heads'+(id?'/'+id:''),id?'PUT':'POST',data))return;
  await loadState();closeModal();render();toast('Head saved.');
}

async function deleteHead(id){
  const h=db.heads.find(x=>x.id===id);
  if(!confirm(`Delete "${h.name}"?`))return;
  if(!await api('heads/'+id,'DELETE'))return;
  await loadState();render();toast('Head deleted.','warn');
}

/* ═══════════════════════════════════════════════════
   EMPLOYEES
═══════════════════════════════════════════════════ */
let ef={q:'',desig:'All',login:'All'};
function filteredEmployees(){
  const q=ef.q.toLowerCase();
  return db.employees.filter(e=>{
    if(ef.desig!=='All'&&e.designation!==ef.desig)return false;
    if(ef.login==='Enabled'&&!e.loginEnabled)return false;
    if(ef.login==='Disabled'&&e.loginEnabled)return false;
    if(q&&!(`${e.name} ${e.phone||''} ${e.designation||''} ${e.username||''}`.toLowerCase().includes(q)))return false;
    return true;
  });
}
function renderEmployeesPage(){
  const rows=filteredEmployees();
  const desigs=[...new Set(db.employees.map(e=>e.designation).filter(Boolean))].sort();
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-users"></i> Employees & Access</h2><button class="btn-primary" onclick="employeeForm()"><i class="fa-solid fa-plus"></i> Add Employee</button></div>
    <div class="page-title-bar" style="padding:12px 18px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <input id="efQ" placeholder="Search name, phone, designation…" value="${ef.q.replace(/"/g,'&quot;')}" style="flex:1;min-width:180px;margin-top:0" oninput="ef.q=this.value;render()">
        <select style="width:auto;min-width:130px;margin-top:0" onchange="ef.desig=this.value;render()"><option value="All">All Designations</option>${desigs.map(d=>`<option ${ef.desig===d?'selected':''}>${d}</option>`).join('')}</select>
        <select style="width:auto;min-width:110px;margin-top:0" onchange="ef.login=this.value;render()"><option value="All">All Logins</option><option value="Enabled" ${ef.login==='Enabled'?'selected':''}>Enabled</option><option value="Disabled" ${ef.login==='Disabled'?'selected':''}>Disabled</option></select>
        <button class="btn-secondary" onclick="ef={q:'',desig:'All',login:'All'};render()"><i class="fa-solid fa-arrow-rotate-left"></i> Reset</button>
        <span style="font-size:12px;color:#8896a6;margin-left:auto">${rows.length} employee${rows.length===1?'':'s'}</span>
      </div>
    </div>
    <table class="list-table">
      <thead><tr><th>Name</th><th>Phone</th><th>Designation</th><th>Salary</th><th>Login</th><th>Allowed Heads</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(emp=>{
        const heads=(emp.assignedHeads||[]).map(id=>{const h=db.heads.find(x=>x.id===id);return h?`<span class="badge badge-neutral" style="margin:1px">${h.name}</span>`:null;}).filter(Boolean).join('');
        const lb=emp.loginEnabled?`<span class="badge badge-income"><i class="fa-solid fa-check"></i> ${emp.username}</span>${mobileAccessBadge(emp)}`:`<span class="badge badge-neutral">Disabled</span>`;
        return `<tr><td><strong>${emp.name}</strong></td><td>${emp.phone||'—'}</td><td>${emp.designation||'—'}</td><td style="white-space:nowrap">${emp.basic&&emp.mobileRole!=='ceo'?`<strong>${money(emp.basic)}</strong>`:'—'}</td><td>${lb}</td><td>${heads||'—'}</td>
        <td><button class="link-btn" onclick="employeeForm('${emp.id}')"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deleteEmployee('${emp.id}')"><i class="fa-solid fa-trash"></i></button></td></tr>`;
      }).join('')||'<tr class="empty-row"><td colspan="7">No employees match the filters.</td></tr>'}</tbody>
    </table>`);
}

const MOBILE_PERMISSIONS=[
  {key:'leaves.approve',label:'Approve or reject leave requests'},
  {key:'announcements.send',label:'Send announcements and notifications'},
  {key:'team.view',label:'See team attendance status'},
];
function mobileAccessBadge(emp){
  if(!emp.loginEnabled)return '';
  if(emp.mobileRole==='ceo')return ' <span class="badge badge-warn">CEO</span>';
  const n=(emp.permissions||[]).length;
  return n?` <span class="badge badge-neutral" title="${MOBILE_PERMISSIONS.filter(p=>emp.permissions.includes(p.key)).map(p=>p.label).join(', ')}">${n} permission${n===1?'':'s'}</span>`:'';
}
function toggleMobileRole(){
  const ceo=document.getElementById('eRole').value==='ceo';
  document.getElementById('ePerms').style.display=ceo?'none':'';
  document.getElementById('eSalary').style.display=ceo&&document.getElementById('eLogin').checked?'none':'';
  document.getElementById('eRoleHint').textContent=ceo
    ?'Sees the company financial summary in the mobile app, and can approve leave, send announcements and see team status. Not included in attendance or salary.'
    :'Choose what this employee can do in the mobile app besides their own attendance, leave and spending.';
}

function employeeForm(id){
  const emp=id?db.employees.find(x=>x.id===id):{name:'',phone:'',designation:'',shiftHours:8,loginEnabled:false,username:'',password:'',assignedHeads:[]};
  const checks=db.heads.length>0?db.heads.map(h=>`<label class="chk"><input type="checkbox" value="${h.id}" ${(emp.assignedHeads||[]).includes(h.id)?'checked':''}><span class="badge ${h.type==='Expense'?'badge-expense':'badge-income'}" style="margin-right:4px;font-size:10px">${h.type[0]}</span>${h.name}</label>`).join(''):'<p style="font-size:13px;color:#888">Add heads first.</p>';
  showModal(`<div class="modal-header"><h3>${id?'Edit':'Add'} Employee</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="saveEmployee(event,'${id||''}')">
      <label>Full Name *</label><input id="eName" value="${emp.name||''}" required>
      <div class="row-inline">
        <div><label>Phone / WhatsApp</label><input id="ePhone" value="${emp.phone||''}" placeholder="923001234567"></div>
        <div><label>Designation</label><input id="eDesig" value="${emp.designation||''}"></div>
        <div><label>Shift Length (hours)</label><input id="eShift" type="number" step="0.5" min="1" max="24" value="${emp.shiftHours||8}" required></div>
      </div>
      <div id="eSalary">
      <hr class="section-divider">
      <strong style="font-size:12.5px;color:var(--primary)"><i class="fa-solid fa-money-bill-wave"></i> SALARY DEFAULTS</strong>
      <p style="font-size:12px;color:#8896a6;margin:4px 0 2px">Auto-filled when generating a salary slip.</p>
      <div class="row-inline">
        <div><label>Basic Salary</label><input type="number" id="eBasic" value="${emp.basic||0}" min="0"></div>
        <div><label>Allowances</label><input type="number" id="eAllow" value="${emp.allowance||0}" min="0"></div>
      </div>
      <div class="row-inline">
        <div><label>Deductions</label><input type="number" id="eDeduct" value="${emp.deduction||0}" min="0"></div>
        <div><label>Bonus</label><input type="number" id="eBonus" value="${emp.bonus||0}" min="0"></div>
      </div>
      </div>
      <hr class="section-divider">
      <label><input type="checkbox" id="eLogin" ${emp.loginEnabled?'checked':''} onchange="toggleLoginFields()"> Enable System Login</label>
      <div id="loginFields" style="${emp.loginEnabled?'':'display:none'}">
        <div class="row-inline">
          <div><label>Username</label><input id="eUser" value="${emp.username||''}"></div>
          <div><label>Password</label><input id="ePass" type="password" placeholder="${id?'Leave blank to keep current':''}"></div>
        </div>
        <label>Mobile App Role</label>
        <select id="eRole" onchange="toggleMobileRole()">
          <option value="employee" ${emp.mobileRole==='ceo'?'':'selected'}>Employee</option>
          <option value="ceo" ${emp.mobileRole==='ceo'?'selected':''}>CEO</option>
        </select>
        <p id="eRoleHint" style="font-size:12px;color:#8896a6;margin:4px 0 2px"></p>
        <div id="ePerms" class="checklist">${MOBILE_PERMISSIONS.map(p=>`<label class="chk"><input type="checkbox" value="${p.key}" ${(emp.permissions||[]).includes(p.key)?'checked':''}>${p.label}</label>`).join('')}</div>
        <label>Allowed Account Heads</label>
        <div id="eHeads" class="checklist">${checks}</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save</button>
      </div>
    </form>`);
  toggleMobileRole();
}

function toggleLoginFields(){document.getElementById('loginFields').style.display=document.getElementById('eLogin').checked?'block':'none';toggleMobileRole();}

async function saveEmployee(e,id){
  e.preventDefault();
  const assignedHeads=[...document.querySelectorAll('#eHeads input:checked')].map(c=>c.value);
  const data={name:document.getElementById('eName').value.trim(),phone:document.getElementById('ePhone').value.trim(),designation:document.getElementById('eDesig').value.trim(),loginEnabled:document.getElementById('eLogin').checked,username:document.getElementById('eUser').value.trim(),password:document.getElementById('ePass').value,assignedHeads,
    mobileRole:document.getElementById('eRole').value,permissions:[...document.querySelectorAll('#ePerms input:checked')].map(c=>c.value),
    shiftHours:Number(document.getElementById('eShift').value)||8,
    basic:Number(document.getElementById('eBasic').value)||0,allowance:Number(document.getElementById('eAllow').value)||0,
    deduction:Number(document.getElementById('eDeduct').value)||0,bonus:Number(document.getElementById('eBonus').value)||0};
  if(!data.name){toast('Name required.','error');return;}
  if(!await api('employees'+(id?'/'+id:''),id?'PUT':'POST',data))return;
  await loadState();closeModal();render();toast('Employee saved.');
}

async function deleteEmployee(id){
  const emp=db.employees.find(x=>x.id===id);
  if(!confirm(`Delete "${emp.name}"?`))return;
  if(!await api('employees/'+id,'DELETE'))return;
  await loadState();render();toast('Employee deleted.','warn');
}

/* ═══════════════════════════════════════════════════
   VOUCHERS
═══════════════════════════════════════════════════ */
let vf={q:'',type:'All',heads:[],sub:'All',by:'All',from:'',to:'',page:1,perPage:20};

let vSel=new Set();

function filteredVouchers(){
  const q=vf.q.toLowerCase();
  return db.vouchers.filter(v=>{
    if(vf.type!=='All'&&v.type!==vf.type)return false;
    if(vf.by!=='All'&&v.createdBy!==vf.by)return false;
    if(vf.heads.length&&!vf.heads.includes(v.headId))return false;
    if(vf.sub!=='All'&&v.subHeadId!==vf.sub)return false;
    if(vf.from&&v.date<vf.from)return false;
    if(vf.to&&v.date>vf.to)return false;
    if(q){
      const h=db.heads.find(x=>x.id===v.headId);
      const sub=(db.subHeads||[]).find(s=>s.id===v.subHeadId);
      if(!`${v.no} ${v.party||''} ${v.description||''} ${h?.name||''} ${sub?.name||''} ${v.createdBy||''}`.toLowerCase().includes(q))return false;
    }
    return true;
  }).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}

function headLabel(v){
  const h=db.heads.find(x=>x.id===v.headId)||{name:'—'};
  const sub=(db.subHeads||[]).find(s=>s.id===v.subHeadId);
  return h.name+(sub?` <span style="color:#8896a6;font-size:11.5px">→ ${sub.name}</span>`:'');
}

function selectedVouchers(){return db.vouchers.filter(v=>vSel.has(v.id));}
function vSelToggle(id,on){on?vSel.add(id):vSel.delete(id);renderVouchTable();}
function vSelPageToggle(on){vouchPageSlice(filteredVouchers()).slice.forEach(v=>on?vSel.add(v.id):vSel.delete(v.id));renderVouchTable();}
function vSelClear(){vSel.clear();renderVouchTable();}
function vouchHeadHtml(slice){
  const allOnPage=slice.length>0&&slice.every(v=>vSel.has(v.id));
  return `<tr><th style="width:36px"><input type="checkbox" title="Select all on this page" ${allOnPage?'checked':''} onchange="vSelPageToggle(this.checked)"></th>${vouchCols().map(c=>`<th${c.num?' style="text-align:right"':''}>${c.label}</th>`).join('')}<th>Actions</th></tr>`;
}
function vSelBarHtml(){
  const n=selectedVouchers().length;
  if(!n)return '';
  const btn='style="padding:7px 12px;font-size:13px"';
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#f0f6fb;border:1px solid var(--border);border-radius:10px;padding:10px 14px;margin:0 0 10px">
    <strong style="margin-right:auto">${n} selected</strong>
    <button class="btn-secondary" ${btn} onclick="downloadSelectedZip('pdf')"><i class="fa-solid fa-file-pdf"></i> PDFs (ZIP)</button>
    <button class="btn-secondary" ${btn} onclick="downloadSelectedZip('csv')"><i class="fa-solid fa-file-csv"></i> CSVs (ZIP)</button>
    ${session.role==='admin'?`<button class="btn-secondary" ${btn} style="padding:7px 12px;font-size:13px;color:#c0392b" onclick="bulkDeleteVouchers()"><i class="fa-solid fa-trash"></i> Delete</button>`:''}
    <button class="btn-secondary" ${btn} onclick="vSelClear()">Clear</button></div>`;
}

function voucherRowHtml(v){
  return `<tr><td><input type="checkbox" ${vSel.has(v.id)?'checked':''} onchange="vSelToggle('${v.id}',this.checked)"></td>${vouchCols().map(c=>c.td(v)).join('')}
  <td style="white-space:nowrap">${v.attachment?`<a class="link-btn" href="${API_BASE}vouchers/${v.id}/attachment" target="_blank" title="${v.attachment}"><i class="fa-solid fa-paperclip"></i></a> `:''}<button class="link-btn" onclick="viewVoucher('${v.id}')" title="View"><i class="fa-solid fa-eye"></i></button> <button class="link-btn" onclick="openVoucherPrint('${v.id}')" title="Print view"><i class="fa-solid fa-print"></i></button> <button class="link-btn" onclick="downloadVoucherPdf('${v.id}')" title="Download PDF"><i class="fa-solid fa-file-arrow-down"></i></button> <button class="link-btn" onclick="voucherForm('${v.id}')"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deleteVoucher('${v.id}')"><i class="fa-solid fa-trash"></i></button></td></tr>`;
}

function statCard(cls,label,val,note){
  return `<div class="s-card ${cls}" style="padding:13px 16px">
    <div class="label">${label}</div>
    <div class="value" style="font-size:17px;margin-top:4px">${val}</div>
    <div style="font-size:11px;color:#8896a6;margin-top:3px">${note}</div></div>`;
}

function vouchStatsHtml(rows){
  const receipts=rows.filter(v=>v.type==='Receipt'),payments=rows.filter(v=>v.type==='Payment');
  const total=vs=>money(vs.reduce((s,v)=>s+v.amount,0));
  return `<div class="summary-cards" style="gap:10px;margin-bottom:14px">
    ${statCard('income','Cash In',total(receipts),`${receipts.length} receipt${receipts.length===1?'':'s'}`)}
    ${statCard('expense','Cash Out',total(payments),`${payments.length} payment${payments.length===1?'':'s'}`)}
  </div>`;
}

function vouchCountText(rows){
  const pay=rows.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const rec=rows.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  return `Showing ${rows.length} of ${db.vouchers.length} vouchers — Payments ${money(pay)} • Receipts ${money(rec)}`;
}

function vouchFootHtml(rows){
  if(!rows.length)return'';
  const inc=rows.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=rows.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const net=inc-exp;
  const cells=vouchCols().map((c,i)=>{
    if(i===0)return `<td style="font-weight:800;padding:12px 14px">TOTAL</td>`;
    if(!c.num)return '<td></td>';
    return `<td style="font-weight:800;padding:12px 14px;white-space:nowrap;text-align:right;color:${c.key==='in'?'#1e8449':c.key==='out'?'#c0392b':'inherit'}">${money(rows.reduce((s,v)=>s+c.sum(v),0))}</td>`;
  }).join('');
  return `<tr style="background:#f7f9fc"><td></td>${cells}<td style="font-weight:800;padding:12px 14px;white-space:nowrap;color:${net<0?'#c0392b':'#1e8449'}" title="Balance (In − Out)">Balance ${money(net)}</td></tr>`;
}

function vfSubOptions(){
  const subs=(db.subHeads||[]).filter(s=>!vf.heads.length||vf.heads.includes(s.headId));
  return `<option value="All">All Sub-Heads</option>`+subs.map(s=>{
    const h=vf.heads.length!==1?(db.heads.find(x=>x.id===s.headId)||{}).name:null;
    return `<option value="${s.id}" ${vf.sub===s.id?'selected':''}>${s.name}${h?' — '+h:''}</option>`;
  }).join('');
}

function vfHeadToggle(){document.getElementById('vfHeadPanel').classList.toggle('hidden');}
function vfHeadToggleAll(cb){document.querySelectorAll('.vfHeadChk').forEach(c=>c.checked=cb.checked);vfHeadSync();}
function vfHeadsLabel(){
  if(!vf.heads.length)return 'All Heads';
  const names=vf.heads.map(id=>(db.heads.find(h=>h.id===id)||{}).name||'?');
  return names.length<=2?names.join(', '):`${names.length} heads`;
}
function vfHeadSync(){
  const checked=[...document.querySelectorAll('.vfHeadChk:checked')].map(c=>c.value);
  const all=document.querySelectorAll('.vfHeadChk').length;
  vf.heads=checked.length===all?[]:checked;
  document.getElementById('vfHeadAll').checked=checked.length===all;
  document.getElementById('vfHeadLabel').textContent=vfHeadsLabel();
  applyVoucherFilters();
}

function vouchPageSlice(rows){
  const per=vf.perPage==='all'?Math.max(rows.length,1):vf.perPage;
  const pages=Math.max(1,Math.ceil(rows.length/per));
  if(vf.page>pages)vf.page=pages;
  return {slice:rows.slice((vf.page-1)*per,vf.page*per),pages};
}

function vouchPagerHtml(total,pages){
  const nums=[];
  const windowSet=[...new Set([1,pages,vf.page-1,vf.page,vf.page+1])].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);
  let prev=0;
  for(const n of windowSet){
    if(n-prev>1)nums.push('<span class="pg-gap">…</span>');
    nums.push(`<button class="pg-btn${n===vf.page?' active':''}" onclick="vfPage(${n})">${n}</button>`);
    prev=n;
  }
  return `<button class="pg-btn" ${vf.page<=1?'disabled':''} onclick="vfPage(${vf.page-1})"><i class="fa-solid fa-chevron-left"></i></button>${nums.join('')}<button class="pg-btn" ${vf.page>=pages?'disabled':''} onclick="vfPage(${vf.page+1})"><i class="fa-solid fa-chevron-right"></i></button><span class="pg-info">Page ${vf.page} of ${pages} • ${total} voucher${total===1?'':'s'}</span>`;
}

function renderVouchTable(){
  const rows=filteredVouchers();
  const {slice,pages}=vouchPageSlice(rows);
  document.getElementById('vouchStats').innerHTML=vouchStatsHtml(rows);
  document.getElementById('vouchHead').innerHTML=vouchHeadHtml(slice);
  document.getElementById('vouchSelBar').innerHTML=vSelBarHtml();
  document.getElementById('vouchBody').innerHTML=slice.map(voucherRowHtml).join('')||`<tr class="empty-row"><td colspan="${vouchCols().length+2}">No vouchers match the filters.</td></tr>`;
  document.getElementById('vouchFoot').innerHTML=vouchFootHtml(rows);
  document.getElementById('vouchCount').textContent=vouchCountText(rows);
  document.getElementById('vouchPager').innerHTML=vouchPagerHtml(rows.length,pages);
}

function vfPage(n){vf.page=n;renderVouchTable();}
function vfSetPer(v){vf.perPage=v==='all'?'all':parseInt(v);vf.page=1;renderVouchTable();}

function applyVoucherFilters(){
  const subSel=document.getElementById('vfSub');
  vf={q:document.getElementById('vfQ').value.trim(),type:document.getElementById('vfType').value,
      heads:vf.heads,sub:subSel.value||'All',by:document.getElementById('vfBy').value,
      from:document.getElementById('vfFrom').value,to:document.getElementById('vfTo').value,
      page:1,perPage:vf.perPage};
  subSel.innerHTML=vfSubOptions();
  if(!subSel.value)subSel.value='All';
  vf.sub=subSel.value;
  renderVouchTable();
}

function clearVoucherFilters(){
  vf={q:'',type:'All',heads:[],sub:'All',by:'All',from:'',to:'',page:1,perPage:20};
  render();
}

function renderVouchersPage(){
  const rows=filteredVouchers();
  const {slice,pages}=vouchPageSlice(rows);
  const perOpts=[10,20,50,100].map(n=>`<option value="${n}" ${vf.perPage===n?'selected':''}>${n}</option>`).join('')+`<option value="all" ${vf.perPage==='all'?'selected':''}>All</option>`;
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-receipt"></i> Vouchers</h2><button class="btn-primary" onclick="voucherForm()"><i class="fa-solid fa-plus"></i> New Voucher</button></div>
    <div class="page-title-bar" style="padding:14px 18px">
      <div class="row-inline" style="width:100%;align-items:flex-end">
        <div style="flex:2.2;min-width:170px"><label>Search</label><input id="vfQ" placeholder="No., party, description…" value="${vf.q.replace(/"/g,'&quot;')}" oninput="applyVoucherFilters()"></div>
        <div style="min-width:110px"><label>Type</label><select id="vfType" onchange="applyVoucherFilters()">
          <option ${vf.type==='All'?'selected':''}>All</option><option ${vf.type==='Payment'?'selected':''}>Payment</option><option ${vf.type==='Receipt'?'selected':''}>Receipt</option></select></div>
        <div style="min-width:170px"><label>Heads</label>
          <div class="ms-wrap">
            <button type="button" class="ms-btn" onclick="vfHeadToggle()"><span id="vfHeadLabel">${vfHeadsLabel()}</span><i class="fa-solid fa-chevron-down"></i></button>
            <div class="ms-panel hidden" id="vfHeadPanel">
              <label class="chk"><input type="checkbox" id="vfHeadAll" ${!vf.heads.length?'checked':''} onchange="vfHeadToggleAll(this)">All Heads</label>
              ${db.heads.map(h=>`<label class="chk"><input type="checkbox" class="vfHeadChk" value="${h.id}" ${vf.heads.includes(h.id)?'checked':''} onchange="vfHeadSync()">${h.name}</label>`).join('')}
            </div>
          </div>
        </div>
        <div style="min-width:150px"><label>Sub-Head</label><select id="vfSub" onchange="applyVoucherFilters()">${vfSubOptions()}</select></div>
        <div style="min-width:120px"><label>Created By</label><select id="vfBy" onchange="applyVoucherFilters()"><option value="All">All</option>${[...new Set(db.vouchers.map(v=>v.createdBy).filter(Boolean))].sort().map(c=>`<option ${vf.by===c?'selected':''}>${c}</option>`).join('')}</select></div>
        <div style="min-width:150px"><label>Columns</label>
          <div class="ms-wrap">
            <button type="button" class="ms-btn" onclick="vouchColToggle()"><span id="vouchColLabel">${vouchColLabel()}</span><i class="fa-solid fa-chevron-down"></i></button>
            <div class="ms-panel hidden" id="vouchColPanel">
              <label class="chk"><input type="checkbox" id="vouchColAll" ${vouchColSel.size===REP_COLS.length?'checked':''} onchange="vouchColToggleAll(this)">All Columns</label>
              ${REP_COLS.map(c=>`<label class="chk"><input type="checkbox" class="vouchColChk" value="${c.key}" ${vouchColSel.has(c.key)?'checked':''} onchange="vouchColSync()">${c.label}</label>`).join('')}
            </div>
          </div>
        </div>
        <div style="min-width:130px"><label>From</label><input type="date" id="vfFrom" value="${vf.from}" onchange="applyVoucherFilters()"></div>
        <div style="min-width:130px"><label>To</label><input type="date" id="vfTo" value="${vf.to}" onchange="applyVoucherFilters()"></div>
        <div style="flex:0;min-width:auto;display:flex;gap:8px"><button class="btn-secondary" onclick="exportVoucherPdf()"><i class="fa-solid fa-file-pdf"></i> PDF</button><button class="btn-secondary" onclick="exportVoucherCsv()"><i class="fa-solid fa-file-csv"></i> CSV</button><button class="btn-secondary" onclick="clearVoucherFilters()"><i class="fa-solid fa-rotate-left"></i> Reset</button></div>
      </div>
    </div>
    <div id="vouchStats">${vouchStatsHtml(rows)}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px 4px">
      <div id="vouchCount" style="font-size:12px;color:#8896a6">${vouchCountText(rows)}</div>
      <label style="margin:0;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#5b6b7d;text-transform:none;letter-spacing:0">Show
        <select id="vfPer" style="width:auto;margin-top:0;padding:5px 8px;font-size:12.5px" onchange="vfSetPer(this.value)">${perOpts}</select> per page</label>
    </div>
    <div id="vouchSelBar">${vSelBarHtml()}</div>
    <div style="overflow-x:auto"><table class="list-table">
      <thead id="vouchHead">${vouchHeadHtml(slice)}</thead>
      <tbody id="vouchBody">${slice.map(voucherRowHtml).join('')||`<tr class="empty-row"><td colspan="${vouchCols().length+2}">No vouchers match the filters.</td></tr>`}</tbody>
      <tfoot id="vouchFoot">${vouchFootHtml(rows)}</tfoot>
    </table></div>
    <div class="pager" id="vouchPager">${vouchPagerHtml(rows.length,pages)}</div>`);
}

/* ═══════════════════════════════════════════════════
   PAYMENTS — agreed amounts; vouchers settle them
═══════════════════════════════════════════════════ */
let pyf={q:'',status:'All',head:'All'};

function paymentStatus(p){return p.paid<=0?'pending':p.paid>=p.total?'paid':'partial';}
function paymentStatusBadge(p){
  const s=paymentStatus(p);
  return s==='pending'?'<span class="badge badge-warn">Pending</span>'
    :s==='partial'?'<span class="badge badge-neutral">Partial</span>'
    :'<span class="badge badge-income">Paid</span>';
}
function paymentLabel(id){
  const p=db.payments.find(x=>x.id===id);
  return p?`${esc(p.description)||'—'} • ${headLabel(p)}`:'—';
}
function paymentRows(){
  const q=pyf.q.toLowerCase();
  return db.payments.filter(p=>{
    if(pyf.status!=='All'&&paymentStatus(p)!==pyf.status)return false;
    if(pyf.head!=='All'&&p.headId!==pyf.head)return false;
    if(q&&!`${p.description} ${(db.heads.find(h=>h.id===p.headId)||{}).name||''}`.toLowerCase().includes(q))return false;
    return true;
  }).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
}
function paymentStatsHtml(rows){
  const total=rows.reduce((s,p)=>s+p.total,0),paid=rows.reduce((s,p)=>s+p.paid,0);
  return `<div class="summary-cards" style="gap:10px;margin-bottom:14px">
    ${statCard('neutral','Agreed',money(total),`${rows.length} payment${rows.length===1?'':'s'}`)}
    ${statCard('income','Settled',money(paid),'Paid through vouchers')}
    ${statCard('expense','Balance',money(total-paid),'Still to settle')}
  </div>`;
}
function paymentRowHtml(p){
  const bal=Math.max(0,p.total-p.paid),admin=session.role==='admin';
  return `<tr><td style="white-space:nowrap">${dateStr(p.date)}</td><td>${headLabel(p)}</td><td style="font-size:13px;color:#666">${esc(p.description)||'—'}</td>
    <td style="text-align:right;white-space:nowrap">${money(p.total)}</td><td style="text-align:right;white-space:nowrap">${money(p.paid)}</td>
    <td style="text-align:right;white-space:nowrap;font-weight:700;color:${bal>0?'#c0392b':'#1e8449'}">${money(bal)}</td><td>${paymentStatusBadge(p)}</td>
    <td style="white-space:nowrap"><button class="link-btn" onclick="payPaymentModal('${p.id}')" title="Vouchers & pay"><i class="fa-solid fa-coins"></i></button> ${admin?`<button class="link-btn" onclick="paymentForm('${p.id}')" title="Edit"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deletePayment('${p.id}')" title="Delete"><i class="fa-solid fa-trash"></i></button>`:''}</td></tr>`;
}
function pyRefresh(){
  const rows=paymentRows();
  document.getElementById('pyStats').innerHTML=paymentStatsHtml(rows);
  document.getElementById('pyBody').innerHTML=rows.map(paymentRowHtml).join('')||'<tr class="empty-row"><td colspan="8">No payments match the filters.</td></tr>';
}
function pySync(){
  pyf={q:document.getElementById('pyQ').value.trim(),status:document.getElementById('pyStatus').value,head:document.getElementById('pyHead').value};
  pyRefresh();
}
function pyReset(){pyf={q:'',status:'All',head:'All'};render();}

function renderPaymentsPage(){
  const headOpts='<option value="All">All Heads</option>'+db.heads.map(h=>`<option value="${h.id}" ${pyf.head===h.id?'selected':''}>${esc(h.name)}</option>`).join('');
  const statusOpts=[['All','All Statuses'],['pending','Pending'],['partial','Partial'],['paid','Paid']].map(([k,l])=>`<option value="${k}" ${pyf.status===k?'selected':''}>${l}</option>`).join('');
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-file-signature"></i> Payments</h2><button class="btn-primary" onclick="paymentForm()"><i class="fa-solid fa-plus"></i> New Payment</button></div>
    <div class="page-title-bar" style="padding:14px 18px">
      <div class="row-inline" style="width:100%;align-items:flex-end">
        <div style="flex:2.2;min-width:180px"><label>Search</label><input id="pyQ" placeholder="Description or head…" value="${esc(pyf.q)}" oninput="pySync()"></div>
        <div style="min-width:170px"><label>Head</label><select id="pyHead" onchange="pySync()">${headOpts}</select></div>
        <div style="min-width:150px"><label>Status</label><select id="pyStatus" onchange="pySync()">${statusOpts}</select></div>
        <div style="flex:0;min-width:auto"><button class="btn-secondary" onclick="pyReset()"><i class="fa-solid fa-rotate-left"></i> Reset</button></div>
      </div>
    </div>
    <div id="pyStats">${paymentStatsHtml(paymentRows())}</div>
    <div style="overflow-x:auto"><table class="list-table">
      <thead><tr><th>Date</th><th>Head</th><th>Description</th><th style="text-align:right">Total</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="pyBody">${paymentRows().map(paymentRowHtml).join('')||'<tr class="empty-row"><td colspan="8">No payments match the filters.</td></tr>'}</tbody>
    </table></div>`);
}

function paymentForm(id){
  const editing=id?db.payments.find(x=>x.id===id):null;
  const allowedHeads=session.role==='admin'?db.heads:db.heads.filter(h=>(currentEmployee()?.assignedHeads||[]).includes(h.id));
  if(!allowedHeads.length){toast('No account heads assigned. Contact admin.','warn');return;}
  const locked=!!editing&&editing.paid>0;
  const options=allowedHeads.map(h=>`<option value="${h.id}" ${editing?.headId===h.id?'selected':''}>${esc(h.name)} — ${h.type}</option>`).join('');
  showModal(`<div class="modal-header"><h3><i class="fa-solid fa-file-signature"></i> ${id?'Edit':'New'} Payment</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="savePayment(event,'${id||''}')">
      <label>Account Head *</label><select id="pyFormHead" required ${locked?'disabled':''} onchange="syncSubHeads('pyFormHead','pySubWrap','pySubHead')">${options}</select>
      <div id="pySubWrap" style="display:none"><label>Sub-Head *</label><select id="pySubHead" ${locked?'disabled':''}></select></div>
      <div class="row-inline">
        <div><label>Date *</label><input type="date" id="pyFormDate" value="${editing?.date||new Date().toISOString().slice(0,10)}" required></div>
        <div><label>Total (PKR) *</label><input type="number" id="pyFormTotal" min="1" value="${editing?.total||''}" placeholder="0" required ${locked?'disabled':''}></div>
      </div>
      <label>Description</label>
      <textarea id="pyFormDesc" placeholder="What this payment is for">${esc(editing?.description||'')}</textarea>
      ${locked?'<p style="font-size:12.5px;color:#8896a6;margin-top:8px">Head and total are locked because vouchers are already linked to this payment.</p>':''}
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save</button>
      </div>
    </form>`);
  syncSubHeads('pyFormHead','pySubWrap','pySubHead',editing?.subHeadId||'');
}

async function savePayment(e,id){
  e.preventDefault();
  const subHeadId=subHeadValue('pySubWrap','pySubHead');
  if(subHeadId===null){toast('Select a sub-head.','warn');return;}
  const total=Number(document.getElementById('pyFormTotal').value||0);
  if(total<=0){toast('Total must be greater than zero.','warn');return;}
  const data={headId:document.getElementById('pyFormHead').value,subHeadId,date:document.getElementById('pyFormDate').value,total,
    description:document.getElementById('pyFormDesc').value.trim()};
  if(!await api('payments'+(id?'/'+id:''),id?'PUT':'POST',data))return;
  await loadState();closeModal();render();toast('Payment saved.');
}

async function deletePayment(id){
  if(!confirm('Delete this payment?'))return;
  if(!await api('payments/'+id,'DELETE'))return;
  await loadState();render();toast('Payment deleted.','warn');
}

function payPaymentModal(id){
  const p=db.payments.find(x=>x.id===id);if(!p)return;
  const vouchers=db.vouchers.filter(v=>v.paymentId===id).sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  const bal=Math.max(0,p.total-p.paid),admin=session.role==='admin';
  const chip=(l,val,color)=>`<div style="flex:1;text-align:center;padding:10px;background:#f5f8fb;border-radius:8px;border:1px solid var(--border)">
    <div style="font-size:10.5px;font-weight:700;color:#8896a6;text-transform:uppercase;letter-spacing:.6px">${l}</div>
    <div style="font-size:17px;font-weight:800;color:${color};margin-top:3px">${val}</div></div>`;
  showModal(`<div class="modal-header"><h3><i class="fa-solid fa-coins"></i> Payment — ${esc(p.description)||'Payment'}</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <p style="font-size:13px;color:#8896a6;margin-bottom:10px">${headLabel(p)} • ${dateStr(p.date)}</p>
    <div style="display:flex;gap:8px;margin-bottom:16px">
      ${chip('Total',money(p.total),'var(--primary)')}
      ${chip('Paid',money(p.paid),'var(--success)')}
      ${chip('Balance',money(bal),bal>0?'var(--danger)':'var(--success)')}
    </div>
    <label style="margin-top:0">Vouchers</label>
    ${vouchers.length?`<table class="doc-table" style="margin-top:4px">
      <thead><tr><th>Date</th><th>No.</th><th>Amount</th><th>Party</th><th>By</th><th></th></tr></thead>
      <tbody>${vouchers.map(v=>`<tr><td style="white-space:nowrap">${dateStr(v.date)}</td><td>${v.no}</td><td style="font-weight:700;white-space:nowrap">${money(v.amount)}</td><td style="font-size:13px;color:#666">${esc(v.party)||'—'}</td><td style="font-size:12px;color:#8896a6">${v.createdBy||'—'}</td>
        <td>${admin?`<button class="link-btn danger" onclick="deletePaymentVoucher('${v.id}','${p.id}')" title="Delete voucher"><i class="fa-solid fa-trash"></i></button>`:''}</td></tr>`).join('')}
      </tbody></table>`
      :'<p style="font-size:13px;color:#8896a6;padding:10px 0">No vouchers yet.</p>'}
    ${bal>0?`<form onsubmit="payPayment(event,'${p.id}')" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
      <div class="row-inline">
        <div><label>Amount *</label><input type="number" id="pyAmt" min="1" max="${bal}" value="${bal}" required></div>
        <div><label>Date</label><input type="date" id="pyDate" value="${new Date().toISOString().slice(0,10)}"></div>
      </div>
      <label>Party</label><input id="pyParty" placeholder="Person or company name">
      <label>Note</label><input id="pyNote" placeholder="e.g. Cash installment, bank transfer ref…">
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Close</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-plus"></i> Record Voucher</button>
      </div></form>`
      :`<div class="modal-actions"><span style="margin-right:auto;font-size:13px;color:var(--success);font-weight:700"><i class="fa-solid fa-circle-check"></i> Fully paid</span><button type="button" class="btn-secondary" onclick="closeModal()">Close</button></div>`}`);
}

async function payPayment(e,id){
  e.preventDefault();
  const amount=Number(document.getElementById('pyAmt').value||0);
  if(!await api('vouchers','POST',{paymentId:id,amount,date:document.getElementById('pyDate').value,
    party:document.getElementById('pyParty').value.trim(),description:document.getElementById('pyNote').value.trim()}))return;
  await loadState();render();payPaymentModal(id);toast('Voucher recorded against payment.');
}

async function deletePaymentVoucher(vid,pid){
  if(!confirm('Delete this voucher? The payment balance will be restored.'))return;
  if(!await api('vouchers/'+vid,'DELETE'))return;
  await loadState();render();payPaymentModal(pid);toast('Voucher deleted.','warn');
}

/* ═══════════════════════════════════════════════════
   SPENDING — staff advances & project spending (kept apart from vouchers)
═══════════════════════════════════════════════════ */
let spf={q:'',kind:'All',employee:'All',project:'All',from:'',to:''};

function spEmpName(id){return (db.employees.find(e=>e.id===id)||{}).name||'—';}
function spProjName(id){return (db.projects.find(p=>p.id===id)||{}).name||'—';}
function spHeadText(s){
  if(s.kind!=='spend')return '';
  const h=db.heads.find(x=>x.id===s.headId);
  const sub=(db.subHeads||[]).find(x=>x.id===s.subHeadId);
  return h?h.name+(sub?' → '+sub.name:''):'';
}
function spKindLabel(k){return k==='advance'?'Advance':'Spending';}
function spSet(k,v){spf[k]=v;render();}
function spReset(){spf={q:'',kind:'All',employee:'All',project:'All',from:'',to:''};render();}

function spendingRows(){
  const q=spf.q.toLowerCase();
  return db.spendings.filter(s=>
    (spf.kind==='All'||s.kind===spf.kind)&&
    (spf.employee==='All'||s.employeeId===spf.employee)&&
    (spf.project==='All'||s.projectId===spf.project)&&
    (!spf.from||s.date>=spf.from)&&(!spf.to||s.date<=spf.to)&&
    (!q||`${spEmpName(s.employeeId)} ${spProjName(s.projectId)} ${s.party} ${s.description}`.toLowerCase().includes(q))
  ).sort((a,b)=>b.date.localeCompare(a.date));
}

function spTotals(rows){
  const advance=rows.filter(s=>s.kind==='advance').reduce((t,s)=>t+s.amount,0);
  const spent=rows.filter(s=>s.kind==='spend').reduce((t,s)=>t+s.amount,0);
  return {advance,spent,balance:advance-spent};
}

function spGroup(rows,key){
  const g={};
  rows.forEach(s=>{g[s[key]]=g[s[key]]||{advance:0,spend:0};g[s[key]][s.kind]+=s.amount;});
  return Object.entries(g).map(([id,t])=>({id,...t,balance:t.advance-t.spend})).sort((a,b)=>b.spend-a.spend);
}

function spReportTable(title,firstCol,groups,nameOf){
  const t=groups.reduce((a,g)=>({advance:a.advance+g.advance,spend:a.spend+g.spend,balance:a.balance+g.balance}),{advance:0,spend:0,balance:0});
  const balColor=b=>b<0?'#c0392b':'#1e8449';
  return `<div style="overflow-x:auto"><div style="font-weight:700;color:var(--primary);margin:0 0 8px">${title}</div>
    <table class="list-table"><thead><tr><th>${firstCol}</th><th style="text-align:right">Advances</th><th style="text-align:right">Spent</th><th style="text-align:right">Balance</th></tr></thead>
    <tbody>${groups.map(g=>`<tr><td>${esc(nameOf(g.id))}</td><td style="text-align:right">${money(g.advance)}</td><td style="text-align:right">${money(g.spend)}</td><td style="text-align:right;font-weight:700;color:${balColor(g.balance)}">${money(g.balance)}</td></tr>`).join('')||'<tr class="empty-row"><td colspan="4">No entries for the current filters.</td></tr>'}</tbody>
    ${groups.length?`<tfoot><tr style="background:#f7f9fc"><td style="font-weight:800;padding:10px 14px">TOTAL</td><td style="text-align:right;font-weight:800">${money(t.advance)}</td><td style="text-align:right;font-weight:800">${money(t.spent)}</td><td style="text-align:right;font-weight:800;color:${balColor(t.balance)}">${money(t.balance)}</td></tr></tfoot>`:''}</table></div>`;
}

function spendingRowHtml(s){
  const admin=session.role==='admin';
  const actions=`${s.attachment?`<a class="link-btn" href="${API_BASE}spendings/${s.id}/attachment" target="_blank" title="${esc(s.attachment)}"><i class="fa-solid fa-paperclip"></i></a> `:''}${admin?`<button class="link-btn" onclick="spendingForm('${s.id}')" title="Edit"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deleteSpending('${s.id}')" title="Delete"><i class="fa-solid fa-trash"></i></button>`:''}`;
  return `<tr><td style="white-space:nowrap">${dateStr(s.date)}</td>${admin?`<td>${esc(spEmpName(s.employeeId))}</td>`:''}
    <td>${s.kind==='advance'?'<span class="badge badge-income">Advance</span>':'<span class="badge badge-expense">Spending</span>'}</td>
    <td>${esc(spProjName(s.projectId))}</td><td>${s.kind==='spend'?headLabel(s):'—'}</td><td>${esc(s.party)||'—'}</td>
    <td style="color:#666;font-size:13px;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.description)||'—'}</td>
    <td style="text-align:right;white-space:nowrap"><strong>${money(s.amount)}</strong></td><td style="white-space:nowrap">${actions}</td></tr>`;
}

function renderSpendingPage(){
  const admin=session.role==='admin';
  const rows=spendingRows();
  const t=spTotals(rows);
  const card=(cls,label,val,note)=>`<div class="s-card ${cls}" style="padding:13px 16px">
    <div class="label">${label}</div><div class="value" style="font-size:17px;margin-top:4px">${val}</div>
    <div style="font-size:11px;color:#8896a6;margin-top:3px">${note}</div></div>`;
  const cols=['Date',...(admin?['Employee']:[]),'Type','Project','Head','Party','Description','Amount',''];
  const empOpts=db.employees.map(e=>`<option value="${e.id}" ${spf.employee===e.id?'selected':''}>${esc(e.name)}</option>`).join('');
  const projOpts=db.projects.map(p=>`<option value="${p.id}" ${spf.project===p.id?'selected':''}>${esc(p.name)}</option>`).join('');
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-wallet"></i> Spending</h2><button class="btn-primary" onclick="spendingForm()"><i class="fa-solid fa-plus"></i> New Entry</button></div>
    <div class="page-title-bar" style="padding:14px 18px">
      <div class="row-inline" style="width:100%;align-items:flex-end">
        <div style="flex:2.2;min-width:170px"><label>Search</label><input id="spQ" placeholder="Employee, project, party…" value="${esc(spf.q)}" oninput="spSet('q',this.value)"></div>
        <div style="min-width:120px"><label>Type</label><select onchange="spSet('kind',this.value)">
          <option value="All" ${spf.kind==='All'?'selected':''}>All</option><option value="advance" ${spf.kind==='advance'?'selected':''}>Advance</option><option value="spend" ${spf.kind==='spend'?'selected':''}>Spending</option></select></div>
        ${admin?`<div style="min-width:150px"><label>Employee</label><select onchange="spSet('employee',this.value)"><option value="All" ${spf.employee==='All'?'selected':''}>All</option>${empOpts}</select></div>`:''}
        <div style="min-width:170px"><label>Project</label><select onchange="spSet('project',this.value)"><option value="All" ${spf.project==='All'?'selected':''}>All</option>${projOpts}</select></div>
        <div style="min-width:130px"><label>From</label><input type="date" value="${spf.from}" onchange="spSet('from',this.value)"></div>
        <div style="min-width:130px"><label>To</label><input type="date" value="${spf.to}" onchange="spSet('to',this.value)"></div>
        <div style="flex:0;min-width:auto;display:flex;gap:8px"><button class="btn-secondary" onclick="exportSpendingPdf()"><i class="fa-solid fa-file-pdf"></i> PDF</button><button class="btn-secondary" onclick="exportSpendingCsv()"><i class="fa-solid fa-file-csv"></i> CSV</button><button class="btn-secondary" onclick="spReset()"><i class="fa-solid fa-rotate-left"></i> Reset</button></div>
      </div>
    </div>
    <div class="summary-cards" style="gap:10px;margin-bottom:14px">
      ${card('income','Advances Given',money(t.advance),`${rows.filter(s=>s.kind==='advance').length} entries`)}
      ${card('expense','Spent',money(t.spent),`${rows.filter(s=>s.kind==='spend').length} entries`)}
      ${card(t.balance<0?'expense':'net','Balance',money(t.balance),'Advances − spent')}
    </div>
    <h3 style="margin:18px 0 8px;color:var(--primary)">History</h3>
    <div style="overflow-x:auto"><table class="list-table">
      <thead><tr>${cols.map(c=>`<th${c==='Amount'?' style="text-align:right"':''}>${c}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(spendingRowHtml).join('')||`<tr class="empty-row"><td colspan="${cols.length}">No entries match the filters.</td></tr>`}</tbody>
    </table></div>
    <h3 style="margin:22px 0 8px;color:var(--primary)">Report</h3>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px">
      ${admin?spReportTable('By Employee','Employee',spGroup(rows,'employeeId'),spEmpName):''}
      ${spReportTable('By Project','Project',spGroup(rows,'projectId'),spProjName)}
    </div>`);
}

function spendingForm(id){
  const editing=id?db.spendings.find(x=>x.id===id):null;
  const admin=session.role==='admin';
  const kind=editing?.kind||'spend';
  const projects=db.projects.filter(p=>p.status==='active'||p.id===editing?.projectId);
  if(!projects.length){toast('No active projects assigned. Contact admin.','warn');return;}
  const empOpts=db.employees.map(e=>`<option value="${e.id}" ${editing?.employeeId===e.id?'selected':''}>${esc(e.name)}</option>`).join('');
  const projOpts=projects.map(p=>`<option value="${p.id}" ${editing?.projectId===p.id?'selected':''}>${esc(p.name)}${p.status==='active'?'':' (inactive)'}</option>`).join('');
  showModal(`<div class="modal-header"><h3>${id?'Edit':'New'} Spending Entry</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="saveSpending(event,'${id||''}')">
      <label>Entry Type *</label><select id="spKind" onchange="spKindSync()">
        <option value="spend" ${kind==='spend'?'selected':''}>Spending — money spent for a project</option>
        <option value="advance" ${kind==='advance'?'selected':''}>Advance — money given to employee</option></select>
      ${admin?`<label>Employee *</label><select id="spEmp" required>${empOpts}</select>`:''}
      <label>Project *</label><select id="spProj" required>${projOpts}</select>
      <div class="row-inline">
        <div><label>Date *</label><input type="date" id="spDate" value="${editing?.date||new Date().toISOString().slice(0,10)}" required></div>
        <div><label>Amount (PKR) *</label><input type="number" id="spAmount" min="1" value="${editing?.amount||''}" placeholder="0" required></div>
      </div>
      <label id="spPartyLabel">Paid To</label>
      <input id="spParty" value="${esc(editing?.party||'')}" placeholder="Person or company name">
      <label>Description / Narration</label>
      <textarea id="spDesc" placeholder="Details about this entry">${esc(editing?.description||'')}</textarea>
      <label>Attachment (image or PDF, max 5 MB)</label>
      <input type="file" id="spAttach" accept="image/*,.pdf">
      ${editing?.attachment?`<p style="font-size:13px;margin-top:6px"><i class="fa-solid fa-paperclip"></i> <a href="${API_BASE}spendings/${id}/attachment" target="_blank">${esc(editing.attachment)}</a>
        &nbsp;<label style="display:inline;font-weight:400;text-transform:none;letter-spacing:0;margin:0"><input type="checkbox" id="spAttachRemove" style="margin:0 4px 0 0"> Remove</label></p>`:''}
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save Entry</button>
      </div>
    </form>`);
  spKindSync();
}

function spKindSync(){
  document.getElementById('spPartyLabel').textContent=document.getElementById('spKind').value==='spend'?'Paid To':'Given By';
}

async function saveSpending(e,id){
  e.preventDefault();
  const amount=Number(document.getElementById('spAmount').value||0);
  if(amount<=0){toast('Amount must be greater than zero.','warn');return;}
  const data={kind:document.getElementById('spKind').value,employeeId:document.getElementById('spEmp')?.value,projectId:document.getElementById('spProj').value,
    date:document.getElementById('spDate').value,amount,
    party:document.getElementById('spParty').value.trim(),description:document.getElementById('spDesc').value.trim()};
  const file=document.getElementById('spAttach').files[0];
  if(file){
    if(file.size>5*1024*1024){toast('Attachment too large (max 5 MB).','warn');return;}
    data.attachment={name:file.name,data:await readFileData(file)};
  }
  if(document.getElementById('spAttachRemove')?.checked)data.removeAttachment=true;
  if(!await api('spendings'+(id?'/'+id:''),id?'PUT':'POST',data))return;
  await loadState();closeModal();render();toast('Spending entry saved!');
}

async function deleteSpending(id){
  if(!confirm('Delete this spending entry?'))return;
  if(!await api('spendings/'+id,'DELETE'))return;
  await loadState();render();toast('Entry deleted.','warn');
}

function exportSpendingCsv(){
  const rows=spendingRows().map(s=>({Date:s.date,Employee:spEmpName(s.employeeId),Type:spKindLabel(s.kind),
    Project:spProjName(s.projectId),Head:spHeadText(s),Party:s.party,Description:s.description,Amount:s.amount}));
  csvDownload(`spending-${spf.from||'all'}-to-${spf.to||'now'}.csv`,rows);
}

function exportSpendingPdf(){
  const rows=spendingRows();
  const admin=session.role==='admin';
  const sub=`Type: ${spf.kind==='All'?'All':spKindLabel(spf.kind)} • Range: ${spf.from||'start'} → ${spf.to||'today'}${spf.q?` • Search: "${esc(spf.q)}"`:''}`;
  const cols=['Date',...(admin?['Employee']:[]),'Type','Project','Head','Party','Description','Amount'];
  const body=rows.map(s=>`<tr><td style="white-space:nowrap">${dateStr(s.date)}</td>${admin?`<td>${esc(spEmpName(s.employeeId))}</td>`:''}<td>${spKindLabel(s.kind)}</td><td>${esc(spProjName(s.projectId))}</td><td>${esc(spHeadText(s))}</td><td>${esc(s.party)}</td><td style="font-size:12px;color:#666">${esc(s.description)}</td><td style="text-align:right;font-weight:700;white-space:nowrap">${money(s.amount)}</td></tr>`).join('');
  const t=spTotals(rows);
  const foot=`<tr><td colspan="${cols.length-1}" style="text-align:right;font-weight:800">ADVANCES ${money(t.advance)} • SPENT ${money(t.spent)} • BALANCE</td><td style="text-align:right;font-weight:800;white-space:nowrap;color:${t.balance<0?'#c0392b':'#1e8449'}">${money(t.balance)}</td></tr>`;
  listingPdf('Spending Register',sub,cols.map(c=>`<th${c==='Amount'?' style="text-align:right"':''}>${c}</th>`).join(''),body,foot,`spending-${spf.from||'all'}-to-${spf.to||'now'}`);
}

function renderAddPage(){
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-circle-plus"></i> Add Entry</h2></div>
    <div class="s-card" style="max-width:400px;text-align:center;padding:30px">
      <div style="font-size:48px;margin-bottom:12px;color:var(--secondary)"><i class="fa-solid fa-receipt"></i></div>
      <h3 style="color:var(--primary);margin-bottom:8px">Record a Transaction</h3>
      <p style="color:#888;margin:0 0 20px">Record payments or receipts for your assigned account heads.</p>
      <button class="btn-primary" style="width:100%;padding:13px" onclick="voucherForm()"><i class="fa-solid fa-circle-plus"></i> New Entry</button>
    </div>`);
}

function renderMinePage(){
  const rows=[...db.vouchers].filter(v=>v.createdBy===session.name).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const inc=rows.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=rows.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const net=inc-exp;
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-clipboard-list"></i> My Entries</h2><span class="badge badge-neutral">${rows.length} records</span></div>
    <table class="list-table">
      <thead><tr><th>Date</th><th>No.</th><th>Head</th><th>Type</th><th>Amount</th><th></th></tr></thead>
      <tbody>${rows.map(v=>{
        return `<tr><td>${dateStr(v.date)}</td><td>${v.no}</td><td>${headLabel(v)}</td><td>${v.type==='Payment'?'<span class="badge badge-expense">Payment</span>':'<span class="badge badge-income">Receipt</span>'}</td><td><strong>${money(v.amount)}</strong></td><td><button class="link-btn" onclick="openVoucherPrint('${v.id}')"><i class="fa-solid fa-print"></i> View</button></td></tr>`;
      }).join('')||'<tr class="empty-row"><td colspan="6">No entries yet.</td></tr>'}
      ${rows.length?`<tr style="background:#f7f9fc"><td colspan="4" style="text-align:right;font-weight:700;padding:12px 14px">Total — In <span style="color:#1e8449">${money(inc)}</span> • Out <span style="color:#c0392b">${money(exp)}</span></td><td style="font-weight:800;padding:12px 14px;white-space:nowrap;color:${net<0?'#c0392b':'#1e8449'}">${money(net)}</td><td></td></tr>`:''}</tbody>
    </table>`);
}

function voucherForm(id){
  const editing=id?db.vouchers.find(x=>x.id===id):null;
  const allowedHeads=session.role==='admin'?db.heads:db.heads.filter(h=>(currentEmployee()?.assignedHeads||[]).includes(h.id));
  if(!allowedHeads.length){toast('No account heads assigned. Contact admin.','warn');return;}
  const options=allowedHeads.map(h=>`<option value="${h.id}" data-type="${h.type}" ${editing&&editing.headId===h.id?'selected':''}>${h.name} — ${h.type}${h.group?' ('+h.group+')':''}</option>`).join('');
  showModal(`<div class="modal-header"><h3>${id?'Edit':'New'} Voucher / Entry</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="saveVoucher(event,'${id||''}')">
      <label>Account Head *</label><select id="vHead" required onchange="vTypeLabel();vSubSync()">${options}</select>
      <div id="vSubWrap" style="display:none"><label>Sub-Head *</label><select id="vSubHead"></select></div>
      <div id="vTypeShow" style="margin-top:8px;padding:9px 13px;border-radius:7px;font-size:13px;font-weight:600;display:none"></div>
      <div class="row-inline">
        <div><label>Date *</label><input type="date" id="vDate" value="${editing?.date||new Date().toISOString().slice(0,10)}" required></div>
        <div><label>Amount (PKR) *</label><input type="number" id="vAmount" min="1" value="${editing?.amount||''}" placeholder="0" required></div>
      </div>
      ${editing?.paymentId?'<p style="font-size:12.5px;color:#8896a6;margin-top:8px">Linked to a payment — head is set by that payment.</p>':''}
      <label id="vPartyLabel">Paid To / Received From</label>
      <input id="vParty" value="${editing?.party||''}" placeholder="Person or company name">
      <label>Description / Narration</label>
      <textarea id="vDesc" placeholder="Details about this transaction">${editing?.description||''}</textarea>
      <label>Attachment (image or PDF, max 5 MB)</label>
      <input type="file" id="vAttach" accept="image/*,.pdf">
      ${editing?.attachment?`<p style="font-size:13px;margin-top:6px"><i class="fa-solid fa-paperclip"></i> <a href="${API_BASE}vouchers/${id}/attachment" target="_blank">${editing.attachment}</a>
        &nbsp;<label style="display:inline;font-weight:400;text-transform:none;letter-spacing:0;margin:0"><input type="checkbox" id="vAttachRemove" style="margin:0 4px 0 0"> Remove</label></p>`:''}
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save & Generate</button>
      </div>
    </form>`);
  vTypeLabel();
  vSubSync(editing?.subHeadId||'');
  if(editing?.paymentId){document.getElementById('vHead').disabled=true;document.getElementById('vSubHead').disabled=true;}
}

function syncSubHeads(headSelId,wrapId,selId,pre=''){
  const headId=document.getElementById(headSelId).value;
  const subs=(db.subHeads||[]).filter(s=>s.headId===headId);
  const wrap=document.getElementById(wrapId),sel=document.getElementById(selId);
  wrap.style.display=subs.length?'block':'none';
  sel.required=!!subs.length;
  sel.innerHTML=subs.length?`<option value="">— Select sub-head —</option>`+subs.map(s=>`<option value="${s.id}" ${s.id===pre?'selected':''}>${s.name}</option>`).join(''):'';
}
function subHeadValue(wrapId,selId){
  if(document.getElementById(wrapId).style.display==='none')return '';
  return document.getElementById(selId).value||null;
}
function vSubSync(pre=''){syncSubHeads('vHead','vSubWrap','vSubHead',pre);}

function vTypeLabel(){
  const sel=document.getElementById('vHead');
  if(!sel?.options[sel.selectedIndex])return;
  const type=sel.options[sel.selectedIndex].dataset.type;
  const show=document.getElementById('vTypeShow');
  if(!type){show.style.display='none';return;}
  show.style.display='block';
  if(type==='Expense'){show.style.background='#fef0ef';show.style.color='#c0392b';show.innerHTML='<i class="fa-solid fa-arrow-up"></i> PAYMENT VOUCHER — money going out';document.getElementById('vPartyLabel').textContent='Paid To';}
  else{show.style.background='#edfaf2';show.style.color='#1e8449';show.innerHTML='<i class="fa-solid fa-arrow-down"></i> RECEIPT VOUCHER — money coming in';document.getElementById('vPartyLabel').textContent='Received From';}
}

async function saveVoucher(e,id){
  e.preventDefault();
  const sel=document.getElementById('vHead');
  if(!sel.value){toast('Select an account head.','warn');return;}
  const subHeadId=subHeadValue('vSubWrap','vSubHead');
  if(subHeadId===null){toast('Select a sub-head.','warn');return;}
  const amount=Number(document.getElementById('vAmount').value||0);
  if(amount<=0){toast('Amount must be greater than zero.','warn');return;}
  const data={headId:sel.value,subHeadId,date:document.getElementById('vDate').value,amount,
    party:document.getElementById('vParty').value.trim(),description:document.getElementById('vDesc').value.trim()};
  const file=document.getElementById('vAttach')?.files[0];
  if(file){
    if(file.size>5*1024*1024){toast('Attachment too large (max 5 MB).','warn');return;}
    data.attachment={name:file.name,data:await readFileData(file)};
  }
  if(document.getElementById('vAttachRemove')?.checked)data.removeAttachment=true;
  const r=await api('vouchers'+(id?'/'+id:''),id?'PUT':'POST',data);
  if(!r)return;
  await loadState();closeModal();
  if(id){toast('Voucher updated.');openVoucherPrint(id);}
  else{toast('Voucher created!');openVoucherPrint(r.voucher.id);}
}

function viewVoucher(id){
  const v=db.vouchers.find(x=>x.id===id);if(!v)return;
  const h=db.heads.find(x=>x.id===v.headId)||{name:'—',type:''};
  const sub=(db.subHeads||[]).find(s=>s.id===v.subHeadId);
  const badge=v.type==='Payment'?'<span class="badge badge-expense">Payment</span>':'<span class="badge badge-income">Receipt</span>';
  const row=(l,val)=>`<tr><td style="padding:9px 12px 9px 0;color:#8896a6;font-size:12.5px;width:120px;vertical-align:top">${l}</td><td style="padding:9px 0;font-size:14px">${val}</td></tr>`;
  showModal(`<div class="modal-header"><h3><i class="fa-solid fa-receipt"></i> ${v.no}</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <table style="width:100%;border-collapse:collapse">
      ${row('Type',badge)}
      ${row('Date',dateStr(v.date))}
      ${row('Head',`${h.name}${h.type?' ('+h.type+')':''}${sub?' → <strong>'+sub.name+'</strong>':''}`)}
      ${row(v.type==='Payment'?'Paid To':'Received From',v.party||'—')}
      ${row('Description',v.description||'—')}
      ${row('Amount',`<span style="font-size:20px;font-weight:800;color:var(--primary)">${money(v.amount)}</span>`)}
      ${v.paymentId?row('Payment',paymentLabel(v.paymentId)):''}
      ${row('Created By',v.createdBy||'—')}
      ${v.attachment?row('Attachment',`<a class="link-btn" href="${API_BASE}vouchers/${v.id}/attachment" target="_blank"><i class="fa-solid fa-paperclip"></i> ${v.attachment}</a>`):''}
    </table>
    <div class="modal-actions">
      <button type="button" class="btn-secondary" onclick="closeModal();voucherForm('${v.id}')"><i class="fa-solid fa-pen-to-square"></i> Edit</button>
      <button type="button" class="btn-primary" onclick="closeModal();openVoucherPrint('${v.id}')"><i class="fa-solid fa-print"></i> Print / PDF</button>
    </div>`);
}

async function deleteVoucher(id){
  const v=db.vouchers.find(x=>x.id===id);
  if(!confirm(`Delete voucher ${v.no}?`))return;
  if(!await api('vouchers/'+id,'DELETE'))return;
  await loadState();render();toast('Voucher deleted.','warn');
}

async function bulkDeleteVouchers(){
  const ids=selectedVouchers().map(v=>v.id);
  if(!ids.length)return;
  if(!confirm(`Delete ${ids.length} selected voucher${ids.length===1?'':'s'}? This also removes their attachments and cannot be undone.`))return;
  const res=await api('vouchers/bulk-delete','POST',{ids});
  if(!res)return;
  vSel.clear();await loadState();render();toast(`${res.deleted} voucher${res.deleted===1?'':'s'} deleted.`,'warn');
}

async function voucherPdfBlob(v){
  const host=document.createElement('div');
  host.style.cssText='position:absolute;left:-10000px;top:0;width:820px;background:#fff';
  host.innerHTML=`<div class="doc" style="margin:0;max-width:820px">${voucherDocHtml(v)}</div>`;
  document.body.appendChild(host);
  try{
    await Promise.all([...host.querySelectorAll('img')].map(img=>img.complete?null:new Promise(r=>{img.onload=img.onerror=r;})));
    return (await buildPdf(host.firstElementChild)).output('blob');
  }finally{host.remove();}
}

async function downloadSelectedZip(kind){
  const list=selectedVouchers();
  if(!list.length)return;
  const zip=new JSZip(),used=new Set();
  const safe=s=>String(s).replace(/[^\w.-]+/g,'_');
  toast(`Preparing ${list.length} ${kind.toUpperCase()} file(s)...`);
  try{
    for(const v of list){
      let base=safe(v.no),n=2;
      while(used.has(`${base}.${kind}`))base=`${safe(v.no)}-${n++}`;
      used.add(`${base}.${kind}`);
      if(kind==='pdf')zip.file(`${base}.pdf`,await voucherPdfBlob(v));
      else csvDownload(`${base}.csv`,[voucherCsvRow(v)],zip);
    }
    saveBlob(await zip.generateAsync({type:'blob'}),`vouchers-selected-${kind}.zip`);
    toast(`${list.length} ${kind.toUpperCase()} file(s) downloaded.`);
  }catch(err){toast('Download failed.','error');console.error(err);}
}

function voucherDocHtml(v){
  const h=db.heads.find(x=>x.id===v.headId)||{name:'Unknown',type:''};
  return `${docHeader()}
    <h2 style="text-align:center;margin:18px 0;color:var(--primary);text-decoration:underline">${v.type.toUpperCase()} VOUCHER</h2>
    <table class="doc-table" style="margin-bottom:12px"><tr><td style="width:50%"><b>Voucher No.:</b> <strong style="font-size:16px">${v.no}</strong></td><td><b>Date:</b> ${dateStr(v.date)}</td></tr></table>
    <table class="doc-table">
      <tr><th style="width:35%">Account Head</th><td>${h.name}${h.type?' ('+h.type+')':''}${(()=>{const sub=(db.subHeads||[]).find(s=>s.id===v.subHeadId);return sub?` → <strong>${sub.name}</strong>`:'';})()}</td></tr>
      <tr><th>${v.type==='Payment'?'Paid To':'Received From'}</th><td>${v.party||'—'}</td></tr>
      <tr><th>Description</th><td>${v.description||'—'}</td></tr>
      <tr><th>Amount</th><td style="font-size:22px;font-weight:800;color:var(--primary)">${money(v.amount)}</td></tr>
    </table>
    ${v.attachment?(()=>{const isImg=/\.(jpe?g|png|gif|webp)$/i.test(v.attachment);const url=`${API_BASE}vouchers/${v.id}/attachment`;
      return isImg
        ?`<div style="margin-top:18px"><p style="font-size:12px;color:#888;margin-bottom:6px"><i class="fa-solid fa-paperclip"></i> Attachment — ${v.attachment}</p><img src="${url}" alt="attachment" style="max-width:100%;border:1px solid var(--border);border-radius:8px"></div>`
        :`<p class="noprint" style="margin-top:14px;font-size:13px"><i class="fa-solid fa-paperclip"></i> Attachment: <a href="${url}" target="_blank">${v.attachment}</a></p>`;})():''}
    <div class="sign-row">
      <div><span>Prepared By</span>${v.createdBy}</div>
      <div><span>Checked By</span>&nbsp;</div>
      <div><span>Approved By</span>&nbsp;</div>
    </div>
    <p style="text-align:center;font-size:11px;color:#bbb;margin-top:30px">Generated by ${db.settings.companyName} ERP • ${new Date().toLocaleString()}</p>`;
}

function openVoucherPrint(id){
  const v=db.vouchers.find(x=>x.id===id);if(!v)return;
  printFilename=v.no;
  printContent=`<div id="docArea" class="doc">${voucherDocHtml(v)}</div>`;
  printReturnRoute=route;route='print';render();
  if(autoPdf){autoPdf=false;setTimeout(()=>downloadPDF('docArea',`${printFilename.replace(/'/g,'')}.pdf`),350);}
}

function downloadVoucherPdf(id){autoPdf=true;openVoucherPrint(id);}

/* ═══════════════════════════════════════════════════
   INVOICES
═══════════════════════════════════════════════════ */
let invBy='All';
function renderInvoicesPage(){
  const sorted=[...db.invoices].filter(i=>invBy==='All'||i.createdBy===invBy).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const creators=[...new Set(db.invoices.map(i=>i.createdBy).filter(Boolean))].sort();
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-file-invoice"></i> Invoices</h2><button class="btn-primary" onclick="invoiceForm()"><i class="fa-solid fa-plus"></i> New Invoice</button></div>
    <div class="page-title-bar" style="padding:10px 18px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <label style="margin:0">Created By</label>
        <select style="width:auto;min-width:140px;margin-top:0" onchange="invBy=this.value;render()"><option value="All">All</option>${creators.map(c=>`<option ${invBy===c?'selected':''}>${c}</option>`).join('')}</select>
        <span style="font-size:12px;color:#8896a6;margin-left:auto">${sorted.length} invoice${sorted.length===1?'':'s'}</span>
      </div>
    </div>
    <table class="list-table">
      <thead><tr><th>Date</th><th>No.</th><th>Client</th><th>Items</th><th>Total</th><th>Actions</th></tr></thead>
      <tbody>${sorted.map(inv=>{
        const total=inv.items.reduce((s,i)=>s+(i.qty*i.rate),0);
        return `<tr><td>${dateStr(inv.date)}</td><td><strong>${inv.no}</strong></td><td>${inv.client}</td><td><span class="badge badge-neutral">${inv.items.length}</span></td><td><strong>${money(total)}</strong></td>
        <td><button class="link-btn" onclick="openInvoicePrint('${inv.id}')"><i class="fa-solid fa-print"></i></button> <button class="link-btn" onclick="invoiceForm('${inv.id}')"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deleteInvoice('${inv.id}')"><i class="fa-solid fa-trash"></i></button></td></tr>`;
      }).join('')||'<tr class="empty-row"><td colspan="6">No invoices yet.</td></tr>'}</tbody>
    </table>`);
}

function invoiceForm(id){
  const inv=id?db.invoices.find(x=>x.id===id):{client:'',address:'',date:new Date().toISOString().slice(0,10),items:[{desc:'',qty:1,rate:0}],notes:''};
  tempInvoiceItems=JSON.parse(JSON.stringify(inv.items||[{desc:'',qty:1,rate:0}]));
  showModal(`<div class="modal-header"><h3>${id?'Edit':'New'} Invoice</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="saveInvoice(event,'${id||''}')">
      <div class="row-inline">
        <div><label>Client Name *</label><input id="iClient" value="${inv.client||''}" required></div>
        <div><label>Date</label><input type="date" id="iDate" value="${inv.date||new Date().toISOString().slice(0,10)}"></div>
      </div>
      <label>Client Address</label><input id="iAddress" value="${inv.address||''}">
      <hr class="section-divider">
      <strong style="font-size:13px;color:var(--primary)">LINE ITEMS</strong>
      <div style="display:grid;grid-template-columns:2.5fr 70px 120px 110px 36px;gap:8px;margin-top:8px;padding:0 2px">
        <span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Description</span>
        <span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Qty</span>
        <span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Rate</span>
        <span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Amount</span>
        <span></span>
      </div>
      <div id="itemsWrap">${renderItemsRows()}</div>
      <button type="button" class="btn-secondary" style="margin-top:10px;font-size:13px" onclick="addItemRow()"><i class="fa-solid fa-plus"></i> Add Line Item</button>
      <p style="text-align:right;font-weight:800;font-size:16px;color:var(--primary);margin-top:12px">Total: <span id="invTotalShow">${money(itemsTotal())}</span></p>
      <label>Notes / Terms</label><textarea id="iNotes">${inv.notes||''}</textarea>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save & Generate</button>
      </div>
    </form>`);
}

function renderItemsRows(){
  return tempInvoiceItems.map((it,i)=>`<div class="item-row">
    <input placeholder="Item description" value="${it.desc||''}" oninput="updateItem(${i},'desc',this.value)">
    <input type="number" placeholder="1" value="${it.qty}" min="0" step="any" oninput="updateItem(${i},'qty',this.value)">
    <input type="number" placeholder="0" value="${it.rate}" min="0" step="any" oninput="updateItem(${i},'rate',this.value)">
    <span style="font-size:13px;font-weight:600;color:var(--primary)">${money(it.qty*it.rate)}</span>
    <button type="button" class="link-btn danger" onclick="removeItemRow(${i})"><i class="fa-solid fa-xmark"></i></button>
  </div>`).join('');
}
function addItemRow(){tempInvoiceItems.push({desc:'',qty:1,rate:0});refreshItemsWrap();}
function removeItemRow(i){if(tempInvoiceItems.length===1){toast('Keep at least one item.','warn');return;}tempInvoiceItems.splice(i,1);refreshItemsWrap();}
function updateItem(i,f,v){tempInvoiceItems[i][f]=f==='desc'?v:Number(v)||0;refreshItemsWrap();}
function refreshItemsWrap(){document.getElementById('itemsWrap').innerHTML=renderItemsRows();document.getElementById('invTotalShow').textContent=money(itemsTotal());}
function itemsTotal(){return tempInvoiceItems.reduce((s,i)=>s+(Number(i.qty||0)*Number(i.rate||0)),0);}

async function saveInvoice(e,id){
  e.preventDefault();
  const data={client:document.getElementById('iClient').value.trim(),address:document.getElementById('iAddress').value.trim(),
    date:document.getElementById('iDate').value,items:JSON.parse(JSON.stringify(tempInvoiceItems)),
    notes:document.getElementById('iNotes').value.trim()};
  const r=await api('invoices'+(id?'/'+id:''),id?'PUT':'POST',data);
  if(!r)return;
  await loadState();closeModal();toast('Invoice saved!');
  openInvoicePrint(id||r.invoice.id);
}

async function deleteInvoice(id){
  const inv=db.invoices.find(x=>x.id===id);
  if(!confirm(`Delete invoice ${inv.no}?`))return;
  if(!await api('invoices/'+id,'DELETE'))return;
  await loadState();render();toast('Invoice deleted.','warn');
}

function openInvoicePrint(id){
  const inv=db.invoices.find(x=>x.id===id);if(!inv)return;
  const subtotal=inv.items.reduce((s,i)=>s+(i.qty*i.rate),0);
  const taxRate=Number(db.settings.taxRate||0);
  const tax=subtotal*(taxRate/100);
  const total=subtotal+tax;
  printFilename=inv.no;
  printContent=`<div id="docArea" class="doc">${docHeader(`Invoice: <strong>${inv.no}</strong>`)}
    <h2 style="text-align:center;margin:18px 0;color:var(--primary)">INVOICE</h2>
    <table class="doc-table" style="margin-bottom:14px">
      <tr><td style="width:50%"><b>Bill To:</b><br><strong style="font-size:15px">${inv.client}</strong><br>${inv.address||''}</td>
      <td><b>Invoice No.:</b> ${inv.no}<br><b>Date:</b> ${dateStr(inv.date)}<br><b>Due:</b> On Receipt</td></tr>
    </table>
    <table class="doc-table">
      <thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>${inv.items.map((it,i)=>`<tr><td>${i+1}</td><td>${it.desc}</td><td>${it.qty}</td><td>${money(it.rate)}</td><td><strong>${money(it.qty*it.rate)}</strong></td></tr>`).join('')}</tbody>
      <tfoot>
        <tr><th colspan="4" style="text-align:right">Sub Total</th><th>${money(subtotal)}</th></tr>
        ${taxRate?`<tr><th colspan="4" style="text-align:right">Tax (${taxRate}%)</th><th>${money(tax)}</th></tr>`:''}
        <tr><th colspan="4" style="text-align:right;font-size:15px">TOTAL</th><th style="font-size:17px;color:var(--primary)">${money(total)}</th></tr>
      </tfoot>
    </table>
    ${inv.notes?`<p style="margin-top:16px;padding:12px 16px;background:#f7f9fc;border-radius:8px;font-size:13px"><b>Notes:</b> ${inv.notes}</p>`:''}
    ${db.settings.invoiceFooter?`<p style="text-align:center;margin-top:16px;color:#888;font-size:13px">${db.settings.invoiceFooter}</p>`:''}
    <div class="sign-row">
      <div><span>Prepared By</span>${session.name}</div>
      <div><span>Authorized Signature</span>&nbsp;</div>
    </div>
  </div>`;
  printReturnRoute=route;route='print';render();
}

/* ═══════════════════════════════════════════════════
   SALARY SLIPS
═══════════════════════════════════════════════════ */
let salFilter='all',salQ='',salMonth='',salPage=1,salPer=20;

function filteredSalary(){
  const q=salQ.toLowerCase();
  const [fy,fm]=salMonth?salMonth.split('-').map(Number):[0,0];
  return db.salary.filter(s=>{
    if(salFilter!=='all'&&s.status!==salFilter)return false;
    if(salMonth&&(s.year!==fy||s.month!==fm))return false;
    if(q&&!`${s.employeeName} ${s.designation||''}`.toLowerCase().includes(q))return false;
    return true;
  }).sort((a,b)=>(b.year-a.year)||(b.month-a.month));
}

function salaryRowHtml(s){
  const mn=['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][s.month];
  const st=s.status==='paid'?'<span class="badge badge-income"><i class="fa-solid fa-circle-check"></i> Paid</span>':'<span class="badge badge-warn"><i class="fa-regular fa-clock"></i> Pending</span>';
  return `<tr><td><strong>${mn} ${s.year}</strong></td><td>${s.employeeName}</td><td>${money(s.basic)}</td><td style="color:var(--danger)">-${money(s.deduction)}</td><td style="color:var(--success)">+${money(s.bonus)}</td><td><strong style="font-size:15px">${money(s.total)}</strong></td><td>${st}</td>
  <td style="white-space:nowrap">${s.status!=='paid'?`<button class="link-btn" style="color:var(--success)" onclick="markSlipPaid('${s.id}')" title="Mark as Paid — creates voucher"><i class="fa-solid fa-circle-check"></i></button> `:''}<button class="link-btn" onclick="openSalaryPrint('${s.id}')" title="Print view"><i class="fa-solid fa-print"></i></button> <button class="link-btn" onclick="downloadSlipPdf('${s.id}')" title="Download PDF"><i class="fa-solid fa-file-arrow-down"></i></button> <button class="link-btn" onclick="salaryForm('${s.id}')"><i class="fa-solid fa-pen-to-square"></i></button> <button class="link-btn danger" onclick="deleteSalary('${s.id}')"><i class="fa-solid fa-trash"></i></button></td></tr>`;
}

function salPageSlice(rows){
  const per=salPer==='all'?Math.max(rows.length,1):salPer;
  const pages=Math.max(1,Math.ceil(rows.length/per));
  if(salPage>pages)salPage=pages;
  return {slice:rows.slice((salPage-1)*per,salPage*per),pages};
}

function salPagerHtml(total,pages){
  const nums=[];
  const windowSet=[...new Set([1,pages,salPage-1,salPage,salPage+1])].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);
  let prev=0;
  for(const n of windowSet){
    if(n-prev>1)nums.push('<span class="pg-gap">…</span>');
    nums.push(`<button class="pg-btn${n===salPage?' active':''}" onclick="salGoPage(${n})">${n}</button>`);
    prev=n;
  }
  return `<button class="pg-btn" ${salPage<=1?'disabled':''} onclick="salGoPage(${salPage-1})"><i class="fa-solid fa-chevron-left"></i></button>${nums.join('')}<button class="pg-btn" ${salPage>=pages?'disabled':''} onclick="salGoPage(${salPage+1})"><i class="fa-solid fa-chevron-right"></i></button><span class="pg-info">Page ${salPage} of ${pages} • ${total} slip${total===1?'':'s'}</span>`;
}

function renderSalaryTable(){
  const rows=filteredSalary();
  const {slice,pages}=salPageSlice(rows);
  document.getElementById('salBody').innerHTML=slice.map(salaryRowHtml).join('')||`<tr class="empty-row"><td colspan="8">No ${salFilter!=='all'?salFilter+' ':''}salary slips.</td></tr>`;
  document.getElementById('salPager').innerHTML=salPagerHtml(rows.length,pages);
}

function applySalaryFilters(){
  salQ=document.getElementById('salQ').value.trim();
  salMonth=document.getElementById('salMon').value;
  salPage=1;
  renderSalaryTable();
}
function salGoPage(n){salPage=n;renderSalaryTable();}
function salSetPer(v){salPer=v==='all'?'all':parseInt(v);salPage=1;renderSalaryTable();}

function renderSalaryPage(){
  const rows=filteredSalary();
  const {slice,pages}=salPageSlice(rows);
  const pendCount=db.salary.filter(s=>s.status!=='paid').length;
  const perOpts=[10,20,50,100].map(n=>`<option value="${n}" ${salPer===n?'selected':''}>${n}</option>`).join('')+`<option value="all" ${salPer==='all'?'selected':''}>All</option>`;
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-money-bill-wave"></i> Salary Slips</h2>
      <div style="display:flex;gap:10px">
        <button class="btn-secondary" onclick="generateAllModal()"><i class="fa-solid fa-layer-group"></i> Generate for All</button>
        <button class="btn-primary" onclick="salaryForm()"><i class="fa-solid fa-plus"></i> Generate Slip</button>
      </div>
    </div>
    <div class="page-title-bar" style="padding:10px 18px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;width:100%">
        ${[['all','All'],['pending','Pending'],['paid','Paid']].map(([v,l])=>`<button class="${salFilter===v?'btn-primary':'btn-secondary'}" style="padding:7px 16px;font-size:13px" onclick="salFilter='${v}';salPage=1;render()">${l}${v==='pending'&&pendCount?` (${pendCount})`:''}</button>`).join('')}
        <input id="salQ" placeholder="Search employee…" value="${salQ.replace(/"/g,'&quot;')}" style="width:auto;margin-top:0;flex:1;min-width:150px" oninput="applySalaryFilters()">
        <input type="month" id="salMon" value="${salMonth}" style="width:auto;margin-top:0" onchange="applySalaryFilters()">
        <button class="btn-secondary" style="padding:8px 14px;font-size:13px" onclick="exportSalaryPdf()" title="Download filtered slips as PDF"><i class="fa-solid fa-file-pdf"></i> PDF</button>
        <button class="btn-secondary" style="padding:8px 14px;font-size:13px" onclick="exportSalaryCsv()" title="Download filtered slips as CSV"><i class="fa-solid fa-file-csv"></i> CSV</button>
      </div>
    </div>
    <div style="display:flex;justify-content:flex-end;margin:0 0 10px 4px">
      <label style="margin:0;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#5b6b7d;text-transform:none;letter-spacing:0">Show
        <select id="salPer" style="width:auto;margin-top:0;padding:5px 8px;font-size:12.5px" onchange="salSetPer(this.value)">${perOpts}</select> per page</label>
    </div>
    <table class="list-table">
      <thead><tr><th>Month</th><th>Employee</th><th>Basic</th><th>Deductions</th><th>Bonus</th><th>Net Payable</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="salBody">${slice.map(salaryRowHtml).join('')||`<tr class="empty-row"><td colspan="8">No ${salFilter!=='all'?salFilter+' ':''}salary slips.</td></tr>`}</tbody>
    </table>
    <div class="pager" id="salPager">${salPagerHtml(rows.length,pages)}</div>`);
}

function monthOptions(sel){
  return ['January','February','March','April','May','June','July','August','September','October','November','December'].map((n,i)=>`<option value="${i+1}" ${sel==i+1?'selected':''}>${n}</option>`).join('');
}

const SALARY_HEAD='aaebc5788557b160';
function expHeadOptions(sel){
  return db.heads.filter(h=>h.type==='Expense').map(h=>`<option value="${h.id}" ${h.id===sel?'selected':''}>${h.name}</option>`).join('');
}
function subOptions(headId,sel){
  return `<option value="">— No sub-head —</option>`+(db.subHeads||[]).filter(s=>s.headId===headId)
    .map(s=>`<option value="${s.id}" ${s.id===sel?'selected':''}>${s.name}</option>`).join('');
}
function fillSubs(headElId,subElId,sel){
  const h=document.getElementById(headElId),s=document.getElementById(subElId);
  if(h&&s)s.innerHTML=subOptions(h.value,sel||'');
}
function defaultSalHead(){const heads=db.heads.filter(h=>h.type==='Expense');return heads.find(h=>h.id===SALARY_HEAD)?SALARY_HEAD:(heads[0]?.id||'');}

function salaryForm(id){
  const s=id?db.salary.find(x=>x.id===id):{employeeId:'',employeeName:'',designation:'',phone:'',month:new Date().getMonth()+1,year:new Date().getFullYear(),basic:0,allowance:0,deduction:0,bonus:0,status:'pending'};
  const pv=s.voucherId?db.vouchers.find(v=>v.id===s.voucherId):null;
  const selHead=pv?.headId||defaultSalHead();
  const selSub=pv?.subHeadId||'';
  const empOpts=staffEmployees(s.employeeId).map(e=>`<option value="${e.id}" ${s.employeeId===e.id?'selected':''}>${e.name}${e.designation?' - '+e.designation:''}</option>`).join('');
  showModal(`<div class="modal-header"><h3>${id?'Edit':'Generate'} Salary Slip</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <form onsubmit="saveSalary(event,'${id||''}')">
      <label>Select Employee (optional)</label>
      <select id="sEmp" onchange="fillEmpSalary()"><option value="">— Select from list —</option>${empOpts}</select>
      <div class="row-inline">
        <div><label>Name *</label><input id="sName" value="${s.employeeName||''}" required></div>
        <div><label>Designation</label><input id="sDesig" value="${s.designation||''}"></div>
      </div>
      <label>WhatsApp Number</label><input id="sPhone" value="${s.phone||''}" placeholder="923001234567">
      <div class="row-inline">
        <div><label>Month</label><select id="sMonth">${monthOptions(s.month)}</select></div>
        <div><label>Year</label><input type="number" id="sYear" value="${s.year}" min="2000" max="2100"></div>
      </div>
      <div class="row-inline">
        <div><label>Basic Salary</label><input type="number" id="sBasic" value="${s.basic}" min="0" oninput="calcSalTotal()"></div>
        <div><label>Allowances</label><input type="number" id="sAllow" value="${s.allowance||0}" min="0" oninput="calcSalTotal()"></div>
      </div>
      <div class="row-inline">
        <div><label>Deductions</label><input type="number" id="sDeduct" value="${s.deduction}" min="0" oninput="calcSalTotal()"></div>
        <div><label>Bonus</label><input type="number" id="sBonus" value="${s.bonus}" min="0" oninput="calcSalTotal()"></div>
      </div>
      <div style="background:#f0f4ff;padding:14px;border-radius:8px;margin-top:14px;display:flex;justify-content:space-between;align-items:center">
        <span style="font-weight:700;color:#555">Net Payable</span>
        <span id="sTotalShow" style="font-size:22px;font-weight:800;color:var(--primary)">${money((s.basic||0)+(s.allowance||0)-(s.deduction||0)+(s.bonus||0))}</span>
      </div>
      <label>Status</label>
      <select id="sStatus" onchange="document.getElementById('sHeadWrap').style.display=this.value==='paid'?'block':'none'">
        <option value="pending" ${s.status!=='paid'?'selected':''}>Pending — no voucher yet</option>
        <option value="paid" ${s.status==='paid'?'selected':''}>Paid — creates an expense voucher</option>
      </select>
      <div id="sHeadWrap" style="display:${s.status==='paid'?'block':'none'}">
        <div class="row-inline">
          <div><label>Expense Head *</label><select id="sHead" onchange="fillSubs('sHead','sSub')">${expHeadOptions(selHead)}</select></div>
          <div><label>Sub-Head</label><select id="sSub">${subOptions(selHead,selSub)}</select></div>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save & Generate</button>
      </div>
    </form>`);
}

function fillEmpSalary(){
  const emp=db.employees.find(e=>e.id===document.getElementById('sEmp').value);
  if(emp){
    document.getElementById('sName').value=emp.name;document.getElementById('sPhone').value=emp.phone||'';document.getElementById('sDesig').value=emp.designation||'';
    document.getElementById('sBasic').value=emp.basic||0;document.getElementById('sAllow').value=emp.allowance||0;
    document.getElementById('sDeduct').value=emp.deduction||0;document.getElementById('sBonus').value=emp.bonus||0;
    calcSalTotal();
  }
}
function calcSalTotal(){
  const b=Number(document.getElementById('sBasic').value||0);
  const a=Number(document.getElementById('sAllow').value||0);
  const d=Number(document.getElementById('sDeduct').value||0);
  const bo=Number(document.getElementById('sBonus').value||0);
  document.getElementById('sTotalShow').textContent=money(b+a-d+bo);
}

async function saveSalary(e,id){
  e.preventDefault();
  const data={employeeId:document.getElementById('sEmp').value||'',employeeName:document.getElementById('sName').value.trim(),
    designation:document.getElementById('sDesig').value.trim(),phone:document.getElementById('sPhone').value.trim(),
    month:Number(document.getElementById('sMonth').value),year:Number(document.getElementById('sYear').value),
    basic:Number(document.getElementById('sBasic').value||0),allowance:Number(document.getElementById('sAllow').value||0),
    deduction:Number(document.getElementById('sDeduct').value||0),bonus:Number(document.getElementById('sBonus').value||0),
    status:document.getElementById('sStatus').value,
    headId:document.getElementById('sHead')?.value||'',subHeadId:document.getElementById('sSub')?.value||''};
  const r=await api('salary'+(id?'/'+id:''),id?'PUT':'POST',data);
  if(!r)return;
  await loadState();closeModal();toast('Salary slip saved!');
  openSalaryPrint(id||r.slip.id);
}

function markSlipPaid(id){
  const s=db.salary.find(x=>x.id===id);if(!s)return;
  const head=defaultSalHead();
  const mn=['','January','February','March','April','May','June','July','August','September','October','November','December'][s.month];
  showModal(`<div class="modal-header"><h3><i class="fa-solid fa-circle-check"></i> Pay Salary Slip</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <p style="font-size:13px;color:#8896a6;margin-bottom:10px">${s.employeeName} — ${mn} ${s.year} — a payment voucher for <strong>${money(s.total)}</strong> will be created.</p>
    <label>Expense Head *</label>
    <select id="pHead" onchange="fillSubs('pHead','pSub')">${expHeadOptions(head)}</select>
    <label>Sub-Head</label>
    <select id="pSub">${subOptions(head,'')}</select>
    <div class="modal-actions">
      <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
      <button type="button" class="btn-primary" onclick="confirmSlipPaid('${id}')"><i class="fa-solid fa-circle-check"></i> Mark Paid</button>
    </div>`);
}
async function confirmSlipPaid(id){
  const r=await api(`salary/${id}/paid`,'POST',{headId:document.getElementById('pHead').value,subHeadId:document.getElementById('pSub').value});
  if(!r)return;
  await loadState();closeModal();render();toast('Marked paid — voucher created.');
}

function generateAllModal(){
  const now=new Date();
  showModal(`<div class="modal-header"><h3>Generate Slips for All Employees</h3><button class="modal-close" onclick="closeModal()"><i class="fa-solid fa-xmark"></i></button></div>
    <p style="font-size:13px;color:#8896a6;margin-bottom:4px">Creates a <strong>pending</strong> slip for every employee using their salary defaults. Employees who already have a slip for that month are skipped.</p>
    <form onsubmit="generateAllSalaries(event)">
      <div class="row-inline">
        <div><label>Month</label><select id="gMonth">${monthOptions(now.getMonth()+1)}</select></div>
        <div><label>Year</label><input type="number" id="gYear" value="${now.getFullYear()}" min="2000" max="2100"></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn-primary"><i class="fa-solid fa-layer-group"></i> Generate</button>
      </div>
    </form>`);
}

async function generateAllSalaries(e){
  e.preventDefault();
  const r=await api('salary/generate','POST',{month:Number(document.getElementById('gMonth').value),year:Number(document.getElementById('gYear').value)});
  if(!r)return;
  await loadState();closeModal();render();
  toast(r.created?`${r.created} slip${r.created===1?'':'s'} created.`:'Nothing to create — all employees already have slips for that month.',r.created?'success':'warn');
}

async function deleteSalary(id){
  const s=db.salary.find(x=>x.id===id);
  const warn=s.status==='paid'?' The linked expense voucher will also be deleted.':'';
  if(!confirm(`Delete slip for ${s.employeeName}?${warn}`))return;
  if(!await api('salary/'+id,'DELETE'))return;
  await loadState();render();toast('Slip deleted.','warn');
}

function openSalaryPrint(id){
  const s=db.salary.find(x=>x.id===id);if(!s)return;
  const mn=['','January','February','March','April','May','June','July','August','September','October','November','December'][s.month];
  printFilename=`Salary-${s.employeeName}-${mn}-${s.year}`;
  const waMsg=encodeURIComponent(`Dear ${s.employeeName},\n\nSalary Slip — ${mn} ${s.year}\nBasic: ${money(s.basic)}\nAllowances: ${money(s.allowance||0)}\nDeductions: -${money(s.deduction)}\nBonus: +${money(s.bonus)}\nNet Payable: ${money(s.total)}\n\n— ${db.settings.companyName}`);
  printContent=`<div id="docArea" class="doc" style="padding:34px 42px">${docHeader()}
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin:12px 0 14px">
      <h2 style="color:var(--primary);letter-spacing:2px">SALARY SLIP</h2>
      <span style="font-size:15px;font-weight:700;color:#666">${mn} ${s.year}</span>
    </div>
    <table class="doc-table compact" style="margin-top:0">
      <tr><th style="width:20%">Employee</th><td style="width:40%"><strong>${s.employeeName}</strong></td><th style="width:18%">Designation</th><td>${s.designation||'—'}</td></tr>
    </table>
    <table class="doc-table compact" style="margin-top:10px">
      <thead><tr><th>Earnings</th><th>Amount</th><th>Deductions</th><th>Amount</th></tr></thead>
      <tbody>
        <tr><td>Basic Salary</td><td>${money(s.basic)}</td><td>Deductions</td><td>${money(s.deduction)}</td></tr>
        <tr><td>Allowances</td><td>${money(s.allowance||0)}</td><td>&nbsp;</td><td>&nbsp;</td></tr>
        <tr><td>Bonus</td><td>${money(s.bonus)}</td><td>&nbsp;</td><td>&nbsp;</td></tr>
      </tbody>
    </table>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding:10px 16px;background:var(--primary);color:#fff;border-radius:8px">
      <span style="font-size:12px;font-weight:700;letter-spacing:1px">NET PAYABLE</span>
      <span style="font-size:20px;font-weight:800">${money(s.total)}</span>
    </div>
    <div class="sign-row compact">
      <div><span>Employee Signature</span>&nbsp;</div>
      <div><span>HR / Accounts</span>&nbsp;</div>
      <div><span>Authorized By</span>&nbsp;</div>
    </div>
    ${s.phone?`<div class="noprint" style="margin-top:20px;text-align:center;padding:16px;background:#f0f4ff;border-radius:8px">
      <p style="font-weight:600;margin-bottom:10px"><i class="fa-brands fa-whatsapp"></i> Send via WhatsApp</p>
      <button class="btn-primary" onclick="window.open('https://wa.me/${s.phone.replace(/\D/g,'')}?text=${waMsg}','_blank')"><i class="fa-brands fa-whatsapp"></i> Open WhatsApp</button>
      <p style="font-size:12px;color:#888;margin-top:8px">Tip: Download PDF first, then attach it in the chat.</p>
    </div>`:''}
  </div>`;
  printReturnRoute=route;route='print';render();
  if(autoPdf){autoPdf=false;setTimeout(()=>downloadPDF('docArea',`${printFilename.replace(/'/g,'')}.pdf`),350);}
}

function downloadSlipPdf(id){autoPdf=true;openSalaryPrint(id);}

/* ═══════════════════════════════════════════════════
   REPORTS
═══════════════════════════════════════════════════ */
function renderReportsPage(){
  const headChecks=db.heads.map(h=>`<label class="chk"><input type="checkbox" class="repHeadChk" value="${h.id}" checked onchange="repHeadSync()">${h.name} (${h.type})</label>`).join('');
  const subChecks=(db.subHeads||[]).map(s=>`<label class="chk"><input type="checkbox" class="repSubChk" value="${s.id}" checked onchange="repSubSync()">${s.name}</label>`).join('');
  return shell(`
    <div class="page-header noprint"><h2><i class="fa-solid fa-chart-line"></i> Reports & Analytics</h2></div>
    <div class="noprint" style="background:#fff;padding:22px;border-radius:12px;margin-bottom:22px;box-shadow:var(--shadow)">
      <strong style="font-size:14px;color:var(--primary);display:block;margin-bottom:14px"><i class="fa-solid fa-filter"></i> Filter Options</strong>
      <div class="row-inline">
        <div><label>Period</label>
          <select id="repPeriod" onchange="toggleCustomDates()">
            <option value="today">Today</option><option value="week">This Week</option>
            <option value="month" selected>This Month</option><option value="quarter">This Quarter</option>
            <option value="semi">Semi-Annual</option><option value="year">This Year</option>
            <option value="custom">Custom Range</option>
          </select>
        </div>
        <div id="repFromWrap" style="display:none"><label>From</label><input type="date" id="repFrom"></div>
        <div id="repToWrap" style="display:none"><label>To</label><input type="date" id="repTo"></div>
        <div><label>Type</label><select id="repType"><option>All</option><option value="Expense">Cash Out</option><option value="Income">Cash In</option></select></div>
        <div><label>Created By</label><select id="repBy"><option>All</option>${[...new Set(db.vouchers.map(v=>v.createdBy).filter(Boolean))].sort().map(c=>`<option>${c}</option>`).join('')}</select></div>
        <div style="flex:2;min-width:220px"><label>Heads</label>
          <div class="ms-wrap">
            <button type="button" class="ms-btn" onclick="repHeadToggle()">
              <span id="repHeadLabel">All Heads</span><i class="fa-solid fa-chevron-down"></i>
            </button>
            <div class="ms-panel hidden" id="repHeadPanel">
              <label class="chk"><input type="checkbox" id="repHeadAll" checked onchange="repHeadToggleAll(this);repHeadSync()">All Heads</label>
              ${headChecks}
            </div>
          </div>
        </div>
        <div style="flex:2;min-width:220px"><label>Sub-Heads</label>
          <div class="ms-wrap">
            <button type="button" class="ms-btn" onclick="repSubToggle()">
              <span id="repSubLabel">All Sub-Heads</span><i class="fa-solid fa-chevron-down"></i>
            </button>
            <div class="ms-panel hidden" id="repSubPanel">
              <label class="chk"><input type="checkbox" id="repSubAll" checked onchange="repSubToggleAll(this);repSubSync()">All Sub-Heads</label>
              ${subChecks||'<p style="font-size:12px;color:#8896a6;margin:4px 0">No sub-heads defined.</p>'}
            </div>
          </div>
        </div>
        <div style="flex:2;min-width:200px"><label>Columns</label>
          <div class="ms-wrap">
            <button type="button" class="ms-btn" onclick="repColToggle()">
              <span id="repColLabel">${repColLabel()}</span><i class="fa-solid fa-chevron-down"></i>
            </button>
            <div class="ms-panel hidden" id="repColPanel">
              <label class="chk"><input type="checkbox" id="repColAll" ${repColSel.size===REP_COLS.length?'checked':''} onchange="repColToggleAll(this)">All Columns</label>
              ${REP_COLS.map(c=>`<label class="chk"><input type="checkbox" class="repColChk" value="${c.key}" ${repColSel.has(c.key)?'checked':''} onchange="repColSync()">${c.label}</label>`).join('')}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:flex-end"><button class="btn-primary" style="width:100%" onclick="generateReport()"><i class="fa-solid fa-chart-column"></i> Generate</button></div>
      </div>
    </div>
    <div id="reportResults"></div>`);
}

function toggleCustomDates(){
  const show=document.getElementById('repPeriod').value==='custom';
  document.getElementById('repFromWrap').style.display=show?'block':'none';
  document.getElementById('repToWrap').style.display=show?'block':'none';
}

function repHeadToggle(){
  document.getElementById('repHeadPanel').classList.toggle('hidden');
}
function repHeadToggleAll(cb){
  document.querySelectorAll('.repHeadChk').forEach(c=>c.checked=cb.checked);
}
function repHeadSync(){
  const boxes=[...document.querySelectorAll('.repHeadChk')];
  const names=boxes.filter(c=>c.checked).map(c=>c.closest('label').textContent.trim());
  document.getElementById('repHeadAll').checked=names.length===boxes.length;
  const lbl=document.getElementById('repHeadLabel');
  if(lbl)lbl.textContent=!names.length||names.length===boxes.length?'All Heads'
    :names.length<=2?names.join(', '):`${names.length} heads selected`;
  repSubRebuild();
}
const REP_COLS=[
  {key:'date',label:'Date',val:v=>v.date,td:v=>`<td style="white-space:nowrap">${dateStr(v.date)}</td>`},
  {key:'no',label:'Voucher No.',val:v=>v.no,td:v=>`<td>${v.no}</td>`},
  {key:'head',label:'Head',val:v=>(db.heads.find(x=>x.id===v.headId)||{}).name||'',td:v=>`<td>${headLabel(v)}</td>`},
  {key:'party',label:'Party',val:v=>v.party||'',td:v=>`<td>${v.party||'—'}</td>`},
  {key:'desc',label:'Description',val:v=>v.description||'',td:v=>`<td style="font-size:11.5px;color:#666">${v.description||'—'}</td>`},
  {key:'type',label:'Type',val:v=>v.type,td:v=>`<td>${v.type}</td>`},
  {key:'in',label:'Cash In',num:true,val:v=>v.type==='Receipt'?v.amount:0,sum:v=>v.type==='Receipt'?v.amount:0,td:v=>`<td style="text-align:right;font-weight:600;white-space:nowrap;font-size:12.5px;color:#1e8449">${v.type==='Receipt'?money(v.amount):''}</td>`},
  {key:'out',label:'Cash Out',num:true,val:v=>v.type==='Payment'?v.amount:0,sum:v=>v.type==='Payment'?v.amount:0,td:v=>`<td style="text-align:right;font-weight:600;white-space:nowrap;font-size:12.5px;color:#c0392b">${v.type==='Payment'?money(v.amount):''}</td>`},
  {key:'by',label:'Created By',val:v=>v.createdBy||'',td:v=>`<td>${v.createdBy||'—'}</td>`},
];
let repColSel=new Set(REP_COLS.filter(c=>!['type','by'].includes(c.key)).map(c=>c.key));
let vouchColSel=new Set(REP_COLS.filter(c=>!['type','by'].includes(c.key)).map(c=>c.key));
function vouchCols(){return REP_COLS.filter(c=>vouchColSel.has(c.key));}
function vouchColToggle(){document.getElementById('vouchColPanel').classList.toggle('hidden');}
function vouchColToggleAll(cb){document.querySelectorAll('.vouchColChk').forEach(c=>c.checked=cb.checked);vouchColSync();}
function vouchColLabel(){
  if(!vouchColSel.size)return 'No columns';
  if(vouchColSel.size===REP_COLS.length)return 'All Columns';
  const names=REP_COLS.filter(c=>vouchColSel.has(c.key)).map(c=>c.label);
  return names.length<=2?names.join(', '):`${names.length} columns`;
}
function vouchColSync(){
  vouchColSel=new Set([...document.querySelectorAll('.vouchColChk:checked')].map(c=>c.value));
  const all=document.querySelectorAll('.vouchColChk').length;
  document.getElementById('vouchColAll').checked=vouchColSel.size===all;
  document.getElementById('vouchColLabel').textContent=vouchColLabel();
  renderVouchTable();
}
function repColToggle(){document.getElementById('repColPanel').classList.toggle('hidden');}
function repColToggleAll(cb){document.querySelectorAll('.repColChk').forEach(c=>c.checked=cb.checked);repColSync();}
function repColLabel(){
  if(!repColSel.size)return 'No columns';
  if(repColSel.size===REP_COLS.length)return 'All Columns';
  const names=REP_COLS.filter(c=>repColSel.has(c.key)).map(c=>c.label);
  return names.length<=2?names.join(', '):`${names.length} columns`;
}
function repColSync(){
  repColSel=new Set([...document.querySelectorAll('.repColChk:checked')].map(c=>c.value));
  const all=document.querySelectorAll('.repColChk').length;
  document.getElementById('repColAll').checked=repColSel.size===all;
  document.getElementById('repColLabel').textContent=repColLabel();
}
function repSubToggle(){
  document.getElementById('repSubPanel').classList.toggle('hidden');
}
function repSubToggleAll(cb){
  document.querySelectorAll('.repSubChk').forEach(c=>c.checked=cb.checked);
}
function repSubSync(){
  const boxes=[...document.querySelectorAll('.repSubChk')];
  const names=boxes.filter(c=>c.checked).map(c=>c.closest('label').textContent.trim());
  document.getElementById('repSubAll').checked=names.length===boxes.length;
  const lbl=document.getElementById('repSubLabel');
  if(lbl)lbl.textContent=!boxes.length||!names.length||names.length===boxes.length?'All Sub-Heads'
    :names.length<=2?names.join(', '):`${names.length} sub-heads selected`;
}
function repSubRebuild(){
  const panel=document.getElementById('repSubPanel');
  if(!panel)return;
  const headIds=new Set([...document.querySelectorAll('.repHeadChk:checked')].map(c=>c.value));
  const avail=(db.subHeads||[]).filter(s=>headIds.has(s.headId));
  const prevIds=new Set([...panel.querySelectorAll('.repSubChk')].map(c=>c.value));
  const prevChecked=new Set([...panel.querySelectorAll('.repSubChk:checked')].map(c=>c.value));
  panel.innerHTML=`<label class="chk"><input type="checkbox" id="repSubAll" checked onchange="repSubToggleAll(this);repSubSync()">All Sub-Heads</label>`
    +(avail.length?avail.map(s=>`<label class="chk"><input type="checkbox" class="repSubChk" value="${s.id}" ${!prevIds.has(s.id)||prevChecked.has(s.id)?'checked':''} onchange="repSubSync()">${s.name}</label>`).join('')
      :'<p style="font-size:12px;color:#8896a6;margin:4px 0">No sub-heads for selected heads.</p>');
  repSubSync();
}
document.addEventListener('click',e=>{
  document.querySelectorAll('.ms-panel:not(.hidden)').forEach(p=>{
    if(!p.parentElement.contains(e.target))p.classList.add('hidden');
  });
});

function generateReport(){
  const period=document.getElementById('repPeriod').value;
  const today=new Date();let from,to=today;
  if(period==='today'){from=today;}
  else if(period==='week'){from=new Date(today);from.setDate(today.getDate()-today.getDay());}
  else if(period==='month'){from=new Date(today.getFullYear(),today.getMonth(),1);}
  else if(period==='quarter'){const q=Math.floor(today.getMonth()/3);from=new Date(today.getFullYear(),q*3,1);}
  else if(period==='semi'){from=new Date(today.getFullYear(),today.getMonth()<6?0:6,1);}
  else if(period==='year'){from=new Date(today.getFullYear(),0,1);}
  else{from=new Date(document.getElementById('repFrom').value);to=new Date(document.getElementById('repTo').value);if(!from.getTime()||!to.getTime()){toast('Select both dates.','warn');return;}}
  const fromStr=from.toISOString().slice(0,10),toStr=to.toISOString().slice(0,10);
  const repType=document.getElementById('repType').value;
  const repBy=document.getElementById('repBy').value;
  const repHeads=[...document.querySelectorAll('.repHeadChk:checked')].map(c=>c.value);
  const repSubs=new Set([...document.querySelectorAll('.repSubChk:checked')].map(c=>c.value));
  const subChkCount=document.querySelectorAll('.repSubChk').length;
  let rows=db.vouchers.filter(v=>v.date>=fromStr&&v.date<=toStr);
  if(repType==='Expense')rows=rows.filter(v=>v.type==='Payment');
  if(repType==='Income')rows=rows.filter(v=>v.type==='Receipt');
  if(repBy!=='All')rows=rows.filter(v=>v.createdBy===repBy);
  if(repHeads.length&&repHeads.length<db.heads.length)rows=rows.filter(v=>repHeads.includes(v.headId));
  if(repSubs.size<subChkCount)rows=rows.filter(v=>!v.subHeadId||repSubs.has(v.subHeadId));
  rows=[...rows].sort((a,b)=>a.date.localeCompare(b.date));
  const cols=REP_COLS.filter(c=>repColSel.has(c.key));
  if(!cols.length){toast('Select at least one column.','warn');return;}
  currentReportRows=rows;reportMeta={from:fromStr,to:toStr};
  const inc=rows.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=rows.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  // Head-wise breakdown (splits by sub-head where set)
  const hMap={};
  rows.forEach(v=>{const k=v.headId+'|'+(v.subHeadId||'');if(!hMap[k])hMap[k]={inc:0,exp:0};if(v.type==='Receipt')hMap[k].inc+=v.amount;else hMap[k].exp+=v.amount;});
  const headSubName=k=>{const [hId,sId]=k.split('|');const h=db.heads.find(x=>x.id===hId)||{name:'Unknown'};const sub=(db.subHeads||[]).find(s=>s.id===sId);return h.name+(sub?' → '+sub.name:'');};
  document.getElementById('reportResults').innerHTML=`
    <div class="noprint" style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap">
      <button class="btn-secondary" onclick="downloadPDF('docArea','Report-${fromStr}-to-${toStr}.pdf')"><i class="fa-solid fa-file-pdf"></i> PDF</button>
      <button class="btn-secondary" onclick="exportExcel()"><i class="fa-solid fa-file-excel"></i> Excel</button>
      <button class="btn-secondary" onclick="window.print()"><i class="fa-solid fa-print"></i> Print</button>
    </div>
    <div id="docArea" class="doc" style="max-width:${Math.min(1400,820+Math.max(0,cols.length-8)*85)}px">${docHeader()}
      <h3 style="text-align:center;color:var(--primary)">FINANCIAL REPORT</h3>
      <p style="text-align:center;color:#888;margin-bottom:18px">${dateStr(fromStr)} — ${dateStr(toStr)}</p>
      <div class="summary-cards">
        <div class="s-card income"><div class="label">Total Cash In</div><div class="value">${money(inc)}</div></div>
        <div class="s-card expense"><div class="label">Total Cash Out</div><div class="value">${money(exp)}</div></div>
        <div class="s-card net"><div class="label">Balance</div><div class="value" style="color:${inc-exp<0?'var(--danger)':'var(--primary)'}">${money(inc-exp)}</div></div>
      </div>
      ${Object.keys(hMap).length>1?`<h4 style="margin:14px 0 8px;color:var(--primary)">Head-wise Summary</h4>
      <table class="doc-table borderless"><thead><tr><th>Account Head</th><th>Cash In</th><th>Cash Out</th></tr></thead>
      <tbody>${Object.entries(hMap).map(([k,d])=>`<tr><td>${headSubName(k)}</td><td style="white-space:nowrap">${d.inc?money(d.inc):''}</td><td style="white-space:nowrap">${d.exp?money(d.exp):''}</td></tr>`).join('')}
      <tr style="background:#f0f3f7"><td style="font-weight:800">TOTAL</td><td style="font-weight:800;white-space:nowrap">${money(inc)}</td><td style="font-weight:800;white-space:nowrap">${money(exp)}</td></tr></tbody></table>`:''}
      <h4 style="margin:18px 0 8px;color:var(--primary)">All Transactions (${rows.length})</h4>
      <div style="overflow-x:auto"><table class="doc-table compact">
        <thead><tr>${cols.map(c=>`<th${c.num?' style="text-align:right"':''}>${c.label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(v=>`<tr>${cols.map(c=>c.td(v)).join('')}</tr>`).join('')||`<tr class="empty-row"><td colspan="${cols.length}">No records found for selected filters.</td></tr>`}
        ${rows.length?`<tr style="background:#f0f3f7">${cols.map((c,i)=>i===0?`<td style="font-weight:800;padding:9px 14px">TOTAL</td>`:c.num?`<td style="text-align:right;font-weight:800;padding:9px 14px;white-space:nowrap;font-size:12.5px;color:${c.key==='in'?'#1e8449':c.key==='out'?'#c0392b':'inherit'}">${money(rows.reduce((s,v)=>s+c.sum(v),0))}</td>`:'<td></td>').join('')}</tr>
        <tr style="background:#f0f3f7"><td style="font-weight:800;padding:9px 14px">NET BALANCE</td><td colspan="${cols.length-1}" style="text-align:right;font-weight:800;padding:9px 14px;white-space:nowrap;font-size:12.5px;color:${inc-exp<0?'#c0392b':'#1e8449'}">${money(inc-exp)}</td></tr>`:''}</tbody>
      </table></div>
      <p style="text-align:center;font-size:11px;color:#bbb;margin-top:20px">Generated by ${db.settings.companyName} ERP • ${new Date().toLocaleString()}</p>
    </div>`;
}

function exportExcel(){
  if(!currentReportRows.length){toast('Generate a report first.','warn');return;}
  const cols=REP_COLS.filter(c=>repColSel.has(c.key));
  const data=currentReportRows.map(v=>{const r={};cols.forEach(c=>r[c.label]=c.val(v));return r;});
  const ws=XLSX.utils.json_to_sheet(data);
  ws['!cols']=[{wch:12},{wch:18},{wch:22},{wch:18},{wch:14},{wch:12},{wch:20},{wch:30},{wch:14},{wch:18}];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Report');
  XLSX.writeFile(wb,`${db.settings.companyName}-Report-${reportMeta.from}-to-${reportMeta.to}.xlsx`);
  toast('Excel downloaded!');
}

/* ═══════════════════════════════════════════════════
   SETTINGS
═══════════════════════════════════════════════════ */
function renderSettingsPage(){
  const s=db.settings;
  return shell(`
    <div class="page-header"><h2><i class="fa-solid fa-gear"></i> Settings</h2></div>
    <form onsubmit="saveSettings(event)" style="max-width:560px">
      <div style="background:#fff;padding:24px;border-radius:12px;box-shadow:var(--shadow);margin-bottom:16px">
        <strong style="color:var(--primary);font-size:14px"><i class="fa-solid fa-building"></i> Company Information</strong>
        <label>Company Name</label><input id="stName" value="${s.companyName}">
        <label>Tagline</label><input id="stTagline" value="${s.tagline||''}">
        <div class="row-inline">
          <div><label>Phone</label><input id="stPhone" value="${s.phone||''}"></div>
          <div><label>Email</label><input id="stEmail" value="${s.email||''}"></div>
        </div>
        <label>Address</label><input id="stAddress" value="${s.address||''}">
        <label>Company Logo (under 400KB)</label>
        <input type="file" accept="image/*" onchange="handleLogoUpload(this)">
        ${s.logo?`<div style="margin-top:8px;display:flex;align-items:center;gap:12px"><img src="${s.logo}" style="width:55px;height:55px;border-radius:10px;object-fit:contain;border:1px solid var(--border)"><button type="button" class="btn-danger" onclick="removeLogo()">Remove Logo</button></div>`:''}
      </div>
      <div style="background:#fff;padding:24px;border-radius:12px;box-shadow:var(--shadow);margin-bottom:16px">
        <strong style="color:var(--primary);font-size:14px"><i class="fa-solid fa-file-invoice"></i> Invoice Settings</strong>
        <div class="row-inline">
          <div><label>Currency Symbol</label><input id="stCurrency" value="${s.currency||'Rs'}"></div>
          <div><label>Tax Rate (%)</label><input type="number" id="stTax" value="${s.taxRate||0}" min="0" max="100"></div>
        </div>
        <label>Invoice Footer</label><input id="stInvFooter" value="${s.invoiceFooter||''}">
      </div>
      <div style="background:#fff;padding:24px;border-radius:12px;box-shadow:var(--shadow);margin-bottom:16px">
        <strong style="color:var(--primary);font-size:14px"><i class="fa-solid fa-palette"></i> Appearance</strong>
        <div class="row-inline">
          <div><label>Primary Color</label><input type="color" id="stPrimary" value="${s.primary}"></div>
          <div><label>Accent Color</label><input type="color" id="stSecondary" value="${s.secondary}"></div>
        </div>
      </div>
      <div style="background:#fff;padding:24px;border-radius:12px;box-shadow:var(--shadow);margin-bottom:16px">
        <strong style="color:var(--primary);font-size:14px"><i class="fa-solid fa-user-shield"></i> Admin Login</strong>
        <div style="background:#fff8e6;border:1px solid #ffd97d;border-radius:6px;padding:10px 14px;margin-top:10px;font-size:13px;color:#9a6800">
          <i class="fa-solid fa-triangle-exclamation"></i> Change carefully — you need these to login as admin.
        </div>
        <div class="row-inline">
          <div><label>Admin Username</label><input id="stAdminUser" placeholder="${session.username||''}"></div>
          <div><label>New Password</label><input type="password" id="stAdminPass" placeholder="Leave blank to keep current"></div>
        </div>
      </div>
      <div style="background:#fff;padding:24px;border-radius:12px;box-shadow:var(--shadow);margin-bottom:16px">
        <strong style="color:var(--primary);font-size:14px"><i class="fa-solid fa-database"></i> Data Backup & Restore</strong>
        <p style="font-size:13px;color:#888;margin-top:8px">Data is stored in this browser. Export weekly to prevent loss.</p>
        <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" onclick="exportBackup()"><i class="fa-solid fa-download"></i> Export Backup (.json)</button>
          <button type="button" class="btn-secondary" onclick="document.getElementById('importFile').click()"><i class="fa-solid fa-upload"></i> Import Backup</button>
          <input type="file" id="importFile" accept=".json" style="display:none" onchange="importBackup(this)">
          <button type="button" class="btn-danger" onclick="resetAllData()"><i class="fa-solid fa-triangle-exclamation"></i> Reset All Data</button>
        </div>
        <p style="font-size:12px;color:#aaa;margin-top:10px">Total records: <strong>${recordCount()}</strong> stored in MySQL</p>
      </div>
      <button class="btn-primary" type="submit" style="width:100%;padding:14px;font-size:15px"><i class="fa-solid fa-floppy-disk"></i> Save All Settings</button>
    </form>`);
}

async function handleLogoUpload(input){
  const file=input.files[0];if(!file)return;
  if(file.size>400000){toast('Logo too large. Use image under 400KB.','warn');return;}
  const reader=new FileReader();
  reader.onload=async e=>{
    if(!await api('settings','PUT',{logo:e.target.result}))return;
    await loadState();render();toast('Logo uploaded.');
  };
  reader.readAsDataURL(file);
}
async function removeLogo(){if(!await api('settings','PUT',{logo:''}))return;await loadState();render();}

async function saveSettings(e){
  e.preventDefault();
  const data={
    companyName:document.getElementById('stName').value.trim()||'BB Builders',
    tagline:document.getElementById('stTagline').value.trim(),
    address:document.getElementById('stAddress').value.trim(),
    phone:document.getElementById('stPhone').value.trim(),
    email:document.getElementById('stEmail').value.trim(),
    primary:document.getElementById('stPrimary').value,
    secondary:document.getElementById('stSecondary').value,
    currency:document.getElementById('stCurrency').value.trim()||'Rs',
    taxRate:Number(document.getElementById('stTax').value||0),
    invoiceFooter:document.getElementById('stInvFooter').value.trim(),
    adminUser:document.getElementById('stAdminUser').value.trim(),
    adminPass:document.getElementById('stAdminPass').value
  };
  if(!await api('settings','PUT',data))return;
  await loadState();applyTheme();render();toast('Settings saved!');
}

async function exportBackup(){
  const data=await api('backup');
  if(!data)return;
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=`BBBuilders-Backup-${new Date().toISOString().slice(0,10)}.json`;
  a.click();toast('Backup file downloaded!');
}

function importBackup(input){
  const file=input.files[0];if(!file)return;
  if(!confirm('Import will REPLACE all current data. Proceed?'))return;
  const reader=new FileReader();
  reader.onload=async e=>{
    try{
      const imported=JSON.parse(e.target.result);
      if(!imported.settings||!imported.vouchers)throw new Error('Invalid file');
      if(!await api('backup/import','POST',imported))return;
      await loadState();applyTheme();render();toast('Data imported successfully!');
    }catch(err){toast('Invalid backup file. Select a valid BB ERP .json backup.','error');}
  };
  reader.readAsText(file);
}

async function resetAllData(){
  if(!confirm('This will delete ALL data permanently. Are you sure?'))return;
  const word=prompt('Type RESET to confirm:');
  if(word!=='RESET'){toast('Reset cancelled.','warn');return;}
  if(!await api('reset','POST'))return;
  db={settings:defaultSettings(),employees:[],heads:[],vouchers:[],payments:[],invoices:[],salary:[]};
  session=null;route='login';sessionStorage.removeItem('bb_route');render();toast('All data cleared.','warn');
}

/* ═══════════════════════════════════════════════════
   PDF
═══════════════════════════════════════════════════ */
async function downloadPDF(elId,filename){
  const el=document.getElementById(elId);
  if(!el){toast('Nothing to export.','warn');return;}
  toast('Generating PDF...');
  try{
    const pdf=await buildPdf(el);
    pdf.save(filename||'Document.pdf');
    toast('PDF downloaded!');
  }catch(err){toast('PDF failed — use Print button instead.','error');console.error(err);}
}

async function buildPdf(el){
  const noprint=[...el.querySelectorAll('.noprint')].map(n=>[n,n.style.display]);
  noprint.forEach(([n])=>n.style.display='none');
  try{
    const scale=3;
    const{jsPDF}=window.jspdf;
    const pdf=new jsPDF(el.dataset.orientation==='landscape'?'l':'p','pt','a4');
    const pw=pdf.internal.pageSize.getWidth(),ph=pdf.internal.pageSize.getHeight();
    const renderW=el.offsetWidth;          // DOM px width as rendered
    const pageDomH=ph*renderW/pw;          // DOM px that fit one PDF page
    const totalDomH=el.offsetHeight;

    // Element ranges (in DOM px, relative to the captured element) that must not be split
    const elRect=el.getBoundingClientRect();
    const ranges=[...el.querySelectorAll('tr,img,h2,h3,h4,p,.s-card,.sign-row,.doc-header,.summary-cards')]
      .map(n=>{const r=n.getBoundingClientRect();return{top:r.top-elRect.top,bottom:r.bottom-elRect.top};});

    // Page break points in DOM px
    const breaks=[0];
    let y=0;
    while(y<totalDomH-1){
      let end=Math.min(y+pageDomH,totalDomH);
      if(end<totalDomH){
        // If an element straddles the cut, move the cut up to its top edge
        let safe=end;
        for(const r of ranges){
          if(r.top<safe-4&&r.bottom>safe+4)safe=Math.min(safe,r.top);
        }
        if(safe>y+10)end=safe;
      }
      breaks.push(end);
      y=end;
    }

    // Capture the element once and slice the canvas per page. Cropping inside html2canvas offsets each page and cuts off its top.
    const full=await html2canvas(el,{scale,useCORS:true,logging:false,backgroundColor:'#fff'});
    const k=full.height/totalDomH;
    for(let i=0;i<breaks.length-1;i++){
      const y0=breaks[i],h=breaks[i+1]-y0;
      const seg=document.createElement('canvas');
      seg.width=full.width;seg.height=Math.round(h*k);
      seg.getContext('2d').drawImage(full,0,Math.round(y0*k),full.width,seg.height,0,0,full.width,seg.height);
      if(i>0)pdf.addPage();
      pdf.addImage(seg.toDataURL('image/png'),'PNG',0,0,pw,h*pw/renderW);
    }
    return pdf;
  }
  finally{noprint.forEach(([n,d])=>n.style.display=d);}
}

/* ═══════════════════════════════════════════════════
   CSV EXPORT
═══════════════════════════════════════════════════ */
function esc(s){return String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}

function listingPdf(title,subtitle,thead,bodyHtml,tfootHtml,filename,width){
  printFilename=filename||title.replace(/\s+/g,'-');
  printContent=`<div id="docArea" class="doc" data-orientation="landscape" style="padding:32px 36px;${width?`max-width:${width}px`:''}">${docHeader()}
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin:12px 0 4px">
      <h2 style="color:var(--primary);letter-spacing:.5px">${title}</h2>
      <span style="font-size:12px;color:#8896a6">${new Date().toLocaleString()}</span>
    </div>
    ${subtitle?`<p style="font-size:12.5px;color:#666;margin-bottom:12px">${subtitle}</p>`:'<div style="margin-bottom:8px"></div>'}
    <div style="overflow-x:auto"><table class="doc-table compact"><thead><tr>${thead}</tr></thead>
      <tbody>${bodyHtml||`<tr><td colspan="20" style="text-align:center;color:#999;padding:24px">No records for the current filters.</td></tr>`}</tbody>
      ${tfootHtml?`<tfoot>${tfootHtml}</tfoot>`:''}
    </table></div>
  </div>`;
  printReturnRoute=route;route='print';render();
  setTimeout(()=>downloadPDF('docArea',`${printFilename}.pdf`),350);
}

function exportVoucherPdf(){
  const rows=filteredVouchers();
  const sub=`Type: ${vf.type} • Range: ${vf.from||'start'} → ${vf.to||'today'}${vf.heads.length?` • Heads: ${esc(vfHeadsLabel())}`:''}${vf.by!=='All'?` • By: ${esc(vf.by)}`:''}${vf.q?` • Search: "${esc(vf.q)}"`:''}`;
  const cols=vouchCols();
  const body=rows.map(v=>`<tr>${cols.map(c=>c.td(v)).join('')}</tr>`).join('');
  const inc=rows.filter(v=>v.type==='Receipt').reduce((s,v)=>s+v.amount,0);
  const exp=rows.filter(v=>v.type==='Payment').reduce((s,v)=>s+v.amount,0);
  const foot=`<tr>${cols.map((c,i)=>i===0?'<td style="text-align:right;font-weight:800">TOTAL</td>':c.num?`<td style="text-align:right;font-weight:800;white-space:nowrap;color:${c.key==='in'?'#1e8449':c.key==='out'?'#c0392b':'inherit'}">${money(rows.reduce((s,v)=>s+c.sum(v),0))}</td>`:'<td></td>').join('')}</tr>
    <tr><td style="text-align:right;font-weight:800">BALANCE</td><td colspan="${cols.length-1}" style="text-align:right;font-weight:800;white-space:nowrap;color:${inc-exp>=0?'#1e8449':'#c0392b'}">${money(inc-exp)}</td></tr>`;
  listingPdf('Voucher Register',sub,cols.map(c=>`<th${c.num?' style="text-align:right"':''}>${c.label}</th>`).join(''),body,foot,`vouchers-${vf.from||'all'}-to-${vf.to||'now'}`,Math.min(1100,820+Math.max(0,cols.length-8)*85));
}

function exportSalaryPdf(){
  const rows=filteredSalary();
  const MN=['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const sub=`Status: ${salFilter[0].toUpperCase()+salFilter.slice(1)}${salMonth?` • Month: ${salMonth}`:''}${salQ?` • Search: "${esc(salQ)}"`:''} • ${rows.length} slip${rows.length===1?'':'s'}`;
  const body=rows.map(s=>`<tr><td style="white-space:nowrap"><strong>${MN[s.month]} ${s.year}</strong></td><td>${esc(s.employeeName)}</td><td style="font-size:12px;color:#666">${esc(s.designation||'—')}</td><td style="text-align:right">${money(s.basic)}</td><td style="text-align:right">${money(s.allowance||0)}</td><td style="text-align:right">${money(s.deduction)}</td><td style="text-align:right">${money(s.bonus)}</td><td style="text-align:right;font-weight:700;white-space:nowrap">${money(s.total)}</td><td>${s.status==='paid'?'<span class="badge badge-income">Paid</span>':'<span class="badge badge-warn">Pending</span>'}</td></tr>`).join('');
  const net=rows.reduce((x,s)=>x+s.total,0);
  const foot=`<tr><td colspan="7" style="text-align:right;font-weight:800">TOTAL NET PAYABLE</td><td style="text-align:right;font-weight:800;white-space:nowrap">${money(net)}</td><td></td></tr>`;
  listingPdf('Salary Register',sub,'<th>Month</th><th>Employee</th><th>Designation</th><th style="text-align:right">Basic</th><th style="text-align:right">Allow.</th><th style="text-align:right">Deduct.</th><th style="text-align:right">Bonus</th><th style="text-align:right">Net Payable</th><th>Status</th>',body,foot,`salary-slips-${salMonth||'all'}`);
}

function csvDownload(filename,rows,zip){
  if(!rows.length){toast('Nothing to export.','warn');return;}
  const keys=Object.keys(rows[0]);
  const esc=v=>{v=v==null?'':String(v);return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;};
  const csv='﻿'+[keys.map(esc).join(','),...rows.map(r=>keys.map(k=>esc(r[k])).join(','))].join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
  if(zip){zip.file(filename,blob);return;}
  saveBlob(blob,filename);
  toast('CSV downloaded!');
}

function saveBlob(blob,filename){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=filename;a.click();URL.revokeObjectURL(a.href);
}

function voucherCsvRow(v){const r={};vouchCols().forEach(c=>r[c.label]=c.val(v));return r;}

function exportVoucherCsv(){
  const cols=vouchCols();
  const rows=filteredVouchers().map(voucherCsvRow);
  const total={};cols.forEach((c,i)=>total[c.label]=i===0?'TOTAL':c.num?rows.reduce((s,r)=>s+r[c.label],0):'');
  rows.push(total);
  csvDownload(`vouchers-${vf.from||'all'}-to-${vf.to||'now'}.csv`,rows);
}

function exportSalaryCsv(){
  const MN=['','January','February','March','April','May','June','July','August','September','October','November','December'];
  const rows=filteredSalary().map(s=>({Month:`${MN[s.month]} ${s.year}`,Employee:s.employeeName,
    Designation:s.designation||'',Basic:s.basic,Allowances:s.allowance||0,Deductions:s.deduction,
    Bonus:s.bonus,NetPayable:s.total,Status:s.status}));
  rows.push({Month:'TOTAL',Employee:'',Designation:'',Basic:rows.reduce((x,r)=>x+r.Basic,0),
    Allowances:rows.reduce((x,r)=>x+r.Allowances,0),Deductions:rows.reduce((x,r)=>x+r.Deductions,0),
    Bonus:rows.reduce((x,r)=>x+r.Bonus,0),NetPayable:rows.reduce((x,r)=>x+r.NetPayable,0),Status:''});
  csvDownload(`salary-slips-${salMonth||'all'}.csv`,rows);
}

/* ═══════════════════════════════════════════════════
   PRINT VIEW
═══════════════════════════════════════════════════ */
function renderPrintPage(){
  return `<div class="print-bar noprint">
    <button class="btn-secondary" onclick="closePrint()"><i class="fa-solid fa-arrow-left"></i> Back</button>
    <button class="btn-secondary" onclick="window.print()"><i class="fa-solid fa-print"></i> Print</button>
    <button class="btn-primary" onclick="downloadPDF('docArea','${(printFilename||'Document').replace(/'/g,'')}.pdf')"><i class="fa-solid fa-download"></i> Download PDF</button>
  </div>${printContent}`;
}
function closePrint(){route=printReturnRoute||savedRoute(session.role);printReturnRoute=null;render();}

/* ═══════════════════════════════════════════════════
   ROUTER
═══════════════════════════════════════════════════ */
function render(){
  applyTheme();
  const app=document.getElementById('app');
  const ae=document.activeElement;
  const fid=ae&&ae.id?ae.id:null;
  const pos=fid&&'selectionStart' in ae?ae.selectionStart:null;
  if(!session){app.innerHTML=renderLogin();return;}
  const pages={dashboard:renderDashboard,heads:renderHeadsPage,employees:renderEmployeesPage,vouchers:renderVouchersPage,payments:renderPaymentsPage,spending:renderSpendingPage,invoices:renderInvoicesPage,salary:renderSalaryPage,reports:renderReportsPage,settings:renderSettingsPage,add:renderAddPage,mine:renderMinePage,print:renderPrintPage,projects:renderProjectsPage,attendance:renderAttendancePage,attreport:renderAttendanceReportPage,leaves:renderLeavesPage,announcements:renderAnnouncementsPage};
  if(REMOTE_LOADERS[route])ensureRemote(route);
  app.innerHTML=(pages[route]||renderDashboard)();
  if(route==='dashboard')setTimeout(drawDashChart,0);
  if(fid){const el=document.getElementById(fid);if(el){el.focus();if(pos!==null)try{el.setSelectionRange(pos,pos);}catch(e){}}}
}

/* ── BOOT ── */
async function init(){
  const me=await api('me','GET',undefined,true);
  if(me){
    db.settings=Object.assign({},defaultSettings(),me.settings||{});
    applyTheme();
    if(me.user){session=me.user;route=resolveRoute(session.role);sessionStorage.setItem('bb_route',route);await loadState();}
  }
  render();
}
init();