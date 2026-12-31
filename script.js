window.__GVG_SCRIPT_VERSION='52.0';
/*
  7TH UNIVERSE GVG — FINAL FRONTEND
  Uses two isolated Supabase Auth clients so the Admin browser session
  does not replace the Leader browser session.
*/

const SUPABASE_URL = 'https://ypnpeiglbiycbexpeibb.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_5ei0IhM1tQ15u5pAIIavhQ_alE9O3bl';
const TIME_ZONE = 'Asia/Karachi';
const IMAGE_BUCKET = 'result-images';
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const ALLOWED_WEAPONS = ['Desert', 'M1887', 'M1887X', 'M1014', 'Woodpecker'];
const ALLOWED_SKILLS = ['DJ Alok', 'Tatsuya', 'Koda'];

const { createClient } = window.supabase;
/* ---------------------------------------------------------------------------
   v51 — Supabase behind a blocked network.
   Some ISPs block *.supabase.co while the website itself (workers.dev) still opens. The website then talks to Supabase
   through the Cloudflare Worker "gvg-api" (supabase-proxy-worker.js). Normal networks keep using Supabase directly and
   never touch the Worker. The choice is remembered for 6 hours; if Supabase suddenly becomes unreachable the website
   re-checks and switches by itself. Leave SB_PROXY_URL empty to switch this feature off.
   --------------------------------------------------------------------------- */
const SB_PROXY_URL = 'https://gvg-api.itmaster-1000000.workers.dev';
const SB_ROUTE_KEY = 'gvg_sb_route_v1';
let sbRoute = 'direct';
function sbCachedRoute(){
  try{const o=JSON.parse(localStorage.getItem(SB_ROUTE_KEY)||'null');if(o&&(o.r==='direct'||o.r==='proxy')&&Date.now()-Number(o.t)<6*3600*1000)return o.r;}catch{}
  return '';
}
function sbSetRoute(route){
  sbRoute=route;
  try{localStorage.setItem(SB_ROUTE_KEY,JSON.stringify({r:route,t:Date.now()}));}catch{}
  if(route==='proxy')sbProxifyAll();
}
// true = this network can reach Supabase directly (any HTTP answer counts, even an error page)
async function sbProbeDirect(){
  try{
    const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),4500);
    await fetch(SUPABASE_URL+'/auth/v1/health',{mode:'no-cors',cache:'no-store',signal:ctl.signal});
    clearTimeout(timer);return true;
  }catch{return false;}
}
function sbToProxy(input){
  const url=typeof input==='string'?input:(input instanceof URL?input.href:(input&&input.url)||'');
  if(!url.startsWith(SUPABASE_URL))return input;
  const next=SB_PROXY_URL+url.slice(SUPABASE_URL.length);
  return(typeof input==='string'||input instanceof URL)?next:new Request(next,input);
}
/* v57: test BOTH roads with a real request and use the one that answers, in either direction. */
async function sbPing(base){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),5000);
  try{return(await fetch(base+'/auth/v1/health',{headers:{apikey:SUPABASE_PUBLISHABLE_KEY},cache:'no-store',signal:ctl.signal})).ok;}
  catch{return false;}
  finally{clearTimeout(timer);}
}
let sbPicking=null;
function sbPickRoute(){
  if(!sbPicking)sbPicking=(async()=>{
    if(await sbPing(SUPABASE_URL))sbSetRoute('direct');
    else if(await sbPing(SB_PROXY_URL))sbSetRoute('proxy');
  })().finally(()=>{sbPicking=null;});
  return sbPicking;
}
let sbRouteReady=null;
if(SB_PROXY_URL){
  const cached=sbCachedRoute();
  if(cached){sbRoute=cached;}
  else{sbRouteReady=sbPickRoute().catch(()=>{});}
}
/* v54: flaky mobile networks. A request that fails at network level ("Failed to fetch") is sent again for requests that are
   safe to repeat (reads, refreshing the login, read-only database functions); on the last try the other road is used
   (direct <-> backup server). Anything that changes data is never sent twice by this code. Safe requests also get a time
   limit, so a hanging connection fails and retries instead of waiting forever. */
const sbSleep=ms=>new Promise(r=>setTimeout(r,ms));
function sbReqInfo(input,init){
  const url=typeof input==='string'?input:(input instanceof URL?input.href:(input&&input.url)||'');
  const method=String((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
  return {url,method};
}
function sbRetrySafe(input,init){
  const {url,method}=sbReqInfo(input,init);
  if(method==='GET'||method==='HEAD')return true;
  if(url.includes('/auth/v1/token?grant_type=refresh_token'))return true;
  return /\/rest\/v1\/rpc\/(get_|guest_read|search_)/.test(url);
}
function sbTimeoutMs(input,init,safe){
  if(safe)return 15000;
  return sbReqInfo(input,init).url.includes('/auth/v1/token?grant_type=password')?20000:0;
}
function sbTimer(input,init,ms){
  if(!ms||typeof AbortController==='undefined'||!(typeof input==='string'||input instanceof URL))return null;
  const ctl=new AbortController(),outer=init&&init.signal;
  if(outer){if(outer.aborted)ctl.abort();else outer.addEventListener('abort',()=>ctl.abort(),{once:true});}
  let fired=false;
  const timer=setTimeout(()=>{fired=true;ctl.abort();},ms);
  return {init:{...(init||{}),signal:ctl.signal},clear:()=>clearTimeout(timer),fired:()=>fired&&!(outer&&outer.aborted)};
}
async function sbAttempt(input,init){
  const road=sbRoute;
  try{return await fetch(road==='proxy'?sbToProxy(input):input,init);}
  catch(error){
    // a dead road is never kept: check both again, so the next try (or the next tap) uses the working one
    if(!(init&&init.signal&&init.signal.aborted)||error.name==='AbortError')await sbPickRoute().catch(()=>{});
    throw error;
  }
}
const SB_RETRY_WAITS=[400,1400];
async function sbFetch(input,init){
  if(!SB_PROXY_URL)return fetch(input,init);
  if(sbRouteReady){try{await sbRouteReady;}catch{}}
  const safe=sbRetrySafe(input,init);
  for(let i=0;;i++){
    const t=sbTimer(input,init,sbTimeoutMs(input,init,safe));
    try{
      const res=await sbAttempt(input,t?t.init:init);
      if(t)t.clear();
      // v55: a busy or blocked server must not erase the saved login. Only a real auth answer may do that.
      if(!res.ok&&sbReqInfo(input,init).url.includes('grant_type=refresh_token')){
        const json=(res.headers.get('content-type')||'').includes('json');
        if(!json||res.status===408||res.status===429||res.status>=500)
          return new Response('{"message":"temporary"}',{status:503,headers:{'content-type':'application/json'}});
      }
      return res;
    }catch(error){
      if(t)t.clear();
      const timedOut=Boolean(t&&t.fired());
      const stopped=Boolean(init&&init.signal&&init.signal.aborted);
      const netFail=timedOut||error instanceof TypeError;
      if(!safe||stopped||!netFail||i>=SB_RETRY_WAITS.length)throw timedOut?new TypeError('Failed to fetch'):error;
      await sbSleep(SB_RETRY_WAITS[i]);
    }
  }
}
// logos and proof screenshots are public files on supabase.co: while the proxy is used they are loaded through it
const SB_FILE_PREFIX=SUPABASE_URL+'/storage/';
function sbProxyFile(u){return(sbRoute==='proxy'&&SB_PROXY_URL&&typeof u==='string'&&u.startsWith(SB_FILE_PREFIX))?SB_PROXY_URL+u.slice(SUPABASE_URL.length):u;}
function sbFixElement(el){
  if(!el||el.nodeType!==1)return;
  if(el.tagName==='IMG'){const v=el.getAttribute('src');if(v&&v.startsWith(SB_FILE_PREFIX))el.setAttribute('src',sbProxyFile(v));}
  const st=el.getAttribute&&el.getAttribute('style');
  if(st&&st.includes(SB_FILE_PREFIX))el.setAttribute('style',st.split(SB_FILE_PREFIX).join(SB_PROXY_URL+'/storage/'));
}
function sbProxifyAll(){
  if(sbRoute!=='proxy'||typeof document==='undefined')return;
  document.querySelectorAll('img, [style*="/storage/"]').forEach(sbFixElement);
}
if(SB_PROXY_URL&&typeof document!=='undefined'){
  try{
    const desc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
    if(desc&&desc.set)Object.defineProperty(HTMLImageElement.prototype,'src',{configurable:true,enumerable:desc.enumerable,get:desc.get,set(v){desc.set.call(this,sbProxyFile(v));}});
    new MutationObserver(list=>{
      if(sbRoute!=='proxy')return;
      for(const m of list){
        if(m.type==='attributes'){sbFixElement(m.target);continue;}
        m.addedNodes.forEach(n=>{if(n.nodeType!==1)return;sbFixElement(n);n.querySelectorAll&&n.querySelectorAll('img, [style*="/storage/"]').forEach(sbFixElement);});
      }
    }).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','style']});
  }catch{}
}

const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: '7th-universe-guild-session-v2', autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
  global: { fetch: sbFetch }
});
const adminDb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: '7th-universe-admin-session-v2', autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  global: { fetch: sbFetch }
});
const moderatorDb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: '7th-universe-moderator-session-v1', autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  global: { fetch: sbFetch }
});

/* ---------------------------------------------------------------------------
   v26 — Cloudflare Turnstile (CAPTCHA) for register / login / password reset.
   - The widget is invisible unless Cloudflare needs the visitor to tick a box;
     then a small box appears at the bottom of the screen.
   - A token can be used only once, so every auth call asks for a fresh token.
   - If the CAPTCHA script cannot load (ad-blocker / bad network) we continue
     without a token. Supabase then decides: if CAPTCHA is enforced it rejects
     the request and the visitor sees a clear message.
--------------------------------------------------------------------------- */
/* v27 — simple guild names only: English letters, numbers and single spaces (3-30 characters).
   The database enforces the same rule, so this check only gives an instant, friendly message. */
const SIMPLE_GUILD_NAME_MESSAGE = 'Guild name must use only English letters (A-Z, a-z), numbers and single spaces, 3 to 30 characters. No symbols or stylish fonts.';
function isSimpleGuildName(name) {
  const value = String(name || '');
  return value.length >= 3 && value.length <= 30 && /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/.test(value);
}

const TURNSTILE_SITE_KEY = '0x4AAAAAAFe8LmQSp9rTt1lB';
const captchaWidgets = {};
const captchaPending = {};

function waitForTurnstile(timeoutMs = 12000) {
  return new Promise(resolve => {
    const started = Date.now();
    (function check() {
      if (window.turnstile) return resolve(window.turnstile);
      if (Date.now() - started > timeoutMs) return resolve(null);
      setTimeout(check, 150);
    })();
  });
}

function ensureCaptchaBox(key) {
  const id = `captcha-box-${key}`;
  let box = document.getElementById(id);
  if (!box) {
    box = document.createElement('div');
    box.id = id;
    box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:2147483000;max-width:96vw;';
    document.body.appendChild(box);
  }
  return box;
}

/* v56: a small note appears when the security check takes longer than usual (so nobody thinks the page is stuck) */
function showCaptchaHint(on) {
  let h = document.getElementById('gvg-cap-hint');
  if (!on) { if (h) h.remove(); return; }
  if (h) return;
  h = document.createElement('div');
  h.id = 'gvg-cap-hint'; h.className = 'gvg-conn';
  h.style.bottom = '70px';
  h.textContent = 'Security check is running... please wait. If a box appears, tap it.';
  document.body.appendChild(h);
}

let lastCaptchaError='';
const CAPTCHA_CONFIG_ERRORS=/^110[0-9]{3}$/; // wrong site key / website address not allowed: waiting cannot fix these

/* One try. A NEW widget is built every time: re-using one widget for a second token (sign-in check, then sign-up)
   is what made the check hang on iPhone Safari ("code timeout"). */
function runCaptchaOnce(ts, key, timeoutMs) {
  const box = ensureCaptchaBox(key);
  if (captchaWidgets[key] !== undefined) {
    try { ts.remove(captchaWidgets[key]); } catch {}
    delete captchaWidgets[key];
    box.innerHTML = '';
  }
  return new Promise(resolve => {
    let done = false, errTimer = null;
    const finish = value => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(errTimer);
      box.classList.remove('gvg-captcha-interactive');
      delete captchaPending[key];
      resolve(value);
    };
    const timer = setTimeout(() => { lastCaptchaError = lastCaptchaError || 'timeout'; finish(undefined); }, timeoutMs);
    /* Turnstile retries by itself after most errors; a token that arrives within 12 seconds still wins. */
    const fail = code => {
      lastCaptchaError = String(code || 'error');
      if (CAPTCHA_CONFIG_ERRORS.test(lastCaptchaError)) return finish(undefined);
      if (!errTimer) errTimer = setTimeout(() => finish(undefined), 12000);
    };
    captchaPending[key] = { finish, fail };
    captchaWidgets[key] = ts.render(box, {
      sitekey: TURNSTILE_SITE_KEY,
      execution: 'execute',
      appearance: 'interaction-only',
      theme: 'dark',
      retry: 'auto',
      'retry-interval': 4000,
      callback: token => captchaPending[key] && captchaPending[key].finish(token),
      'error-callback': code => { captchaPending[key] && captchaPending[key].fail(code); return true; },
      'timeout-callback': () => { lastCaptchaError = 'expired'; captchaPending[key] && captchaPending[key].finish(undefined); },
      'before-interactive-callback': () => box.classList.add('gvg-captcha-interactive'),
      'after-interactive-callback': () => box.classList.remove('gvg-captcha-interactive')
    });
    ts.execute(captchaWidgets[key]);
  });
}

async function getCaptchaToken(key) {
  lastCaptchaError='';
  const hintTimer = setTimeout(() => showCaptchaHint(true), 7000);
  try {
    const ts = await waitForTurnstile();
    if (!ts) { lastCaptchaError='script-blocked'; return undefined; }
    for (let attempt = 0; attempt < 2; attempt++) {     // a second, fresh try before giving up
      lastCaptchaError = '';
      const token = await runCaptchaOnce(ts, key, attempt === 0 ? 25000 : 30000);
      if (token) return token;
      if (CAPTCHA_CONFIG_ERRORS.test(lastCaptchaError)) break;
    }
    return undefined;
  } catch (error) {
    console.warn('CAPTCHA could not run:', error);
    lastCaptchaError = 'exception';
    return undefined;
  } finally {
    clearTimeout(hintTimer);
    showCaptchaHint(false);
  }
}


const state = {
  user: null,
  guild: null,
  adminUser: null,
  adminOk: false,
  moderatorUser: null,
  moderatorOk: false,
  adminReturnToModerator: false,
  moderatorGuilds: [],
  moderatorResults: [],
  rankingMode: 'current-week',
  rankingCache: {},
  challenges: [],
  challengeView: 'live',
  resultView: 'live',
  resultDay: -1,
  weekResults: [],
  guildOptions: [],
  results: [],
  guilds: [],
  bans: [],
  registeredGuilds: [],
  registeredGuildsLoaded: false,
  guildProfiles: [],
  hofMode: 'weekly',
  hofYear: null,
  hofPeriod: null,
  hofAwards: [],
  hofYears: [],
  hofSettings: { season_year: new Date().getFullYear(), current_week: 11 },
  adminHofAwards: [],
  guildNameChangeStatus: null,
  guildNameChangeRequests: []
};

const $ = (id) => document.getElementById(id);

// Short in-memory cache: prevents repeated tab taps from re-fetching the same data.
// It never persists private/server data across browser sessions.
const sectionLoadCache = new Map();
const sectionLoadInflight = new Map();
const DEFAULT_SECTION_CACHE_MS = 20000;
async function loadSectionCached(key, loader, ttlMs=DEFAULT_SECTION_CACHE_MS){
  const lastLoaded = sectionLoadCache.get(key) || 0;
  if(Date.now() - lastLoaded < ttlMs) return;
  if(sectionLoadInflight.has(key)) return sectionLoadInflight.get(key);
  const task = (async()=>{
    try{ await loader(); sectionLoadCache.set(key, Date.now()); }
    finally{ sectionLoadInflight.delete(key); }
  })();
  sectionLoadInflight.set(key, task);
  return task;
}
function markSectionLoaded(key){ sectionLoadCache.set(key, Date.now()); }
function clearSectionCache(prefix=''){
  for(const key of sectionLoadCache.keys()) if(!prefix || key.startsWith(prefix)) sectionLoadCache.delete(key);
}

/* Approved/rejected results can change rankings immediately. Clear all related
   short-lived caches so returning from Admin/Moderator never shows old points. */
function invalidateResultViewCaches(){
  clearSectionCache('member:ranking');
  clearSectionCache('member:approved-results');
  clearSectionCache('member:my-results');
  clearSectionCache('member:challenges');
  state.rankingCache={};
}
async function refreshVisibleMemberResultView(){
  const dashboard=$('member-dashboard');
  if(!dashboard || dashboard.style.display==='none') return;
  const active=document.querySelector('#member-dashboard .member-view.active');
  if(!active) return;
  if(active.id==='member-section-ranking'){
    await loadRanking(state.rankingMode||'current-week');
  }else if(active.id==='member-section-results'){
    await Promise.all([loadLiveChallenges(),loadApprovedResults(),loadMyResultSubmissions()]);
  }else if(active.id==='member-section-challenges'){
    await loadLiveChallenges();
  }else if(active.id==='member-section-name-change'){
    await loadMyGuildNameChangeStatus();
  }
}
async function refreshMemberAfterPrivilegedView(){
  if(!state.user) return;
  await loadMyGuild();
  syncRegisterNav();
  setMemberAccessGate();
  invalidateResultViewCaches();
  clearSectionCache('member:name-change-status');
  await refreshVisibleMemberResultView();
}
function invalidateGuildDirectoryCaches(){
  clearSectionCache('member:guild-options');
  clearSectionCache('member:registered-guilds');
  clearSectionCache('member:guild-profiles');
  clearSectionCache('member:name-change-status');
  state.guildOptions=[];
  state.registeredGuilds=[];
  state.registeredGuildsLoaded=false;
  state.guildProfiles=[];
}


function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function normalizeGuild(value) { return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function normalizeContact(value) { let n = String(value || '').replace(/\D/g, ''); if (n.startsWith('00')) n = n.slice(2); if (n.startsWith('0')) n = `92${n.slice(1)}`; return n; }
function formatContact(value) { const n = normalizeContact(value); if (!n) return ''; return n.startsWith('92') && n.length === 12 ? `+92 ${n.slice(2,5)} ${n.slice(5,8)} ${n.slice(8)}` : `+${n}`; }
function formatTime(value) { if (!value) return '--:--'; const [hRaw,mRaw='00'] = String(value).split(':'); const h = Number(hRaw); if (!Number.isFinite(h)) return '--:--'; return `${h % 12 || 12}:${String(mRaw).padStart(2,'0')} ${h >= 12 ? 'PM' : 'AM'}`; }

/* ===== v38: WhatsApp links + Pakistan-time (PKT) week helpers ===== */
const WA_ICON='<svg class="wa-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>';
const DAY_NAMES=['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
function waLink(contact,text){
  let n=normalizeContact(contact);
  if(/^3\d{9}$/.test(n)) n=`92${n}`; // 3001234567 -> 923001234567
  if(!/^\d{10,15}$/.test(n)) return '';
  return `https://wa.me/${n}${text?`?text=${encodeURIComponent(text)}`:''}`;
}
/* A GVG day runs 10:00 AM -> 10:00 AM Pakistan time and the week starts Sunday 10:00 AM (same rule as the database). 0 = Sunday ... 6 = Saturday. */
function gvgDayIndex(value){
  const t=typeof value==='number'?value:Date.parse(value);
  if(!Number.isFinite(t)) return -1;
  return new Date(t+5*3600e3-10*3600e3).getUTCDay();
}
function gvgWeekStartMs(now=Date.now()){
  const d=new Date(now+5*3600e3-10*3600e3);
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-d.getUTCDay(),5,0,0,0);
}
function formatClock(value){
  try{return new Intl.DateTimeFormat('en-PK',{timeZone:TIME_ZONE,hour:'numeric',minute:'2-digit'}).format(new Date(value)).toUpperCase();}catch{return '';}
}
function formatDateTime(value) { try { return new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeStyle:'short',timeZone:TIME_ZONE}).format(new Date(value)); } catch { return String(value || ''); } }
function formatWeekRange(startValue){
  try{
    const start=new Date(startValue);
    const end=new Date(start.getTime()+7*24*60*60*1000);
    const df=new Intl.DateTimeFormat('en-PK',{day:'numeric',month:'short',year:'numeric',timeZone:TIME_ZONE});
    return `${df.format(start)} 10:00 AM → ${df.format(end)} 10:00 AM PKT`;
  }catch{return String(startValue||'');}
}
function showStatus(id,type,message){ const el=$(id); if(!el) return; el.className=`status show ${type}`; el.textContent=message; if(type==='error'&&(id==='challenge-status'||id==='result-status')&&window.gvgPlayTone) window.gvgPlayTone('error'); }
function clearStatus(id){ const el=$(id); if(!el) return; el.className='status'; el.textContent=''; }
function setBusy(buttonId,busy,label){ let btn=$(buttonId); if(btn?.tagName==='FORM') btn=btn.querySelector('button[type=submit]'); if(!btn) return; btn.disabled=busy; if(busy) btn.dataset.oldText=btn.textContent; btn.textContent=busy?'PLEASE WAIT…':(label||btn.dataset.oldText||'SUBMIT'); }
function isNetworkError(error){
  const m=String((error&&(error.message||error.error_description))||error||'');
  return Boolean(error&&error.name==='AuthRetryableFetchError')||/failed to fetch|networkerror when attempting|network request failed|load failed|fetch failed/i.test(m);
}
function humanizeError(error){
  if(isNetworkError(error)&&!/captcha/i.test(String((error&&error.message)||''))) return 'Network problem: the server could not be reached. Check your internet, wait a few seconds and try again. Your login is not lost.';
  let msg=String(error?.message || error?.error_description || error || 'Unknown error').trim().replace(/^(Error:\s*)/i,'');
  msg=msg.replace(/^[A-Z][A-Z0-9_]{2,}:\s*/,'');
  if(/captcha/i.test(msg)){
    const code=lastCaptchaError;
    if(/^110200/.test(code)) return 'Security check is not enabled for this website address. Please tell the Admin (code 110200).';
    if(/^1101/.test(code)) return `Security check key is wrong. Please tell the Admin (code ${code}).`;
    if(code==='script-blocked') return 'The security check could not load. Turn off your ad-blocker or data saver, then refresh the page and try again.';
    return 'Security check failed'+(code?` (code ${code})`:'')+'. Wait a few seconds and try again. If it keeps failing, refresh the page and turn off any ad-blocker for this site.';
  }
  if(/email not confirmed/i.test(msg)) return 'Your email is not verified yet. Enter the code we emailed you.';
  if(/EMAIL_NOT_VERIFIED/i.test(String(error?.message||error||''))) return 'Verify your email with the code first, then register your guild.';
  if(/rate limit|too many requests|only request this after|over_.*rate_limit/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
  return msg;
}

/* Branded confirmation / prompt dialogs; replaces browser-native OK/Cancel popups. */
function showAppDialog({kind='confirm',title='Please confirm',message='',confirmText='CONFIRM',cancelText='CANCEL',defaultValue='',placeholder='',required=false,danger=false}={}){
  const backdrop=$('app-dialog-backdrop');
  const panel=$('app-dialog');
  if(!backdrop||!panel){
    console.error('Branded dialog markup is missing. Update index.html and script.js together.');
    return Promise.resolve(kind==='prompt'?null:false);
  }
  return new Promise(resolve=>{
    let settled=false;
    const finish=value=>{
      if(settled)return;
      settled=true;
      backdrop.classList.remove('open');
      backdrop.setAttribute('aria-hidden','true');
      panel.innerHTML='';
      document.removeEventListener('keydown',onKeyDown);
      backdrop.onclick=null;
      resolve(value);
    };
    const onKeyDown=event=>{
      if(event.key==='Escape'){
        event.preventDefault();
        finish(kind==='prompt'?null:false);
      }
    };
    const promptMarkup=kind==='prompt'?`<label class="app-dialog-field"><span>YOUR RESPONSE${required?' • REQUIRED':''}</span><textarea id="app-dialog-input" rows="3" maxlength="500" placeholder="${escapeHtml(placeholder)}">${escapeHtml(defaultValue)}</textarea></label><div id="app-dialog-validation" class="app-dialog-validation" aria-live="polite"></div>`:'';
    const cancelMarkup=kind==='alert'?'':`<button type="button" class="app-dialog-btn secondary" data-dialog-cancel>${escapeHtml(cancelText)}</button>`;
    panel.innerHTML=`<div class="app-dialog-top"><span class="app-dialog-mark">${kind==='prompt'?'✎':danger?'!':'7U'}</span><button type="button" class="app-dialog-close" data-dialog-cancel aria-label="Close dialog">×</button></div><div class="app-dialog-kicker">7TH UNIVERSE • GVG</div><h3 id="app-dialog-title" class="app-dialog-title">${escapeHtml(title)}</h3><p class="app-dialog-message">${escapeHtml(message)}</p>${promptMarkup}<div class="app-dialog-actions">${cancelMarkup}<button id="app-dialog-confirm" type="button" class="app-dialog-btn ${danger?'danger':'primary'}" data-dialog-confirm>${escapeHtml(confirmText)}</button></div>`;
    const doConfirm=()=>{
      if(kind==='prompt'){
        const input=$('app-dialog-input');
        const value=String(input?.value||'');
        if(required&&!value.trim()){
          const validation=$('app-dialog-validation');
          if(validation)validation.textContent='Please enter a reason before continuing.';
          input?.focus();
          return;
        }
        finish(value);
      }else finish(true);
    };
    panel.querySelector('[data-dialog-confirm]')?.addEventListener('click',doConfirm);
    panel.querySelectorAll('[data-dialog-cancel]').forEach(button=>button.addEventListener('click',()=>finish(kind==='prompt'?null:false)));
    backdrop.onclick=event=>{if(event.target===backdrop)finish(kind==='prompt'?null:false);};
    document.addEventListener('keydown',onKeyDown);
    backdrop.setAttribute('aria-hidden','false');
    backdrop.classList.add('open');
    requestAnimationFrame(()=>$(kind==='prompt'?'app-dialog-input':'app-dialog-confirm')?.focus());
  });
}
function appConfirm(message,options={}){return showAppDialog({kind:'confirm',message,...options});}
function appPrompt(message,defaultValue='',options={}){return showAppDialog({kind:'prompt',message,defaultValue,...options});}
function appAlert(message,options={}){return showAppDialog({kind:'alert',message,...options});}

function currentPakistanParts(){ const parts=new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date()); const o={}; for(const p of parts) o[p.type]=p.value; return {year:Number(o.year),month:Number(o.month),day:Number(o.day),hour:Number(o.hour)%24,minute:Number(o.minute)}; }


/* Storage bandwidth optimization: compress new uploads in the browser.
   Images use unique object paths, so a long browser cache lifetime is safe. */
function loadImageForCompression(file){
  return new Promise((resolve,reject)=>{
    const objectUrl=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{URL.revokeObjectURL(objectUrl);resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(objectUrl);reject(new Error('This image could not be opened. Try saving it as JPG, PNG or WEBP.'));};
    img.src=objectUrl;
  });
}
function canvasToBlob(canvas,type,quality){
  return new Promise(resolve=>canvas.toBlob(resolve,type,quality));
}
async function compressImageForStorage(file,{maxDimension=1800,targetBytes=1200*1024,qualities=[0.86,0.80,0.74]}={}){
  let image;
  try{image=await loadImageForCompression(file);}catch{return file;}
  const sourceWidth=image.naturalWidth||image.width;
  const sourceHeight=image.naturalHeight||image.height;
  if(!sourceWidth||!sourceHeight)return file;
  let scale=Math.min(1,maxDimension/Math.max(sourceWidth,sourceHeight));
  let best=null;
  let outType='image/webp';
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('2d');
  if(!context)return file;
  for(let pass=0;pass<4;pass++){
    canvas.width=Math.max(1,Math.round(sourceWidth*scale));
    canvas.height=Math.max(1,Math.round(sourceHeight*scale));
    context.clearRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of qualities){
      let blob=await canvasToBlob(canvas,outType,quality);
      if(blob&&outType==='image/webp'&&blob.type!=='image/webp'){outType='image/jpeg';blob=await canvasToBlob(canvas,outType,quality);} // Safari cannot encode WebP: use JPEG instead of uploading the huge original
      if(!blob||blob.type!==outType)continue;
      if(!best||blob.size<best.size)best=blob;
      if(blob.size<=targetBytes)return blob;
    }
    scale*=0.82;
  }
  return best&&best.size<file.size?best:file;
}
function getUploadImageExtension(file){
  const type=String(file?.type||'').toLowerCase();
  if(type==='image/webp')return 'webp';
  if(type==='image/png')return 'png';
  return 'jpg';
}
function cycleStartDateKey(){ const p=currentPakistanParts(); const d=new Date(Date.UTC(p.year,p.month-1,p.day)); if(p.hour<10) d.setUTCDate(d.getUTCDate()-1); return d.toISOString().slice(0,10); }
function challengePostingOpen(){ const p=currentPakistanParts(); const mins=p.hour*60+p.minute; return mins>=600 && mins<1440; }
function cycleStartForChallenge(challengeCreatedAt){ const d=new Date(new Intl.DateTimeFormat('en-US',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(challengeCreatedAt))); if(Number.isNaN(d.getTime())) return null; const p=new Intl.DateTimeFormat('en-US',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(challengeCreatedAt)); const o={}; for(const x of p)o[x.type]=x.value; const local=new Date(Date.UTC(Number(o.year),Number(o.month)-1,Number(o.day),Number(o.hour)%24,Number(o.minute))); if(Number(o.hour)<10)local.setUTCDate(local.getUTCDate()-1); return local.toISOString().slice(0,10); }

function openView(name){
  state.view=name;
  $('public-landing').style.display = name==='public' || name==='register' ? 'grid' : 'none';
  $('public-view').classList.toggle('hidden',name!=='public');
  $('register-view').classList.toggle('hidden',name!=='register');
  $('member-dashboard').style.display = name==='member' ? 'block' : 'none';
  $('admin-page').style.display = name==='admin' ? 'block' : 'none';
  $('moderator-page').style.display = name==='moderator' ? 'block' : 'none';
  closeDrawer({silent:true});
  syncMenuButton();
  window.scrollTo({top:0,behavior:'smooth'});
}

function memberDashboardAllowed(){
  return Boolean(state.guest) || Boolean(state.user && state.guild && state.guild.approval_status==='approved');
}

function setMemberAccessGate(){
  const gate=$('member-access-gate');
  const allowed=memberDashboardAllowed();

  if(gate){
    gate.classList.toggle('hidden',allowed);
    const status=$('member-access-gate-status');
    if(status){
      if(!state.user) status.textContent='LOGIN REQUIRED';
      else if(!state.guild) status.textContent='NO GUILD REGISTRATION FOUND';
      else if(state.guild.approval_status!=='approved') status.textContent='WAITING FOR ADMIN APPROVAL';
      else if(state.guild.is_banned || (state.guild.ban_until && new Date(state.guild.ban_until)>new Date())) status.textContent='GUILD CURRENTLY BANNED';
      else status.textContent='MEMBER ACCESS';
    }
  }

  syncMenuButton();
  renderBanNotices();
  document.querySelectorAll('[data-member-section]').forEach(btn=>btn.classList.toggle('hidden',Boolean(state.guest)&&!GUEST_SECTIONS.includes(btn.dataset.memberSection)));

  document.querySelectorAll('.member-view').forEach(el=>{
    if(!allowed) el.classList.remove('active');
  });
}

function scrollActiveTabIntoView(selector){
  try{document.querySelector(selector)?.scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'});}catch{}
}
function openMemberSection(name){
  closeModal();
  const allowed=Object.keys(MEMBER_SECTIONS);
  const section=state.guest?(GUEST_SECTIONS.includes(name)?name:'guild-profiles'):(allowed.includes(name)?name:'dashboard');

  if(!memberDashboardAllowed()){
    setMemberAccessGate();
    return;
  }

  document.querySelectorAll('.member-view').forEach(el=>el.classList.toggle('active',el.id===`member-section-${section}`));
  document.querySelectorAll('[data-member-section]').forEach(btn=>btn.classList.toggle('active',btn.dataset.memberSection===section));
  state.memberSection=section;
  if(window.gvgDotSeen)window.gvgDotSeen(section);
  document.body.dataset.section=section;
  const sectionTitle=$('member-section-title'); if(sectionTitle) sectionTitle.textContent=MEMBER_SECTIONS[section]||'';
  closeDrawer({silent:true});
  if(section==='challenges'){setChallengeView('live');loadSectionCached('member:challenges',loadLiveChallenges,15000);}
  if(section==='results') setResultView('live');
  if(section==='results') Promise.all([
    loadSectionCached('member:challenges',loadLiveChallenges,15000),
    loadSectionCached('member:guild-options',loadGuildOptions,30000),
    loadSectionCached('member:approved-results',loadApprovedResults,15000),
    loadSectionCached('member:my-results',loadMyResultSubmissions,15000)
  ]);
  if(section==='ranking') setRankingMode(state.rankingMode || 'current-week');
  if(section==='guess'&&window.gvgGuessOpen) window.gvgGuessOpen();
  if(section==='report'&&window.gvgReportOpen) window.gvgReportOpen();
  if(section==='registered-guilds') loadSectionCached('member:registered-guilds',loadRegisteredGuilds,30000);
  if(section==='rules') loadRules();
  if((section==='challenges'||section==='results')&&state.user&&Date.now()-(state.guildFetchedAt||0)>60000) refreshBanState();
  if(section==='guild-profiles'){
    setGuildView('all');
    loadSectionCached('member:guild-profiles',loadPublicGuildProfiles,30000);
  }
  if(section==='name-change') loadSectionCached('member:name-change-status',loadMyGuildNameChangeStatus,15000);
  if(section==='hall-of-fame') loadSectionCached('member:hall-of-fame',loadHallOfFame,30000);
  if(section==='dashboard') loadDashboard();
  if(section==='settings') loadSettings();
  window.scrollTo({top:0,behavior:'smooth'});
}


/* ===== persistent read cache (keeps repeat visits from downloading the same data again) ===== */
const GVG_CACHE_PREFIX='gvg-cache-v1:';
function cacheGet(key,maxAgeMs){try{const raw=localStorage.getItem(GVG_CACHE_PREFIX+key);if(!raw)return null;const o=JSON.parse(raw);if(!o||Date.now()-o.t>maxAgeMs)return null;return o.v;}catch{return null;}}
function cacheSet(key,value){try{localStorage.setItem(GVG_CACHE_PREFIX+key,JSON.stringify({t:Date.now(),v:value}));}catch{/* storage full or blocked: just skip caching */}}
function cacheClear(prefix=''){try{Object.keys(localStorage).filter(k=>k.startsWith(GVG_CACHE_PREFIX+prefix)).forEach(k=>localStorage.removeItem(k));}catch{}}

/* ===== Rules (three buttons, editable by the Admin) ===== */
const RULES_DEFAULT=[
 {key:'community',title:'COMMUNITY RULES',body:'- A guild can play a maximum of 10 matches per day.\n- Right after you win a match, submit your result screenshot from the Results section.\n- A win earns +3 points and a loss costs -1 point.\n- Submitting old results (from a previous day) against new challenges is strictly not allowed.\n- One challenge can be played against one guild only.'},
 {key:'match',title:'IN-GAME RULES',body:'- Roofing is not allowed.\n- Reviving is not allowed.\n- Two-tap is not allowed.\n- Zone packing is not allowed.\n- More than one match per day against the same guild is not allowed.\n- IDs below level 30 are not allowed.\n- BO3 matches are not allowed.\n- An outsider player (not from the guild) is not allowed.\n- PC is not allowed unless both guilds agree.\n- Abusive language is not allowed.\n- One player cannot play for two guilds.\n- Panel users are not allowed.\n- Both guilds must follow the information given in the challenge.\n- Making accusations without proof is not allowed.\nNOTE: Raise any complaint right after the match. Complaints made one day later will not be accepted.'},
 {key:'website',title:'WEBSITE INSTRUCTIONS',body:'- REGISTER: create your leader account with your guild name, contact number, email and password. Enter the verification code sent to your email and wait for Admin approval.\n- DASHBOARD: your guild logo, week points, rank, match record, champion titles, badges, guild members and main rival are shown here.\n- POST A CHALLENGE: open Challenges > MY CHALLENGE, choose the match time, allowed weapons, PC mode and active skills, then post it.\n- CHALLENGE TIME: new challenges can be posted from 10:00 AM until 11:59 PM Pakistan time. At 12:00 AM no new challenge is allowed.\n- DAILY CYCLE: the day resets at 10:00 AM. An old challenge stays result-eligible until 9:59 AM of the next cycle.\n- ACCEPT A CHALLENGE: open Challenges > LIVE CHALLENGES and tap the WhatsApp button on a challenge to chat privately with that guild leader and fix the match.\n- RESULT TIME: submit the result right after the match from Results > MY RESULTS. Choose the challenge, enter winner, loser and score, and upload one clear screenshot. Either guild may submit.\n- RESULT REVIEW: the Admin checks every result. An approved win earns +3 points and a loss costs -1 point.\n- LIVE RESULTS: Results > LIVE RESULTS shows the approved matches of this week. Use the SUN to SAT buttons to see each day.\n- WEEKLY RESET: the week runs from Sunday 10:00 AM to the next Sunday 10:00 AM (Pakistan time). Old result screenshots are cleared automatically every week; scores and points stay.\n- RANKING: Current Week, Week Highest Points and All Weeks rankings are available in the Ranking section.\n- SETTINGS: change your guild logo, guild name (needs Admin approval), UID, contact number, password and guild members from Settings.\nNOTE: For any problem or suggestion contact the Admin on WhatsApp: +92 309 8970483'}
];
function rulesBodyHtml(body){
  return String(body||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(line=>{
    const noteMatch=/^NOTE\s*:\s*(.*)$/i.exec(line);
    const text=noteMatch?noteMatch[1]:line.replace(/^[-•*]\s+/,'');
    const linked=escapeHtml(text).replace(/(\+\d[\d ]{8,16}\d)/g,m=>`<a class="rules-phone" href="https://wa.me/${m.replace(/\D/g,'')}" target="_blank" rel="noopener">${m}</a>`);
    return noteMatch?`<div class="rules-note"><b>NOTE</b>${linked}</div>`:`<div class="rules-li"><span>${linked}</span></div>`;
  }).join('');
}
/* The old ABOUT rule moved to the new ABOUT page. Three tabs are always shown, in this order. */
const RULE_TITLE_MAP={'COMMUNITY INSTRUCTIONS':'COMMUNITY RULES','IN-MATCH RULES':'IN-GAME RULES'};
function rulesForDisplay(list){
  const base=(Array.isArray(list)&&list.length?list:RULES_DEFAULT).filter(r=>r.key!=='about');
  const out=base.map(r=>({...r,title:RULE_TITLE_MAP[String(r.title||'').trim().toUpperCase()]||r.title}));
  if(!out.some(r=>r.key==='website')) out.push({...RULES_DEFAULT.find(r=>r.key==='website')});
  const order={community:0,match:1,website:2};
  return out.sort((x,y)=>(order[x.key]??9)-(order[y.key]??9));
}
function renderRulesTabs(){
  const tabs=$('rules-tabs'),body=$('rules-body'); if(!tabs||!body) return;
  const list=rulesForDisplay(state.rules);
  if(!list.some(r=>r.key===state.rulesTab)) state.rulesTab=list[0].key;
  tabs.innerHTML=list.map(r=>`<button type="button" class="rules-tab ${r.key===state.rulesTab?'active':''}" role="tab" aria-selected="${r.key===state.rulesTab}" data-rules-tab="${escapeHtml(r.key)}">${escapeHtml(r.title)}</button>`).join('');
  const cur=list.find(r=>r.key===state.rulesTab)||list[0];
  body.innerHTML=rulesBodyHtml(cur.body);
}
async function loadRules(force=false){
  let rules=force?null:cacheGet('rules',6*60*60*1000);
  if(!rules){
    try{const {data,error}=await db.rpc('get_gvg_rules');if(error)throw error;if(Array.isArray(data)&&data.length){rules=data;cacheSet('rules',rules);}}
    catch(error){console.warn('Rules could not be loaded; showing the built-in text:',error);}
  }
  state.rules=rules||RULES_DEFAULT; renderRulesTabs();
}
function renderRules(){ renderRulesTabs(); }
document.addEventListener('click',e=>{const t=e.target.closest?.('[data-rules-tab]');if(t){state.rulesTab=t.dataset.rulesTab;renderRulesTabs();}});

/* ----- Admin: Rules editor ----- */
async function loadAdminRules(){
  const box=$('rules-editor'); if(!box) return;
  let list=null;
  try{const {data,error}=await adminDb.rpc('get_gvg_rules');if(error)throw error;list=Array.isArray(data)?data:null;}
  catch(error){showStatus('rules-editor-status','error',`Could not load the rules: ${humanizeError(error)}`);}
  list=rulesForDisplay(list);
  box.innerHTML=list.map(r=>`<div class="rules-edit" data-rule-key="${escapeHtml(r.key)}"><label>BUTTON NAME<input type="text" maxlength="60" data-rule-title value="${escapeHtml(r.title)}" /></label><label>TEXT (one line = one bullet)<textarea data-rule-body maxlength="6000">${escapeHtml(r.body)}</textarea></label><div><button class="btn btn-primary btn-small" type="button" data-action="save-rule" data-key="${escapeHtml(r.key)}">SAVE THIS SECTION</button></div></div>`).join('');
}
document.addEventListener('click',async e=>{
  const b=e.target.closest?.('[data-action="save-rule"]'); if(!b) return;
  const wrap=b.closest('[data-rule-key]'); if(!wrap) return;
  clearStatus('rules-editor-status');
  try{
    b.disabled=true;
    const {error}=await adminDb.rpc('admin_save_gvg_rule',{p_key:wrap.dataset.ruleKey,p_title:wrap.querySelector('[data-rule-title]').value,p_body:wrap.querySelector('[data-rule-body]').value});
    if(error)throw error;
    cacheClear('rules');
    showStatus('rules-editor-status','ok','Saved. Guilds will see the new text the next time they open the Rules section.');
  }catch(error){showStatus('rules-editor-status','error',humanizeError(error));}
  finally{b.disabled=false;}
});

/* ===== v1.12: picture tiles for weapons, PC mode and skills =====
   The drawings below are ORIGINAL vector illustrations. To show real game pictures instead, upload files named
   desert / m1887 / m1887x / m1014 / woodpecker / pc_allow / pc_not_allow / alok / tatsuya / koda  (png, webp or jpg) into assets/FF/ -
   a picture found there automatically replaces the drawing. */
const FF_KEYS={'Desert':'desert','M1887':'m1887','M1887X':'m1887x','M1014':'m1014','Woodpecker':'woodpecker','DJ Alok':'alok','Tatsuya':'tatsuya','Koda':'koda'};
const FF_DEFS='<defs><linearGradient id="ffSteel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9eef3"/><stop offset=".45" stop-color="#9aa6b2"/><stop offset="1" stop-color="#46505b"/></linearGradient><linearGradient id="ffDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d6772"/><stop offset=".5" stop-color="#2b3138"/><stop offset="1" stop-color="#14171b"/></linearGradient><linearGradient id="ffWood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c98d4e"/><stop offset=".5" stop-color="#8a5526"/><stop offset="1" stop-color="#4d2c11"/></linearGradient><linearGradient id="ffGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#e0b23f"/><stop offset="1" stop-color="#8a6212"/></linearGradient><radialGradient id="ffGlow" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#ff5d73" stop-opacity=".55"/><stop offset="1" stop-color="#ff5d73" stop-opacity="0"/></radialGradient></defs>';
const FF_ART={
  desert:`<svg viewBox="0 0 160 100" aria-hidden="true"><ellipse cx="80" cy="92" rx="62" ry="5" fill="#000" opacity=".35"/><path d="M104 62 118 66 113 96 94 96 98 62Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.5"/><path d="M96 62h16l1 6H97Z" fill="#7b8794" opacity=".5"/><path d="M12 34h110c6 0 10 3 10 8v14c0 4-3 7-8 7H60l-8-13H12c-3 0-5-2-5-5V39c0-3 2-5 5-5Z" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.6"/><path d="M14 40h108" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/><rect x="26" y="45" width="34" height="5" rx="2" fill="#2b3138" opacity=".8"/><path d="M58 63h30c5 0 7 4 4 8-3 3-6 3-10 3H66c-6 0-10-3-8-11Z" fill="none" stroke="#0b0d10" stroke-width="3"/><path d="M130 38h12v8h-12Z" fill="#2b3138"/><circle cx="21" cy="36" r="2" fill="#0b0d10"/></svg>`,
  m1887:`<svg viewBox="0 0 160 100" aria-hidden="true"><ellipse cx="80" cy="90" rx="66" ry="5" fill="#000" opacity=".35"/><path d="M6 52c0-6 3-10 9-10l34 2v22l-30 6c-8 1-13-4-13-10Z" fill="url(#ffWood)" stroke="#2a1608" stroke-width="1.6"/><rect x="48" y="43" width="104" height="9" rx="4" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><rect x="48" y="55" width="86" height="7" rx="3" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><path d="M44 40h46l4 28H50l-6-6Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.6"/><path d="M84 62c9 0 15 4 15 11s-6 10-14 10c-7 0-9-5-9-8" fill="none" stroke="url(#ffSteel)" stroke-width="3.4"/><path d="M92 54h30l6 4H96Z" fill="url(#ffWood)" stroke="#2a1608" stroke-width="1.2"/><path d="M52 46h36" stroke="#fff" stroke-opacity=".45" stroke-width="1.4"/><circle cx="150" cy="47" r="2.4" fill="#0b0d10"/></svg>`,
  m1887x:`<svg viewBox="0 0 160 100" aria-hidden="true"><ellipse cx="80" cy="90" rx="66" ry="5" fill="#000" opacity=".35"/><path d="M6 52c0-6 3-10 9-10l34 2v22l-30 6c-8 1-13-4-13-10Z" fill="url(#ffGold)" stroke="#5a3d08" stroke-width="1.6"/><rect x="48" y="36" width="104" height="8" rx="4" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><rect x="48" y="46" width="104" height="8" rx="4" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><rect x="48" y="56" width="86" height="7" rx="3" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><path d="M44 34h46l4 34H50l-6-6Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.6"/><path d="M84 64c9 0 15 4 15 11s-6 10-14 10c-7 0-9-5-9-8" fill="none" stroke="url(#ffGold)" stroke-width="3.4"/><path d="M92 56h30l6 4H96Z" fill="url(#ffGold)" stroke="#5a3d08" stroke-width="1.2"/><path d="M52 40h36" stroke="#fff" stroke-opacity=".5" stroke-width="1.4"/><circle cx="150" cy="40" r="2.2" fill="#0b0d10"/><circle cx="150" cy="50" r="2.2" fill="#0b0d10"/></svg>`,
  m1014:`<svg viewBox="0 0 160 100" aria-hidden="true"><ellipse cx="80" cy="90" rx="66" ry="5" fill="#000" opacity=".35"/><path d="M4 46c0-5 3-8 8-8h30v24H14c-6 0-10-4-10-9Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.6"/><rect x="40" y="40" width="46" height="16" rx="4" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.6"/><rect x="84" y="43" width="68" height="8" rx="4" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><rect x="84" y="53" width="56" height="6" rx="3" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.3"/><path d="M52 56 58 82 72 82 70 56Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.5"/><path d="M92 59h30l5 5H96Z" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.2"/><path d="M44 43h38" stroke="#fff" stroke-opacity=".35" stroke-width="1.4"/><circle cx="150" cy="47" r="2.4" fill="#0b0d10"/></svg>`,
  woodpecker:`<svg viewBox="0 0 160 100" aria-hidden="true"><ellipse cx="80" cy="90" rx="68" ry="5" fill="#000" opacity=".35"/><path d="M4 50c0-5 3-8 8-8h28v22H14c-6 0-10-6-10-14Z" fill="url(#ffWood)" stroke="#2a1608" stroke-width="1.6"/><rect x="38" y="42" width="52" height="14" rx="3" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.6"/><rect x="88" y="46" width="64" height="6" rx="3" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.3"/><path d="M90 52h34l4 6H92Z" fill="url(#ffWood)" stroke="#2a1608" stroke-width="1.2"/><rect x="52" y="26" width="42" height="12" rx="6" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="1.5"/><circle cx="56" cy="32" r="5" fill="#9ccfff" opacity=".85" stroke="#0b0d10" stroke-width="1.2"/><path d="M66 38v4M82 38v4" stroke="#0b0d10" stroke-width="2"/><path d="M58 56 62 76 74 76 72 56Z" fill="url(#ffWood)" stroke="#2a1608" stroke-width="1.4"/><circle cx="154" cy="49" r="2.2" fill="#0b0d10"/></svg>`,
  alok:`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="url(#ffGlow)"/><circle cx="50" cy="50" r="38" fill="url(#ffDark)" stroke="url(#ffGold)" stroke-width="3.5"/><circle cx="50" cy="50" r="30" fill="none" stroke="#ffcf5a" stroke-opacity=".35" stroke-width="1.4" stroke-dasharray="3 4"/><path d="M33 56v-6a17 17 0 0 1 34 0v6" fill="none" stroke="url(#ffGold)" stroke-width="4.5" stroke-linecap="round"/><rect x="28" y="54" width="9" height="15" rx="4" fill="url(#ffGold)"/><rect x="63" y="54" width="9" height="15" rx="4" fill="url(#ffGold)"/><path d="M47 66V45l14-4v21" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="44" cy="66" r="3.6" fill="#fff"/><circle cx="58" cy="62" r="3.6" fill="#fff"/></svg>`,
  tatsuya:`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="url(#ffGlow)"/><circle cx="50" cy="50" r="38" fill="url(#ffDark)" stroke="#ff5d73" stroke-width="3.5"/><path d="M50 18 56 44 82 50 56 56 50 82 44 56 18 50 44 44Z" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.6"/><circle cx="50" cy="50" r="7" fill="#c4122f" stroke="#0b0d10" stroke-width="1.6"/><path d="M26 74 74 26" stroke="#fff" stroke-opacity=".55" stroke-width="2"/></svg>`,
  koda:`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" fill="url(#ffGlow)"/><path d="M50 10 84 29v42L50 90 16 71V29Z" fill="url(#ffDark)" stroke="url(#ffGold)" stroke-width="3.5" stroke-linejoin="round"/><path d="M50 22 74 36v28L50 78 26 64V36Z" fill="none" stroke="#ffcf5a" stroke-opacity=".35" stroke-width="1.4"/><path d="M38 32v36M38 50l24-18M44 46l20 22" stroke="url(#ffGold)" stroke-width="6" stroke-linecap="round" fill="none"/></svg>`,
  pc:`<svg viewBox="0 0 100 80" aria-hidden="true"><ellipse cx="50" cy="74" rx="34" ry="4" fill="#000" opacity=".35"/><rect x="12" y="6" width="76" height="46" rx="5" fill="url(#ffDark)" stroke="#0b0d10" stroke-width="2"/><rect x="17" y="11" width="66" height="36" rx="2" fill="#0e1a26"/><path d="M17 11h66v14L17 36Z" fill="#9ccfff" opacity=".16"/><path d="M40 52h20l3 10H37Z" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/><rect x="26" y="62" width="48" height="6" rx="3" fill="url(#ffSteel)" stroke="#0b0d10" stroke-width="1.4"/></svg>`
};
function ffPic(key){
  return `<span class="ff-pic"><span class="ff-art">${FF_ART[key]||FF_ART[String(key).startsWith('pc')?'pc':'']||''}</span><img class="ff-img" src="./assets/FF/${key}.png" alt="" loading="lazy" data-ff="${key}" data-i="0" onerror="ffImgFallback(this)" onload="this.parentNode.classList.add('has-img')" /></span>`;
}
window.ffImgFallback=function(img){
  const exts=['png','webp','jpg'];const i=Number(img.dataset.i||0)+1;
  if(i<exts.length){img.dataset.i=String(i);img.src=`./assets/FF/${img.dataset.ff}.${exts[i]}`;}else img.remove();
};
function ffTileInput(type,name,value,label){
  const key=FF_KEYS[value]||'';
  return `<label class="ff-tile"><input type="checkbox" name="${name}" value="${escapeHtml(value)}" />${ffPic(key)}<span class="ff-name">${escapeHtml(label||value)}</span><span class="ff-check" aria-hidden="true">✓</span></label>`;
}
function ensureFfDefs(){if(!document.getElementById('ff-defs'))document.body.insertAdjacentHTML('beforeend',`<svg id="ff-defs" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">${FF_DEFS}</svg>`);}
function renderWeaponSkillChoices(){
  ensureFfDefs();
  const wg=$('weapon-grid'), sg=$('skill-grid'), pg=$('pc-grid');
  if(wg) wg.innerHTML=ALLOWED_WEAPONS.map(x=>ffTileInput('checkbox','weapons',x)).join('');
  if(sg) sg.innerHTML=ALLOWED_SKILLS.map(x=>ffTileInput('checkbox','skills',x)).join('');
  if(pg) pg.innerHTML=[['false','PC NOT ALLOW'],['true','PC ALLOW']].map(([v,l])=>`<button type="button" class="ff-tile ff-pc" data-pc="${v}">${ffPic(v==='true'?'pc_allow':'pc_not_allow')}<span class="ff-name">${l}</span><span class="ff-check" aria-hidden="true">✓</span></button>`).join('');
  syncFfTiles();
}
function syncFfTiles(){
  document.querySelectorAll('#challenge-form .ff-tile input').forEach(i=>i.closest('.ff-tile')?.classList.toggle('selected',i.checked));
  const sel=$('challenge-pc-allowed');
  document.querySelectorAll('#pc-grid .ff-tile').forEach(t=>{const on=sel&&sel.value===t.dataset.pc;t.classList.toggle('selected',on);t.setAttribute('aria-pressed',on?'true':'false');});
}
document.addEventListener('change',e=>{if(e.target.closest?.('#challenge-form')) syncFfTiles();});
document.addEventListener('click',e=>{
  const t=e.target.closest?.('#pc-grid .ff-tile'); if(!t) return;
  const sel=$('challenge-pc-allowed'); if(sel){sel.value=t.dataset.pc;sel.dispatchEvent(new Event('change',{bubbles:true}));}
  syncFfTiles();
});
$('challenge-form')?.addEventListener('reset',()=>setTimeout(syncFfTiles,0));

function isPendingRegistrationSaved(){ try{return Boolean(localStorage.getItem('7th-universe-pending-registration-v2'));}catch{return false;} }
function savePendingRegistration(data){ try{ localStorage.setItem('7th-universe-pending-registration-v2',JSON.stringify(data)); }catch{} }
function readPendingRegistration(){ try{return JSON.parse(localStorage.getItem('7th-universe-pending-registration-v2')||'null');}catch{return null;} }
function clearPendingRegistration(){ try{localStorage.removeItem('7th-universe-pending-registration-v2');}catch{} }

function formatWeekLabel(value){
  try{return new Intl.DateTimeFormat('en-PK',{dateStyle:'medium',timeZone:TIME_ZONE}).format(new Date(value));}
  catch{return String(value||'');}
}


async function loadMyGuild(){
  if(!state.user){state.guild=null;return;}
  state.guildNetFail=false;
  const {data,error}=await db.rpc('get_my_gvg_guild');
  if(error){ console.error(error); state.guild=null; state.guildNetFail=isNetworkError(error); return; }
  state.guild=Array.isArray(data)?(data[0]||null):data;
  state.guildFetchedAt=Date.now();
}

/* ===== Ban notice shown inside Challenges and Results (reason + live countdown, or APPEAL for a permanent ban) ===== */
function guildBanInfo(){
  const g=state.guild; if(!g) return null;
  const until=g.ban_until?new Date(g.ban_until):null;
  const active=Boolean(g.is_banned&&(!until||until>new Date()));
  if(!active) return null;
  return {permanent:!until,until,reason:String(g.ban_reason||'').trim()||'Rule violation'};
}
function banCardMarkup(info){
  const clock=info.permanent
    ? `<div class="ban-perm"><div class="ban-perm-label">PERMANENT BAN</div><button type="button" class="ban-appeal" data-action="ban-appeal">APPEAL</button></div>`
    : `<div class="ban-watch" aria-label="Time left until the ban ends"><div class="ban-watch-face"><small>UNBANNED IN</small><b class="ban-clock" data-until="${info.until.toISOString()}">--:--:--</b><em class="ban-days"></em></div></div>`;
  const when=info.permanent?'':`<div class="ban-when">Ban ends on ${escapeHtml(formatDateTime(info.until.toISOString()))} Pakistan time</div>`;
  return `<div class="ban-card"><div class="ban-icon" aria-hidden="true">⛔</div><div class="ban-text"><div class="ban-title">YOUR GUILD IS BANNED</div><div class="ban-reason"><span>REASON</span>${escapeHtml(info.reason)}</div>${when}</div>${clock}</div>`;
}
let banClockTimer=null;
function tickBanClocks(){
  const clocks=document.querySelectorAll('.ban-clock');
  if(!clocks.length){clearInterval(banClockTimer);banClockTimer=null;return;}
  let expired=false;
  clocks.forEach(el=>{
    const ms=new Date(el.dataset.until).getTime()-Date.now();
    if(!(ms>0)){expired=true;return;}
    const t=Math.floor(ms/1000),d=Math.floor(t/86400),hh=Math.floor(t%86400/3600),mm=Math.floor(t%3600/60),ss=t%60;
    el.textContent=`${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}:${String(ss).padStart(2,'0')}`;
    const dd=el.parentNode.querySelector('.ban-days'); if(dd)dd.textContent=d>0?`${d} DAY${d>1?'S':''}`:'';
  });
  if(expired){clearInterval(banClockTimer);banClockTimer=null;refreshBanState();}
}
function renderBanNotices(){
  const info=guildBanInfo();
  ['challenges','results'].forEach(k=>{
    const slot=$('ban-slot-'+k),panel=$('member-section-'+k); if(!slot||!panel) return;
    panel.classList.toggle('is-banned',Boolean(info));
    slot.innerHTML=info?banCardMarkup(info):'';
  });
  if(info&&!info.permanent){tickBanClocks();clearInterval(banClockTimer);banClockTimer=setInterval(tickBanClocks,1000);}
}
async function refreshBanState(){
  try{await loadMyGuild();}catch{}
  await renderMemberIdentity();setMemberAccessGate();renderBanNotices();
}
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-action="ban-appeal"]'); if(!b) return;
  /* The APPEAL button is clickable but intentionally does nothing yet. */
  b.classList.add('pressed');setTimeout(()=>b.classList.remove('pressed'),450);
});

function guildApproved(){ return Boolean(state.guild && state.guild.approval_status==='approved' && !state.guild.is_banned && (!state.guild.ban_until || new Date(state.guild.ban_until)<=new Date())); }

async function completePendingRegistration(){
  const pending=readPendingRegistration();
  if(!pending || !state.user) return;
  if(String(pending.email||'').trim().toLowerCase()!==String(state.user.email||'').trim().toLowerCase()) return;

  try{
    const {data,error}=await db.rpc('register_gvg_guild',{
      p_guild_name:pending.guild,
      p_contact:pending.contact
    });
    if(error) throw error;

    clearPendingRegistration();
    await saveRegistrationExtras(pending.uid||'');
    state.guild=Array.isArray(data)?(data[0]||null):data;
    // Normalize the registry row once after registration; later view rendering must not repeat this fetch.
    await loadMyGuild();
    showStatus('login-status','ok','Account confirmed and guild registration has been submitted. Admin approval is required.');
  }catch(error){
    const message=String(error?.message||error||'').trim();

    /*
      A pending browser record must never keep retrying forever.
      If the account already owns a guild, or the registration is blocked,
      remove the stale pending request and let the leader see the real state.
    */
    if(/ALREADY_REGISTERED|DUPLICATE_REGISTRATION|contact number is already registered|contact.*already registered/i.test(message)){
      clearPendingRegistration();
      await loadMyGuild();
    }

    showStatus('login-status','error',/DUPLICATE_REGISTRATION|contact number is already registered|contact.*already registered/i.test(message)
      ? 'Supabase still marks this contact number as registered. Since the guild was removed, Admin must verify whether an old leader/contact link remained in the database. Creating another email will not fix this check.'
      : humanizeError(error));
  }
}

/* ===== v38: mandatory email verification code at registration ===== */
const EMAIL_CODE_REQUIRED=true; // keep true: a guild can be registered only after the emailed code is entered
let verifyCtx=null;
let registerExtras={uid:'',file:null,note:''}; // optional guild UID + logo chosen on the register form
let resendTimer=null;


/* the optional UID and logo are saved right after the guild row exists (a failure here never undoes the registration) */
async function saveRegistrationExtras(uidOverride){
  const ex=registerExtras;
  const uid=String((uidOverride!==undefined?uidOverride:ex.uid)||'').trim();
  const file=ex.file;
  registerExtras={uid:'',file:null,note:''};
  if(!uid&&!file) return;
  let logoUrl=null,note='';
  if(file){
    try{logoUrl=await uploadGuildLogo(file);}
    catch(error){console.warn('Registration logo upload failed:',error);note='Your logo could not be uploaded';}
  }
  try{
    const {data,error}=await db.rpc('set_my_gvg_registration_profile',{p_guild_uid:uid||null,p_logo_url:logoUrl});
    if(error) throw error;
    if(logoUrl&&data&&data.logo_saved===false) await removeReplacedStorageObject(logoUrl,'guild-logos');
  }catch(error){
    console.warn('Registration UID/logo could not be saved:',error);
    if(logoUrl) await removeReplacedStorageObject(logoUrl,'guild-logos');
    note=note||'Your UID / logo could not be saved';
  }
  registerExtras.note=note?` (${note}. You can add it later in Settings after approval.)`:'';
}
function takeRegNote(){const n=registerExtras.note||'';registerExtras.note='';return n;}

async function registerGuildForCurrentUser(guild,contact){
  const {data:reg,error:regError}=await db.rpc('register_gvg_guild',{p_guild_name:guild,p_contact:contact});
  if(regError) throw regError;
  clearPendingRegistration();
  await saveRegistrationExtras();
  state.guild=Array.isArray(reg)?(reg[0]||null):reg;
  await loadMyGuild();
  clearSectionCache('member:');
  openView('member');
  await refreshMember({reloadGuild:false});
  syncRegisterNav();
}
function showRegisterStep(step){
  const verify=step==='verify';
  $('register-form')?.classList.toggle('hidden',verify);
  $('verify-form')?.classList.toggle('hidden',!verify);
  document.querySelector('#register-view .login-head')?.classList.toggle('hidden',verify);
  document.querySelector('#register-view .login-brand')?.classList.toggle('hidden',verify);
}
function startResendCooldown(seconds=60){
  clearInterval(resendTimer);
  const btn=$('verify-resend');
  let left=seconds;
  const tick=()=>{
    if(!btn) return;
    if(left<=0){clearInterval(resendTimer);btn.disabled=false;btn.textContent='RESEND CODE';return;}
    btn.disabled=true;btn.textContent=`RESEND CODE (${left}s)`;left-=1;
  };
  tick();
  resendTimer=setInterval(tick,1000);
}
function startEmailVerification({email,guild='',contact=''},{resent=false}={}){
  verifyCtx={email,guild,contact};
  const label=$('verify-email'); if(label) label.textContent=email;
  const input=$('verify-code'); if(input) input.value='';
  clearStatus('verify-status');
  openView('register');
  showRegisterStep('verify');
  startResendCooldown(60);
  showStatus('verify-status','info',resent?'A new code has been sent. Enter it below.':'Code sent. Enter it below to finish your registration.');
  input?.focus();
}
function leaveEmailVerification(){
  clearInterval(resendTimer);
  verifyCtx=null;
  showRegisterStep('form');
}
async function handleVerifySubmit(e){
  e.preventDefault();
  clearStatus('verify-status');
  const ctx=verifyCtx;
  if(!ctx){showRegisterStep('form');return;}
  const token=String($('verify-code')?.value||'').replace(/\D/g,'');
  if(token.length<6){showStatus('verify-status','error','Enter the full numeric code from your email.');return;}
  let user=null;
  try{
    setBusy('verify-submit',true,'VERIFY & REGISTER');
    const {data,error}=await db.auth.verifyOtp({email:ctx.email,token,type:'signup'});
    if(error) throw error;
    user=data?.user||data?.session?.user||null;
    if(!user) throw new Error('Verification finished but no session was returned. Please login with your email and password.');
  }catch(error){
    const msg=String(error?.message||error||'');
    showStatus('verify-status','error',/expired|invalid|token|otp/i.test(msg)?'That code is wrong or has expired. Check the newest email, or tap RESEND CODE.':humanizeError(error));
    setBusy('verify-submit',false,'VERIFY & REGISTER');
    return;
  }
  // The email is verified from here on. Only now is the guild registration submitted.
  try{
    state.user=user;
    clearSectionCache('member:');
    await loadMyGuild();
    const pending=readPendingRegistration();
    const samePending=pending&&String(pending.email||'').trim().toLowerCase()===ctx.email;
    const guild=ctx.guild||(samePending?pending.guild:'');
    const contact=ctx.contact||(samePending?pending.contact:'');
    leaveEmailVerification();
    if(!state.guild&&guild&&contact){
      await registerGuildForCurrentUser(guild,contact);
      showStatus('guild-auth-status','ok','Email verified. Your guild is now pending admin approval.'+takeRegNote());
    }else{
      await enterMember({skipGuildReload:true});
    }
  }catch(error){
    showRegisterStep('form');
    showStatus('register-status','error','Your email is verified, but the guild could not be registered: '+humanizeError(error));
  }finally{
    setBusy('verify-submit',false,'VERIFY & REGISTER');
  }
}
async function handleVerifyResend(){
  const ctx=verifyCtx;
  if(!ctx) return;
  clearStatus('verify-status');
  try{
    const {error}=await db.auth.resend({type:'signup',email:ctx.email,options:{captchaToken:await getCaptchaToken('resend')}});
    if(error) throw error;
    startResendCooldown(60);
    showStatus('verify-status','ok','A new code has been sent. Use the newest email only.');
  }catch(error){
    showStatus('verify-status','error',humanizeError(error));
  }
}

/* v54: login calls are repeated (with a fresh security-check token each time) when the network drops or the security check hiccups. */
async function authRetry(makeCall,statusId){
  const waits=[900,2200];
  for(let i=0;;i++){
    let res;
    try{res=await makeCall();}catch(error){res={data:null,error};}
    const err=res&&res.error;
    if(!err)return res;
    const net=isNetworkError(err);
    const cap=/captcha/i.test(String(err.message||''))&&i===0&&lastCaptchaError!=='script-blocked'&&!CAPTCHA_CONFIG_ERRORS.test(lastCaptchaError);
    if(!(net||cap)||i>=waits.length)return res;
    if(statusId)showStatus(statusId,'info',net?`Network is slow. Trying again (${i+2}/${waits.length+1})...`:'Security check is slow. Trying again...');
    await sbSleep(waits[i]);
  }
}
/* ===== v56: one device at a time =====
   After a password login the website asks the database to delete every OTHER login session of the account
   (claim_my_gvg_session). Every phone then asks every ~25 seconds whether its own session still exists
   (get_my_gvg_session_ok); when it does not, that phone logs out and says why. */
async function claimSingleSession(){
  for(let i=0;i<3;i++){
    try{
      const {error}=await db.rpc('claim_my_gvg_session');
      if(!error) return true;
      if(!isNetworkError(error)){console.warn('Could not claim the session:',error.message);return false;}
    }catch(error){console.warn('Could not claim the session:',error);}
    await sbSleep(600*(i+1));
  }
  return false;
}
let kickingOut=false;
async function handleKickedOut(){
  if(kickingOut||!state.user) return;
  kickingOut=true;
  try{await db.auth.signOut({scope:'local'});}catch(error){console.warn(error);}
  state.user=null;state.guild=null;
  try{clearSectionCache('member:');syncRegisterNav();openView('public');}catch{}
  setTimeout(()=>{showStatus('login-status','info','You were logged out because this account was opened on another device. Login again to use it here.');kickingOut=false;},350);
}
async function checkSingleSession(){
  if(!state.user||document.hidden||kickingOut) return;
  try{
    const {data,error}=await db.rpc('get_my_gvg_session_ok');
    if(error||data!==false) return;      // network trouble or an old database: never log anybody out by mistake
    await handleKickedOut();
  }catch{}
}
async function handleLogin(e){
  e.preventDefault();
  clearStatus('login-status');

  const email=$('login-email').value.trim().toLowerCase();
  const password=$('login-password').value;

  if(!email||!password){
    showStatus('login-status','error','Email and password are required.');
    return;
  }

  try{
    setBusy('login-form',true,'LOGIN TO GVG');

    const {data,error}=await authRetry(async()=>db.auth.signInWithPassword({email,password,options:{captchaToken:await getCaptchaToken('login')}}),'login-status');
    if(error) throw error;

    state.user=data.user;
    stopSessionWatcher();
    await claimSingleSession();            // this device is now the only one logged in
    clearSectionCache('member:');
    await loadMyGuild();
    if(state.guildNetFail) throw new Error('Failed to fetch');
    await completePendingRegistration();
    await enterMember({skipGuildReload:true});
  }catch(error){
    if(/email not confirmed|email_not_confirmed/i.test(String(error?.message||error?.code||error||''))){
      const pending=readPendingRegistration();
      const same=pending&&String(pending.email||'').trim().toLowerCase()===email;
      try{await db.auth.resend({type:'signup',email,options:{captchaToken:await getCaptchaToken('resend')}});}catch(resendError){console.warn('Could not resend the code:',resendError);}
      startEmailVerification({email,guild:same?pending.guild:'',contact:same?pending.contact:''},{resent:true});
    }else{
      showStatus('login-status','error',humanizeError(error));
    }
  }finally{
    setBusy('login-form',false,'LOGIN TO GVG');
  }
}

async function handleRegister(e){
  e.preventDefault();
  clearStatus('register-status');

  const guild=$('register-guild').value.trim().replace(/\s+/g,' ');
  const contact=$('register-contact').value.trim();
  const email=$('register-email').value.trim().toLowerCase();
  const password=$('register-password').value;
  const passwordConfirm=$('register-password-confirm').value;

  if(guild&&!isSimpleGuildName(guild)){
    showStatus('register-status','error',SIMPLE_GUILD_NAME_MESSAGE);
    return;
  }

  if(!guild||!contact||!email||!password||!passwordConfirm){
    showStatus('register-status','error','Guild name, contact, email, password and confirm password are required.');
    return;
  }

  if(password.length<8){
    showStatus('register-status','error','Password must be at least 8 characters.');
    return;
  }

  if(password!==passwordConfirm){
    showStatus('register-status','error','Passwords do not match.');
    return;
  }

  // optional guild UID + logo
  const regUid=String($('register-uid')?.value||'').trim();
  const regLogo=$('register-logo')?.files?.[0]||null;
  if(regUid.length>40){showStatus('register-status','error','Guild UID can be at most 40 characters.');return;}
  if(regLogo){
    if(!['image/jpeg','image/png','image/webp'].includes(regLogo.type)){showStatus('register-status','error','Use a JPG, PNG or WEBP image for the guild logo, or leave it empty.');return;}
    if(regLogo.size>2*1024*1024){showStatus('register-status','error','Guild logo must be 2 MB or smaller.');return;}
  }
  registerExtras={uid:regUid,file:regLogo,note:''};

  const registerWithCurrentUser = () => registerGuildForCurrentUser(guild,contact);

  try{
    setBusy('register-form',true,'CREATE ACCOUNT');

    /*
      Case 1: the browser already has a session for this exact email.
      If its guild was removed, loadMyGuild() returns null, so the same Auth
      account can immediately create a fresh guild_registry row.
    */
    const {data:sessionData}=await db.auth.getSession();
    const currentSession=sessionData?.session;

    if(currentSession?.user){
      const sessionEmail=String(currentSession.user.email||'').trim().toLowerCase();

      if(sessionEmail!==email){
        await db.auth.signOut();
        state.user=null;
        state.guild=null;
      }else{
        state.user=currentSession.user;
        await loadMyGuild();

        if(state.guild){
          showStatus('register-status','error','This account already has an active guild registration. Login with that account or use a different leader account.');
          return;
        }

        await registerWithCurrentUser();
        showStatus('guild-auth-status','ok','Guild registered successfully. Your guild is now pending admin approval.'+takeRegNote());
        return;
      }
    }

    /*
      Case 2: no matching session.
      Try the entered credentials first. If they work, reuse the existing
      Auth account. This is the normal path for a previously removed guild.
    */
    const loginResult=await db.auth.signInWithPassword({email,password,options:{captchaToken:await getCaptchaToken('register')}});

    if(!loginResult.error){
      state.user=loginResult.data.user;
      await claimSingleSession();
      await loadMyGuild();

      if(state.guild){
        showStatus('register-status','error','This account already has an active guild registration. Login with that account or use a different leader account.');
        await db.auth.signOut();
        state.user=null;
        state.guild=null;
        return;
      }

      await registerWithCurrentUser();
      showStatus('guild-auth-status','ok','Guild registered successfully. Your guild is now pending admin approval.'+takeRegNote());
      return;
    }

    /*
      Case 3: credentials did not authenticate.
      Only now do we attempt signUp for a genuinely new account.
      If Supabase says the email already exists, show a clear Auth-account
      message — NEVER call it an already-registered guild.
    */
    const {data,error}=await db.auth.signUp({
      email,
      password,
      options:{data:{account_type:'guild'},captchaToken:await getCaptchaToken('register')}
    });

    if(error){
      const signupMessage=String(error?.message||error||'').trim();
      if(/already registered|user already exists|already been registered/i.test(signupMessage)){
        showStatus(
          'register-status',
          'error',
          'THIS EMAIL ALREADY HAS AN ACCOUNT. Login with the correct password, or use FORGOT PASSWORD. Your guild is not marked as registered by this message.'
        );
        return;
      }
      throw error;
    }

    savePendingRegistration({guild,contact,email,uid:regUid});

    if(data.session){
      // Supabase returned a session straight away, which means "Confirm email" is switched off on the server.
      if(EMAIL_CODE_REQUIRED){
        try{await db.auth.signOut();}catch{}
        state.user=null;
        state.guild=null;
        showStatus('register-status','error','Email verification is not switched on yet. Please contact the 7TH UNIVERSE admin.');
        return;
      }
      state.user=data.user;
      await registerWithCurrentUser();
      showStatus('guild-auth-status','ok','Guild registered successfully. Your guild is now pending admin approval.'+takeRegNote());
    }else{
      // The verification code has been emailed. The guild is registered only after the correct code is entered.
      startEmailVerification({email,guild,contact});
    }
  }catch(error){
    const message=String(error?.message||error||'').trim();

    if(/DUPLICATE_REGISTRATION|contact number is already registered|contact.*already registered/i.test(message)){
      clearPendingRegistration();
      showStatus('register-status','error','Supabase still marks this contact number as registered. Since the guild was removed, Admin must verify whether an old leader/contact link remained in the database. Creating another email will not fix this check.');
    }else if(/invalid login credentials/i.test(message)){
      showStatus(
        'register-status',
        'error',
        'We could not sign in with this password. If this email is already yours, use the correct password or FORGOT PASSWORD. Otherwise, check the email and try again.'
      );
    }else{
      showStatus('register-status','error',humanizeError(error));
    }
  }finally{
    setBusy('register-form',false,'CREATE ACCOUNT');
  }
}
async function handleForgot(){
  clearStatus('login-status');

  const email=$('login-email').value.trim().toLowerCase();
  if(!email){
    showStatus('login-status','error','Enter your account email first.');
    return;
  }

  try{
    setBusy('forgot-password',true,'SENDING...');
    const redirectTo=`${window.location.origin}${window.location.pathname}`;
    const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo,captchaToken:await getCaptchaToken('login')});
    if(error) throw error;

    showStatus(
      'login-status',
      'ok',
      'Password reset email requested. Check your inbox and spam folder, then open the reset link.'
    );
  }catch(error){
    showStatus('login-status','error',humanizeError(error));
  }finally{
    setBusy('forgot-password',false,'FORGOT PASSWORD?');
  }
}

async function handleUpdatePassword(event){
  event.preventDefault();
  clearStatus('recovery-status');

  const password=$('recovery-password').value;
  const confirm=$('recovery-password-confirm').value;

  if(password.length<8){
    showStatus('recovery-status','error','Password must be at least 8 characters.');
    return;
  }

  if(password!==confirm){
    showStatus('recovery-status','error','Passwords do not match.');
    return;
  }

  try{
    const {error}=await db.auth.updateUser({password});
    if(error) throw error;

    showStatus(
      'recovery-status',
      'ok',
      'Password updated successfully. You can now login with your new password.'
    );

    setTimeout(async()=>{
      try{await db.auth.signOut();}catch{}
      $('password-recovery-backdrop')?.classList.remove('open');
      $('password-recovery-form')?.reset();
      openView('public');
    },1100);
  }catch(error){
    showStatus('recovery-status','error',humanizeError(error));
  }
}

async function renderMemberIdentity(){
  const info=$('member-identity'), badge=$('member-status-badge'); if(!info||!badge)return;
  if(state.guest){info.textContent=`GUEST VIEW • ${state.guest.guild_name} • READ ONLY`;badge.className='badge badge-gold';badge.textContent='GUEST';return;}
  if(!state.user){info.textContent='Not logged in';badge.className='badge badge-red';badge.textContent='LOGOUT';return;}
  const g=state.guild;
  if(!g){info.textContent=`${state.user.email} • No guild registration yet`;badge.className='badge badge-gold';badge.textContent='NOT REGISTERED';return;}
  info.textContent=`${g.guild_name} • ${formatContact(g.contact)} • ${state.user.email}`;
  if(g.is_banned || (g.ban_until && new Date(g.ban_until)>new Date())){badge.className='badge badge-red';badge.textContent='BANNED';return;}
  badge.className=g.approval_status==='approved'?'badge badge-green':'badge badge-gold'; badge.textContent=String(g.approval_status||'').toUpperCase();
}

async function loadRegisteredGuilds(){
  const target=$('registered-guild-list');
  const countBadge=$('registered-guild-count');
  if(!target) return;
  target.innerHTML='<tr><td colspan="4">Loading registered guilds...</td></tr>';
  try{
    await ensureGroupGuilds();
    const {data,error}=await db.rpc('get_gvg_registered_guilds');
    if(error) throw error;
    state.registeredGuilds=Array.isArray(data)?data:[];
    state.registeredGuildsLoaded=true;
    if(countBadge) countBadge.textContent=`${state.registeredGuilds.length} GUILDS`;
    target.innerHTML=state.registeredGuilds.length
      ? state.registeredGuilds.map((g,i)=>{
          const banned=Boolean(g.is_banned);
          const status=banned?'BANNED':String(g.approval_status||'').toUpperCase();
          const cls=banned?'registered-status-banned':g.approval_status==='approved'?'registered-status-approved':g.approval_status==='pending'?'registered-status-pending':'registered-status-rejected';
          return `<tr><td class="pos">${escapeHtml(g.rank_no||i+1)}</td><td><div class="registered-guild-name">${escapeHtml(g.guild_name)}${groupIcon(g.guild_name)}</div></td><td class="registered-guild-leaders">${escapeHtml(g.leader_count||0)}</td><td><span class="registered-status ${cls}">${escapeHtml(status)}</span></td></tr>`;
        }).join('')
      : '<tr><td colspan="4">No registered guilds yet.</td></tr>';
  }catch(error){
    console.error('Registered guild load failed:',error);
    target.innerHTML='<tr><td colspan="4">Could not load registered guilds.</td></tr>';
    if(countBadge) countBadge.textContent='ERROR';
  }
}

async function loadLiveChallenges(){
  try{
    let res=await db.rpc('get_gvg_live_challenges_v2');
    // Older database without the v2 function: fall back so the site keeps working until the SQL file is run.
    if(res.error&&/could not find the function|does not exist|PGRST202|42883/i.test(String(res.error.message||res.error.code||res.error))){
      res=await db.rpc('get_gvg_live_challenges');
    }
    if(res.error) throw res.error;
    await ensureGroupGuilds();
    state.challenges=res.data||[];
    renderChallenges();
    fillResultChallenges();
    loadChallengeTitles();
  }catch(error){
    console.error(error);
    const msg='<div class="empty">Could not load live challenges.</div>';
    const a=$('live-challenge-list'),b=$('my-challenge-list');
    if(a) a.innerHTML=msg;
    if(b) b.innerHTML=msg;
  }
}

/* v48.1: the challenger's title shows inside the challenge card. The titles come from get_gvg_badges_v2, the same cached
   call (15 minutes) that Guild Profiles and the badge announcements already use, so this adds no extra load. */
let challengeTitlesBusy=false;
async function loadChallengeTitles(){
  if(challengeTitlesBusy||state.guest) return;
  challengeTitlesBusy=true;
  try{
    const had=Boolean(state.badgeByGuild&&state.badgeByGuild.size);
    const res=await readRpc('get_gvg_badges_v2');
    if(!res||res.error||!res.data) return;
    applyBadgeData(res.data);
    if(!had) renderChallenges(); // first time: draw the cards again, now with titles
  }catch(error){console.warn('Challenge titles could not load:',error);}
  finally{challengeTitlesBusy=false;}
}

function challengeStatusLabel(status){
  if(status==='result_pending') return 'RESULT PENDING';
  if(status==='completed') return 'COMPLETED';
  if(status==='cancelled') return 'CANCELLED';
  return 'OPEN';
}

function isMyGuildName(name){
  return Boolean(state.guild?.guild_name)&&normalizeGuild(name)===normalizeGuild(state.guild.guild_name);
}
function challengeWhatsAppText(c){
  const me=state.guild?.guild_name||'my guild';
  const weapons=(c.weapons||[]).join(', ')||'any';
  const pc=typeof c.pc_allowed==='boolean'?(c.pc_allowed?'PC allowed':'PC not allowed'):'';
  const skills=(c.active_skills||[]).length?(c.active_skills||[]).join(', '):'no active skills';
  return `Hello! I am the leader of ${me} (7TH UNIVERSE GVG). We accept your challenge ${c.challenge_code||''} at ${formatTime(c.match_time)}.\nWeapons: ${weapons}${pc?`\n${pc}`:''}\nActive skills: ${skills}\nPlease confirm the match.`;
}
function challengeCardHtml(c){
  const status=String(c.status||'open'),open=status==='open',mine=isMyGuildName(c.guild_name);
  const weapons=c.weapons||[],skills=c.active_skills||[];
  const hasPc=typeof c.pc_allowed==='boolean';
  const wa=(!mine&&open)?waLink(c.contact_number,challengeWhatsAppText(c)):'';
  const opponent=c.opponent_guild_name?escapeHtml(c.opponent_guild_name):'OPEN SLOT';
  const chInfo=guildBadgeInfo({guild_name:c.guild_name}),chTitle=chInfo&&chInfo.title?titleChipMarkup(chInfo.title):''; // v48.1: the challenger's title (champion / rank)
  const badgeCls=status==='open'?'badge-blue':status==='result_pending'?'badge-gold':'badge-green';
  let actions='';
  if(wa) actions+=`<a class="wa-btn" href="${wa}" target="_blank" rel="noopener noreferrer" aria-label="Chat with ${escapeHtml(c.guild_name)} on WhatsApp">${WA_ICON}<span class="wa-txt"><b>CHAT ON WHATSAPP</b><small>${escapeHtml(formatContact(c.contact_number))}</small></span></a>`;
  else if(open&&!mine&&c.contact_number) actions+=`<span class="ch-contact">${escapeHtml(formatContact(c.contact_number))}</span>`;
  if(mine) actions+=`<span class="ch-note">YOUR CHALLENGE &bull; GUILDS CONTACT YOU ON WHATSAPP</span>`;
  if(open) actions+=`<button class="btn btn-ghost btn-small" type="button" data-action="result-from-challenge" data-id="${escapeHtml(c.id)}">SUBMIT RESULT</button>`;
  else actions+=`<span class="ch-note">${status==='result_pending'?'RESULT UNDER ADMIN REVIEW':'RESULT COMPLETED'}</span>`;
  return `<article class="challenge-card" data-rt="${Number(guildBadgeInfo({guild_name:c.guild_name})?.rt)||0}" data-state="${escapeHtml(status)}"${mine?' data-mine="1"':''}>
    ${gvgFrame(c.guild_name)}<header class="ch-top"><span class="ch-code">${escapeHtml(c.challenge_code||'CHALLENGE')}</span><span class="badge ${badgeCls}">${escapeHtml(challengeStatusLabel(status))}</span></header>
    <div class="ch-versus">
      <div class="ch-side"><small>CHALLENGER</small><strong>${escapeHtml(c.guild_name)}${groupIcon(c.guild_name)}</strong>${chTitle?`<div class="ch-title">${chTitle}</div>`:''}</div>
      <div class="ch-vs">VS</div>
      <div class="ch-side ch-side-b${c.opponent_guild_name?'':' is-open'}"><small>OPPONENT</small><strong>${opponent}${c.opponent_guild_name?groupIcon(c.opponent_guild_name):''}</strong></div>
    </div>
    <dl class="ch-rules">
      <div class="ch-rule"><dt>MATCH TIME</dt><dd class="ch-time">${escapeHtml(formatTime(c.match_time))}</dd></div>
      ${hasPc?`<div class="ch-rule"><dt>PC MODE</dt><dd><span class="pc-chip ${c.pc_allowed?'is-allowed':'is-blocked'}">${c.pc_allowed?'PC ALLOWED':'PC NOT ALLOWED'}</span></dd></div>`:''}
      <div class="ch-rule ch-rule-wide"><dt>WEAPONS ALLOWED</dt><dd class="pill-wrap">${weapons.length?weapons.map(x=>`<span class="pill">${escapeHtml(x)}</span>`).join(''):'<span class="pill pill-muted">ANY</span>'}</dd></div>
      <div class="ch-rule ch-rule-wide"><dt>ACTIVE SKILLS</dt><dd class="pill-wrap">${skills.length?skills.map(x=>`<span class="pill pill-skill">${escapeHtml(x)}</span>`).join(''):'<span class="pill pill-muted">NO ACTIVE SKILLS</span>'}</dd></div>
    </dl>
    <footer class="ch-actions">${actions}</footer>
  </article>`;
}
/* ===== small WhatsApp icon on guilds whose leader number is in the GVG WhatsApp group =====
   The list comes from get_gvg_group_guilds (names only, never numbers) and is cached for 10 minutes.
   If the database function is missing or the bridge list is old, no icon is shown (never a wrong one). */
const GROUP_ICON='<span class="wa-in" title="In the GVG WhatsApp group" aria-label="In the GVG WhatsApp group">'+WA_ICON+'</span>';
async function ensureGroupGuilds(force=false){
  if(!state.user||state.guest) return;
  if(!force&&state.groupGuildsAt&&Date.now()-state.groupGuildsAt<10*60*1000) return;
  state.groupGuildsAt=Date.now(); // also on failure, so a missing function is not asked again and again
  try{
    const {data,error}=await db.rpc('get_gvg_group_guilds');
    if(error) throw error;
    state.groupGuilds=new Set((Array.isArray(data)?data:[]).map(normalizeGuild));
  }catch{ if(!state.groupGuilds) state.groupGuilds=new Set(); }
}
function groupIcon(name){return state.groupGuilds&&state.groupGuilds.has(normalizeGuild(name))?GROUP_ICON:'';}

/* ===== v50: the link in the WhatsApp group  <site>/?c=CHALLENGE-CODE  =====
   The group message shows this link instead of the leader's phone number.
   - registered guild leader, logged in  -> sent straight to the challenger's WhatsApp chat
   - anybody else                        -> "REGISTER ON WEBSITE FOR ACCEPTING CHALLENGES"
   So people who are not registered on the website can not message the challenger. */
const LINK_KEY='gvg_challenge_link';
function linkStoreCode(code){try{sessionStorage.setItem(LINK_KEY,code);}catch{}}
function linkTakeCode(){try{return sessionStorage.getItem(LINK_KEY)||'';}catch{return '';}}
function linkClearCode(){try{sessionStorage.removeItem(LINK_KEY);}catch{}}
function linkBootCode(){
  // reads ?c=CODE (or #accept=CODE) once, remembers it for the login step and cleans the address bar
  let code='';
  try{
    const u=new URL(location.href);
    code=(u.searchParams.get('c')||'').trim();
    if(!code){const m=/^#accept=([A-Za-z0-9-]+)$/.exec(location.hash||'');if(m)code=m[1];}
    if(u.searchParams.has('c')||/^#accept=/.test(location.hash||'')){u.searchParams.delete('c');history.replaceState(null,'',u.pathname+(u.search||''));}
  }catch{}
  code=code.toUpperCase();
  if(/^[A-Z0-9-]{6,40}$/.test(code)) linkStoreCode(code);
  return /^[A-Z0-9-]{6,40}$/.test(code)?code:linkTakeCode();
}
function linkShell(inner){
  return `<div class="modal-head"><div><div class="kicker">7TH UNIVERSE GVG</div><h3>CHALLENGE CHAT</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div>${inner}`;
}
function linkBanner(kind,title,text){return `<div class="acc-banner ${kind}"><b>${escapeHtml(title)}</b>${text?`<span>${escapeHtml(text)}</span>`:''}</div>`;}
function showRegisterGate(){
  openModal(linkShell(
    linkBanner('is-open','REGISTER ON WEBSITE FOR ACCEPTING CHALLENGES','Only guild leaders registered on this website can chat with the challenger. Already registered? Login and you will be taken to WhatsApp automatically.')+
    `<div class="center-actions"><button class="btn btn-primary" type="button" data-action="link-go-register">REGISTER GUILD</button><button class="btn btn-ghost" type="button" data-action="link-go-login">LOGIN</button></div>`));
}
function linkGoLogin(){closeModal();if(state.guest){handleLogout();return;}openView('public');}
function linkGoRegister(){closeModal();if(state.guest){handleLogout().then(()=>$('nav-register')?.click());return;}$('nav-register')?.click();}
async function openChallengeLink(rawCode){
  const code=String(rawCode||'').trim().toUpperCase();
  if(!code) return;
  if(!state.user||state.guest){linkStoreCode(code);showRegisterGate();return;}
  openModal(linkShell('<div class="empty">Opening challenge...</div>'));
  try{
    // the same live-challenge list the Challenges section uses (it already carries the leader's contact for members)
    const missingFn=r=>Boolean(r&&r.error&&/could not find the function|does not exist|PGRST202|42883/i.test(String(r.error.message||r.error.code||r.error)));
    let res=await db.rpc('get_gvg_live_challenges_v2');
    if(missingFn(res)) res=await db.rpc('get_gvg_live_challenges');
    if(res.error) throw res.error;
    const list=Array.isArray(res.data)?res.data:[];
    const c=list.find(x=>String(x.challenge_code||'').toUpperCase()===code);
    if(!c){openModal(linkShell(linkBanner('is-bad','CHALLENGE NOT FOUND OR EXPIRED','Challenges end at the 10:00 AM daily reset (Pakistan time). Check the live Challenges section for open challenges.')));return;}
    if(isMyGuildName(c.guild_name)){openModal(linkShell(linkBanner('is-warn','THIS IS YOUR OWN CHALLENGE','Other registered guilds will message you on WhatsApp.')));return;}
    if(String(c.status||'open')!=='open'){openModal(linkShell(linkBanner('is-warn','CHALLENGE CLOSED','A result was already submitted for this challenge.')));return;}
    const wa=waLink(c.contact_number,challengeWhatsAppText(c));
    if(!wa){openModal(linkShell(linkBanner('is-bad','NO CONTACT NUMBER','This challenge has no contact number.')));return;}
    const weapons=c.weapons||[];
    openModal(linkShell(
      linkBanner('is-ok','OPENING WHATSAPP...','You are registered, so you can chat with this guild leader. If WhatsApp does not open, tap the button.')+
      `<div class="acc-code">${escapeHtml(c.challenge_code||code)}</div>
      <div class="ch-versus"><div class="ch-side"><small>CHALLENGER</small><strong>${escapeHtml(c.guild_name||'')}${groupIcon(c.guild_name)}</strong></div><div class="ch-vs">VS</div><div class="ch-side ch-side-b is-open"><small>OPPONENT</small><strong>OPEN SLOT</strong></div></div>
      <div class="pill-wrap" style="margin:6px 0 12px"><span class="pill">${escapeHtml(formatTime(c.match_time))}</span>${weapons.map(x=>`<span class="pill">${escapeHtml(x)}</span>`).join('')}</div>
      <div class="center-actions"><a class="wa-btn" href="${wa}" target="_blank" rel="noopener noreferrer">${WA_ICON}<span class="wa-txt"><b>CHAT ON WHATSAPP</b><small>${escapeHtml(formatContact(c.contact_number))}</small></span></a></div>`));
    setTimeout(()=>{try{location.href=wa;}catch{}},600);
  }catch(error){
    openModal(linkShell(`<div class="status show error">${escapeHtml(humanizeError(error))}</div>`));
  }
}
function maybeOpenPendingChallengeLink(){
  const code=linkTakeCode();
  if(!code||!state.user||state.guest) return;
  linkClearCode();
  setTimeout(()=>openChallengeLink(code),250);
}

function renderChallenges(){
  const live=$('live-challenge-list'),mineBox=$('my-challenge-list');
  const rank={open:0,result_pending:1,completed:2};
  const all=[...state.challenges].sort((a,b)=>(rank[a.status]??3)-(rank[b.status]??3));
  const openCount=all.filter(c=>String(c.status||'open')==='open').length;
  const badge=$('live-challenge-count'); if(badge) badge.textContent=openCount?`${openCount} OPEN`:'NO OPEN';
  if(live) live.innerHTML=all.length?all.map(challengeCardHtml).join(''):'<div class="empty">No challenges are live right now. Post one from MY CHALLENGE.</div>';
  if(mineBox){
    const mine=all.filter(c=>isMyGuildName(c.guild_name));
    mineBox.innerHTML=mine.length?mine.map(challengeCardHtml).join(''):'<div class="empty">You have not posted a challenge in the current daily cycle.</div>';
  }
}
function setChallengeView(view){
  const mine=view==='mine';
  state.challengeView=mine?'mine':'live';
  $('challenge-view-live')?.classList.toggle('hidden',mine);
  $('challenge-view-mine')?.classList.toggle('hidden',!mine);
  document.querySelectorAll('[data-challenge-view]').forEach(b=>{const on=b.dataset.challengeView===state.challengeView;b.classList.toggle('active',on);b.setAttribute('aria-selected',on?'true':'false');});
}
function setResultView(view){
  const mine=view==='mine';
  state.resultView=mine?'mine':'live';
  $('result-view-live')?.classList.toggle('hidden',mine);
  $('result-view-mine')?.classList.toggle('hidden',!mine);
  document.querySelectorAll('[data-result-view]').forEach(b=>{const on=b.dataset.resultView===state.resultView;b.classList.toggle('active',on);b.setAttribute('aria-selected',on?'true':'false');});
}

let guildSearchSerial = 0;

async function searchGuildSuggestions(query){
  const q=String(query||'').trim();
  // Start live guild lookup after the first two typed characters.
  if(q.length < 2) return [];
  const serial=++guildSearchSerial;
  const localMatches=()=>getResultGuildNames().filter(name=>normalizeGuild(name).includes(normalizeGuild(q)));
  let remoteNames=[];
  try{
    const {data,error}=await db.rpc('search_gvg_guilds',{p_query:q});
    if(error) throw error;
    remoteNames=(data||[]).map(row=>String(row.guild_name||'').trim()).filter(Boolean);
  }catch(error){
    console.error('Guild autocomplete search failed; using cached guild sources:',error);
  }
  if(serial!==guildSearchSerial) return [];
  const unique=new Map();
  // Prefer the backend's ordering, then add matching names from the already-loaded directory/profile/results cache.
  [...remoteNames,...localMatches()].forEach(name=>{
    const clean=String(name||'').trim();
    const key=normalizeGuild(clean);
    if(key&&!unique.has(key))unique.set(key,clean);
  });
  return [...unique.values()].sort((a,b)=>{
    const aa=normalizeGuild(a),bb=normalizeGuild(b),needle=normalizeGuild(q);
    const aStarts=aa.startsWith(needle)?0:1,bStarts=bb.startsWith(needle)?0:1;
    return aStarts-bStarts||aa.localeCompare(bb);
  }).slice(0,10);
}
async function loadGuildOptions(){
  const registryPromise=state.registeredGuildsLoaded
    ? Promise.resolve({data:state.registeredGuilds,error:null})
    : Promise.resolve(db.rpc('get_gvg_registered_guilds')).catch(error=>({data:null,error}));
  const [optionsResult,registryResult]=await Promise.all([
    Promise.resolve(db.rpc('get_gvg_guild_options')).catch(error=>({data:null,error})),
    registryPromise
  ]);
  if(optionsResult.error){
    console.error('Guild options load failed:',optionsResult.error);
    state.guildOptions=[];
  }else state.guildOptions=Array.isArray(optionsResult.data)?optionsResult.data:[];
  if(!registryResult.error&&Array.isArray(registryResult.data)){state.registeredGuilds=registryResult.data;state.registeredGuildsLoaded=true;}
  fillResultGuilds();
}

function getResultGuildNames(){
  const names=[
    ...state.guildOptions.map(g=>g.guild_name),
    ...state.registeredGuilds.map(g=>g.guild_name),
    ...state.guildProfiles.map(g=>g.guild_name),
    ...state.guilds.map(g=>g.guild_name),
    ...state.moderatorGuilds.map(g=>g.guild_name),
    ...state.challenges.map(c=>c.guild_name),
    ...state.results.flatMap(r=>[r.winner_guild,r.loser_guild]),
    state.guild?.guild_name
  ];
  const seen=new Set();
  return names.map(x=>String(x||'').trim()).filter(x=>{
    const key=normalizeGuild(x);
    if(!key||seen.has(key)) return false;
    seen.add(key); return true;
  }).sort((a,b)=>a.localeCompare(b));
}

function paintGuildSuggestions(list,names){
  if(!list) return;
  const clean=[...new Set((names||[]).map(x=>String(x||'').trim()).filter(Boolean))].slice(0,10);
  if(!clean.length){
    list.classList.remove('open');
    list.innerHTML='';
    return;
  }
  list.innerHTML=clean.map(name=>`<button class="autocomplete-item" type="button" data-suggestion-value="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('');
  list.classList.add('open');
}

function renderGuildSuggestions(input,list){
  if(!input||!list) return;
  const q=input.value.trim();
  if(q.length<2){
    list.classList.remove('open');
    list.innerHTML='';
    return;
  }
  clearTimeout(input._gvgSuggestTimer);
  input._gvgSuggestTimer=setTimeout(async()=>{
    const value=input.value.trim();
    if(!value) return;
    const names=await searchGuildSuggestions(value);
    if(input.value.trim()!==value) return;
    paintGuildSuggestions(list,names);
  },80);
}

function setupGuildAutocomplete(inputId,listId){
  const input=$(inputId),list=$(listId);
  if(!input||!list||input.dataset.autocompleteReady==='1') return;
  input.dataset.autocompleteReady='1';
  input.addEventListener('input',()=>renderGuildSuggestions(input,list));
  input.addEventListener('focus',()=>renderGuildSuggestions(input,list));
  list.addEventListener('pointerdown',e=>{
    const item=e.target.closest('[data-suggestion-value]');
    if(!item) return;
    e.preventDefault();
    input.value=item.dataset.suggestionValue||'';
    list.classList.remove('open');
    list.innerHTML='';
  });
  document.addEventListener('pointerdown',e=>{
    if(!input.parentElement.contains(e.target)){
      list.classList.remove('open');
    }
  });
}

function fillResultChallenges(){
  const sel=$('result-challenge');
  if(!sel) return;

  const current=sel.value;
  const openChallenges=state.challenges.filter(c=>String(c.status||'open')==='open');

  sel.innerHTML='<option value="">Select an active challenge</option>'+
    openChallenges.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.guild_name)} • ${escapeHtml(formatTime(c.match_time))}</option>`).join('');

  if(openChallenges.some(c=>c.id===current)) sel.value=current;
}
function fillResultGuilds(){
  setupGuildAutocomplete('result-winner','result-winner-suggestions');
  setupGuildAutocomplete('result-loser','result-loser-suggestions');
}
function selectChallengeForResult(id){
  const c=state.challenges.find(x=>x.id===id);
  if(!c)return;
  openMemberSection('results');
  setResultView('mine');
  const sel=$('result-challenge');
  if(sel)sel.value=id;
  const challenger=String(c.guild_name||'').trim();
  const winnerInput=$('result-winner');
  const loserInput=$('result-loser');
  if(winnerInput)winnerInput.value=challenger;
  if(loserInput)loserInput.value='';
  setTimeout(()=>$('result-form')?.scrollIntoView({behavior:'smooth',block:'center'}),120);
}

async function uploadResultImages(files){
  if(files.length!==1)throw new Error('Exactly 1 result proof image is required.');
  if(!state.user)throw new Error('LOGIN_REQUIRED: Login required.');
  const urls=[];
  for(const file of files){
    if(file.size>MAX_IMAGE_SIZE)throw new Error('Each image must be 5 MB or smaller.');
    if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Only JPG, PNG and WEBP images are allowed.');
    const optimized=await compressImageForStorage(file,{maxDimension:1800,targetBytes:1200*1024,qualities:[0.86,0.80,0.74]});
    const ext=getUploadImageExtension(optimized);
    const path=`results/${state.user.id}/${crypto.randomUUID()}.${ext}`;
    const {error}=await db.storage.from(IMAGE_BUCKET).upload(path,optimized,{
      upsert:false,
      contentType:optimized.type||file.type,
      cacheControl:'31536000'
    });
    if(error)throw error;
    const {data}=db.storage.from(IMAGE_BUCKET).getPublicUrl(path);
    if(data?.publicUrl)urls.push(data.publicUrl);
  }
  return urls;
}

async function handleChallengeSubmit(e){
  e.preventDefault();clearStatus('challenge-status');if(!guildApproved())return showStatus('challenge-status','error','Your guild is not approved or is currently banned.');if(!challengePostingOpen())return showStatus('challenge-status','error','New challenges are allowed from 10:00 AM until 11:59 PM Pakistan time. At 12:00 AM, challenges close.');
  const time=$('challenge-time').value; const weapons=[...document.querySelectorAll('input[name="weapons"]:checked')].map(x=>x.value); const skills=[...document.querySelectorAll('input[name="skills"]:checked')].map(x=>x.value); const pcAllowed=$('challenge-pc-allowed')?.value==='true'; const limitType='limited'; /* option removed from the form; fixed label kept only because the DB function still takes it */
  if(!time||!weapons.length){showStatus('challenge-status','error','Match time and at least one weapon are required.');return;}
  try{setBusy('challenge-submit',true);const base={p_challenge_time:time,p_weapons:weapons,p_active_skills:skills,p_pc_allowed:pcAllowed};let res=await db.rpc('submit_gvg_challenge',{...base,p_limit_type:limitType});if(res.error&&/PGRST202|Could not find the function|schema cache/i.test(`${res.error.code||''} ${res.error.message||''}`)){res=await db.rpc('submit_gvg_challenge',base);}const {data,error}=res;if(error)throw error;showStatus('challenge-status','ok',`Challenge ${data?.challenge_code||''} posted successfully. PC: ${pcAllowed?'ALLOW':'NOT ALLOW'}.`);if(window.gvgPlayTone)window.gvgPlayTone('sentChallenge');$('challenge-form').reset();clearTimePicker();clearSectionCache('member:challenges');await loadLiveChallenges();markSectionLoaded('member:challenges');}catch(error){showStatus('challenge-status','error',humanizeError(error));}finally{setBusy('challenge-submit',false,'POST CHALLENGE');}
}

async function handleResultSubmit(e){
  // V18.5: Results may be submitted at any time for an active challenge.
  e.preventDefault();clearStatus('result-status');if(!guildApproved())return showStatus('result-status','error','Your guild is not approved or is currently banned.');
  const challengeId=$('result-challenge').value,winner=$('result-winner').value,loser=$('result-loser').value,score=$('result-score').value.trim();const files=[$('result-image-1').files[0]].filter(Boolean);
  if(!challengeId||!winner||!loser||!score)return showStatus('result-status','error','Challenge, winner, loser and score are required.'); if(normalizeGuild(winner)===normalizeGuild(loser))return showStatus('result-status','error','Winner and loser must be different.');if(files.length!==1)return showStatus('result-status','error','Upload exactly one result proof image.');
  try{setBusy('result-submit',true);const urls=await uploadResultImages(files);
    // Upload exactly one proof file. The existing production RPC may enforce its legacy 2-slot array; repeat the same URL as a compatibility pointer, never upload a second image.
    const proofUrls=urls.length===1?[urls[0],urls[0]]:urls;
    const {error}=await db.rpc('submit_gvg_result',{p_challenge_id:challengeId,p_winner_guild:winner,p_loser_guild:loser,p_score:score,p_image_urls:proofUrls});if(error)throw error;showStatus('result-status','ok','Result submitted for admin approval.');if(window.gvgPlayTone)window.gvgPlayTone('sentResult');$('result-form').reset();clearSectionCache('member:');await Promise.all([loadLiveChallenges(),loadApprovedResults(),loadMyResultSubmissions()]);markSectionLoaded('member:challenges');markSectionLoaded('member:approved-results');markSectionLoaded('member:my-results');}catch(error){showStatus('result-status','error',humanizeError(error));}finally{setBusy('result-submit',false,'SUBMIT RESULT');}
}

async function loadMyResultSubmissions(){
  const target=$('my-result-list');
  if(!target) return;

  try{
    const {data,error}=await db.rpc('get_my_gvg_result_submissions');
    if(error) throw error;

    const rows=data||[];

    target.innerHTML=rows.length
      ? rows.map(r=>{
          const cls=r.status==='approved'?'status-approved':r.status==='pending'?'status-pending':'status-rejected';

          return `<div class="my-result-item">
            <div class="result-status-line">
              <div class="result-match">${escapeHtml(r.winner_guild)} <span class="muted">VS</span> ${escapeHtml(r.loser_guild)}</div>
              <span class="status-pill ${cls}">${escapeHtml(r.status)}</span>
            </div>
            <div class="result-meta">SCORE: ${escapeHtml(r.score)} • SUBMITTED: ${escapeHtml(formatDateTime(r.created_at))}</div>
            ${r.rejection_reason?`<div class="result-reason"><b>REJECTION:</b> ${escapeHtml(r.rejection_reason)}</div>`:''}
          </div>`;
        }).join('')
      : '<div class="empty">You have no result submissions yet.</div>';
  }catch(error){
    console.error(error);
    target.innerHTML='<div class="empty">Could not load your result submissions.</div>';
  }
}

async function loadApprovedResults(){
  const target=$('approved-result-list');
  try{
    let res=await db.rpc('get_gvg_week_results');
    let rows;
    if(res.error&&/could not find the function|does not exist|PGRST202|42883/i.test(String(res.error.message||res.error.code||res.error))){
      // Older database: use the general approved list and keep only this week on the device.
      res=await db.rpc('get_gvg_approved_results');
      if(res.error) throw res.error;
      const weekStart=gvgWeekStartMs();
      rows=(res.data||[]).filter(r=>Date.parse(r.created_at)>=weekStart).map(r=>({...r,day_idx:gvgDayIndex(r.created_at)}));
    }else{
      if(res.error) throw res.error;
      rows=(res.data||[]).map(r=>({...r,day_idx:Number.isInteger(r.day_idx)?r.day_idx:gvgDayIndex(r.created_at)}));
    }
    state.weekResults=rows;
    state.results=rows;
    if(state.resultDay<0||state.resultDay>6) state.resultDay=gvgDayIndex(Date.now());
    renderLiveResults();
  }catch(error){
    console.error(error);
    if(target) target.innerHTML='<div class="empty">Could not load live results.</div>';
  }
}
function setResultDay(index){
  state.resultDay=Math.max(0,Math.min(6,Number(index)||0));
  renderLiveResults();
}
function gvgFrame(name){
  const i=guildBadgeInfo({guild_name:name}),t=Number(i?.rt)||0;
  if(t>=1&&t<=5) return `<i class="gvg-fr r${t}" aria-hidden="true"><b>${['BRONZE VANGUARD','SILVER SENTINEL','GOLDEN COMMANDER','PLATINUM WARLORD','DIAMOND LEGEND'][t-1]}</b></i>`;
  return /CHAMPION/i.test(i?.title||'')?'<i class="gvg-fr champ" aria-hidden="true"></i>':'';
}
let gvgResultRanksAsked=false;
function renderLiveResults(){
  if(!gvgResultRanksAsked&&!state.badgeByGuild?.size){gvgResultRanksAsked=true;Promise.resolve(loadChallengeTitles()).then(()=>{if(state.badgeByGuild?.size)renderLiveResults();});}
  const target=$('approved-result-list');
  if(!target) return;
  const rows=state.weekResults||[],today=gvgDayIndex(Date.now());
  const counts=Array(7).fill(0);
  rows.forEach(r=>{if(r.day_idx>=0)counts[r.day_idx]+=1;});
  document.querySelectorAll('[data-result-day]').forEach(btn=>{
    const i=Number(btn.dataset.resultDay);
    btn.classList.toggle('active',i===state.resultDay);
    btn.classList.toggle('today',i===today);
    btn.classList.toggle('future',i>today);
    btn.setAttribute('aria-selected',i===state.resultDay?'true':'false');
    const em=btn.querySelector('em'); if(em) em.textContent=String(counts[i]);
  });
  const total=$('live-results-count'); if(total) total.textContent=`${rows.length} MATCH${rows.length===1?'':'ES'}`;
  const dayRows=rows.filter(r=>r.day_idx===state.resultDay);
  const title=$('result-day-title');
  if(title) title.innerHTML=`<b>${DAY_NAMES[state.resultDay]||''}</b><span>${dayRows.length} MATCH${dayRows.length===1?'':'ES'}${state.resultDay===today?' &bull; TODAY':''}</span>`;
  target.innerHTML=dayRows.length
    ? dayRows.map(r=>`<div class="result-slot" data-rt="${Number(guildBadgeInfo({guild_name:r.winner_guild})?.rt)||0}">${gvgFrame(r.winner_guild)}<div class="result-teams"><div class="team win"><strong>${escapeHtml(r.winner_guild)}</strong><small>WIN</small></div><div class="vs">VS</div><div class="team loss"><strong>${escapeHtml(r.loser_guild)}</strong><small>DEFEAT</small></div></div><div class="score-line">SCORE &bull; ${escapeHtml(r.score)}${r.created_at?` &bull; ${escapeHtml(formatClock(r.created_at))}`:''}</div></div>`).join('')
    : `<div class="empty">${state.resultDay>today?'This day has not started yet.':'No approved results for this day yet.'}</div>`;
}

async function rpcWithTimeout(name, rpcCall, timeoutMs=8000){
  return await Promise.race([
    rpcCall(),
    new Promise((_,reject)=>setTimeout(()=>reject(new Error(`${name} request timed out. Please refresh the page.`)),timeoutMs))
  ]);
}

function setRankingMode(mode){
  const allowed=['current-week','week-highest','all-weeks'];
  const selected=allowed.includes(mode)?mode:'current-week';
  state.rankingMode=selected;
  document.querySelectorAll('[data-ranking-mode]').forEach(button=>{
    const active=button.dataset.rankingMode===selected;
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',active?'true':'false');
  });
  document.querySelectorAll('.ranking-mode-panel').forEach(panel=>{
    const active=panel.id===`ranking-panel-${selected}`;
    panel.classList.toggle('active',active);
    panel.hidden=!active;
  });
  loadSectionCached(`member:ranking:${selected}`,()=>loadRanking(selected),15000);
}

function renderRankingTable(mode,rows){
  const targets={
    'current-week':{id:'ranking-current-week-table',cols:3},
    'week-highest':{id:'ranking-week-highest-table',cols:3},
    'all-weeks':{id:'ranking-all-weeks-table',cols:3}
  };
  const targetInfo=targets[mode];
  if(!targetInfo) return;
  const target=$(targetInfo.id);
  if(!target) return;
  if(!rows.length){
    const emptyText={
      'current-week':'No current-week ranking records yet.',
      'week-highest':'No historical weekly point records found yet.',
      'all-weeks':'No all-weeks point records found yet.'
    }[mode];
    target.innerHTML=`<tr><td colspan="${targetInfo.cols}">${emptyText}</td></tr>`;
    return;
  }
  const topRows=rows.slice(0,10),maxPts=Math.max(1,...topRows.map(r=>Number(r.points)||0));
  target.innerHTML=topRows.map((r,i)=>{
    const rank=Number.isFinite(Number(r.rank_no))?Number(r.rank_no):(i+1);
    const points=Number(r.points)||0;
    const pointClass=points<0?'pos-red':'pos-green';
    const w=points>0?Math.max(6,Math.round(points/maxPts*100)):0;
    return `<tr class="rk rk-${rank<=3?rank:'n'}"><td class="pos"><span class="rk-badge">${escapeHtml(rank)}</span></td><td><div class="rk-name">${rank===1?'<span class="rk-crown" aria-hidden="true">&#128081;</span>':''}<strong>${escapeHtml(r.guild_name)}</strong>${groupIcon(r.guild_name)}</div><i class="rk-bar"><b style="width:${w}%"></b></i></td><td class="pts ${pointClass}">${escapeHtml(points)}<small>PTS</small></td></tr>`;
  }).join('');
}

async function loadRanking(mode=state.rankingMode || 'current-week'){
  await ensureGroupGuilds();
  const configs={
    'current-week':{rpc:'get_gvg_current_week_top10',name:'Current week ranking'},
    'week-highest':{rpc:'get_gvg_week_highest_points_top10',name:'Week highest points'},
    'all-weeks':{rpc:'get_gvg_all_weeks_top10',name:'All weeks ranking'}
  };
  const selected=configs[mode]?mode:'current-week';
  const config=configs[selected];
  const targetIds={
    'current-week':'ranking-current-week-table',
    'week-highest':'ranking-week-highest-table',
    'all-weeks':'ranking-all-weeks-table'
  };
  const target=$(targetIds[selected]);
  if(target){
    const cols=3;
    target.innerHTML=`<tr><td colspan="${cols}">Loading ${escapeHtml(config.name.toLowerCase())}…</td></tr>`;
  }
  try{
    const {data,error}=await rpcWithTimeout(config.name,()=>db.rpc(config.rpc));
    if(error) throw error;
    const rows=Array.isArray(data)?data:[];
    state.rankingCache[selected]=rows;
    renderRankingTable(selected,rows);
  }catch(error){
    console.error(`${config.name} load failed:`,error);
    if(target){
      const cols=3;
      target.innerHTML=`<tr><td colspan="${cols}">${escapeHtml(humanizeError(error))}</td></tr>`;
    }
  }
}
function syncRegisterNav(){
  const registerButton=$('nav-register'),logoutButton=$('nav-logout');
  if(!registerButton||!logoutButton) return;
  logoutButton.textContent=state.guest?'EXIT GUEST':'LOGOUT';
  syncMenuButton();
  if(state.guest){
    logoutButton.classList.remove('hidden');registerButton.classList.add('hidden');
  }else if(state.user){
    logoutButton.classList.remove('hidden');
    /* A logged-in leader whose registry row was removed must still be able
       to open REGISTER and recreate the guild registration. */
    registerButton.classList.toggle('hidden',Boolean(state.guild));
  }else{
    logoutButton.classList.add('hidden');
    registerButton.classList.remove('hidden');
  }
}

async function enterMember({skipGuildReload=false}={}){
  openView('member');
  await refreshMember({reloadGuild:!skipGuildReload});
  if(memberDashboardAllowed()) openMemberSection('dashboard');
  else setMemberAccessGate();
  window.gvgBadgeKick?.();
  maybeOpenPendingChallengeLink(); // a WhatsApp link opened before login continues here
}
async function refreshMember({reloadGuild=true}={}){
  if(reloadGuild) await loadMyGuild();
  await renderMemberIdentity();
  // Do not prefetch hidden tabs on login. The selected tab loads its own data.
  setMemberAccessGate();
}
async function handleLogout(){cacheClear('rpc:');try{await db.auth.signOut();}catch{}state.guest=null;try{sessionStorage.removeItem('gvg_guest');}catch{}state.user=null;state.guild=null;openView('public');syncRegisterNav();$('login-password').value='';}

/* ------------------------- ADMIN ------------------------- */
async function isAdmin(){
  for(let i=0;i<3;i++){
    const {data,error}=await adminDb.rpc('is_gvg_admin');
    if(!error) return Boolean(data);
    if(!isNetworkError(error)||i===2){console.error(error);return false;}
    await sbSleep(700*(i+1));
  }
  return false;
}
function setAdminPanel(loggedIn){
  if(loggedIn&&window.gvgDotsKick)window.gvgDotsKick();
  $('admin-login-view')?.classList.toggle('hidden',!!loggedIn);
  $('admin-dashboard')?.classList.toggle('hidden',!loggedIn);
}
async function handleAdminLogin(e){
  e.preventDefault();
  clearStatus('admin-login-status');
  const email=$('admin-email')?.value.trim()||'';
  const password=$('admin-password')?.value||'';
  if(!email||!password){showStatus('admin-login-status','error','Admin email and password are required.');return;}
  showStatus('admin-login-status','info','Checking admin account…');
  setBusy('admin-login-submit',true,'LOGIN AS ADMIN');
  try{
    const {data,error}=await authRetry(async()=>adminDb.auth.signInWithPassword({email,password,options:{captchaToken:await getCaptchaToken('admin')}}),'admin-login-status');
    if(error)throw error;
    const ok=await isAdmin();
    if(!ok){
      await adminDb.auth.signOut();
      throw new Error('This account is not an active 7TH UNIVERSE admin.');
    }
    state.adminUser=data.user;
    state.adminOk=true;
    clearSectionCache('admin:');
    setAdminPanel(true);
    showStatus('admin-status','ok','Admin login successful.');
    openView('admin');
    openAdminSection('guilds');
    await refreshAdmin();
  }catch(error){
    setAdminPanel(false);
    showStatus('admin-login-status','error',humanizeError(error));
  }finally{
    setBusy('admin-login-submit',false,'LOGIN AS ADMIN');
  }
}
async function restoreAdmin(){
  const {data:{session}}=await getSessionPatient(adminDb,ADMIN_SESSION_KEY);
  if(!session){
    state.adminUser=null;
    state.adminOk=false;
    setAdminPanel(false);
    return;
  }
  state.adminUser=session.user;
  state.adminOk=await isAdmin();
  clearSectionCache('admin:');
  setAdminPanel(state.adminOk);
  if(state.adminOk){openView('admin');openAdminSection('guilds');await refreshAdmin();}
}
async function refreshAdmin(){
  if(!state.adminOk)return;
  $('admin-session-label').textContent=`${state.adminUser?.email||''} • Admin session active`;
  if(window.gvgAdminReportsBadge) window.gvgAdminReportsBadge();
  // Admin data is fetched only for the visible section via openAdminSection().
}
function guildStatusLabel(g){ if(g.is_banned || (g.ban_until&&new Date(g.ban_until)>new Date()))return 'BANNED'; return String(g.approval_status||'').toUpperCase(); }
function guildStatusClass(g){ if(g.is_banned || (g.ban_until&&new Date(g.ban_until)>new Date()))return 'status-banned'; if(g.approval_status==='approved')return 'status-approved'; if(g.approval_status==='pending')return 'status-pending'; return 'status-rejected'; }
function filteredGuilds(){const q=($('admin-guild-search').value||'').trim().toLowerCase();const base=state.guilds.filter(g=>String(g.approval_status)!=='pending');if(!q)return base;return base.filter(g=>[g.guild_name,g.contact,g.approval_status,g.email_list].some(v=>String(v||'').toLowerCase().includes(q)));}
function guildMenu(g){return `<div class="menu-wrap"><button class="dots-btn" type="button" data-menu-button="${escapeHtml(g.id)}">⋮</button><div class="dots-menu" id="menu-${escapeHtml(g.id)}"><button type="button" data-action="guild-info" data-id="${escapeHtml(g.id)}">GUILD INFO</button><button type="button" data-action="guild-edit" data-id="${escapeHtml(g.id)}">EDIT</button><button type="button" data-action="guild-roster-reset" data-id="${escapeHtml(g.id)}">RESET TEAM ROSTER</button><button class="danger" type="button" data-action="guild-remove" data-id="${escapeHtml(g.id)}">REMOVE GUILD</button></div></div>`;}
function renderGuildTable(targetId,rows){const target=$(targetId);if(!target)return;target.innerHTML=rows.length?rows.map(g=>`<tr><td><div class="guild-row"><div class="guild-main"><strong>${escapeHtml(g.guild_name)}</strong><span>${escapeHtml(g.leader_count)} leader(s)</span></div>${guildMenu(g)}</div></td><td><span class="status-pill ${guildStatusClass(g)}">${escapeHtml(guildStatusLabel(g))}</span></td></tr>`).join(''):'<tr><td colspan="2">No matching guilds.</td></tr>';}
async function loadAdminGuilds(){
  try{const {data,error}=await adminDb.rpc('admin_get_guild_directory');if(error)throw error;state.guilds=data||[];const pending=state.guilds.filter(g=>String(g.approval_status)==='pending');renderGuildTable('pending-guild-table',pending);renderGuildTable('all-guild-table',filteredGuilds());}catch(error){showStatus('admin-status','error',humanizeError(error));}
}
function leaderArray(g){ try{return Array.isArray(g.leaders)?g.leaders:(typeof g.leaders==='string'?JSON.parse(g.leaders):[]);}catch{return [];} }
function findGuild(id){return state.guilds.find(g=>g.id===id)||null;}
/* v41: overlays (modal, side menu) take one history entry, so the phone Back button closes them instead of leaving the page */
var overlayDepth=0,ignorePops=0;
function pushOverlay(){try{history.pushState({gvgOverlay:1},'');overlayDepth++;}catch{}}
function popOverlay(){if(overlayDepth>0){overlayDepth--;ignorePops++;try{history.back();}catch{ignorePops--;}}}
function hideModal(){$('modal-backdrop').classList.remove('open');$('modal').innerHTML='';$('modal').classList.remove('hof-detail-modal');}
function openModal(html, extraClass=''){const modal=$('modal'),was=$('modal-backdrop').classList.contains('open');modal.classList.remove('hof-detail-modal');if(extraClass)modal.classList.add(extraClass);modal.innerHTML=html;modal.scrollTop=0;$('modal-backdrop').classList.add('open');if(!was)pushOverlay();}
function closeModal(){const was=$('modal-backdrop').classList.contains('open');hideModal();if(was)popOverlay();}
window.addEventListener('popstate',()=>{
  if(ignorePops>0){ignorePops--;return;}
  if(overlayDepth<=0) return;
  overlayDepth--;
  if($('modal-backdrop').classList.contains('open')) hideModal();
  else if($('side-drawer')?.classList.contains('open')) closeDrawer({silent:true,fromPop:true});
  else if($('admin-drawer')?.classList.contains('open')&&window.closeAdminDrawer) window.closeAdminDrawer({fromPop:true});
});
try{if(history.state&&history.state.gvgOverlay) history.replaceState(null,'');}catch{}
function adminGuildInfo(g){
  const leaders=leaderArray(g);

  const leaderHtml=leaders.length
    ? leaders.map((l,i)=>{
        const status=String(l.approval_status||'pending');
        const cls=status==='approved'?'status-approved':status==='pending'?'status-pending':'status-rejected';

        return `<div class="leader-card">
          <div class="leader-title">LEADER ${i+1}</div>
          <div class="leader-meta">${escapeHtml(l.email||'Email unavailable')}<br>${escapeHtml(formatContact(l.contact||''))}</div>
          <div style="margin-top:8px"><span class="status-pill ${cls}">${escapeHtml(status)}</span></div>
          <div class="modal-actions">
            ${status==='pending'
              ? `<button class="btn btn-green btn-small" type="button" data-action="approve-leader" data-id="${escapeHtml(l.id)}">APPROVE LEADER</button><button class="btn btn-red btn-small" type="button" data-action="reject-leader" data-id="${escapeHtml(l.id)}">REJECT LEADER</button>`
              : status==='rejected'
                ? `<button class="btn btn-gold btn-small" type="button" data-action="approve-leader" data-id="${escapeHtml(l.id)}">APPROVE LEADER</button>`
                : ''
            }
            <button class="btn btn-small btn-gold" type="button" data-action="reset-password" data-email="${escapeHtml(l.email||'')}">RESET PASSWORD</button>
            <button class="btn btn-small btn-gold" type="button" data-action="set-temp-password" data-id="${escapeHtml(l.id)}" data-guild="${escapeHtml(g.guild_name)}">SET TEMP PASSWORD</button>
            <button class="btn btn-small btn-red" type="button" data-action="remove-leader" data-id="${escapeHtml(l.id)}" data-guild="${escapeHtml(g.guild_name)}">REMOVE THIS LEADER</button>
          </div>
        </div>`;
      }).join('')
    : '<div class="empty">No linked leader emails.</div>';

  openModal(`<div class="modal-head"><div><div class="kicker">Guild Information</div><h3>${escapeHtml(g.guild_name)}</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div><div class="info-grid"><div class="info-box"><small>Guild Status</small><strong>${escapeHtml(guildStatusLabel(g))}</strong></div><div class="info-box"><small>Current Points</small><strong>${escapeHtml(g.points)}</strong></div><div class="info-box"><small>Leader Count</small><strong>${escapeHtml(g.leader_count)}</strong></div><div class="info-box"><small>Registered</small><strong>${escapeHtml(formatDateTime(g.created_at))}</strong></div></div><div class="kicker" style="margin-top:13px">LEADERS</div><div class="leader-list">${leaderHtml}</div><div class="divider"></div><div class="modal-actions"><button class="btn btn-red" type="button" data-action="guild-remove" data-id="${escapeHtml(g.id)}">REMOVE WHOLE GUILD</button></div>`);
}

function adminGuildEdit(g){
  const originalPoints=Number(g.points)||0;
  const leaders=leaderArray(g);
  const editableLeaders=leaders.filter(l=>l && l.id);
  const first=editableLeaders[0]||{id:g.id,contact:g.contact||'',email:''};
  const leaderOptions=editableLeaders.length?editableLeaders.map((l,i)=>`<option value="${escapeHtml(l.id)}" data-contact="${escapeHtml(l.contact||'')}" data-email="${escapeHtml(l.email||'')}">LEADER ${i+1} • ${escapeHtml(l.email||'Email unavailable')}</option>`).join(''):`<option value="${escapeHtml(g.id)}" data-contact="${escapeHtml(g.contact||'')}">REGISTERED RECORD</option>`;
  openModal(`<div class="modal-head"><div><div class="kicker">Edit Guild</div><h3>${escapeHtml(g.guild_name)}</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div><form id="edit-guild-form"><div class="field-grid"><label class="full">LEADER RECORD<select id="edit-leader-id">${leaderOptions}</select></label><label>CONTACT NUMBER<input id="edit-contact" type="tel" value="${escapeHtml(first.contact||g.contact||'')}" required /></label><label class="full">CURRENT WEEK POINTS (MANUAL ADJUSTMENT)<input id="edit-points" type="number" step="1" value="${escapeHtml(g.points)}" required /></label><label class="full">LEADER APPROVAL STATUS<select id="edit-status"><option value="approved" ${editableLeaders[0]?.approval_status==='approved'?'selected':''}>Approved</option><option value="pending" ${editableLeaders[0]?.approval_status==='pending'?'selected':''}>Pending</option><option value="rejected" ${editableLeaders[0]?.approval_status==='rejected'?'selected':''}>Rejected</option></select></label></div><div class="hint">Select the individual leader whose contact/status you want to edit. Weekly points are shared by the guild. Changing CURRENT WEEK POINTS manually changes the ranking total but does not create a match-result point event; only use it for an intentional penalty/correction. Contact/status-only edits should leave the displayed points unchanged.</div><div class="modal-actions"><button class="btn btn-primary" type="submit">SAVE CONTACT / STATUS / POINTS</button><button class="btn btn-gold" id="edit-reset-password" type="button">CHANGE PASSWORD VIA RESET EMAIL</button><button class="btn btn-ghost" type="button" data-action="guild-info" data-id="${escapeHtml(g.id)}">CANCEL</button></div><div id="edit-status-message" class="status"></div></form>`);
  const leaderSelect=$('edit-leader-id');
  const syncSelectedLeader=()=>{
    const o=leaderSelect.options[leaderSelect.selectedIndex];
    $('edit-contact').value=o?.dataset?.contact||'';
    const leader=editableLeaders.find(l=>String(l.id)===String(leaderSelect.value));
    if(leader && $('edit-status')) $('edit-status').value=leader.approval_status||'pending';
  };
  leaderSelect.addEventListener('change',syncSelectedLeader);
  syncSelectedLeader();
  $('edit-reset-password').addEventListener('click',()=>{const o=leaderSelect.options[leaderSelect.selectedIndex];resetLeaderPassword(o?.dataset?.email||'');});
  {const tempBtn=document.createElement('button');tempBtn.type='button';tempBtn.className=$('edit-reset-password').className;tempBtn.textContent='SET TEMP PASSWORD';tempBtn.addEventListener('click',()=>setLeaderTempPassword(leaderSelect.value,g.guild_name));$('edit-reset-password').after(tempBtn);}
  $('edit-guild-form').addEventListener('submit',async(event)=>{event.preventDefault();const leaderId=leaderSelect.value,contact=$('edit-contact').value.trim(),points=Number($('edit-points').value),status=$('edit-status').value;if(!Number.isInteger(points))return showStatus('edit-status-message','error','Points must be a whole number.');try{const {error}=await adminDb.rpc('admin_update_guild_controls',{p_guild_id:leaderId,p_contact:contact,p_points:points===originalPoints?null:points,p_approval_status:status});if(error)throw error;invalidateResultViewCaches();closeModal();showStatus('admin-status','ok','Guild controls updated. Member ranking cache has been invalidated.');await loadAdminGuilds();}catch(error){showStatus('edit-status-message','error',humanizeError(error));}});
}

async function resetLeaderPassword(email){
  if(!email)return;
  if(!await appConfirm(`Send a password reset email to ${email}?`,{title:'Reset leader password',confirmText:'SEND RESET EMAIL'}))return;
  try{
    const redirectTo=`${window.location.origin}${window.location.pathname}`;
    const {error}=await adminDb.auth.resetPasswordForEmail(email,{redirectTo,captchaToken:await getCaptchaToken('admin-reset')});
    if(error)throw error;
    await appAlert('Password reset email sent.',{title:'Email requested',confirmText:'GOT IT'});
  }catch(error){await appAlert(humanizeError(error),{title:'Could not send email',danger:true,confirmText:'CLOSE'});}
}
async function resetGuildRoster(id){
  const g=findGuild(id);if(!g)return;
  const ok=await appConfirm(`Reset the team roster of:\n\n${g.guild_name}\n\nAll saved member names will be removed and the guild can save a new roster immediately.`,{title:'Reset team roster',confirmText:'RESET ROSTER',danger:true});
  if(!ok)return;
  try{
    const {error}=await adminDb.rpc('admin_reset_gvg_roster',{p_guild_id:id});if(error)throw error;
    clearSectionCache('member:');
    showStatus('admin-status','success',`Team roster reset: ${g.guild_name}`);
  }catch(error){showStatus('admin-status','error',humanizeError(error));}
}

async function removeGuild(id){
  const g=findGuild(id);if(!g)return;
  const ok=await appConfirm(`Remove the guild registration for:\n\n${g.guild_name}\n\nHistorical challenge and result records will remain.`,{title:'Remove guild registration',confirmText:'REMOVE GUILD',danger:true});
  if(!ok)return;
  try{
    const {error}=await adminDb.rpc('admin_remove_guild',{p_guild_id:id});if(error)throw error;
    clearSectionCache('member:');
    invalidateGuildDirectoryCaches();
    closeModal();showStatus('admin-status','ok','Guild removed from the active registry. Historical challenge/result records remain.');
    await loadAdminGuilds();
  }catch(error){showStatus('admin-status','error',humanizeError(error));}
}
async function setLeaderApproval(leaderId,status){
  let found=null;

  for(const guild of state.guilds){
    const leader=leaderArray(guild).find(l=>String(l.id)===String(leaderId));
    if(leader){found={guild,leader};break;}
  }

  if(!found) return;

  try{
    const {error}=await adminDb.rpc('admin_update_guild_controls',{
      p_guild_id:leaderId,
      p_contact:found.leader.contact||'',
      p_points:null,
      p_approval_status:status
    });

    if(error) throw error;

    closeModal();
    invalidateGuildDirectoryCaches();
    showStatus('admin-status','ok',`Leader ${status}.`);
    await loadAdminGuilds();
  }catch(error){
    showStatus('admin-status','error',humanizeError(error));
  }
}

async function removeLeader(leaderId,guildName){
  const ok=await appConfirm(`Remove this leader from ${guildName||'the guild'}?\n\nThe account remains available, but the database must release its active contact link when the removal is processed.`,{title:'Remove guild leader',confirmText:'REMOVE LEADER',danger:true});
  if(!ok)return;

  try{
    const {error}=await adminDb.rpc('admin_remove_guild_leader',{p_guild_id:leaderId});
    if(error) throw error;

    closeModal();
    clearSectionCache('member:');
    invalidateGuildDirectoryCaches();
    showStatus('admin-status','ok','Leader registration removed. The Auth account remains available for re-registration.');
    await loadAdminGuilds();
  }catch(error){
    showStatus('admin-status','error',humanizeError(error));
  }
}

function preferredResultProofUrls(imageUrls){
  let urls=imageUrls;
  if(typeof urls==='string'){try{urls=JSON.parse(urls);}catch{urls=[];}}
  if(!Array.isArray(urls)||!urls.length)return [];
  // Legacy records had [challenge screenshot, actual result proof]; newer one-upload records contain one URL or two copies of the same URL.
  return [urls.length>=2?urls[1]:urls[0]];
}

async function loadAdminResults(){
  try{const {data,error}=await adminDb.rpc('admin_get_results');if(error)throw error;const rows=data||[];state.results=rows;const target=$('admin-result-table');target.innerHTML=rows.length?rows.map(r=>{const imgs=preferredResultProofUrls(r.image_urls);const gallery=imgs.length?`<details class="proof-details"><summary>OPEN RESULT PROOF</summary><div class="proof-gallery">${imgs.map((u,i)=>`<a href="${escapeHtml(u)}" target="_blank" rel="noopener"><span class="proof-tag">RESULT PROOF</span><img data-proof-src="${escapeHtml(u)}" loading="lazy" decoding="async" alt="${escapeHtml(r.winner_guild)} vs ${escapeHtml(r.loser_guild)} result proof" /></a>`).join('')}</div></details>`:'<span class="muted">No proof</span>';return `<tr><td class="mr-match"><div class="mr-team win"><span class="mr-tag">WIN</span><strong>${escapeHtml(r.winner_guild)}</strong></div><div class="mr-team loss"><span class="mr-tag">DEFEAT</span><strong>${escapeHtml(r.loser_guild)}</strong></div></td><td>${escapeHtml(r.score)}</td><td><strong class="cell-time">${escapeHtml(formatDateTime(r.created_at))}</strong><div class="muted cell-note">PAKISTAN TIME</div></td><td class="mr-statuscell"><div class="mr-proof">${gallery}</div><div class="mr-status"><span class="status-pill ${r.status==='approved'?'status-approved':r.status==='pending'?'status-pending':'status-rejected'}">${escapeHtml(r.status)}</span></div></td><td>${r.status==='pending'?`<div class="moderator-actions"><button class="btn btn-green btn-small" type="button" data-action="approve-result" data-id="${escapeHtml(r.id)}">&#10003; APPROVE</button><button class="btn btn-red btn-small" type="button" data-action="reject-result" data-id="${escapeHtml(r.id)}">&#10005; REJECT</button></div>`:'—'}</td></tr>`;}).join(''):'<tr><td colspan="5">No result submissions.</td></tr>';}catch(error){showStatus('admin-status','error',humanizeError(error));}
}
async function approveResult(id){try{const {error}=await adminDb.rpc('admin_approve_result',{p_result_id:id});if(error)throw error;invalidateResultViewCaches();showStatus('admin-status','ok','Result approved. The database point-award function completed; rankings will reload on the next member view.');clearSectionCache('admin:');await Promise.all([loadAdminResults(),loadAdminGuilds()]);markSectionLoaded('admin:results');markSectionLoaded('admin:guilds');}catch(error){showStatus('admin-status','error',humanizeError(error));}}
async function rejectResult(id){
  const reason=await appPrompt('Add a short reason for rejecting this result.','Proof or result issue',{title:'Reject result',confirmText:'REJECT RESULT',placeholder:'Describe the issue...',required:true,danger:true});
  if(reason===null)return;
  try{const {error}=await adminDb.rpc('admin_reject_result',{p_result_id:id,p_reason:reason.trim()||'Rejected by admin'});if(error)throw error;invalidateResultViewCaches();showStatus('admin-status','ok','Result rejected. The challenge is open again while it is still inside its cycle.');clearSectionCache('admin:results');await loadAdminResults();markSectionLoaded('admin:results');}catch(error){showStatus('admin-status','error',humanizeError(error));}
}

function banUntilFromForm(){
  if(($('ban-mode')?.value||'timed')==='permanent')return {permanent:true,until:null};
  const d=Math.floor(Number($('ban-days')?.value||0)),h=Math.floor(Number($('ban-hours')?.value||0));
  if(!Number.isFinite(d)||!Number.isFinite(h)||d<0||h<0||d>365||h>23)return {error:'Days must be 0 to 365 and hours 0 to 23.'};
  if(d===0&&h===0)return {error:'Enter days or hours for the ban, or choose Permanent.'};
  return {permanent:false,until:new Date(Date.now()+(d*24+h)*3600*1000)};
}
function syncBanForm(){
  try{
    const perm=($('ban-mode')?.value==='permanent');
    ['ban-days-wrap','ban-hours-wrap'].forEach(id=>{const el=$(id);if(el)el.style.display=perm?'none':'';});
    const pv=$('ban-preview');if(!pv)return;
    const r=banUntilFromForm();
    pv.textContent=r.permanent?'The ban stays until you unban the guild.':(r.error?'':'Ban ends on '+formatDateTime(r.until)+' (Pakistan time).');
  }catch{}
}
async function handleBan(e){e.preventDefault();clearStatus('ban-status');const guild=$('ban-guild').value.trim(),reason=$('ban-reason').value.trim()||'Rule violation';if(!guild)return showStatus('ban-status','error','Enter the guild name to ban.');const pick=banUntilFromForm();if(pick.error)return showStatus('ban-status','error',pick.error);const until=pick.until;try{const {error}=await adminDb.rpc('admin_ban_guild_identity',{p_guild_name:guild,p_contact:null,p_ban_until:until?until.toISOString():null,p_reason:reason});if(error)throw error;showStatus('ban-status','ok',until?`Guild banned until ${formatDateTime(until)}.`:'Guild permanently banned.');e.target.reset();$('ban-reason').value='Rule violation';syncBanForm();await Promise.all([loadAdminGuilds(),loadBans()]);}catch(error){showStatus('ban-status','error',humanizeError(error));}}
async function loadBans(){
  try{const {data,error}=await adminDb.rpc('admin_get_active_bans');if(error)throw error;state.bans=data||[];const target=$('ban-list');target.innerHTML=state.bans.length?state.bans.map(b=>`<div class="challenge-card"><div class="meta-row"><div><div class="name">${escapeHtml(b.guild_name||'Identity ban')}</div><div class="subtle">${escapeHtml(formatContact(b.contact||''))}</div></div><span class="badge badge-red">${b.ban_until?escapeHtml(formatDateTime(b.ban_until)):'PERMANENT'}</span></div><div class="contact-line"><span class="muted cell-note">${escapeHtml(b.reason||'Rule violation')}</span><button class="btn btn-green btn-small" type="button" data-action="unban-identity" data-guild="${escapeHtml(b.guild_name||'')}" data-contact="${escapeHtml(b.contact||'')}">UNBAN</button></div></div>`).join(''):'<div class="empty">No active bans.</div>';}catch(error){console.error(error);}
}
async function unbanIdentity(guild,contact){try{const {error}=await adminDb.rpc('admin_unban_guild_identity',{p_guild_name:guild||null,p_contact:contact||null});if(error)throw error;showStatus('admin-status','ok','Guild unbanned.');await Promise.all([loadAdminGuilds(),loadBans()]);}catch(error){showStatus('admin-status','error',humanizeError(error));}}

function weeklyDayDefinitions(weekStart){
  const start=new Date(weekStart);
  const labels=['SUN','MON','TUE','WED','THU','FRI','SAT'];
  const keys=['sunday_matches','monday_matches','tuesday_matches','wednesday_matches','thursday_matches','friday_matches','saturday_matches'];
  return labels.map((label,i)=>({label,key:keys[i],date:new Date(start.getTime()+i*24*60*60*1000)}));
}

function openAdminSection(name){
  closeModal();
  const section=['guilds','name-changes','results','ban','trophies','rules','reports'].includes(name)?name:'guilds';
  if(window.gvgAdminDotSeen)window.gvgAdminDotSeen(section);
  document.querySelectorAll('.admin-panel-view').forEach(el=>{
    const active=el.id===`admin-section-${section}`;
    el.classList.toggle('active',active);
    el.style.display=active?'block':'none';
  });
  document.querySelectorAll('[data-admin-section]').forEach(btn=>{
    const active=btn.dataset.adminSection===section;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-selected',active?'true':'false');
  });
  if(section==='guilds') loadSectionCached('admin:guilds',loadAdminGuilds,15000);
  if(section==='name-changes') loadSectionCached('admin:name-changes',loadAdminGuildNameChangeRequests,15000);
  if(section==='reports'&&window.gvgAdminReportsLoad) window.gvgAdminReportsLoad();
  if(section==='results') loadSectionCached('admin:results',loadAdminResults,10000);
  if(section==='ban') loadSectionCached('admin:bans',loadBans,15000);
  if(section==='trophies') loadSectionCached('admin:trophies',loadHofAdmin,20000);
  if(section==='rules') loadAdminRules();
  window.scrollTo({top:0,behavior:'smooth'});
}


/* ------------------------- LIMITED MODERATOR ------------------------- */
async function isModerator(){
  const {data,error}=await moderatorDb.rpc('is_gvg_moderator');
  if(error){console.error('Moderator role check failed:',error);return false;}
  return Boolean(data);
}
function setModeratorPanel(loggedIn){
  $('moderator-login-view')?.classList.toggle('hidden',!!loggedIn);
  $('moderator-dashboard')?.classList.toggle('hidden',!loggedIn);
}
async function handleModeratorLogin(e){
  e.preventDefault();clearStatus('moderator-login-status');
  const email=$('moderator-email').value.trim().toLowerCase();
  const password=$('moderator-password').value;
  if(!email||!password)return showStatus('moderator-login-status','error','Moderator email and password are required.');
  setBusy('moderator-login-submit',true,'LOGIN AS MODERATOR');
  try{
    const {data,error}=await authRetry(async()=>moderatorDb.auth.signInWithPassword({email,password,options:{captchaToken:await getCaptchaToken('moderator')}}),'moderator-login-status');
    if(error)throw error;
    const ok=await isModerator();
    if(!ok){await moderatorDb.auth.signOut();throw new Error('This account is not an active moderator. Admin accounts use the separate Admin Access button.');}
    state.moderatorUser=data.user;state.moderatorOk=true;setModeratorPanel(true);openView('moderator');
    $('moderator-session-label').textContent=`${state.moderatorUser?.email||''} • Limited moderator access`;
    $('moderator-password').value='';showStatus('moderator-results-status','ok','Moderator login successful. Review pending results or manage guild approvals.');
    clearSectionCache('moderator:');
    openModeratorSection('results');
  }catch(error){state.moderatorUser=null;state.moderatorOk=false;setModeratorPanel(false);showStatus('moderator-login-status','error',humanizeError(error));}
  finally{setBusy('moderator-login-submit',false,'LOGIN AS MODERATOR');}
}
async function restoreModerator(){
  const {data:{session}}=await getSessionPatient(moderatorDb,MODERATOR_SESSION_KEY);
  if(!session){state.moderatorUser=null;state.moderatorOk=false;setModeratorPanel(false);return;}
  state.moderatorUser=session.user;state.moderatorOk=await isModerator();
  clearSectionCache('moderator:');
  if(!state.moderatorOk){await moderatorDb.auth.signOut();state.moderatorUser=null;setModeratorPanel(false);return;}
  setModeratorPanel(true);$('moderator-session-label').textContent=`${state.moderatorUser?.email||''} • Limited moderator access`;
  clearSectionCache('moderator:');
  openModeratorSection('results');
}
async function handleModeratorLogout(){
  try{await moderatorDb.auth.signOut();}catch{}
  state.moderatorUser=null;state.moderatorOk=false;state.moderatorGuilds=[];state.moderatorResults=[];
  setModeratorPanel(false);$('moderator-password').value='';openView(state.user?'member':'public');
}
async function loadModeratorData(){
  if(!state.moderatorOk)return;
  await Promise.all([loadModeratorResults(),loadModeratorGuilds()]);
}
function openModeratorSection(name){
  closeModal();
  const section=['results','guilds'].includes(name)?name:'results';
  document.querySelectorAll('[data-moderator-section]').forEach(btn=>{
    const active=btn.dataset.moderatorSection===section;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-selected',active?'true':'false');
  });
  document.querySelectorAll('.moderator-section-view').forEach(panel=>{
    const active=panel.id===`moderator-section-${section}`;
    panel.classList.toggle('active',active);
    panel.style.display=active?'block':'none';
  });
  if(section==='results')loadSectionCached('moderator:results',loadModeratorResults,10000);
  if(section==='guilds')loadSectionCached('moderator:guilds',loadModeratorGuilds,15000);
}
function moderatorStatusLabel(g){
  if(g.is_banned || (g.ban_until && new Date(g.ban_until)>new Date()))return 'BANNED';
  return String(g.approval_status||'unknown').toUpperCase();
}
function renderModeratorGuilds(){
  const target=$('moderator-guild-table');if(!target)return;
  const term=String($('moderator-guild-search')?.value||'').trim().toLowerCase();
  const rows=(state.moderatorGuilds||[]).filter(g=>!term||String(g.guild_name||'').toLowerCase().includes(term));
  target.innerHTML=rows.length?rows.map(g=>{
    const norm=escapeHtml(g.guild_name_normalized||'');
    const status=moderatorStatusLabel(g);
    const isBanned=Boolean(g.is_banned || (g.ban_until && new Date(g.ban_until)>new Date()));
    const cls=isBanned?'status-banned':g.approval_status==='approved'?'status-approved':g.approval_status==='pending'?'status-pending':'status-rejected';
    const approve=g.approval_status==='pending'?`<button class="btn btn-green moderator-action-btn" type="button" data-action="mod-approve-guild" data-guild="${norm}">APPROVE</button>`:'';
    return `<tr><td><div class="moderator-guild-name">${escapeHtml(g.guild_name)}</div><div class="muted" style="margin-top:4px">${escapeHtml(g.leader_count||0)} leader(s)</div></td><td><span class="status-pill ${cls}">${escapeHtml(status)}</span></td><td><div class="moderator-actions">${approve}<button class="btn btn-red moderator-action-btn" type="button" data-action="mod-remove-guild" data-guild="${norm}">REMOVE</button></div></td></tr>`;
  }).join(''):'<tr><td colspan="3">No guilds found.</td></tr>';
}
async function loadModeratorGuilds(){
  const target=$('moderator-guild-table');
  try{
    if(target)target.innerHTML='<tr><td colspan="3">Loading guilds...</td></tr>';
    const {data,error}=await moderatorDb.rpc('moderator_get_guild_directory');if(error)throw error;
    state.moderatorGuilds=data||[];renderModeratorGuilds();
  }catch(error){console.error(error);showStatus('moderator-guild-status','error',humanizeError(error));}
}
async function loadModeratorResults(){
  const target=$('moderator-result-table');if(!target)return;
  target.innerHTML='<tr><td colspan="5">Loading result submissions...</td></tr>';
  try{
    const {data,error}=await moderatorDb.rpc('moderator_get_results');if(error)throw error;
    const rows=data||[];state.moderatorResults=rows;
    target.innerHTML=rows.length?rows.map(r=>{
      const imgs=preferredResultProofUrls(r.image_urls);
      const gallery=imgs.length?`<details class="proof-details"><summary>OPEN RESULT PROOF</summary><div class="proof-gallery">${imgs.map((u,i)=>`<a href="${escapeHtml(u)}" target="_blank" rel="noopener"><span class="proof-tag">RESULT PROOF</span><img data-proof-src="${escapeHtml(u)}" loading="lazy" decoding="async" alt="${escapeHtml(r.winner_guild)} vs ${escapeHtml(r.loser_guild)} result proof" /></a>`).join('')}</div></details>`:'<span class="muted">No proof</span>';
      const status=String(r.status||'unknown').toLowerCase();
      const actions=status==='pending'?`<div class="moderator-actions"><button class="btn btn-green btn-small moderator-action-btn" type="button" data-action="mod-approve-result" data-id="${escapeHtml(r.id)}">&#10003; APPROVE</button><button class="btn btn-red btn-small moderator-action-btn" type="button" data-action="mod-reject-result" data-id="${escapeHtml(r.id)}">&#10005; REJECT</button></div>`:'—';
      return `<tr><td class="mr-match"><div class="mr-team win"><span class="mr-tag">WIN</span><strong>${escapeHtml(r.winner_guild)}</strong></div><div class="mr-team loss"><span class="mr-tag">DEFEAT</span><strong>${escapeHtml(r.loser_guild)}</strong></div></td><td>${escapeHtml(r.score)}</td><td><strong class="cell-time">${escapeHtml(formatDateTime(r.created_at))}</strong><div class="muted cell-note">PAKISTAN TIME</div></td><td class="mr-statuscell"><div class="mr-proof">${gallery}</div><div class="mr-status"><span class="status-pill ${status==='approved'?'status-approved':status==='pending'?'status-pending':'status-rejected'}">${escapeHtml(status)}</span></div>${r.rejection_reason?`<div class="muted" style="margin-top:5px">${escapeHtml(r.rejection_reason)}</div>`:''}</td><td>${actions}</td></tr>`;
    }).join(''):'<tr><td colspan="5">No result submissions.</td></tr>';
  }catch(error){console.error(error);target.innerHTML=`<tr><td colspan="5">${escapeHtml(humanizeError(error))}</td></tr>`;showStatus('moderator-results-status','error',humanizeError(error));}
}
async function moderatorApproveGuild(norm){
  const g=state.moderatorGuilds.find(x=>String(x.guild_name_normalized)===String(norm));if(!g)return;
  if(!await appConfirm(`Approve this registered guild?\n\n${g.guild_name}`,{title:'Approve guild registration',confirmText:'APPROVE GUILD'}))return;
  try{const {error}=await moderatorDb.rpc('moderator_approve_guild',{p_guild_name_normalized:norm});if(error)throw error;invalidateGuildDirectoryCaches();showStatus('moderator-guild-status','ok',`${g.guild_name} has been approved.`);await loadModeratorGuilds();}
  catch(error){showStatus('moderator-guild-status','error',humanizeError(error));}
}
async function moderatorRemoveGuild(norm){
  const g=state.moderatorGuilds.find(x=>String(x.guild_name_normalized)===String(norm));if(!g)return;
  if(!await appConfirm(`Remove this guild registration?\n\n${g.guild_name}\n\nHistorical challenge/result records may remain.`,{title:'Remove guild registration',confirmText:'REMOVE GUILD',danger:true}))return;
  try{const {error}=await moderatorDb.rpc('moderator_remove_guild',{p_guild_name_normalized:norm});if(error)throw error;invalidateGuildDirectoryCaches();showStatus('moderator-guild-status','ok',`${g.guild_name} was removed from the guild registry.`);await loadModeratorGuilds();}
  catch(error){showStatus('moderator-guild-status','error',humanizeError(error));}
}
async function moderatorApproveResult(id){
  const row=state.moderatorResults.find(r=>String(r.id)===String(id));if(!row)return;
  if(!await appConfirm(`Approve this result and award weekly points?\n\n${row.winner_guild} defeated ${row.loser_guild}\nScore: ${row.score}\n\nThe existing weekly point-award function will run.`,{title:'Approve match result',confirmText:'APPROVE & AWARD POINTS'}))return;
  try{
    const {error}=await moderatorDb.rpc('moderator_approve_result',{p_result_id:id});if(error)throw error;
    invalidateResultViewCaches();
    showStatus('moderator-results-status','ok','Result approved. The database point-award function completed; member rankings will reload after you return.');
    await loadModeratorResults();
  }catch(error){showStatus('moderator-results-status','error',humanizeError(error));}
}
async function moderatorRejectResult(id){
  const reason=await appPrompt('Add a short reason for rejecting this result.','Proof or result issue',{title:'Reject result',confirmText:'REJECT RESULT',placeholder:'Describe the issue...',required:true,danger:true});if(reason===null)return;
  try{
    const {error}=await moderatorDb.rpc('moderator_reject_result',{p_result_id:id,p_reason:reason.trim()||'Rejected by moderator'});if(error)throw error;
    invalidateResultViewCaches();
    showStatus('moderator-results-status','ok','Result rejected. The challenge was reopened when eligible.');
    await loadModeratorResults();
  }catch(error){showStatus('moderator-results-status','error',humanizeError(error));}
}


/* ---------------- GUILD PROFILES, 40 BADGES & HALL OF FAME ---------------- */
/* ===== v1.11: 100-badge achievement system (20 missions x 5 tiers) ===== */
const GVG_TIER_NAMES=['BRONZE','SILVER','GOLD','PLATINUM','DIAMOND'];
const GVG_TIER_KEYS=['bronze','silver','gold','platinum','diamond'];
const GVG_MISSIONS=[
 {n:1,name:'FRONTLINE VETERAN',req:t=>`Play ${t} approved matches`},
 {n:2,name:'VICTORY LEGION',req:t=>`Win ${t} matches`},
 {n:3,name:'ELITE SEASONS',req:t=>`Finish ${t} completed week${t>1?'s':''} in the Top 10 (3+ matches each)`},
 {n:4,name:'WEEK WARLORD',req:t=>`Win ${t} matches in a single week`},
 {n:5,name:'WEEKLY CHAMPION',req:t=>`Be crowned Weekly Champion ${t} time${t>1?'s':''}`},
 {n:6,name:'MONTHLY CHAMPION',req:t=>`Be crowned Monthly Champion ${t} time${t>1?'s':''}`},
 {n:7,name:'IRON WALL',req:t=>`Finish ${t} week${t>1?'s':''} unbeaten (3+ matches, zero losses)`},
 {n:8,name:'SUMMIT POINTS',req:t=>`Score ${t}+ points in a single week`},
 {n:9,name:'CONQUEROR',req:t=>`Defeat ${t} different guilds`},
 {n:10,name:'WORLD TOUR',req:t=>`Face ${t} different guilds`},
 {n:11,name:'FLAWLESS DAYS',req:t=>`Earn ${t} Flawless Day${t>1?'s':''} (3+ matches in a day, all won)`},
 {n:12,name:'RESILIENCE',req:t=>`Win ${t} match${t>1?'es':''} right after a loss`},
 {n:13,name:'NEMESIS',req:t=>`Defeat the same rival ${t} times`},
 {n:14,name:'PODIUM FINISH',req:t=>`Finish ${t} completed week${t>1?'s':''} in the Top 3 (3+ matches each)`},
 {n:15,name:'PRECISION',req:(t,min)=>`Hold a ${t}% win rate over ${min}+ matches`},
 {n:16,name:'WINNING STREAK',req:t=>`Win ${t} matches in a row`},
 {n:17,name:'GIANT SLAYER',req:t=>`Beat ${t} guild${t>1?'s':''} that finished a week in the Top 10`},
 {n:18,name:'ENDURANCE',req:t=>`Play 3+ matches for ${t} weeks in a row`},
 {n:19,name:'LOYALTY',req:t=>`Be active on ${t} different days`},
 {n:20,name:'UNIVERSE LEGEND',req:t=>`Unlock ${t} badges across missions 1 to 19`}
];
function badgeLegacyFile(n){
  const tier=((n-1)%5)+1, set=Math.floor((n-1)/20)+1, row=Math.floor(((n-1)%20)/5)+1;
  return `./assets/badges/badge_${String(n).padStart(3,'0')}_set${set}_row${row}_${GVG_TIER_KEYS[tier-1]}.png`;
}
/* Small WebP badges (about 19 KB each) are used when they exist in assets/b/; otherwise the original PNG is loaded automatically. */
function badgeFile(mission,tier){
  const n=(mission-1)*5+tier;
  return `./assets/b/b${String(n).padStart(3,'0')}.webp`;
}
document.addEventListener('error',e=>{
  const img=e.target;
  if(!img||img.tagName!=='IMG'||img.dataset.fb) return;
  const m=/\/assets\/b\/b(\d{3})\.webp/.exec(img.getAttribute('src')||'');
  if(m){img.dataset.fb='1';img.src=badgeLegacyFile(Number(m[1]));}
},true);
/* Badge picture. Platinum (tier 4) and Diamond (tier 5) that are UNLOCKED get a glow + shine wrapper (see v37.2 block).
   alt, title and attrs must already be HTML-escaped by the caller. */
function badgeImgMarkup(mission,tier,{alt='',title='',attrs='',loading='lazy',fx=true}={}){
  const src=badgeFile(mission,tier);
  const img=`<img src="${src}" alt="${alt}"${title?` title="${title}"`:''}${loading?` loading="${loading}"`:''}${attrs?` ${attrs}`:''} />`;
  if(!fx||tier<4) return img;
  const mask=`-webkit-mask-image:url(${src});mask-image:url(${src})`;
  return `<i class="bfx t${tier}"><i class="bfx-glow"></i>${img}<i class="bfx-sh" style="${mask}"><i></i></i><i class="bfx-sp a"></i>${tier===5?'<i class="bfx-sp b"></i>':''}</i>`;
}
function applyBadgeData(data){
  const d=Array.isArray(data)?data[0]:data;
  state.badgeConfig=Array.isArray(d?.config)?d.config:[];
  state.badgeTierMap={};
  state.badgeConfig.forEach(r=>{(state.badgeTierMap[r.m]=state.badgeTierMap[r.m]||[])[Number(r.t)-1]=r;});
  state.badgeByGuild=new Map((Array.isArray(d?.guilds)?d.guilds:[]).map(g=>[normalizeGuild(g.n),g]));
}
function guildBadgeInfo(p){return state.badgeByGuild?.get(normalizeGuild(p?.guild_name_normalized||p?.guild_name||''))||null;}
function titleTierFromText(t){const x=String(t||'');return x.startsWith('🥉')?1:x.startsWith('🥈')?2:x.startsWith('🥇')?3:x.startsWith('💠')?4:x.startsWith('💎')?5:0;}
const GVG_CROWN_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18.5h18V21H3zM3 6l4.6 4.6L12 3.5l4.4 7.1L21 6l-2 10.5H5z"/></svg>';
const GVG_TROPHY_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.95V19H7v2h10v-2h-4v-3.1c1.63-.32 2.98-1.45 3.61-2.95C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>';
/* v52: rank titles get a border in their tier colour with 1 (Bronze) to 5 (Diamond) small crowns on top;
   Weekly / Monthly champion titles get their own golden / ultra border with a small trophy on top. */
function titleChipMarkup(text){
  if(!text) return '';
  const raw=String(text),tier=titleTierFromText(raw);
  const clean=raw.replace(/^[^A-Za-z0-9]+/,'').trim()||raw;
  if(tier) return `<span class="rank-chip rc-crowned tier-${tier}"><span class="rc-top">${GVG_CROWN_SVG.repeat(tier)}</span>${escapeHtml(clean)}</span>`;
  return `<span class="rank-chip rc-crowned champ ${/SEASON|MONTH/i.test(raw)?'champ-month':'champ-week'}"><span class="rc-top">${GVG_TROPHY_SVG}</span>${escapeHtml(clean)}</span>`;
}
function topBadgeStripMarkup(info){
  if(!info) return '';
  const list=GVG_MISSIONS.map((m,i)=>({m,t:Number(info.t?.[i])||0})).filter(x=>x.t>0).sort((a,b)=>b.t-a.t||a.m.n-b.m.n).slice(0,4);
  if(!list.length) return '';
  return `<div class="badge-strip">${list.map(x=>badgeImgMarkup(x.m.n,x.t,{alt:`${escapeHtml(x.m.name)} ${GVG_TIER_NAMES[x.t-1]}`,title:`${escapeHtml(x.m.name)} · ${GVG_TIER_NAMES[x.t-1]}`})).join('')}</div>`;
}
function fmtMissionValue(n,v){const x=Number(v)||0;return n===15?`${x.toFixed(1)}%`:String(Math.round(x*10)/10);}
const GVG_TIER_ICONS=['🥉','🥈','🥇','💠','💎'];
function achInner(norm,tier,sel){
  const info=state.badgeByGuild?.get(norm)||null;
  const tierOf=i=>Number(info?.t?.[i])||0;
  const counts=[1,2,3,4,5].map(T=>GVG_MISSIONS.filter((m,i)=>tierOf(i)>=T).length);
  const tabs=`<div class="ach-tabs">${[1,2,3,4,5].map(T=>`<button type="button" class="ach-tab k${T} ${T===tier?'active':''}" data-ach-tier="${T}"><b>${GVG_TIER_ICONS[T-1]}</b>${GVG_TIER_NAMES[T-1]}<span>${counts[T-1]}/20</span></button>`).join('')}</div>`;
  let detail=`<div class="hint" style="margin:0 0 10px">${GVG_TIER_NAMES[tier-1]} badges: ${counts[tier-1]}/20 unlocked. Tap any badge to see its mission.</div>`;
  if(sel){
    const m=GVG_MISSIONS[sel-1], i=sel-1, v=Number(info?.v?.[i])||0, row=state.badgeTierMap?.[m.n]?.[tier-1];
    const th=Number(row?.th)||0, min=Number(row?.min||0), unlocked=tierOf(i)>=tier;
    const played=Number(info?.v?.[0])||0;
    const pct=unlocked?100:(th?Math.max(0,Math.min(100,Math.round(v/th*100))):0);
    let progress=unlocked?'UNLOCKED':`${fmtMissionValue(m.n,v)} / ${fmtMissionValue(m.n,th)}`;
    if(!unlocked&&m.n===15&&played<min) progress=`${fmtMissionValue(15,v)} · needs ${min}+ matches (${played} played)`;
    detail=`<div class="ach-detail">${badgeImgMarkup(m.n,tier,{alt:escapeHtml(m.name),loading:'',fx:unlocked})}<div><strong>${m.name} • ${GVG_TIER_NAMES[tier-1]}</strong><small>${escapeHtml(m.req(th,min))}</small><div class="ach-bar"><i style="width:${pct}%"></i></div><em>${escapeHtml(progress)}</em></div></div>`;
  }
  const cells=GVG_MISSIONS.map((m,i)=>`<button type="button" class="ach-cell ${tierOf(i)>=tier?'on':'off'} ${sel===m.n?'sel':''}" data-ach-badge="${m.n}" aria-label="${escapeHtml(m.name)} ${GVG_TIER_NAMES[tier-1]}">${badgeImgMarkup(m.n,tier,{fx:tierOf(i)>=tier})}<span>${m.name}</span></button>`).join('');
  return `${tabs}${detail}<div class="ach-grid2">${cells}</div>`;
}
function renderAchievements(profile){
  if(!state.badgeConfig?.length) return '<div class="guild-badge-section-title">ACHIEVEMENTS</div><div class="hint">Achievements are not available right now.</div>';
  const norm=normalizeGuild(profile?.guild_name_normalized||profile?.guild_name||'');
  const info=state.badgeByGuild?.get(norm)||null;
  const score=info?.score||0;
  let start=1;
  for(let T=5;T>=1;T-=1){ if(GVG_MISSIONS.some((m,i)=>(Number(info?.t?.[i])||0)>=T)){start=T;break;} }
  return `<div class="guild-badge-section-title">ACHIEVEMENTS • ${score}/100 BADGES</div><div class="ach-wrap" data-guild="${escapeHtml(norm)}" data-tier="${start}">${achInner(norm,start,0)}</div>`;
}
document.addEventListener('click',event=>{
  const tab=event.target.closest?.('[data-ach-tier]');
  if(tab){const w=tab.closest('.ach-wrap'); if(w){w.dataset.tier=tab.dataset.achTier; w.innerHTML=achInner(w.dataset.guild,Number(w.dataset.tier),0);} return;}
  const cell=event.target.closest?.('[data-ach-badge]');
  if(cell){const w=cell.closest('.ach-wrap'); if(w){const cur=Number(cell.dataset.achBadge); w.innerHTML=achInner(w.dataset.guild,Number(w.dataset.tier),cur);} }
});
function numberMetric(p,key){return Number(p?.[key]||0);}
function guildAvatarMarkup(p,small=false){return p?.guild_logo_url?`<div class="guild-profile-avatar" ${small?'style="width:56px;height:56px;flex-basis:56px"':''}><img src="${escapeHtml(p.guild_logo_url)}" alt="${escapeHtml(p.guild_name)} logo" loading="lazy" /></div>`:`<div class="guild-profile-avatar" ${small?'style="width:56px;height:56px;flex-basis:56px"':''}><span class="avatar-fallback">🛡️</span></div>`;}

/* Guild ranking list: the guild with the MOST WINS is on top. Ties: better win rate, then fewer losses, then more matches played, then name.
   Guilds that have played at least one match get a rank number; guilds with no matches come last without one. */
function guildWinStats(p){const w=Number(p?.wins)||0,l=Number(p?.losses)||0,t=w+l;return {w,l,t,rate:t?w/t:-1};}
function rankGuildProfiles(list){
  const decorated=list.map(p=>({p,s:guildWinStats(p)}));
  decorated.sort((A,B)=>B.s.w-A.s.w||B.s.rate-A.s.rate||A.s.l-B.s.l||B.s.t-A.s.t||String(A.p.guild_name||'').localeCompare(String(B.p.guild_name||'')));
  let n=0;
  return decorated.map(x=>{x.p.rank_no=x.s.t>0?++n:0;x.p.win_rate_pct=x.s.t?Math.round(x.s.rate*1000)/10:null;x.p.matches_played=x.s.t;return x.p;});
}
function renderPublicGuildProfiles(){
  const target=$('public-guild-profile-grid'); if(!target)return;
  const q=String($('public-guild-profile-search')?.value||'').trim().toLowerCase();
  const rows=(state.guildProfiles||[]).filter(p=>!q||String(p.guild_name||'').toLowerCase().includes(q)||String(p.guild_uid||'').toLowerCase().includes(q));
  const count=$('public-profile-count');if(count)count.textContent=`${rows.length} GUILDS`;
  target.innerHTML=rows.length?rows.map(p=>{const info=guildBadgeInfo(p);return `<article class="guild-profile-card" data-rt="${Number(info?.rt)||0}">${gvgFrame(p.guild_name)}${guildAvatarMarkup(p,true)}<div class="guild-profile-main"><div class="guild-profile-name">${p.rank_no?`<span class="rank-no">#${p.rank_no}</span>`:''}${escapeHtml(p.guild_name)}</div><div class="guild-profile-uid">UID: ${escapeHtml(p.guild_uid||'Not added')}</div>${titleChipMarkup(info?.title)}${p.profile_incomplete?'<div class="guild-profile-meta">PROFILE SETUP PENDING · MATCH STATS NOT AVAILABLE</div>':`<div class="guild-profile-meta">${numberMetric(p,'total_played')} PLAYED · ${numberMetric(p,'wins')}W / ${numberMetric(p,'losses')}L${p.win_rate_pct!==null&&p.win_rate_pct!==undefined?` · <span class="wr-chip">${p.win_rate_pct}% WIN RATE</span>`:''}</div><div class="guild-profile-meta">🏆 ${numberMetric(p,'weekly_trophies')} weekly · ${numberMetric(p,'monthly_trophies')} monthly</div>${topBadgeStripMarkup(info)}`}<button class="btn btn-green btn-small" style="margin-top:8px" type="button" data-action="open-public-guild-profile" data-guild="${escapeHtml(p.guild_name_normalized||normalizeGuild(p.guild_name))}">VIEW PROFILE</button></div></article>`;}).join(''):'<div class="empty">No approved guild profiles match this search.</div>';
}
function setLogoCooldownNote(profile){
  const note=$('guild-logo-cooldown-note'),file=$('guild-profile-logo');if(!note||!file)return;
  const changed=profile?.guild_logo_changed_at?new Date(profile.guild_logo_changed_at).getTime():0;
  const readyAt=changed?changed+3*24*60*60*1000:Date.now();
  const remaining=readyAt-Date.now();
  if(remaining>0){const days=Math.floor(remaining/86400000),hours=Math.ceil((remaining%86400000)/3600000);note.textContent=`Logo change cooldown active. You can change the logo again in approximately ${days} day(s), ${hours} hour(s). Guild UID can still be edited.`;file.disabled=true;}
  else{note.textContent=changed?'Logo change is available. After saving a new logo, the next change is locked for 3 days.':'First logo upload is available immediately. After changing it, a 3-day cooldown applies.';file.disabled=false;}
}
function populateMyGuildProfileEditor(){
  const input=$('guild-profile-uid');if(!input||!state.guild){refreshMyProfileForm();return;}
  const mine=(state.guildProfiles||[]).find(p=>String(p.guild_name_normalized||'')===String(state.guild.guild_name_normalized||normalizeGuild(state.guild.guild_name)));
  if(mine){input.value=mine.guild_uid||'';setLogoCooldownNote(mine);}else{input.value='';setLogoCooldownNote(null);}
}
async function loadPublicGuildProfiles(){
  const target=$('public-guild-profile-grid');
  if(target)target.innerHTML='<div class="empty">Loading approved guild profiles...</div>';
  try{
    const registryPromise=state.guest
      ? Promise.resolve({data:null,error:new Error('guest')})
      : state.registeredGuildsLoaded
      ? Promise.resolve({data:state.registeredGuilds,error:null})
      : Promise.resolve(db.rpc('get_gvg_registered_guilds')).catch(error=>({data:null,error}));
    const [profilesResult,badgeResult,registryResult]=await Promise.all([
      Promise.resolve(readRpc('get_gvg_public_guild_profiles')).catch(error=>({data:null,error})),
      Promise.resolve(readRpc('get_gvg_badges_v2')).catch(error=>({data:null,error})),
      registryPromise
    ]);

    const profilesOk=!profilesResult.error;
    const registryOk=!registryResult.error&&Array.isArray(registryResult.data);
    if(!profilesOk)console.warn('Public guild profile RPC failed; attempting approved registry fallback:',profilesResult.error);
    if(badgeResult.error)console.warn('Badge progress is temporarily unavailable; guild cards will still load:',badgeResult.error);
    if(registryOk){
      state.registeredGuilds=registryResult.data;
      state.registeredGuildsLoaded=true;
    }

    const profiles=profilesOk&&Array.isArray(profilesResult.data)?profilesResult.data:[];
    applyBadgeData(!badgeResult.error?badgeResult.data:null);
    const byGuild=new Map();
    profiles.forEach(profile=>{
      const key=normalizeGuild(profile.guild_name_normalized||profile.guild_name||'');
      if(key&&!byGuild.has(key))byGuild.set(key,{...profile});
    });

    // Approved guilds with missing profile rows remain visible as incomplete cards.
    // Never expose pending/rejected/banned entries through this fallback.
    (state.registeredGuilds||[]).forEach(guild=>{
      const key=normalizeGuild(guild.guild_name_normalized||guild.guild_name||'');
      const status=String(guild.approval_status||'').toLowerCase();
      const isBanned=Boolean(guild.is_banned||(guild.ban_until&&new Date(guild.ban_until)>new Date()));
      if(!key||status!=='approved'||isBanned||byGuild.has(key))return;
      byGuild.set(key,{
        guild_name:guild.guild_name,
        guild_name_normalized:key,
        guild_uid:'',guild_logo_url:'',
        total_played:0,wins:0,losses:0,win_rate:0,
        weekly_trophies:0,monthly_trophies:0,
        profile_incomplete:true
      });
    });

    if(!byGuild.size&&!profilesOk&&!registryOk){
      throw profilesResult.error||registryResult.error||new Error('Could not load guild profiles or the approved guild directory.');
    }

    state.guildProfiles=rankGuildProfiles([...byGuild.values()].map(profile=>({...profile})));
    renderPublicGuildProfiles();
    populateMyGuildProfileEditor();
  }catch(error){
    console.error('Guild profiles failed:',error);
    if(target)target.innerHTML=`<div class="empty">Could not load profiles: ${escapeHtml(humanizeError(error))}</div>`;
    showStatus('guild-profile-status','error',humanizeError(error));
  }
}
function openPublicGuildProfile(norm){
  const p=(state.guildProfiles||[]).find(x=>normalizeGuild(x.guild_name_normalized||x.guild_name)===normalizeGuild(norm));if(!p)return;
  const info=guildBadgeInfo(p);
  const unlocked=info?.score||0;
  const statsMarkup=p.profile_incomplete
    ? '<div class="hint" style="margin-top:10px">This approved guild is listed, but its public profile data has not been created yet. UID, logo, match statistics and achievements will appear after profile data is available.</div>'
    : `<div class="guild-badge-section-title">MATCH RECORD</div><div class="guild-profile-kpis"><div class="guild-profile-kpi"><span>Played</span><strong>${numberMetric(p,'total_played')}</strong></div><div class="guild-profile-kpi"><span>Wins</span><strong>${numberMetric(p,'wins')}</strong></div><div class="guild-profile-kpi"><span>Losses</span><strong>${numberMetric(p,'losses')}</strong></div><div class="guild-profile-kpi"><span>Win Rate</span><strong>${Number(p.win_rate||0).toFixed(1)}%</strong></div></div>
    <div class="guild-badge-section-title">HONOURS &amp; STREAKS</div><div class="guild-profile-kpis"><div class="guild-profile-kpi"><span>Weekly trophies</span><strong>🏆 ${numberMetric(p,'weekly_trophies')}</strong></div><div class="guild-profile-kpi"><span>Monthly trophies</span><strong>👑 ${numberMetric(p,'monthly_trophies')}</strong></div><div class="guild-profile-kpi"><span>Top 10 weeks</span><strong>${numberMetric(p,'top10_weeks')}</strong></div><div class="guild-profile-kpi"><span>Longest streak</span><strong>${numberMetric(p,'max_win_streak')}</strong></div></div>${renderAchievements(p)}<div class="hint" style="margin-top:12px">Statistics use approved results only. Trophies are official awards added by the GVG Admin.</div>`;
  const html=`<div class="modal-head"><div><div class="kicker">Public Guild Profile</div><h3>${escapeHtml(p.guild_name)}${groupIcon(p.guild_name)}</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div>
    <div style="display:flex;align-items:center;gap:12px;margin:12px 0">${guildAvatarMarkup(p,true)}<div><div style="font-weight:900">GUILD UID</div><div class="guild-profile-uid">${escapeHtml(p.guild_uid||'Not added yet')}</div>${p.profile_incomplete?'':`<div class="guild-profile-meta">${unlocked}/100 badges earned</div>`}${titleChipMarkup(info?.title)}</div></div>${statsMarkup}`;
  openModal(html);
  fillGuildProfileExtras(p.guild_name_normalized||normalizeGuild(p.guild_name));
}
function publicStoragePathFromUrl(publicUrl,bucket){
  try{
    const url=new URL(String(publicUrl||''));
    const projectHost=new URL(SUPABASE_URL).hostname.toLowerCase();
    if(url.protocol!=='https:'||url.hostname.toLowerCase()!==projectHost)return null;
    const marker=`/storage/v1/object/public/${bucket}/`;
    const index=url.pathname.indexOf(marker);
    if(index<0)return null;
    const path=decodeURIComponent(url.pathname.slice(index+marker.length));
    return path && !path.split('/').some(part=>part==='..') ? path : null;
  }catch{return null;}
}
async function removeReplacedStorageObject(publicUrl,bucket){
  const objectPath=publicStoragePathFromUrl(publicUrl,bucket);
  if(!objectPath)return;
  try{
    const {error}=await db.storage.from(bucket).remove([objectPath]);
    if(error)console.warn(`Could not remove replaced ${bucket} object:`,error.message);
  }catch(error){console.warn(`Could not remove replaced ${bucket} object:`,error?.message||error);}
}

async function uploadGuildLogo(file){
  if(!state.user)throw new Error('LOGIN_REQUIRED: Login to update your guild profile.');
  if(file.size>2*1024*1024)throw new Error('Guild logo must be 2 MB or smaller.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Use JPG, PNG or WEBP for the guild logo.');
  const optimized=await compressImageForStorage(file,{maxDimension:640,targetBytes:320*1024,qualities:[0.86,0.80,0.74]});
  const ext=getUploadImageExtension(optimized);
  const path=`${state.user.id}/${crypto.randomUUID()}.${ext}`;
  const {error}=await db.storage.from('guild-logos').upload(path,optimized,{
    upsert:false,
    contentType:optimized.type||file.type,
    cacheControl:'31536000'
  });
  if(error)throw error;
  const {data}=db.storage.from('guild-logos').getPublicUrl(path);
  if(!data?.publicUrl)throw new Error('Could not create public Guild Logo URL.');
  return data.publicUrl;
}
async function saveMyGuildProfile(e){
  e.preventDefault();clearStatus('guild-profile-status');
  if(!guildApproved())return showStatus('guild-profile-status','error','Only an approved, active guild can update its profile.');
  const myNorm=normalizeGuild(state.guild?.guild_name_normalized||state.guild?.guild_name||'');
  const profile=(state.guildProfiles||[]).find(p=>normalizeGuild(p.guild_name_normalized||p.guild_name||'')===myNorm);
  const file=$('guild-profile-logo').files?.[0]||null;
  if(file){const changed=profile?.guild_logo_changed_at?new Date(profile.guild_logo_changed_at).getTime():0;if(changed&&Date.now()<changed+3*24*60*60*1000)return showStatus('guild-profile-status','error','LOGO COOLDOWN: Your guild logo can only be changed once every 3 days.');}
  let uploadedLogoUrl=null;
  const previousLogoUrl=profile?.guild_logo_url ?? state.guild?.guild_logo_url ?? null;
  try{
    setBusy('guild-profile-save',true,'SAVE GUILD PROFILE');
    let logoUrl=previousLogoUrl;
    if(file){uploadedLogoUrl=await uploadGuildLogo(file);logoUrl=uploadedLogoUrl;}
    const {error}=await db.rpc('save_gvg_guild_profile',{p_guild_uid:$('guild-profile-uid').value.trim()||null,p_logo_url:logoUrl});
    if(error)throw error;
    if(file&&previousLogoUrl&&previousLogoUrl!==logoUrl)await removeReplacedStorageObject(previousLogoUrl,'guild-logos');
    $('guild-profile-logo').value='';
    showStatus('guild-profile-status','ok','Guild profile saved. Old logo file cleanup was requested; the active logo was kept.');
    clearSectionCache('member:guild-profiles');
    await loadPublicGuildProfiles();markSectionLoaded('member:guild-profiles');
  }catch(error){
    if(uploadedLogoUrl)await removeReplacedStorageObject(uploadedLogoUrl,'guild-logos');
    showStatus('guild-profile-status','error',humanizeError(error));
  }
  finally{setBusy('guild-profile-save',false,'SAVE GUILD PROFILE');}
}
function setPfChip(id,kind,text){const c=$(id);if(!c)return;c.className=`pf-chip ${kind}`;c.textContent=text;}
async function loadMyGuildNameChangeStatus(){
  const input=$('pf-name'),note=$('pf-note-name');
  if(!input||!note)return;
  if(!state.user||!state.guild){setPfChip('pf-chip-name','','LOGIN');note.textContent='Login with an approved guild account.';input.disabled=true;return;}
  try{
    const {data,error}=await db.rpc('get_my_gvg_guild_name_change_status');if(error)throw error;
    const row=Array.isArray(data)?(data[0]||null):data;state.guildNameChangeStatus=row;
    const status=String(row?.request_status||'');
    const requested=String(row?.requested_guild_name||'');
    const availableAt=row?.name_change_available_at?new Date(row.name_change_available_at):null;
    const cooldown=Boolean(availableAt&&Number.isFinite(availableAt.getTime())&&availableAt.getTime()>Date.now()+60000);
    if(status==='pending'){
      setPfChip('pf-chip-name','pending','PENDING APPROVAL');
      note.textContent=`Your request for "${requested}" is waiting for Admin approval. Your current name stays active until then.`;
      input.disabled=true;
    }else if(cooldown){
      setPfChip('pf-chip-name','locked','LOCKED');
      note.textContent=`Locked until ${formatDateTime(availableAt.toISOString())} Pakistan time (3-day rule after an approved change).`;
      input.disabled=true;
    }else{
      setPfChip('pf-chip-name','ready','READY');
      note.textContent=status==='rejected'?'Your last request was rejected. A new name needs Admin approval.':'A new name needs Admin approval. Your current name stays active until then.';
      input.disabled=false;
    }
  }catch(error){
    state.guildNameChangeStatus=null;
    setPfChip('pf-chip-name','locked','UNAVAILABLE');
    note.textContent=`Could not check the name status: ${humanizeError(error)}`;
    input.disabled=true;
    console.error('Guild name-change status check failed:',error);
  }
}
function myGuildProfileRow(){
  const myNorm=normalizeGuild(state.guild?.guild_name_normalized||state.guild?.guild_name||'');
  return (state.guildProfiles||[]).find(p=>normalizeGuild(p.guild_name_normalized||p.guild_name||'')===myNorm)||null;
}
function logoLockInfo(profile){
  const changed=profile?.guild_logo_changed_at?new Date(profile.guild_logo_changed_at).getTime():0;
  const readyAt=changed?changed+3*24*60*60*1000:0;
  return {locked:Boolean(readyAt&&readyAt>Date.now()),readyAt,hasLogo:Boolean(profile?.guild_logo_url)};
}
async function refreshMyProfileForm(){
  const g=state.guild;
  if(!g||!$('my-profile-form'))return;
  $('pf-current-name').textContent=g.guild_name||'—';
  $('pf-current-contact').textContent=g.contact?formatContact(g.contact):'—';
  if(!(state.guildProfiles||[]).length){try{await loadPublicGuildProfiles();}catch{}}
  const mine=myGuildProfileRow();
  $('pf-current-uid').textContent=mine?.guild_uid?String(mine.guild_uid):'Not added yet';
  const lock=logoLockInfo(mine);
  const logoInput=$('pf-logo');
  $('pf-current-logo').textContent=lock.hasLogo?'A logo is set. PNG / JPG / WEBP, max 2 MB.':'No logo yet. PNG / JPG / WEBP, max 2 MB.';
  if(lock.locked){
    setPfChip('pf-chip-logo','locked','LOCKED');
    $('pf-note-logo').textContent=`Locked until ${formatDateTime(new Date(lock.readyAt).toISOString())} Pakistan time (3-day rule).`;
    if(logoInput){logoInput.value='';logoInput.disabled=true;}
  }else{
    setPfChip('pf-chip-logo','ready','READY');
    $('pf-note-logo').textContent=lock.hasLogo?'After you change the logo it is locked for 3 days.':'Your first logo upload is allowed at once. After that it is locked for 3 days.';
    if(logoInput)logoInput.disabled=false;
  }
  const uidInput=$('pf-uid');if(uidInput)uidInput.disabled=false;
  await loadMyGuildNameChangeStatus();
}
async function saveMyProfile(e){
  e.preventDefault();clearStatus('my-profile-status');
  if(!guildApproved())return showStatus('my-profile-status','error','Only an approved, active guild can update its profile.');
  const nameNew=$('pf-name').value.trim().replace(/\s+/g,' ');
  const contactNew=$('pf-contact').value.trim();
  const uidNew=$('pf-uid').value.trim();
  const file=$('pf-logo').files?.[0]||null;
  if(!nameNew&&!contactNew&&!uidNew&&!file)return showStatus('my-profile-status','error','Nothing to save. Fill in at least one field.');
  const results=[];let anyError=false,anyOk=false;
  const add=(kind,text)=>{results.push({kind,text});if(kind==='error')anyError=true;if(kind==='ok')anyOk=true;};
  setBusy('my-profile-save',true,'SAVE CHANGES');
  try{
    await refreshMyProfileForm();
    const mine=myGuildProfileRow();
    const lock=logoLockInfo(mine);

    /* ---- UID + logo (one database call) ---- */
    const currentUid=String(mine?.guild_uid||'');
    const uidChanged=Boolean(uidNew)&&uidNew!==currentUid;
    const useLogo=Boolean(file)&&!lock.locked;
    if(file&&lock.locked)add('skip',`Logo skipped: locked until ${formatDateTime(new Date(lock.readyAt).toISOString())} Pakistan time.`);
    if(uidNew&&!uidChanged)add('skip','UID skipped: it is already '+uidNew+'.');
    if(uidChanged||useLogo){
      let uploaded=null;
      const previousLogo=mine?.guild_logo_url??state.guild?.guild_logo_url??null;
      try{
        let logoUrl=previousLogo;
        if(useLogo){uploaded=await uploadGuildLogo(file);logoUrl=uploaded;}
        const {error}=await db.rpc('save_gvg_guild_profile',{p_guild_uid:(uidChanged?uidNew:currentUid)||null,p_logo_url:logoUrl});
        if(error)throw error;
        if(useLogo&&previousLogo&&previousLogo!==logoUrl)await removeReplacedStorageObject(previousLogo,'guild-logos');
        add('ok',[uidChanged?'Guild UID updated':'',useLogo?'Guild logo updated':''].filter(Boolean).join(' and ')+'.');
        $('pf-uid').value='';$('pf-logo').value='';
      }catch(error){
        if(uploaded)await removeReplacedStorageObject(uploaded,'guild-logos');
        add('error','UID / logo: '+humanizeError(error));
      }
    }

    /* ---- Contact number ---- */
    if(contactNew){
      const digits=contactNew.replace(/\D/g,'');
      if(digits.length<10||digits.length>15)add('error','Phone number: enter 10 to 15 digits.');
      else{
        try{
          const {error}=await db.rpc('update_my_gvg_contact',{p_contact:contactNew});
          if(error)throw error;
          add('ok','Phone number updated. New challenges will use it.');
          $('pf-contact').value='';
        }catch(error){add('error','Phone number: '+humanizeError(error));}
      }
    }

    /* ---- Guild name (goes to Admin approval) ---- */
    if(nameNew){
      const st=state.guildNameChangeStatus;
      const availableAt=st?.name_change_available_at?new Date(st.name_change_available_at):null;
      if(st?.request_status==='pending')add('skip','Name skipped: a name request is already waiting for Admin approval.');
      else if(availableAt&&Number.isFinite(availableAt.getTime())&&availableAt.getTime()>Date.now()+60000)add('skip',`Name skipped: locked until ${formatDateTime(availableAt.toISOString())} Pakistan time.`);
      else if(!isSimpleGuildName(nameNew))add('error','Name: '+SIMPLE_GUILD_NAME_MESSAGE);
      else if(normalizeGuild(nameNew)===normalizeGuild(state.guild?.guild_name))add('skip','Name skipped: it is the same as your current name.');
      else{
        try{
          const {error}=await db.rpc('request_gvg_guild_name_change',{p_requested_guild_name:nameNew});
          if(error)throw error;
          add('ok',`Name request "${nameNew}" sent to Admin for approval. Your current name stays active until it is approved.`);
          $('pf-name').value='';
        }catch(error){add('error','Name: '+humanizeError(error));}
      }
    }

    clearSectionCache('member:guild-profiles');cacheClear('rpc:get_gvg_public_guild_profiles');cacheClear('rpc:get_gvg_badges_v2');
    try{await loadMyGuild();await renderMemberIdentity();await loadPublicGuildProfiles();markSectionLoaded('member:guild-profiles');}catch(refreshError){console.warn('Profile refresh failed:',refreshError);}
    await loadMyGuildHub();
    await refreshMyProfileForm();
  }finally{setBusy('my-profile-save',false,'SAVE CHANGES');}
  const el=$('my-profile-status');
  if(el){
    el.className=`status show ${anyError?'error':(anyOk?'ok':'error')}`;
    el.innerHTML=`<ul class="pf-results">${results.map(r=>`<li>${r.kind==='ok'?'✅':(r.kind==='skip'?'⏸️':'⚠️')} ${escapeHtml(r.text)}</li>`).join('')}</ul>`;
  }
}
async function submitGuildNameChangeRequest(e){
  e.preventDefault();clearStatus('guild-name-change-status');
  if(!guildApproved())return showStatus('guild-name-change-status','error','Only an approved, active guild can request a name change.');
  const liveStatus=state.guildNameChangeStatus;
  const availableAt=liveStatus?.name_change_available_at?new Date(liveStatus.name_change_available_at):null;
  if(liveStatus?.request_status==='pending')return showStatus('guild-name-change-status','error','Your current name-change request is already pending Admin approval.');
  if(availableAt&&Number.isFinite(availableAt.getTime())&&availableAt.getTime()>Date.now()+60000)return showStatus('guild-name-change-status','error',`Name-change cooldown is active until ${formatDateTime(availableAt.toISOString())} Pakistan time.`);
  const requested=$('guild-name-change-input').value.trim().replace(/\s+/g,' ');
  if(!isSimpleGuildName(requested))return showStatus('guild-name-change-status','error',SIMPLE_GUILD_NAME_MESSAGE);
  if(normalizeGuild(requested)===normalizeGuild(state.guild?.guild_name))return showStatus('guild-name-change-status','error','Enter a different guild name.');
  try{
    setBusy('guild-name-change-submit',true,'SENDING REQUEST');
    const {error}=await db.rpc('request_gvg_guild_name_change',{p_requested_guild_name:requested});if(error)throw error;
    $('guild-name-change-input').value='';
    showStatus('guild-name-change-status','ok','Name-change request sent. Your current name has not changed. Admin approval is required.');
    await loadMyGuildNameChangeStatus();
  }catch(error){showStatus('guild-name-change-status','error',humanizeError(error));}
  finally{setBusy('guild-name-change-submit',false,'SEND NAME CHANGE REQUEST');await loadMyGuildNameChangeStatus();}
}
function renderAdminGuildNameChangeRequests(){
  const target=$('admin-name-change-list');if(!target)return;
  const rows=state.guildNameChangeRequests||[];
  const tab=$('admin-name-change-tab');if(tab)tab.textContent='NAME CHANGE REQUESTS';
  target.innerHTML=rows.length?rows.map(r=>`<article class="challenge-card"><div class="meta-row"><div><div class="kicker">Pending approval</div><div class="name">${escapeHtml(r.current_guild_name||'Guild')} → ${escapeHtml(r.requested_guild_name||'New name')}</div><div class="subtle">Requested: ${escapeHtml(formatDateTime(r.requested_at))} PKT</div><div class="subtle">Request ID: ${escapeHtml(String(r.id||'').slice(0,8))}</div></div><span class="status-pill status-pending">PENDING</span></div><div class="divider"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-green btn-small" type="button" data-action="approve-guild-name-change" data-id="${escapeHtml(r.id)}">APPROVE NAME</button><button class="btn btn-red btn-small" type="button" data-action="reject-guild-name-change" data-id="${escapeHtml(r.id)}">REJECT REQUEST</button></div></article>`).join(''):'<div class="empty">No pending guild name-change requests.</div>';
}
async function loadAdminGuildNameChangeRequests(){
  const target=$('admin-name-change-list');if(target)target.innerHTML='<div class="empty">Loading name-change requests...</div>';
  try{const {data,error}=await adminDb.rpc('admin_get_gvg_guild_name_change_requests');if(error)throw error;state.guildNameChangeRequests=data||[];renderAdminGuildNameChangeRequests();}
  catch(error){if(target)target.innerHTML=`<div class="empty">Could not load requests: ${escapeHtml(humanizeError(error))}</div>`;console.error('Name-change requests failed:',error);}
}
async function reviewGuildNameChangeRequest(id,approve){
  const request=(state.guildNameChangeRequests||[]).find(r=>String(r.id)===String(id));if(!request)return;
  const decision=approve?'APPROVE':'REJECT';
  let reason='';
  if(approve){
    const yes=await appConfirm(`Are you sure you want to approve this name change?\n\n${request.current_guild_name}  \u2192  ${request.requested_guild_name}\n\nThe new name will replace the old one everywhere (results, points, Hall of Fame).`,{title:'Approve guild name change',confirmText:'YES, APPROVE',cancelText:'NO'});
    if(!yes)return;
  }else{
    const r=await appPrompt(`Enter the reason for rejecting ${request.current_guild_name} \u2192 ${request.requested_guild_name}.`,'Name-change request not approved.',{title:'Reject guild name change',confirmText:'REJECT REQUEST',placeholder:'Reason for rejection',required:true,danger:true});
    if(r===null)return;
    reason=r;
  }
  try{const {error}=await adminDb.rpc('admin_review_gvg_guild_name_change',{p_request_id:id,p_approve:approve,p_reason:reason.trim()||null});if(error)throw error;
    if(approve)invalidateGuildDirectoryCaches();
    showStatus('admin-name-change-status','ok',approve?`Guild name approved: ${request.current_guild_name} is now ${request.requested_guild_name}.`:'Guild name-change request rejected.');
    await Promise.all([loadAdminGuildNameChangeRequests(),loadAdminGuilds()]);
  }catch(error){showStatus('admin-name-change-status','error',humanizeError(error));}
}

function trophySvg(){return `<svg viewBox="0 0 220 250" role="img" aria-label="Gold and ruby 3D GVG championship trophy" focusable="false"><defs>
<linearGradient id="gvg-cup-front" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff7c8"/><stop offset=".16" stop-color="#f7d36b"/><stop offset=".34" stop-color="#9e6719"/><stop offset=".52" stop-color="#fff0a0"/><stop offset=".72" stop-color="#cc8b21"/><stop offset="1" stop-color="#fff0a0"/></linearGradient>
<linearGradient id="gvg-cup-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#57340a"/><stop offset=".34" stop-color="#b87919"/><stop offset=".62" stop-color="#70430d"/><stop offset="1" stop-color="#2d220b"/></linearGradient>
<linearGradient id="gvg-cup-rim" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fffbd5"/><stop offset=".32" stop-color="#e4b64c"/><stop offset=".65" stop-color="#80500f"/><stop offset="1" stop-color="#ffeaa0"/></linearGradient>
<linearGradient id="gvg-cup-green" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffd6dd"/><stop offset=".24" stop-color="#ff4d6a"/><stop offset=".56" stop-color="#c8102e"/><stop offset="1" stop-color="#4a0510"/></linearGradient>
<linearGradient id="gvg-cup-base" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#332008"/><stop offset=".18" stop-color="#f0c75c"/><stop offset=".45" stop-color="#8a5a13"/><stop offset=".72" stop-color="#ffe6a0"/><stop offset="1" stop-color="#503008"/></linearGradient>
<radialGradient id="gvg-cup-glow"><stop stop-color="#ffd27a" stop-opacity=".42"/><stop offset="1" stop-color="#c8102e" stop-opacity="0"/></radialGradient>
<filter id="gvg-cup-shadow" x="-40%" y="-35%" width="180%" height="190%"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<ellipse cx="110" cy="225" rx="74" ry="13" fill="#000" opacity=".65" filter="url(#gvg-cup-shadow)"/><ellipse cx="110" cy="220" rx="68" ry="15" fill="url(#gvg-cup-glow)"/>
<!-- Deep rear/side silhouette gives the cup visible thickness when tilted. -->
<path d="M48 47Q30 42 25 55Q21 93 54 111L68 113L74 100L59 93Q39 78 42 59L53 61Z" fill="url(#gvg-cup-side)" stroke="#4a2d0a" stroke-width="3"/>
<path d="M172 47Q190 42 195 55Q199 93 166 111L152 113L146 100L161 93Q181 78 178 59L167 61Z" fill="url(#gvg-cup-side)" stroke="#4a2d0a" stroke-width="3"/>
<path d="M51 37L169 37L160 93Q156 120 128 132L126 158L94 158L92 132Q64 120 60 93Z" fill="url(#gvg-cup-side)" stroke="#4e300a" stroke-width="4" stroke-linejoin="round"/>
<path d="M55 39L165 39L157 90Q153 113 110 130Q67 113 63 90Z" fill="url(#gvg-cup-front)" stroke="#fff0a0" stroke-width="2.5" stroke-linejoin="round"/>
<!-- Inner cup panel, bevelled edges and engraved facets. -->
<path d="M68 49L152 49L145 88Q142 106 110 119Q78 106 75 88Z" fill="#704711" opacity=".75"/>
<path d="M72 48L148 48L142 85Q139 101 110 114Q81 101 78 85Z" fill="url(#gvg-cup-front)" stroke="#fff4c0" stroke-width="1.6"/>
<path d="M72 49L87 55L87 91L101 108L82 94Q77 89 75 77Z" fill="#fff6ce" opacity=".55"/>
<path d="M148 49L135 55L132 91L119 108L138 94Q143 89 145 77Z" fill="#6d410c" opacity=".50"/>
<path d="M110 58L131 80L110 103L89 80Z" fill="url(#gvg-cup-green)" stroke="#f7d66e" stroke-width="3" stroke-linejoin="round"/>
<path d="M110 64L122 80L110 93Z" fill="#ffe3e8" opacity=".85"/><path d="M110 64L98 80L110 93Z" fill="#7d0d20" opacity=".92"/>
<path d="M58 38L162 38L165 46L55 46Z" fill="url(#gvg-cup-rim)" stroke="#68410e" stroke-width="2"/>
<path d="M49 39Q110 31 171 39" fill="none" stroke="#fff6c1" stroke-width="3" stroke-linecap="round"/>
<!-- Stem and beveled plinth. -->
<path d="M94 128L126 128L131 166L119 176L101 176L89 166Z" fill="url(#gvg-cup-side)" stroke="#5d3a0b" stroke-width="3"/>
<path d="M100 132L120 132L124 163L116 169L104 169L96 163Z" fill="url(#gvg-cup-front)" stroke="#ffe8a0" stroke-width="2"/>
<path d="M101 140L119 140L117 158L103 158Z" fill="url(#gvg-cup-green)" stroke="#f7d66e" stroke-width="1.5"/>
<path d="M78 169L142 169L151 188L69 188Z" fill="url(#gvg-cup-side)" stroke="#4e300a" stroke-width="3"/>
<path d="M71 176L149 176L143 187L77 187Z" fill="url(#gvg-cup-rim)" stroke="#fff0a0" stroke-width="1.5"/>
<path d="M62 188L158 188L170 204L50 204Z" fill="url(#gvg-cup-side)" stroke="#4e300a" stroke-width="3"/>
<path d="M55 191L165 191L156 201L64 201Z" fill="url(#gvg-cup-base)" stroke="#ffe6a0" stroke-width="1.5"/>
<path d="M47 204L173 204L182 215L38 215Z" fill="url(#gvg-cup-rim)" stroke="#70470f" stroke-width="3"/>
<path d="M40 214L180 214L174 225L46 225Z" fill="url(#gvg-cup-base)" stroke="#3d290a" stroke-width="3"/>
<path d="M70 52L76 79M82 45L86 57M143 50L137 76" stroke="#fffbd7" stroke-width="3" stroke-linecap="round" opacity=".76"/>
<path d="M52 233H168" stroke="#ff4d6a" stroke-width="2.5" stroke-linecap="round" opacity=".85"/>
</svg>`;}
function bindTrophy3D(root=document){
  root.querySelectorAll('[data-trophy-3d]:not([data-trophy-bound])').forEach(el=>{
    el.dataset.trophyBound='1';
    let down=false,lastX=0,lastY=0,rx=-7,ry=-8,pointerId=null,vx=0,vy=0,inertiaFrame=0;
    const reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
    const apply=()=>{el.style.transform=`perspective(1050px) rotateX(${rx}deg) rotateY(${ry}deg)`;};
    const stopInertia=()=>{if(inertiaFrame){cancelAnimationFrame(inertiaFrame);inertiaFrame=0;}};
    const glide=()=>{
      if(reduceMotion||Math.abs(vx)+Math.abs(vy)<.12){stopInertia();return;}
      ry=clamp(ry+vx,-42,42);rx=clamp(rx+vy,-27,27);vx*=.91;vy*=.91;apply();
      inertiaFrame=requestAnimationFrame(glide);
    };
    const end=(e,allowGlide=true)=>{
      if(!down)return;
      if(pointerId!==null&&e?.pointerId!==undefined&&e.pointerId!==pointerId)return;
      down=false;pointerId=null;el.classList.remove('is-dragging');
      if(allowGlide&&!reduceMotion)glide();
    };
    if(!el.hasAttribute('tabindex'))el.tabIndex=0;
    el.setAttribute('aria-roledescription','interactive 3D trophy');
    apply();
    el.addEventListener('pointerdown',e=>{
      if(e.pointerType==='mouse'&&e.button!==0)return;
      stopInertia();down=true;pointerId=e.pointerId;lastX=e.clientX;lastY=e.clientY;vx=0;vy=0;
      el.classList.add('is-dragging');try{el.setPointerCapture(e.pointerId);}catch{}e.preventDefault();
    });
    el.addEventListener('pointermove',e=>{
      if(!down||e.pointerId!==pointerId)return;
      const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;
      /* Keep the cup broadside: never rotate to a paper-thin edge view. */
      ry=clamp(ry+dx*.55,-42,42);rx=clamp(rx-dy*.45,-27,27);vx=dx*.32;vy=-dy*.26;apply();
    });
    el.addEventListener('pointerup',e=>end(e,true));
    el.addEventListener('pointercancel',e=>end(e,false));
    el.addEventListener('lostpointercapture',e=>end(e,true));
    el.addEventListener('keydown',e=>{
      let handled=true;
      if(e.key==='ArrowLeft')ry=clamp(ry-7,-42,42);
      else if(e.key==='ArrowRight')ry=clamp(ry+7,-42,42);
      else if(e.key==='ArrowUp')rx=clamp(rx-5,-27,27);
      else if(e.key==='ArrowDown')rx=clamp(rx+5,-27,27);
      else if(e.key==='Home'){rx=-7;ry=-8;}
      else handled=false;
      if(handled){stopInertia();vx=0;vy=0;apply();e.preventDefault();}
    });
  });
}

/* Monthly tournaments are SEASONS: September 2026 = Season 1, October 2026 = Season 2, November = Season 3,
   December = Season 4, January 2027 = Season 5, and so on (counted without a break). */
const GVG_SEASON_BASE_YEAR=2026, GVG_SEASON_BASE_MONTH=9;
function hofSeasonNumber(year,month){return (Number(year)-GVG_SEASON_BASE_YEAR)*12+Number(month)-GVG_SEASON_BASE_MONTH+1;}
/* In 2026 nothing was played before September, so a saved number below 9 is read directly as the season number (1, 2, ...). */
function hofSeasonOf(year,p){return (Number(year)===GVG_SEASON_BASE_YEAR&&Number(p)<GVG_SEASON_BASE_MONTH)?Number(p):hofSeasonNumber(year,p);}
function hofSeasonMonthName(season){const m=((Number(season)+GVG_SEASON_BASE_MONTH-2)%12+12)%12+1;return HOF_MONTH_NAMES[m-1];}
function hallPeriodLabel(type,number,year){
  if(type==='weekly')return `WEEK ${number}`;
  const y=Number(year)||Number(state.hofYear)||new Date().getFullYear();
  const season=hofSeasonOf(y,number);
  return season>=1?`SEASON ${season}`:new Intl.DateTimeFormat('en',{month:'long'}).format(new Date(Date.UTC(2020,number-1,1)));
}
const HOF_MONTH_NAMES=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
function isDefaultHofLabel(value){return /^(WEEK\s+\d+\s+CHAMPION|MONTHLY\s+CHAMPION|JANUARY\s+CHAMPION|FEBRUARY\s+CHAMPION|MARCH\s+CHAMPION|APRIL\s+CHAMPION|MAY\s+CHAMPION|JUNE\s+CHAMPION|JULY\s+CHAMPION|AUGUST\s+CHAMPION|SEPTEMBER\s+CHAMPION|OCTOBER\s+CHAMPION|NOVEMBER\s+CHAMPION|DECEMBER\s+CHAMPION)$/i.test(String(value||'').trim());}
function syncHofAwardLabelFromPeriod(force=false){
  const label=$('hof-award-label'),type=$('hof-award-type'),period=$('hof-award-period');
  if(!label||!type||!period)return;
  const current=String(label.value||'').trim();
  if(force||label.dataset.autoGenerated==='1'||!current||isDefaultHofLabel(current)){
    const number=Number(period.value)||1;
    label.value=type.value==='weekly'?`WEEK ${number} CHAMPION`:`${hallPeriodLabel('monthly',number,Number($('hof-award-year')?.value)||new Date().getFullYear())} CHAMPION`;
    label.dataset.autoGenerated='1';
  }
}
function isGenericTrophyLabel(label,type,period){
  const value=String(label||'').trim().replace(/\s+/g,' ').toUpperCase();
  const canonical=`${hallPeriodLabel(type,period)} CHAMPION`.toUpperCase();
  if(!value||value===canonical)return true;
  return /^(WEEK\s+\d+\s+CHAMPION|MONTHLY\s+CHAMPION|JANUARY\s+CHAMPION|FEBRUARY\s+CHAMPION|MARCH\s+CHAMPION|APRIL\s+CHAMPION|MAY\s+CHAMPION|JUNE\s+CHAMPION|JULY\s+CHAMPION|AUGUST\s+CHAMPION|SEPTEMBER\s+CHAMPION|OCTOBER\s+CHAMPION|NOVEMBER\s+CHAMPION|DECEMBER\s+CHAMPION)$/.test(value);
}
function canonicalTrophyTitle(award){
  const type=award?.award_type==='monthly'?'monthly':'weekly';
  const period=Number(award?.period_number)||1;
  return `${hallPeriodLabel(type,period,award?.award_year)} CHAMPION`;
}
function customTrophyLabel(award){
  const value=String(award?.trophy_label||'').trim();
  return value&&!isGenericTrophyLabel(value,award?.award_type,Number(award?.period_number))?value:'';
}
async function loadHallOfFame(){
  try{
    const [settingsRes,yearsRes]=await Promise.all([readRpc('get_gvg_hof_settings'),readRpc('get_gvg_hall_of_fame_years',{p_award_type:state.hofMode})]);
    if(settingsRes.error)throw settingsRes.error;if(yearsRes.error)throw yearsRes.error;
    const s=Array.isArray(settingsRes.data)?settingsRes.data[0]:settingsRes.data;if(s)state.hofSettings=s;
    const years=(yearsRes.data||[]).map(x=>Number(x&&typeof x==='object'?x.award_year:x)).filter(Number.isFinite);state.hofYears=years;if(!state.hofYear||!years.includes(Number(state.hofYear)))state.hofYear=Number(state.hofSettings.season_year||years[0]||new Date().getFullYear());
    document.querySelectorAll('[data-hof-type]').forEach(b=>b.classList.toggle('active',b.dataset.hofType===state.hofMode));
    renderHofYearGrid(years);await loadHallOfFameYear();
  }catch(error){console.error('Hall of Fame load failed:',error);$('hof-year-grid').innerHTML=`<div class="empty">Could not load Hall of Fame. Run the supplied Supabase migration first. ${escapeHtml(humanizeError(error))}</div>`;}
}
function renderHofYearGrid(years){const target=$('hof-year-grid');if(!target)return;target.innerHTML=(years||[]).length?years.map(y=>`<button class="hof-year-tile ${Number(y)===Number(state.hofYear)?'active':''}" type="button" data-action="hof-select-year" data-year="${Number(y)}">${Number(y)}<small>${state.hofMode==='weekly'?'WEEKLY SEASON':'MONTHLY ARCHIVE'}</small></button>`).join(''):'<div class="empty">No years available.</div>';}
async function loadHallOfFameYear(){
  const target=$('hof-selected-award');if(target)target.innerHTML='<div class="empty">Loading trophy archive...</div>';
  const {data,error}=await readRpc('get_gvg_hall_of_fame',{p_award_type:state.hofMode,p_award_year:Number(state.hofYear)});if(error)throw error;state.hofAwards=data||[];updateHofStats();
  const heading=$('hof-period-heading');if(heading)heading.textContent=state.hofMode==='weekly'?`${state.hofYear} • SELECT WEEK`:`${state.hofYear} • SELECT SEASON`;
  const maxAwardWeek=Math.max(0,...state.hofAwards.filter(a=>a.award_type==='weekly').map(a=>Number(a.period_number)||0));
  const maxAwardMonth=Math.max(0,...state.hofAwards.filter(a=>a.award_type==='monthly').map(a=>Number(a.period_number)||0));
  const selectedYear=Number(state.hofYear),seasonYear=Number(state.hofSettings.season_year);
  /* A new week tile appears by itself: the grid always reaches the highest week that has a champion (or the current week setting). */
  const maxWeek=selectedYear===seasonYear?Math.max(Number(state.hofSettings.current_week||1),maxAwardWeek):(selectedYear<seasonYear?Math.max(53,maxAwardWeek):Math.max(1,maxAwardWeek));
  let periods;
  if(state.hofMode==='weekly'){periods=Array.from({length:Math.max(1,Math.min(60,maxWeek))},(_,i)=>i+1);}
  else{
    const now=new Date(),curYear=now.getFullYear(),curMonth=now.getMonth()+1;
    const first=selectedYear===GVG_SEASON_BASE_YEAR?GVG_SEASON_BASE_MONTH:1;
    const last=selectedYear<curYear?12:(selectedYear===curYear?Math.max(curMonth,maxAwardMonth):Math.max(maxAwardMonth,0));
    const bySeason=new Map();
    state.hofAwards.filter(x=>x.award_type==='monthly').forEach(x=>{const p=Number(x.period_number);bySeason.set(hofSeasonOf(selectedYear,p),p);});
    for(let m=first;m<=Math.min(12,last);m+=1){const sn=hofSeasonOf(selectedYear,m);if(!bySeason.has(sn))bySeason.set(sn,m);}
    periods=[...bySeason.entries()].sort((x,y)=>x[0]-y[0]).map(e=>e[1]);
  }
  const count=periods.length;
  $('hof-period-grid').innerHTML=periods.map(n=>{const found=state.hofAwards.find(a=>Number(a.period_number)===n);return `<button class="hof-period-tile ${found?'has-award':'is-empty'} ${Number(state.hofPeriod)===n?'active':''}" type="button" data-action="hof-select-period" data-period="${n}"><span class="pt-ring">${found?gvgHofIcon(found):'🔒'}</span><b>${escapeHtml(hallPeriodLabel(state.hofMode,n,state.hofYear))}</b>${state.hofMode==='monthly'?`<em class="pt-month">${hofSeasonMonthName(hofSeasonOf(state.hofYear,n))}</em>`:''}<small>${found?escapeHtml(found.guild_name||'CHAMPION'):'AWAITING'}</small></button>`;}).join('');
  if(!state.hofPeriod||state.hofPeriod>count){state.hofPeriod=Math.max(1,...(state.hofAwards||[]).filter(a=>String(a.award_type)===String(state.hofMode)&&(!state.hofYear||Number(a.award_year||state.hofYear)===Number(state.hofYear))).map(a=>Number(a.period_number)||1));document.querySelector(`.hof-period-tile[data-period="${state.hofPeriod}"]`)?.classList.add('active');}renderHallSelectedAward();
}
function updateHofStats(){
  const list=(state.hofAwards||[]).filter(a=>String(a.award_type)===String(state.hofMode)&&Number(a.award_year)===Number(state.hofYear));
  const set=id=>$(id);
  if(set('hof2-total')) set('hof2-total').textContent=String(list.length);
  if(set('hof2-champs')) set('hof2-champs').textContent=String(new Set(list.map(a=>a.guild_name_normalized||normalizeGuild(a.guild_name))).size);
  const latest=list.slice().sort((a,b)=>Number(b.period_number)-Number(a.period_number))[0];
  if(set('hof2-latest')) set('hof2-latest').textContent=latest?String(latest.guild_name||'—'):'—';
}
function currentHallAward(){
  return (state.hofAwards||[]).find(x=>String(x.award_type)===String(state.hofMode)&&Number(x.award_year)===Number(state.hofYear)&&Number(x.period_number)===Number(state.hofPeriod))||null;
}
function renderHallSelectedAward(){
  const target=$('hof-selected-award');if(!target)return;
  document.querySelectorAll('[data-action="hof-select-period"]').forEach(b=>b.classList.toggle('active',Number(b.dataset.period)===Number(state.hofPeriod)));
  const a=currentHallAward();
  const periodName=hallPeriodLabel(state.hofMode,state.hofPeriod);
  if(!a){
    target.innerHTML=`<div class="hof-awaiting-card"><div class="hof-awaiting-icon">♔</div><div><strong>${escapeHtml(periodName)} ${escapeHtml(String(state.hofYear||''))} · CHAMPION NOT ADDED</strong><div class="hof-awaiting-copy">This period is saved in the archive. When the Admin awards its official trophy, the champion showcase will appear here.</div></div><button class="btn btn-gold btn-small" type="button" data-action="hof-open-details">VIEW PERIOD</button></div>`;
    return;
  }
  const date=a.awarded_at?formatDateTime(a.awarded_at):'';
  const logoUrl=a.guild_logo_url||'';
  const logoHtml=logoUrl?`<img src="${escapeHtml(logoUrl)}" alt="" loading="lazy" />`:'<span>🛡️</span>';
  target.innerHTML=`<article class="hof-award-card hof2-showcase"><div class="hof2-spot" aria-hidden="true"></div><div class="hof2-ribbon">${escapeHtml(canonicalTrophyTitle(a))}</div><div class="hof2-stage"><div class="trophy-3d trophy-inline" data-trophy-3d aria-label="Drag to rotate trophy">${trophySvg()}</div></div><div class="hof2-champ"><div class="hof2-logo">${logoHtml}</div><div class="hof2-guild">${escapeHtml(a.guild_name)}</div><div class="hof2-uid">GUILD UID · ${escapeHtml(a.guild_uid||'NOT ADDED')}</div><div class="hof2-meta">${escapeHtml(String(a.award_year))} · ${escapeHtml(hallPeriodLabel(a.award_type,Number(a.period_number)))}${date?' · '+escapeHtml(date):''}</div>${customTrophyLabel(a)?`<div class="hof2-notes">${escapeHtml(customTrophyLabel(a))}</div>`:''}${a.notes?`<div class="hof2-notes">${escapeHtml(a.notes)}</div>`:''}<div class="hof2-cta"><button class="btn btn-gold btn-small" type="button" data-action="hof-open-details">OPEN CHAMPION SHOWCASE ↗</button></div></div></article>`;
  bindTrophy3D(target);
}
async function openHallOfFamePeriodDetails(){
  const period=Number(state.hofPeriod)||1;
  const year=Number(state.hofYear)||Number(state.hofSettings?.season_year)||new Date().getFullYear();
  const mode=state.hofMode==='monthly'?'monthly':'weekly';
  const periodLabel=hallPeriodLabel(mode,period);
  let award=currentHallAward();
  if(!award){
    openModal(`<div class="hof-detail-shell hof-detail-awaiting"><div class="hof-detail-top"><div><div class="hof-detail-kicker">7TH UNIVERSE · CHAMPIONS LEGACY</div><h2>${escapeHtml(periodLabel)} ${year}</h2><p>This archive slot is ready, but the official champion trophy has not been added yet.</p></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Close champion details">×</button></div><div class="hof-awaiting-hero"><div class="hof-awaiting-orbit"><div class="trophy-3d trophy-awaiting" data-trophy-3d aria-label="Drag to rotate trophy">${trophySvg()}</div></div><span class="hof-detail-status-pill">AWAITING OFFICIAL CHAMPION</span><h3>${escapeHtml(periodLabel)} · ${year}</h3><p>When the Admin awards this period, the guild logo, name, Guild UID and official trophy details will appear in this showcase.</p><button class="btn btn-gold" type="button" data-action="close-modal">BACK TO HALL OF FAME</button></div></div>`, 'hof-detail-modal');
    bindTrophy3D($('modal'));return;
  }
  let profile=(state.guildProfiles||[]).find(p=>String(p.guild_name_normalized||normalizeGuild(p.guild_name))===String(award.guild_name_normalized||normalizeGuild(award.guild_name)))||null;
  if(!profile||(!profile.guild_logo_url&&!award.guild_logo_url)){
    try{
      const {data,error}=await readRpc('get_gvg_public_guild_profiles');
      if(!error&&Array.isArray(data)){
        state.guildProfiles=data;
        profile=data.find(p=>String(p.guild_name_normalized||normalizeGuild(p.guild_name))===String(award.guild_name_normalized||normalizeGuild(award.guild_name)))||profile;
      }
    }catch(error){console.warn('Guild logo could not be refreshed for Hall of Fame modal:',error);}
  }
  const logo=award.guild_logo_url||profile?.guild_logo_url||'';
  const avatar=logo?`<img src="${escapeHtml(logo)}" alt="${escapeHtml(award.guild_name)} guild logo" />`:`<span class="hof-detail-avatar-fallback">🛡️</span>`;
  const played=profile?numberMetric(profile,'total_played'):null;
  const wins=profile?numberMetric(profile,'wins'):null;
  const losses=profile?numberMetric(profile,'losses'):null;
  const winRate=profile?Number(profile.win_rate||0).toFixed(1)+'%':null;
  const date=award.awarded_at?formatDateTime(award.awarded_at):'Official award';
  const periodTitle=hallPeriodLabel(mode,Number(award.period_number),award.award_year);
  const typeTitle=mode==='weekly'?'WEEKLY CHAMPION':'MONTHLY CHAMPION';
  const detailHtml=`<div class="hof-detail-shell"><div class="hof-detail-top"><div><div class="hof-detail-kicker">7TH UNIVERSE · CHAMPIONS LEGACY</div><h2>HALL OF FAME</h2><p>Official champion archive · permanent recognition</p></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Close champion showcase">×</button></div><div class="hof-detail-ribbon"><span>✦ ${escapeHtml(typeTitle)} ✦</span><strong>${escapeHtml(String(award.award_year))} · ${escapeHtml(periodTitle)}</strong></div><div class="hof-detail-layout"><section class="hof-detail-guild-panel"><div class="hof-detail-panel-kicker">CHAMPION GUILD</div><div class="hof-detail-avatar">${avatar}</div><h3>${escapeHtml(award.guild_name||'Champion Guild')}</h3><div class="hof-detail-uid-label">GUILD UID</div><div class="hof-detail-uid">${escapeHtml(award.guild_uid||profile?.guild_uid||'NOT ADDED')}</div>${profile?`<div class="hof-detail-record"><div><small>PLAYED</small><strong>${played}</strong></div><div><small>WINS</small><strong>${wins}</strong></div><div><small>LOSSES</small><strong>${losses}</strong></div><div><small>WIN RATE</small><strong>${winRate}</strong></div></div>`:''}<div class="hof-detail-guild-tag">🏆 OFFICIAL HALL OF FAME GUILD</div></section><section class="hof-detail-trophy-panel"><div class="hof-detail-trophy-glow"></div><div class="hof-detail-trophy-ring"></div><div class="trophy-3d trophy-modal" data-trophy-3d aria-label="Touch and drag to rotate the 3D-style trophy">${trophySvg()}</div><div class="hof-detail-touch-hint"><span>↔</span> TOUCH & DRAG TO ROTATE <span>↕</span></div><div class="hof-detail-floor"></div></section><section class="hof-detail-award-panel"><div class="hof-detail-panel-kicker">OFFICIAL AWARD</div><div class="hof-detail-laurel">♛</div><h3>${escapeHtml(canonicalTrophyTitle(award))}</h3>${customTrophyLabel(award)?`<div class="hof-detail-award-custom-label">${escapeHtml(customTrophyLabel(award))}</div>`:''}<div class="hof-detail-data"><span>SEASON / YEAR</span><strong>${escapeHtml(String(award.award_year))}</strong></div><div class="hof-detail-data"><span>PERIOD</span><strong>${escapeHtml(periodTitle)}</strong></div><div class="hof-detail-data"><span>AWARDED</span><strong>${escapeHtml(date)}</strong></div>${award.notes?`<div class="hof-detail-notes"><span>ADMIN NOTE</span><p>${escapeHtml(award.notes)}</p></div>`:''}<div class="hof-detail-seal">7U <small>CHAMPIONS</small></div></section></div><div class="hof-detail-footer"><span>★ LEGACY EARNED. LEGACY REMEMBERED. ★</span><button class="btn btn-gold" type="button" data-action="close-modal">CLOSE SHOWCASE</button></div></div>`;
  openModal(detailHtml,'hof-detail-modal');bindTrophy3D($('modal'));
}

async function changeHallType(type){if(!['weekly','monthly'].includes(type))return;state.hofMode=type;state.hofYear=null;state.hofPeriod=0;await loadHallOfFame();}
function renderAdminHofAwards(){const target=$('admin-hof-awards-list');if(!target)return;const rows=(state.adminHofAwards||[]).sort((a,b)=>String(b.awarded_at).localeCompare(String(a.awarded_at)));target.innerHTML=rows.length?rows.slice(0,60).map(a=>`<div class="admin-hof-award-row"><div class="admin-hof-award-main"><strong>${escapeHtml(canonicalTrophyTitle(a))} — ${escapeHtml(a.guild_name)}</strong><small>${escapeHtml(String(a.award_year))} · ${escapeHtml(hallPeriodLabel(a.award_type,Number(a.period_number)))} · UID ${escapeHtml(a.guild_uid||'not added')}${customTrophyLabel(a)?' · '+escapeHtml(customTrophyLabel(a)):''}</small></div><button class="btn btn-red btn-small" type="button" data-action="admin-remove-hof-award" data-id="${escapeHtml(a.id)}">REMOVE</button></div>`).join(''):'<div class="empty">No official trophies have been awarded yet.</div>';}
async function loadHofAdmin(){cacheClear('rpc:get_gvg_h');
  try{
    const [profileRes,settingsRes,weeklyYearsRes,monthlyYearsRes]=await Promise.all([
      adminDb.rpc('get_gvg_public_guild_profiles'),adminDb.rpc('get_gvg_hof_settings'),
      adminDb.rpc('get_gvg_hall_of_fame_years',{p_award_type:'weekly'}),adminDb.rpc('get_gvg_hall_of_fame_years',{p_award_type:'monthly'})
    ]);
    for(const r of [profileRes,settingsRes,weeklyYearsRes,monthlyYearsRes])if(r.error)throw r.error;
    const profiles=profileRes.data||[];state.guildProfiles=profiles;
    $('hof-award-guild').innerHTML=profiles.length?profiles.map(p=>`<option value="${escapeHtml(p.guild_name_normalized)}">${escapeHtml(p.guild_name)}${p.guild_uid?' • UID '+escapeHtml(p.guild_uid):''}</option>`).join(''):'<option value="">No approved guilds found</option>';
    const settings=Array.isArray(settingsRes.data)?settingsRes.data[0]:settingsRes.data;if(settings){state.hofSettings=settings;$('hof-season-year').value=settings.season_year;$('hof-current-week').value=settings.current_week;$('hof-award-year').value=settings.season_year;$('hof-award-period').value=settings.current_week;$('hof-award-label').value=`WEEK ${settings.current_week} CHAMPION`;$('hof-award-label').dataset.autoGenerated='1';}
    const pairs=[['weekly',weeklyYearsRes.data||[]],['monthly',monthlyYearsRes.data||[]]],all=[];
    for(const [type,years] of pairs){for(const y of years){const result=await adminDb.rpc('get_gvg_hall_of_fame',{p_award_type:type,p_award_year:Number(y.award_year)});if(result.error)throw result.error;all.push(...(result.data||[]));}}
    state.adminHofAwards=all;renderAdminHofAwards();
  }catch(error){console.error('Admin HoF load failed:',error);showStatus('admin-status','error',`Hall of Fame controls: ${humanizeError(error)}. Apply database/05 migration first.`);const list=$('admin-hof-awards-list');if(list)list.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;}
}
async function saveHofSeasonSettings(e){e.preventDefault();clearStatus('hof-season-status');try{const year=Number($('hof-season-year').value),week=Number($('hof-current-week').value);const {error}=await adminDb.rpc('admin_update_gvg_hof_settings',{p_season_year:year,p_current_week:week});if(error)throw error;state.hofSettings={season_year:year,current_week:week};cacheClear('rpc:get_gvg_h');showStatus('hof-season-status','ok','Current Hall of Fame season settings saved.');await loadHofAdmin();}catch(error){showStatus('hof-season-status','error',humanizeError(error));}}
async function awardHofTrophy(e){e.preventDefault();clearStatus('hof-award-status');const type=$('hof-award-type').value,year=Number($('hof-award-year').value),period=Number($('hof-award-period').value),guildNorm=$('hof-award-guild').value,label=$('hof-award-label').value.trim(),notes=$('hof-award-notes').value.trim();if(!guildNorm||!label)return showStatus('hof-award-status','error','Choose an approved guild and enter a trophy label.');const already=state.adminHofAwards.find(a=>a.award_type===type&&Number(a.award_year)===year&&Number(a.period_number)===period);if(already&&!await appConfirm(`${hallPeriodLabel(type,period)} ${year} already has ${already.guild_name} as champion. Replace this award with the selected guild?`,{title:'Replace Hall of Fame champion',confirmText:'REPLACE AWARD',danger:true}))return;try{setBusy('hof-award-submit',true,'SAVING AWARD');const {error}=await adminDb.rpc('admin_add_gvg_hall_of_fame_award',{p_guild_name_normalized:guildNorm,p_award_type:type,p_award_year:year,p_period_number:period,p_trophy_label:label,p_notes:notes||null});if(error)throw error;cacheClear('rpc:get_gvg_h');cacheClear('rpc:get_gvg_badges_v2');showStatus('hof-award-status','ok','Official champion trophy saved to Hall of Fame and guild profile.');await loadHofAdmin();}catch(error){showStatus('hof-award-status','error',humanizeError(error));}finally{setBusy('hof-award-submit',false,'AWARD TROPHY');}}
async function removeHofAward(id){const a=state.adminHofAwards.find(x=>String(x.id)===String(id));if(!a)return;if(!await appConfirm(`Remove the official Hall of Fame award?\n\n${a.trophy_label} — ${a.guild_name}\n\nMatch results and ranking points will not be deleted.`,{title:'Remove Hall of Fame award',confirmText:'REMOVE AWARD',danger:true}))return;try{const {error}=await adminDb.rpc('admin_remove_gvg_hall_of_fame_award',{p_award_id:id});if(error)throw error;showStatus('admin-status','ok','Hall of Fame trophy removed.');await loadHofAdmin();}catch(error){showStatus('admin-status','error',humanizeError(error));}}

/* ------------------------- Events ------------------------- */
/* Do not fetch stored proof screenshots until the user expands a proof panel. */
document.addEventListener('toggle',(event)=>{
  const panel=event.target;
  if(!(panel instanceof HTMLDetailsElement)||!panel.matches('.proof-details')||!panel.open)return;
  panel.querySelectorAll('img[data-proof-src]').forEach(img=>{
    if(!img.getAttribute('src'))img.setAttribute('src',img.getAttribute('data-proof-src')||'');
  });
},true);

document.addEventListener('click',async(e)=>{
  const actionEl=e.target.closest('[data-action]');
  if(actionEl){const action=actionEl.dataset.action,id=actionEl.dataset.id;if(action==='result-from-challenge')return selectChallengeForResult(id);if(action==='close-modal')return closeModal();if(action==='link-go-login')return linkGoLogin();if(action==='link-go-register')return linkGoRegister();if(action==='guild-info'){const g=findGuild(id);if(g)adminGuildInfo(g);return;}if(action==='guild-edit'){const g=findGuild(id);if(g)adminGuildEdit(g);return;}if(action==='guild-remove')return removeGuild(id);if(action==='guild-roster-reset')return resetGuildRoster(id);if(action==='approve-leader')return setLeaderApproval(id,'approved');if(action==='reject-leader')return setLeaderApproval(id,'rejected');if(action==='remove-leader')return removeLeader(id,actionEl.dataset.guild||'');if(action==='reset-password')return resetLeaderPassword(actionEl.dataset.email||'');if(action==='approve-result')return approveResult(id);if(action==='reject-result')return rejectResult(id);if(action==='unban-identity')return unbanIdentity(actionEl.dataset.guild||'',actionEl.dataset.contact||'');if(action==='mod-approve-guild')return moderatorApproveGuild(actionEl.dataset.guild||'');if(action==='mod-remove-guild')return moderatorRemoveGuild(actionEl.dataset.guild||'');if(action==='mod-approve-result')return moderatorApproveResult(id);if(action==='mod-reject-result')return moderatorRejectResult(id);if(action==='open-public-guild-profile')return openPublicGuildProfile(actionEl.dataset.guild||'');if(action==='hof-select-year'){state.hofYear=Number(actionEl.dataset.year);state.hofPeriod=0;renderHofYearGrid(state.hofYears||[]);return loadHallOfFameYear();}if(action==='hof-select-period'){state.hofPeriod=Number(actionEl.dataset.period);renderHallSelectedAward();return openHallOfFamePeriodDetails();}if(action==='hof-open-details')return openHallOfFamePeriodDetails();if(action==='admin-remove-hof-award')return removeHofAward(id);if(action==='approve-guild-name-change')return reviewGuildNameChangeRequest(id,true);if(action==='reject-guild-name-change')return reviewGuildNameChangeRequest(id,false);}
  const menuBtn=e.target.closest('[data-menu-button]');if(menuBtn){const id=menuBtn.dataset.menuButton;document.querySelectorAll('.dots-menu.open').forEach(x=>{if(x.id!==`menu-${id}`)x.classList.remove('open')});const mn=document.getElementById(`menu-${id}`);if(mn){mn.classList.toggle('open');if(mn.classList.contains('open'))placeDotsMenu(mn,menuBtn);}return;}document.querySelectorAll('.dots-menu.open').forEach(x=>x.classList.remove('open'));
});
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-member-section]');if(b)openMemberSection(b.dataset.memberSection);});
document.querySelectorAll('[data-ranking-mode]').forEach(btn=>btn.addEventListener('click',()=>setRankingMode(btn.dataset.rankingMode)));
document.querySelectorAll('[data-admin-section]').forEach(btn=>btn.addEventListener('click',()=>openAdminSection(btn.dataset.adminSection)));
$('nav-moderator').addEventListener('click',async()=>{openView('moderator');await restoreModerator();});

$('moderator-login-form').addEventListener('submit',handleModeratorLogin);
$('moderator-open-admin-login').addEventListener('click',async()=>{state.adminReturnToModerator=state.moderatorOk;openView('admin');await restoreAdmin();});
$('moderator-admin-access').addEventListener('click',async()=>{state.adminReturnToModerator=state.moderatorOk;openView('admin');await restoreAdmin();});
$('moderator-back').addEventListener('click',async()=>{const target=state.user?'member':'public';openView(target);if(target==='member')await refreshMemberAfterPrivilegedView();});
$('moderator-logout').addEventListener('click',handleModeratorLogout);
$('moderator-guild-search').addEventListener('input',renderModeratorGuilds);
document.querySelectorAll('[data-moderator-section]').forEach(btn=>btn.addEventListener('click',()=>openModeratorSection(btn.dataset.moderatorSection)));

$('nav-register').addEventListener('click',()=>{openView('register');showRegisterStep(verifyCtx?'verify':'form');});
$('nav-logout').addEventListener('click',handleLogout);
$('back-login').addEventListener('click',()=>{leaveEmailVerification();openView('public');});
$('verify-form')?.addEventListener('submit',handleVerifySubmit);
$('verify-resend')?.addEventListener('click',handleVerifyResend);
$('verify-change')?.addEventListener('click',leaveEmailVerification);
$('admin-back').addEventListener('click',()=>openView(state.adminReturnToModerator&&state.moderatorOk?'moderator':state.user?'member':'public'));
$('login-form').addEventListener('submit',handleLogin);
$('register-form').addEventListener('submit',handleRegister);
$('forgot-password').addEventListener('click',handleForgot);
$('challenge-form').addEventListener('submit',handleChallengeSubmit);
$('result-form').addEventListener('submit',handleResultSubmit);
$('guild-profile-form')?.addEventListener('submit',saveMyGuildProfile);
$('my-profile-form')?.addEventListener('submit',saveMyProfile);

/* ===== v1.9: My Guild hub, phone change, delete account, ban form, temporary password ===== */
function renderHubLogo(g){
  const box=$('my-hub-logo'); if(!box) return;
  const url=String(g?.guild_logo_url||'');
  if(url){ box.innerHTML=''; const img=document.createElement('img'); img.alt=''; img.loading='lazy'; img.src=url; box.appendChild(img); }
  else box.innerHTML='<span>&#9876;</span>';
}
/* v43: dashboard shows the guild's UID + logo even when they were saved on another leader's row (same source as the public Guild Profile) */
function syncHubIdentity(){
  const g=state.guild; if(!g||!$('my-hub-meta')) return;
  let p=null; try{p=myGuildProfileRow();}catch{}
  const uid=g.guild_uid||p?.guild_uid||'', logo=g.guild_logo_url||p?.guild_logo_url||'';
  const parts=[uid?`UID ${uid}`:'UID not added yet'];
  if(g.contact) parts.push(formatContact(g.contact));
  $('my-hub-meta').textContent=parts.join(' • ');
  renderHubLogo({guild_logo_url:logo});
}
async function loadMyGuildHub(){
  const card=$('my-guild-hub'); if(!card) return;
  const g=state.guild;
  const badge=$('my-hub-status');
  $('my-hub-error').textContent='';
  if(!state.user||!g){
    $('my-hub-name').textContent='NO GUILD';
    $('my-hub-meta').textContent='Login with an approved guild account to see your guild.';
    badge.className='badge badge-red'; badge.textContent='NOT AVAILABLE';
    return;
  }
  $('my-hub-name').textContent=g.guild_name||'GUILD';
  syncHubIdentity();
  const current=$('guild-contact-current'); if(current) current.textContent=`Current number: ${g.contact?formatContact(g.contact):'—'}`;
  const banned=g.is_banned&&(!g.ban_until||new Date(g.ban_until)>new Date());
  if(banned){badge.className='badge badge-red';badge.textContent='BANNED';}
  else if(g.approval_status==='approved'){badge.className='badge badge-green';badge.textContent='APPROVED';}
  else {badge.className='badge badge-gold';badge.textContent=String(g.approval_status||'PENDING').toUpperCase();}
  try{
    const {data,error}=await db.rpc('get_my_gvg_week_summary');
    if(error) throw error;
    const d=Array.isArray(data)?data[0]:data; if(!d) return;
    $('my-hub-points').textContent=String(d.points??0);
    $('my-hub-wins').textContent=String(d.wins??0);
    $('my-hub-losses').textContent=String(d.losses??0);
    $('my-hub-rank').textContent=d.rank?`#${d.rank}`:'—';
    const used=Number(d.today_matches)||0, limit=Number(d.today_limit)||10;
    $('my-hub-today').textContent=`${used} / ${limit}`;
    $('my-hub-today-bar').style.width=`${Math.min(100,Math.round(used/limit*100))}%`;
  }catch(error){
    console.error('Guild week summary failed:',error);
    $('my-hub-error').textContent=`Could not load this week's numbers: ${humanizeError(error)}`;
  }
}
async function submitGuildContact(e){
  e.preventDefault(); clearStatus('guild-contact-status');
  if(!guildApproved()) return showStatus('guild-contact-status','error','Only an approved, active guild can change its phone number.');
  const contact=$('guild-contact-input').value.trim();
  const digits=contact.replace(/\D/g,'');
  if(digits.length<10||digits.length>15) return showStatus('guild-contact-status','error','Enter a valid phone number (10 to 15 digits).');
  try{
    setBusy('guild-contact-save',true,'SAVING');
    const {error}=await db.rpc('update_my_gvg_contact',{p_contact:contact});
    if(error) throw error;
    $('guild-contact-input').value='';
    await loadMyGuild(); await renderMemberIdentity(); await loadMyGuildHub();
    showStatus('guild-contact-status','ok','Phone number updated. New challenges will use the new number.');
  }catch(error){ showStatus('guild-contact-status','error',humanizeError(error)); }
  finally{ setBusy('guild-contact-save',false,'SAVE PHONE NUMBER'); }
}
async function submitDeleteAccount(e){
  e.preventDefault(); clearStatus('guild-delete-status');
  const email=String($('guild-delete-email')?.value||'').trim().toLowerCase();
  const pw=String($('guild-delete-password')?.value||'');
  const mine=String(state.user?.email||'').trim().toLowerCase();
  if(!mine) return showStatus('guild-delete-status','error','Please login again.');
  if(!email||!pw) return showStatus('guild-delete-status','error','Enter your login email and your password.');
  if(email!==mine) return showStatus('guild-delete-status','error','This email does not belong to the account you are logged in with.');
  const ok=await appConfirm('Delete your account?\n\nYour login and phone number will be erased and your access ends immediately. Points, results and Hall of Fame records stay. To come back you must register again and wait for Admin approval.',{title:'Delete my account',confirmText:'DELETE MY ACCOUNT',danger:true});
  if(!ok) return;
  try{
    setBusy('guild-delete-submit',true,'CHECKING');
    // the same password check the "Change password" form uses: nothing is deleted unless email + password are right
    const check=await db.auth.signInWithPassword({email:mine,password:pw,options:{captchaToken:await getCaptchaToken('delete')}});
    if(check.error){
      if(/captcha/i.test(String(check.error.message||''))) throw check.error;
      throw new Error('The password is not correct. Nothing was deleted.');
    }
    setBusy('guild-delete-submit',true,'DELETING');
    const {error}=await db.rpc('delete_my_gvg_account',{p_confirm:'DELETE'});
    if(error) throw error;
    ['guild-delete-email','guild-delete-password'].forEach(id=>{const x=$(id);if(x)x.value='';});
    await handleLogout();
    await appAlert('Your account was deleted. To return, register again and wait for Admin approval.',{title:'Account deleted',confirmText:'OK'});
  }catch(error){ showStatus('guild-delete-status','error',humanizeError(error)); }
  finally{ setBusy('guild-delete-submit',false,'DELETE MY ACCOUNT'); }
}
async function setLeaderTempPassword(registryId,guildName){
  if(!registryId) return;
  const pw=await appPrompt(`Type a TEMPORARY password for the leader of ${guildName||'this guild'} (8 to 72 characters). Send it to the leader privately; they should change it after logging in.`,'',{title:'Set temporary password',confirmText:'SET PASSWORD'});
  if(pw===null||pw===undefined) return;
  const value=String(pw);
  if(value.length<8||value.length>72) return appAlert('The password must be 8 to 72 characters.',{title:'Password too short',danger:true,confirmText:'CLOSE'});
  try{
    const {error}=await adminDb.rpc('admin_set_leader_password',{p_registry_id:registryId,p_new_password:value});
    if(error) throw error;
    await appAlert('Password set. The leader was signed out everywhere and can login with the new password now.',{title:'Done',confirmText:'GOT IT'});
  }catch(error){ await appAlert(humanizeError(error),{title:'Could not set password',danger:true,confirmText:'CLOSE'}); }
}
document.addEventListener('click',event=>{
  const el=event.target.closest?.('[data-action="set-temp-password"]'); if(!el) return;
  event.preventDefault(); setLeaderTempPassword(el.dataset.id,el.dataset.guild);
});

$('guild-name-change-form')?.addEventListener('submit',submitGuildNameChangeRequest);


/* ===== v1.11: title chooser (My Profile) ===== */
async function loadMyTitleOptions(){
  const box=$('title-options'); if(!box||!state.user||!state.guild) return;
  try{
    const {data,error}=await db.rpc('get_my_gvg_title_options');
    if(error) throw error;
    const d=(Array.isArray(data)?data[0]:data)||{};
    state.myTitle=d;
    const items=[
      {key:'rank',label:'RANK TITLE',text:d.rank,locked:'Locked. Earn badges to unlock your first rank title.'},
      {key:'weekly',label:'WEEKLY CHAMPION',text:d.weekly,locked:'Locked. Win a Weekly Champion title.'},
      {key:'monthly',label:'MONTHLY CHAMPION',text:d.monthly,locked:'Locked. Win a Monthly Champion title.'},
      {key:'none',label:'NO TITLE',text:'Show only my guild name.',locked:''}
    ];
    box.innerHTML=items.map(it=>{
      const avail=it.key==='none'||Boolean(it.text);
      return `<label class="title-opt ${avail?'':'disabled'}"><input type="radio" name="guild-title-choice" value="${it.key}" ${d.choice===it.key?'checked':''} ${avail?'':'disabled'} /><span><b>${it.label}</b>${avail&&it.text&&it.key!=='none'?`<div class="title-prev">${titleChipMarkup(it.text)}</div>`:`<em>${escapeHtml(avail?(it.text||''):it.locked)}</em>`}</span></label>`;
    }).join('');
    const slot=$('my-hub-title'); if(slot) slot.innerHTML=titleChipMarkup(d.current);
  }catch(error){ console.error('Title options failed:',error); const st=$('guild-title-status'); if(st) showStatus('guild-title-status','error',humanizeError(error)); }
}
async function submitGuildTitle(e){
  e.preventDefault(); clearStatus('guild-title-status');
  const picked=document.querySelector('input[name="guild-title-choice"]:checked')?.value;
  if(!picked) return showStatus('guild-title-status','error','Choose one option first.');
  try{
    setBusy('guild-title-save',true,'SAVING');
    const {error}=await db.rpc('set_my_gvg_title_choice',{p_choice:picked});
    if(error) throw error;
    await loadMyTitleOptions();
    state.guildProfiles=null; clearSectionCache('member:guild-profiles');
    showStatus('guild-title-status','ok','Title saved. It now shows on your profile and on your challenge cards.');
  }catch(error){ showStatus('guild-title-status','error',humanizeError(error)); }
  finally{ setBusy('guild-title-save',false,'SAVE TITLE'); }
}

/* ===== v1.10: Guild section switch, guild members, guild code, guest access, profile extras ===== */
const READ_CACHE_TTL={get_gvg_public_guild_profiles:5*60*1000,get_gvg_badges_v2:15*60*1000,get_gvg_hof_settings:15*60*1000,get_gvg_hall_of_fame_years:15*60*1000,get_gvg_hall_of_fame:10*60*1000,get_gvg_guild_roster:10*60*1000,get_gvg_guild_rival:10*60*1000};
async function readRpc(name,args){
  const ttl=READ_CACHE_TTL[name];
  const key=ttl?`rpc:${name}:${JSON.stringify(args||{})}`:null;
  if(key){const hit=cacheGet(key,ttl);if(hit!==null)return {data:hit,error:null};}
  const res=await readRpcRaw(name,args);
  if(key&&res&&!res.error&&res.data!=null)cacheSet(key,res.data);
  return res;
}
async function readRpcRaw(name,args){
  if(state.guest){
    const map={
      get_gvg_public_guild_profiles:['profiles'],
      get_gvg_public_badge_progress:['badges'],
      get_gvg_badges_v2:['badges2'],
      get_gvg_hof_settings:['hof_settings'],
      get_gvg_hall_of_fame_years:['hof_years',args?.p_award_type],
      get_gvg_hall_of_fame:['hof',args?.p_award_type,args?.p_award_year],
      get_gvg_guild_roster:['roster',args?.p_norm],
      get_gvg_guild_rival:['rival',args?.p_norm]
    };
    const m=map[name];
    if(!m) return {data:null,error:new Error('Not available in guest mode.')};
    return Promise.resolve(db.rpc('guest_read',{p_guild:state.guest.guild_name,p_code:state.guest.code,p_what:m[0],p_arg:m[1]??null,p_year:m[2]??null}));
  }
  return Promise.resolve(db.rpc(name,args));
}
function setGuildView(view){
  const mine=view==='mine'&&!state.guest;
  $('guild-view-mine')?.classList.toggle('hidden',!mine);
  $('guild-view-all')?.classList.toggle('hidden',mine);
  document.querySelectorAll('[data-guild-view]').forEach(b=>{const on=b.dataset.guildView===(mine?'mine':'all');b.classList.toggle('active',on);b.setAttribute('aria-selected',on?'true':'false');});
  $('gs-mine')?.classList.toggle('hidden',Boolean(state.guest));
  if(mine){
    loadMyGuildHub();
    refreshMyProfileForm();
    loadMyTitleOptions();
    loadMyRoster();
  }
}
async function loadMyRoster(){
  if(!state.user||!state.guild) return;
  try{
    const {data,error}=await db.rpc('get_my_gvg_roster');
    if(error) throw error;
    state.myRoster=(Array.isArray(data)?data[0]:data)||{};
    try{const u=await db.rpc('get_my_gvg_roster_uids');state.myRosterUids=(!u.error&&Array.isArray(u.data))?u.data.map(x=>String(x||'')):[];}catch{state.myRosterUids=[];}
    renderRosterForm();
  }catch(error){ console.error('Roster load failed:',error); showStatus('guild-roster-status','error',humanizeError(error)); }
}
function updateRosterCount(){
  const n=[...document.querySelectorAll('#roster-grid [data-roster-slot]')].filter(i=>i.value.trim()).length;
  const c=$('roster-count'); if(c) c.textContent=`${n} / 10`;
}
function renderRosterForm(){
  const grid=$('roster-grid'); if(!grid) return;
  const r=state.myRoster||{};
  const members=Array.isArray(r.members)?r.members:[];
  const locked=r.can_change===false;
  if(!grid.children.length){
    grid.innerHTML=Array.from({length:10},(_,i)=>`<div class="roster-slot"><span>${i+1}</span><input type="text" maxlength="24" data-roster-slot="${i}" placeholder="Player ${i+1} name" autocomplete="off" /><input class="roster-uid" type="text" inputmode="numeric" maxlength="15" data-roster-uid="${i}" placeholder="UID (optional)" autocomplete="off" /></div>`).join('');
    grid.addEventListener('input',updateRosterCount);
  }
  const uids=Array.isArray(state.myRosterUids)?state.myRosterUids:[];
  const hasUids=uids.some(u=>String(u||'').trim());
  const uidFree=locked&&!hasUids&&members.length>0;       // locked list, but no UID saved yet: UIDs can still be added once
  grid.querySelectorAll('[data-roster-slot]').forEach((el,i)=>{el.value=members[i]||'';el.disabled=locked;});
  grid.querySelectorAll('[data-roster-uid]').forEach((el,i)=>{el.value=uids[i]||'';el.disabled=locked&&!uidFree?true:(locked&&i>=members.length);});
  const save=$('guild-roster-save');
  if(save){save.disabled=locked&&!uidFree;save.textContent=uidFree?'SAVE UIDs':'SAVE MEMBERS';}
  const note=$('roster-lock-note');
  if(note) note.textContent=uidFree
    ? `Member names are locked until ${formatDateTime(r.next_change_at)}. You can add the players' UIDs now (one time).`
    : locked
    ? `Members list is locked until ${formatDateTime(r.next_change_at)} (7-day rule).`
    : (members.length?'You can change the list now. After saving, it is locked for 7 days. A UID helps to recognise a player even after he changes his name.':'Your first list is saved immediately. After saving, it is locked for 7 days. A UID helps to recognise a player even after he changes his name.');
  const codeNote=$('guild-code-current');
  if(codeNote) codeNote.textContent=r.code?`Current guild code: ${r.code}`:'No code set yet. Guests cannot enter until you set one.';
  updateRosterCount();
}
async function submitRoster(e){
  e.preventDefault(); clearStatus('guild-roster-status');
  if(!guildApproved()) return showStatus('guild-roster-status','error','Only an approved, active guild can submit a members list.');
  const r=state.myRoster||{};
  const lockedNow=r.can_change===false;
  const slots=[...document.querySelectorAll('#roster-grid [data-roster-slot]')];
  const uidInputs=[...document.querySelectorAll('#roster-grid [data-roster-uid]')];
  const names=[],uids=[];
  for(let i=0;i<slots.length;i++){
    const n=slots[i].value.trim(),u=(uidInputs[i]?.value||'').replace(/\s+/g,'');
    if(!n){ if(u) return showStatus('guild-roster-status','error',`Slot ${i+1}: write the player name for this UID.`); continue; }
    if(u&&!/^[0-9]{5,15}$/.test(u)) return showStatus('guild-roster-status','error',`${n}: the UID must be 5 to 15 digits (numbers only).`);
    names.push(n);uids.push(u);
  }
  if(!names.length) return showStatus('guild-roster-status','error','Add at least 1 guild member.');
  if(names.some(n=>n.length<2||n.length>24)) return showStatus('guild-roster-status','error','Each name must be 2 to 24 characters.');
  const filled=uids.filter(Boolean);
  if(new Set(filled).size!==filled.length) return showStatus('guild-roster-status','error','Every player needs a different UID.');
  const hadUids=(state.myRosterUids||[]).some(x=>String(x||'').trim());
  const ok=await appConfirm(lockedNow
      ?'Save these UIDs?\n\nYou can add UIDs only once while the members list is locked.'
      :'Save this members list?\n\nAfter saving you cannot change it for 7 days.',
    {title:lockedNow?'Save UIDs':'Save members',confirmText:lockedNow?'SAVE UIDs':'SAVE MEMBERS'});
  if(!ok) return;
  try{
    setBusy('guild-roster-save',true,'SAVING');
    if(!lockedNow){
      const {error}=await db.rpc('save_my_gvg_roster',{p_members:names});
      if(error) throw error;
    }else if(names.length!==(Array.isArray(r.members)?r.members.length:0)){
      throw new Error('The member names are locked. Only UIDs can be added now.');
    }
    let uidProblem='';
    if(filled.length||hadUids){
      try{const u=await db.rpc('save_my_gvg_roster_uids',{p_uids:uids});if(u.error)throw u.error;}
      catch(uidError){uidProblem=humanizeError(uidError);}
    }
    await loadMyRoster();
    if(uidProblem) showStatus('guild-roster-status','error',(lockedNow?'':'Members list saved, but the UIDs were not saved: ')+uidProblem);
    else showStatus('guild-roster-status','ok',lockedNow?'UIDs saved.':'Members list saved. It is locked for the next 7 days.');
  }catch(error){ showStatus('guild-roster-status','error',humanizeError(error)); }
  finally{ setBusy('guild-roster-save',false,'SAVE MEMBERS'); renderRosterForm(); }
}
async function submitGuildCode(e){
  e.preventDefault(); clearStatus('guild-code-status');
  if(!guildApproved()) return showStatus('guild-code-status','error','Only an approved, active guild can set a guild code.');
  const code=$('guild-code-input').value.trim();
  if(!/^\d{4}$/.test(code)) return showStatus('guild-code-status','error','The guild code must be exactly 4 digits.');
  try{
    setBusy('guild-code-save',true,'SAVING');
    const {error}=await db.rpc('set_my_gvg_guild_code',{p_code:code});
    if(error) throw error;
    $('guild-code-input').value='';
    await loadMyRoster();
    showStatus('guild-code-status','ok','Guild code saved. Share it only with people who should see the profiles.');
  }catch(error){ showStatus('guild-code-status','error',humanizeError(error)); }
  finally{ setBusy('guild-code-save',false,'SAVE GUILD CODE'); }
}
async function submitGuestLogin(e){
  e.preventDefault(); clearStatus('guest-status');
  const guild=$('guest-guild').value.trim(), code=$('guest-code').value.trim();
  if(!guild||!/^\d{4}$/.test(code)) return showStatus('guest-status','error','Enter the guild name and its 4-digit code.');
  try{
    setBusy('guest-submit',true,'CHECKING');
    const {data,error}=await db.rpc('guest_login',{p_guild:guild,p_code:code});
    if(error) throw error;
    const d=Array.isArray(data)?data[0]:data;
    if(!d||!d.guild_name) throw new Error('Guild name or code is wrong.');
    state.guest={guild_name:d.guild_name,guild_name_normalized:d.guild_name_normalized,code};
    try{sessionStorage.setItem('gvg_guest',JSON.stringify({g:guild,c:code}));}catch{}
    $('guest-code').value='';
    enterGuest();
  }catch(error){ showStatus('guest-status','error',humanizeError(error)); }
  finally{ setBusy('guest-submit',false,'VIEW AS GUEST'); }
}
function enterGuest(){
  clearSectionCache('member:');
  openView('member');
  renderMemberIdentity();
  setMemberAccessGate();
  syncRegisterNav();
  openMemberSection('guild-profiles');
  window.gvgBadgeKick?.();
}
async function restoreGuest(){
  let saved=null; try{saved=JSON.parse(sessionStorage.getItem('gvg_guest')||'null');}catch{}
  if(!saved?.g||!saved?.c) return;
  try{
    const {data,error}=await db.rpc('guest_login',{p_guild:saved.g,p_code:saved.c});
    if(error) throw error;
    const d=Array.isArray(data)?data[0]:data;
    if(!d?.guild_name) throw new Error('expired');
    state.guest={guild_name:d.guild_name,guild_name_normalized:d.guild_name_normalized,code:saved.c};
    enterGuest();
  }catch{ try{sessionStorage.removeItem('gvg_guest');}catch{} }
}
async function fillGuildProfileExtras(norm){
  const host=$('modal'); if(!host||!norm) return;
  host.insertAdjacentHTML('beforeend','<div id="pp-extras" class="pp-extras"><div class="hint">Loading team and rival...</div></div>');
  const safe=p=>Promise.resolve(p).catch(error=>({data:null,error}));
  const [rosterRes,rivalRes,uidRes]=await Promise.all([safe(readRpc('get_gvg_guild_roster',{p_norm:norm})),safe(readRpc('get_gvg_guild_rival',{p_norm:norm})),safe(db.rpc('get_gvg_guild_roster_uids',{p_norm:norm}))]);
  const box=$('pp-extras'); if(!box) return;
  const uidList=Array.isArray(uidRes.data)?uidRes.data.map(x=>String(x||'')):[];
  const roster=Array.isArray(rosterRes.data)?rosterRes.data[0]:rosterRes.data;
  const members=Array.isArray(roster?.members)?roster.members:[];
  const rival=Array.isArray(rivalRes.data)?rivalRes.data[0]:rivalRes.data;
  let html='';
  html+=`<div class="pp-block"><h4>GUILD MEMBERS${members.length?` • ${members.length}`:''}</h4>${members.length?`<ol class="pp-roster">${members.map((n,i)=>`<li><span class="n">${i+1}</span><b>${escapeHtml(n)}</b>${/^[0-9]{5,15}$/.test(uidList[i]||'')?`<small class="pp-uid">UID ${escapeHtml(uidList[i])}</small>`:''}</li>`).join('')}</ol>`:'<div class="hint">The leader has not added the guild members yet.</div>'}</div>`;
  if(rival&&Number(rival.matches)>=2){
    html+=`<div class="pp-block"><h4>MAIN RIVAL</h4><div class="pp-rival">${guildAvatarMarkup(rival,true)}<div class="pp-rival-main"><div class="pp-rival-name">${escapeHtml(rival.guild_name||'')}</div><div class="pp-rival-meta">${Number(rival.matches)} matches played • ${Number(rival.wins)} won • ${Number(rival.losses)} lost</div></div></div></div>`;
  }else{
    html+=`<div class="pp-block"><h4>MAIN RIVAL</h4><div class="hint">A rival appears after a guild plays the same opponent at least 2 times.</div></div>`;
  }
  box.innerHTML=html;
}
document.addEventListener('click',event=>{
  const b=event.target.closest?.('[data-guild-view]'); if(b){event.preventDefault();setGuildView(b.dataset.guildView);}
  const cv=event.target.closest?.('[data-challenge-view]'); if(cv){event.preventDefault();setChallengeView(cv.dataset.challengeView);}
  const rv=event.target.closest?.('[data-result-view]'); if(rv){event.preventDefault();setResultView(rv.dataset.resultView);}
  const rd=event.target.closest?.('[data-result-day]'); if(rd){event.preventDefault();setResultDay(rd.dataset.resultDay);}
  const t=event.target.closest?.('#guest-toggle'); if(t){const f=$('guest-form');const open=f.classList.toggle('hidden')===false;t.setAttribute('aria-expanded',open?'true':'false');}
});

$('guild-contact-form')?.addEventListener('submit',submitGuildContact);
$('guild-roster-form')?.addEventListener('submit',submitRoster);
$('guild-title-form')?.addEventListener('submit',submitGuildTitle);
$('guild-code-form')?.addEventListener('submit',submitGuildCode);
$('guest-form')?.addEventListener('submit',submitGuestLogin);
$('guild-delete-form')?.addEventListener('submit',submitDeleteAccount);
$('ban-form')?.addEventListener('submit',handleBan);
['ban-mode','ban-days','ban-hours'].forEach(id=>{$(id)?.addEventListener('input',syncBanForm);$(id)?.addEventListener('change',syncBanForm);});
syncBanForm();
$('public-guild-profile-search')?.addEventListener('input',renderPublicGuildProfiles);
$('admin-name-change-refresh')?.addEventListener('click',loadAdminGuildNameChangeRequests);
$('hof-season-form')?.addEventListener('submit',saveHofSeasonSettings);
$('hof-award-form')?.addEventListener('submit',awardHofTrophy);
$('hof-admin-refresh')?.addEventListener('click',loadHofAdmin);
document.querySelectorAll('[data-hof-type]').forEach(btn=>btn.addEventListener('click',()=>changeHallType(btn.dataset.hofType)));
$('hof-award-type')?.addEventListener('change',()=>{const type=$('hof-award-type').value;const lab=$('hof-period-number-label');const period=$('hof-award-period');if(type==='weekly'){lab.firstChild.textContent='WEEK NUMBER (1–60)';period.min='1';period.max='60';period.value=String(state.hofSettings.current_week||11);}else{lab.firstChild.textContent='MONTH NUMBER (1–12) • THE SEASON IS CALCULATED';period.min='1';period.max='12';period.value=String(new Date().getMonth()+1);}syncHofAwardLabelFromPeriod(true);});
$('hof-award-period')?.addEventListener('input',()=>syncHofAwardLabelFromPeriod(false));
$('hof-award-year')?.addEventListener('input',()=>syncHofAwardLabelFromPeriod(false));
$('hof-award-label')?.addEventListener('input',()=>{ $('hof-award-label').dataset.autoGenerated='0'; });
$('admin-login-form').addEventListener('submit',handleAdminLogin);
$('admin-logout').addEventListener('click',async()=>{try{await adminDb.auth.signOut();}catch{}state.adminUser=null;state.adminOk=false;const target=state.adminReturnToModerator&&state.moderatorOk?'moderator':state.user?'member':'public';state.adminReturnToModerator=false;openView(target);if(target==='member')await refreshMemberAfterPrivilegedView();});
$('admin-guild-search').addEventListener('input',()=>renderGuildTable('all-guild-table',filteredGuilds()));
$('modal-backdrop').addEventListener('click',(e)=>{if(e.target===$('modal-backdrop'))closeModal();});

db.auth.onAuthStateChange((event,session)=>{
  // Auth event callbacks can fire during login, initial session restore and token refresh.
  // Login/register/boot flows below handle their own data fetches; don't query Supabase
  // again for INITIAL_SESSION, SIGNED_IN or TOKEN_REFRESHED events.
  if(event==='PASSWORD_RECOVERY'){
    $('password-recovery-backdrop').classList.add('open');
    $('recovery-password')?.focus();
    return;
  }
  if(event==='USER_UPDATED'&&session?.user){
    state.user=session.user;
    syncRegisterNav();
    return;
  }
  if(event==='SIGNED_OUT'){
    state.user=null;state.guild=null;clearSectionCache('member:');syncRegisterNav();
    if($('member-dashboard')?.style.display!=='none')openView('public');
  }
});

$('password-recovery-form').addEventListener('submit',async(e)=>{
  e.preventDefault();clearStatus('recovery-status');
  const a=$('recovery-password').value,b=$('recovery-password-confirm').value;
  if(a.length<8)return showStatus('recovery-status','error','Password must be at least 8 characters.');
  if(a!==b)return showStatus('recovery-status','error','Passwords do not match.');
  try{
    const {error}=await db.auth.updateUser({password:a});
    if(error)throw error;
    showStatus('recovery-status','ok','Password updated successfully. You can now login with your new password.');
    setTimeout(async()=>{try{await db.auth.signOut();}catch{}$('password-recovery-backdrop').classList.remove('open');openView('public');},900);
  }catch(error){showStatus('recovery-status','error',humanizeError(error));}
});


/* ===== v37.2: PLATINUM & DIAMOND BADGE SHINE + GLOW =====
   Unlocked Platinum and Diamond badges get a coloured glow, a light streak that sweeps across the badge (clipped to the
   badge's own shape) and small twinkling stars. The glow is plain CSS. The moving parts use the Web Animations API because
   style.css disables CSS animations site-wide. To stay light on phones, badges only animate while they are on screen,
   and nothing moves for visitors who prefer reduced motion (they still see the static glow). */
(function(){
  'use strict';
  if(typeof IntersectionObserver==='undefined'||typeof Element==='undefined'||!Element.prototype.animate) return;
  const still=()=>{try{return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};
  const rnd=(a,b)=>a+Math.random()*(b-a);
  let moving=false,idleT=null;
  function start(el){
    if(el._fx||still()) return;
    const fx=[], dia=el.classList.contains('t5');
    const glow=el.querySelector(':scope > .bfx-glow');
    if(glow) fx.push(glow.animate([{opacity:.6,transform:'scale(.93)'},{opacity:1,transform:'scale(1.07)'}],{duration:dia?2200:2800,delay:rnd(0,1200),direction:'alternate',iterations:Infinity,easing:'ease-in-out'}));
    const streak=el.querySelector(':scope > .bfx-sh > i');
    if(streak) fx.push(streak.animate([{transform:'translateX(-170%) skewX(-18deg)'},{transform:'translateX(320%) skewX(-18deg)'}],{duration:dia?1100:1400,delay:rnd(0,2800),endDelay:dia?2600:3600,iterations:Infinity,easing:'ease-in-out'}));
    el.querySelectorAll(':scope > .bfx-sp').forEach((s,i)=>{
      fx.push(s.animate([{opacity:0,transform:'scale(.2) rotate(0deg)'},{opacity:1,transform:'scale(1) rotate(45deg)',offset:.35},{opacity:0,transform:'scale(.2) rotate(90deg)'}],{duration:1500,delay:rnd(0,3200)+i*900,endDelay:rnd(1800,3200),iterations:Infinity,easing:'ease-in-out'}));
    });
    el._fx=fx;
    if(moving) fx.forEach(a=>{try{a.pause();}catch{}});
  }
  function stop(el){ if(el._fx){el._fx.forEach(a=>{try{a.cancel();}catch{}});el._fx=null;} }
  const io=new IntersectionObserver(entries=>{
    entries.forEach(e=>{
      const el=e.target;
      if(!el.isConnected){stop(el);io.unobserve(el);return;}
      if(e.isIntersecting) start(el); else stop(el);
    });
  },{rootMargin:'60px'});
  const watch=root=>{ if(root.nodeType!==1) return; if(root.matches?.('.bfx')) io.observe(root); root.querySelectorAll?.('.bfx').forEach(x=>io.observe(x)); };
  new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(watch))).observe(document.documentElement,{childList:true,subtree:true});
  watch(document.documentElement);
  const setPaused=p=>document.querySelectorAll('.bfx').forEach(el=>{if(el._fx) el._fx.forEach(a=>{try{p?a.pause():a.play();}catch{}});});
  const onMove=()=>{if(!moving){moving=true;setPaused(true);} clearTimeout(idleT); idleT=setTimeout(()=>{moving=false;setPaused(false);},200);};
  document.addEventListener('scroll',onMove,{passive:true,capture:true});
  document.addEventListener('touchmove',onMove,{passive:true,capture:true});
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) document.querySelectorAll('.bfx').forEach(el=>{ if(!el._fx&&!still()){const r=el.getBoundingClientRect(); if(r.bottom>0&&r.top<innerHeight)start(el);} }); });
})();

/* ===== v37.1: BADGE UNLOCK ANNOUNCEMENTS =====
   When any guild unlocks a new badge, a golden announcement card appears at the TOP of the screen for logged-in
   leaders (and guest viewers). It is position:fixed, so it is always visible wherever the page is scrolled.
   It slides in from the right, rests for a few seconds so it can be read, then glides slowly off to the left.
   - Each badge unlock is shown ONCE per viewer (tracked in localStorage). Same badge never repeats.
   - The first visit only records the current state silently, so nobody gets flooded with old badges.
   - Cards wait while the tab is hidden, so an announcement can never pass by unseen.
   - No extra database load: it re-uses the cached get_gvg_badges_v2 data that Guild Profiles already uses. */
(function(){
  'use strict';
  const POLL_MS=3*60*1000;      // re-check interval (the RPC itself is cached for 15 min, so this is cheap)
  const MAX_CARDS=5;            // more than this in one burst are merged into one summary card
  const GAP_MS=800;             // pause between two cards
  const STATIC_MS=9000;         // on-screen time when the visitor prefers reduced motion
  const TRAVEL_MS=18000;        // total on-screen time: slide in, rest, then glide slowly to the left
  /* NOTE: style.css has a site-wide rule (*{animation:none!important}), so this card is animated with the Web Animations API
     (JavaScript) instead of CSS keyframes. That keeps the rest of the site's performance settings untouched. */
  const STORE_PREFIX='gvg-bu-seen-v1:';
  const ZERO='0'.repeat(20);

  const queue=[];               // events waiting to be shown
  const queued=new Map();       // "viewer|guild|mission" -> event already in the queue
  const memSeen={};             // fallback when localStorage is blocked
  let cur=null, locked=false, busy=false, lastCheck=0, burst=0, hovering=false;

  const reduced=()=>{try{return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};

  function viewerNorm(){
    if(state.guest) return normalizeGuild(state.guest.guild_name_normalized||state.guest.guild_name);
    if(state.user&&state.guild&&state.guild.approval_status==='approved') return normalizeGuild(state.guild.guild_name_normalized||state.guild.guild_name);
    return '';
  }
  function loadSeen(v){
    try{const raw=localStorage.getItem(STORE_PREFIX+v);if(raw){const o=JSON.parse(raw);if(o&&o.s&&typeof o.s==='object')return o;}}catch{}
    return memSeen[v]||null;
  }
  function saveSeen(v,o){memSeen[v]=o;try{localStorage.setItem(STORE_PREFIX+v,JSON.stringify(o));}catch{}}
  function digitsOf(arr){let s='';for(let i=0;i<20;i++)s+=String(Math.max(0,Math.min(5,Number(arr?.[i])||0)));return s;}
  function commit(v,events){
    const o=loadSeen(v)||{ts:Date.now(),s:{}};
    events.forEach(e=>{
      const cur=(o.s[e.norm]||ZERO).split('');
      cur[e.mission-1]=String(Math.max(Number(cur[e.mission-1])||0,e.tier));
      o.s[e.norm]=cur.join('');
    });
    o.ts=Date.now();saveSeen(v,o);
  }
  function guildDisplayName(norm,fallback){
    if(state.guild&&normalizeGuild(state.guild.guild_name_normalized||state.guild.guild_name)===norm&&state.guild.guild_name)return state.guild.guild_name;
    if(state.guest&&normalizeGuild(state.guest.guild_name_normalized||state.guest.guild_name)===norm&&state.guest.guild_name)return state.guest.guild_name;
    const hit=(state.guildProfiles||[]).find(p=>normalizeGuild(p.guild_name_normalized||p.guild_name)===norm)
      ||(state.registeredGuilds||[]).find(p=>normalizeGuild(p.guild_name_normalized||p.guild_name)===norm);
    return hit?.guild_name||String(fallback||norm).toUpperCase();
  }
  const sortEvents=()=>queue.sort((a,b)=>((b.champion?1:0)-(a.champion?1:0))||(a.champion&&b.champion?(a.order-b.order):0)||(b.mine-a.mine)||(b.tier-a.tier)||(a.mission-b.mission)||String(a.name).localeCompare(String(b.name)));

  /* ---- 1. find new unlocks ---- */
  async function check(){
    const v=viewerNorm();
    if(!v){reset();return;}
    if(busy)return;
    busy=true;
    try{
      const res=await readRpc('get_gvg_badges_v2');
      if(!res||res.error||v!==viewerNorm())return;
      const d=Array.isArray(res.data)?res.data[0]:res.data;
      const guilds=Array.isArray(d?.guilds)?d.guilds:[];
      const config=Array.isArray(d?.config)?d.config:[];
      if(!guilds.length)return;
      const seen=loadSeen(v);
      if(!seen){ // first visit on this device: remember today's state, announce nothing old
        const base={ts:Date.now(),s:{}};
        guilds.forEach(g=>{const n=normalizeGuild(g.n);if(n)base.s[n]=digitsOf(g.t);});
        saveSeen(v,base);
        return;
      }
      guilds.forEach(g=>{
        const norm=normalizeGuild(g.n);if(!norm)return;
        const old=seen.s[norm]||ZERO;
        const missions=Array.from({length:20},(_,i)=>Number(g.t?.[i])||0).filter(t=>t>0).length;
        const sumTiers=Array.from({length:20},(_,i)=>Number(g.t?.[i])||0).reduce((a,b)=>a+b,0);
        const score=(g.score!=null&&Number.isFinite(Number(g.score)))?Number(g.score):sumTiers;
        for(let i=0;i<20;i++){
          const nt=Math.max(0,Math.min(5,Number(g.t?.[i])||0)),ot=Number(old[i])||0;
          if(nt<=ot)continue;
          const row=config.find(r=>Number(r.m)===i+1&&Number(r.t)===nt);
          const ev={v,norm,name:guildDisplayName(norm,g.n),mission:i+1,tier:nt,missions,score,th:Number(row?.th)||0,min:Number(row?.min)||0,mine:norm===v?1:0};
          const key=`${v}|${norm}|${i+1}`,ex=queued.get(key);
          if(ex){if(nt>ex.tier)Object.assign(ex,ev);}
          else{queued.set(key,ev);queue.push(ev);}
        }
      });
      sortEvents();
    }catch(error){console.warn('Badge announcements could not check for new unlocks:',error);}
    finally{busy=false;lastCheck=Date.now();pump();}
  }
  function reset(){
    queue.length=0;queued.clear();burst=0;
    if(cur)finish(cur,true);
  }

  /* ---- 2. show cards one by one ---- */
  function topOffset(){
    const h=document.querySelector('header');
    const b=h?h.getBoundingClientRect().bottom:0;
    return Math.max(0,Math.round(b))+4;
  }
  function championCardHtml(e){
    const weekly=e.type==='weekly';
    const label=weekly?`WEEK ${e.period} CHAMPION`:`SEASON ${e.period} CHAMPION`;
    return `<div class="bu-card bu-champ" role="status"><i class="bu-shine" aria-hidden="true"></i><div class="bu-medal" aria-hidden="true">🏆</div><div class="bu-body"><div class="bu-eyebrow">NEW ${weekly?'WEEKLY':'MONTHLY'} CHAMPION${e.mine?'<span class="bu-you">YOUR GUILD</span>':''}</div><div class="bu-title"><b class="bu-guild">${escapeHtml(e.name)}</b> is the <b class="bu-tier t3">${label}</b></div>${e.trophy?`<div class="bu-mission">${escapeHtml(e.trophy)}</div>`:''}<div class="bu-meta">${escapeHtml(String(e.year))} · Added to the Hall of Fame</div></div><button type="button" class="bu-x" aria-label="Dismiss announcement">×</button></div>`;
  }
  function cardHtml(card){
    if(card.kind==='summary'){
      const n=card.events.length;
      return `<div class="bu-card bu-summary" role="status"><i class="bu-shine" aria-hidden="true"></i><div class="bu-medal bu-medal-sum" aria-hidden="true">🏆</div><div class="bu-body"><div class="bu-eyebrow">UNIVERSE UPDATE</div><div class="bu-title"><b class="bu-guild">${n} more badge${n>1?'s were':' was'}</b> unlocked across the Universe</div><div class="bu-meta">Open Guild Profiles to review every guild's achievements.</div></div><button type="button" class="bu-x" aria-label="Dismiss announcement">×</button></div>`;
    }
    if(card.ev&&card.ev.champion)return championCardHtml(card.ev);
    const e=card.ev,m=GVG_MISSIONS[e.mission-1],tn=GVG_TIER_NAMES[e.tier-1];
    const req=e.th?m.req(e.th,e.min):'';
    return `<div class="bu-card" role="status"><i class="bu-shine" aria-hidden="true"></i><div class="bu-medal">${badgeImgMarkup(e.mission,e.tier,{alt:`${escapeHtml(m.name)} ${tn}`,loading:'',attrs:'width="52" height="52" decoding="async"'})}</div><div class="bu-body"><div class="bu-eyebrow">BADGE UNLOCKED${e.mine?'<span class="bu-you">YOUR GUILD</span>':''}</div><div class="bu-title"><b class="bu-guild">${escapeHtml(e.name)}</b> has unlocked the <b class="bu-tier t${e.tier}">${tn}</b> badge</div><div class="bu-mission">${escapeHtml(m.name)}${req?`<span> · ${escapeHtml(req)}</span>`:''}</div><div class="bu-meta">${e.missions}/20 missions completed · ${e.score}/100 badges</div></div><button type="button" class="bu-x" aria-label="Dismiss announcement">×</button></div>`;
  }
  function applyPause(){
    const rec=cur; if(!rec)return;
    const hold=hovering||document.hidden;
    if(rec.anim){
      if(hold){if(rec.anim.playState==='running')rec.anim.pause();}
      else if(rec.anim.playState==='paused')rec.anim.play();
    }else{ // static mode (reduced motion): the on-screen timer only runs while the card is really visible
      if(hold){clearTimeout(rec.timer);rec.timer=null;}
      else if(!rec.timer)rec.timer=setTimeout(()=>finish(rec),4000);
    }
  }
  function pump(){
    if(cur||locked)return;
    while(queue.length&&!queue[0].preview&&queue[0].v!==viewerNorm()){const x=queue.shift();queued.delete(`${x.v}|${x.norm}|${x.mission}`);}
    if(!queue.length){burst=0;return;}
    if(document.hidden)return; // resumes on visibilitychange, so a card is never missed in a background tab
    let card;
    if(burst>=MAX_CARDS&&!queue[0].preview&&!queue[0].champion&&queue.filter(x=>!x.champion).length>1){
      const rest=queue.filter(x=>!x.champion);
      rest.forEach(x=>queue.splice(queue.indexOf(x),1));
      card={kind:'summary',v:rest[0].v,events:rest};
    }else{
      card={kind:'unlock',ev:queue.shift()};card.v=card.ev.v;
    }
    burst+=1;
    const list=card.kind==='summary'?card.events:[card.ev];
    list.forEach(x=>queued.delete(`${x.v}|${x.norm}|${x.mission}`));
    if(list[0].champion){try{if(list[0].onShow)list[0].onShow();}catch{}} // champion cards keep their own 'seen' list
    else if(!list[0].preview)commit(card.v,list); // mark as seen the moment it is shown: never repeats
    present(card);
  }
  function present(card){
    const layer=document.createElement('div');
    layer.className='bu-layer';
    layer.style.top=topOffset()+'px';
    layer.innerHTML=cardHtml(card);
    document.body.appendChild(layer);
    const el=layer.firstElementChild;
    const rec={layer,el,done:false,timer:null,anim:null};
    cur=rec;
    el.addEventListener('pointerenter',()=>{hovering=true;applyPause();});
    el.addEventListener('pointerleave',()=>{hovering=false;applyPause();});
    el.addEventListener('pointercancel',()=>{hovering=false;applyPause();});
    el.querySelector('.bu-x')?.addEventListener('click',()=>finish(rec));
    if(!reduced()&&typeof el.animate==='function'){
      // 0-8%: slide in from the right | 8-50%: rest so it can be read | 50-100%: glide slowly off to the left
      rec.anim=el.animate([
        {transform:'translateX(calc(50vw + 60%))',offset:0,easing:'cubic-bezier(.16,.84,.3,1)'},
        {transform:'translateX(0)',offset:.08,easing:'linear'},
        {transform:'translateX(0)',offset:.5,easing:'cubic-bezier(.38,0,.78,.92)'},
        {transform:'translateX(calc(-50vw - 60%))',offset:1}
      ],{duration:TRAVEL_MS,fill:'both'});
      rec.anim.onfinish=()=>finish(rec);
      el.querySelector('.bu-shine')?.animate([{transform:'translateX(-130%)'},{transform:'translateX(130%)'}],{duration:1500,delay:1500,easing:'ease-in-out',fill:'both'});
    }else{
      el.classList.add('bu-static');
      rec.timer=setTimeout(()=>finish(rec),STATIC_MS);
    }
    applyPause();
  }
  function finish(rec,silent){
    if(!rec||rec.done)return;
    rec.done=true;clearTimeout(rec.timer);try{rec.anim?.cancel();}catch{}
    rec.layer.remove();
    if(cur===rec)cur=null;
    hovering=false;
    if(silent)return;
    locked=true;
    setTimeout(()=>{locked=false;pump();},GAP_MS);
  }

  /* ---- 3. triggers ---- */
  function kick(force){
    if(!force&&Date.now()-lastCheck<20000)return;
    check();
  }
  window.gvgBadgeKick=()=>kick(true);
  window.gvgAnnounce=function(ev){queue.push(ev);sortEvents();pump();}; // used by the champion announcements
  setInterval(()=>{if(!document.hidden)kick(false);},POLL_MS);
  document.addEventListener('visibilitychange',()=>{
    applyPause();
    if(!document.hidden){pump();if(Date.now()-lastCheck>POLL_MS/2)kick(false);}
  });

  /* Preview helper (type in the browser console): gvgPreviewBadgeUnlock(3)  -> shows a sample card, tier 1-5.
     It never saves anything, so it can be used any time to see how the announcement looks. */
  window.gvgPreviewBadgeUnlock=function(tier){
    const t=Math.max(1,Math.min(5,Number(tier)||3));
    queue.push({preview:true,v:'preview',norm:'preview',name:(state.guild?.guild_name||state.guest?.guild_name||'7TH UNIVERSE'),mission:1,tier:t,missions:6,score:14,th:50,min:0,mine:1});
    pump();
    return 'Preview queued.';
  };
})();


/* ===== v47: GREEN NOTIFICATION DOTS + CHAMPION ANNOUNCEMENTS =====
   A big green dot (it pulses) shows where something new is waiting:
   - 3-line menu button : something is new in any section below
   - CHALLENGES         : another guild posted a new challenge
   - RESULTS            : a new result was approved
   - HALL OF FAME       : a new champion; inside it the WEEKLY or MONTHLY tab gets its own dot
   - ADMIN menu         : new guild to approve, new name-change request, new result to review
   A dot goes away as soon as that section (or that Hall of Fame tab) is opened. A device that has never seen the site
   only records the current state, so nobody gets old dots. A new champion also gets a golden card and its own sound.
   Light on data: ONE tiny RPC per minute (get_gvg_activity_pulse for leaders, get_gvg_admin_pulse for the admin) while the
   tab is visible; the Hall of Fame re-uses cached data. Both RPCs come from gvg_v47_pulses.sql. */
(function(){
  'use strict';
  const POLL_MS=60*1000, HOF_POLL_MS=3*60*1000, MAX_CHAMP_CARDS=3;
  const DOT_STORE='gvg-dots-v1:', CHAMP_STORE='gvg-champ-v1:', ADMIN_STORE='gvg-admin-dots-v1';
  const mem={};
  const dots={'challenges':false,'results':false,'hall-of-fame':false};
  const hofNew={weekly:false,monthly:false};
  const adminDots={'guilds':false,'name-changes':false,'results':false};
  const latest={ch:'',rs:''}, toned={ch:null,rs:null}, adminLatest={g:'',n:'',r:''};
  const pendingKeys=new Set();
  let hofRows=[], lastPulse=0, lastHof=0, lastAdmin=0, busyP=false, busyH=false, busyA=false, pulseMissing=false, adminMissing=false, lastViewer='';

  const el=id=>document.getElementById(id);
  const vnorm=()=>{
    if(state.guest) return normalizeGuild(state.guest.guild_name_normalized||state.guest.guild_name);
    if(state.user&&state.guild&&state.guild.approval_status==='approved') return normalizeGuild(state.guild.guild_name_normalized||state.guild.guild_name);
    return '';
  };
  const vkey=()=>{const n=vnorm();return n?(state.guest?'g:':'m:')+n:'';};
  const load=k=>{try{const r=localStorage.getItem(k);if(r){const o=JSON.parse(r);if(o&&typeof o==='object')return o;}}catch{}return mem[k]||null;};
  const save=(k,o)=>{mem[k]=o;try{localStorage.setItem(k,JSON.stringify(o));}catch{}};
  const isNewer=(a,b)=>Boolean(a)&&(!b||Date.parse(a)>Date.parse(b));
  const onSection=name=>state.view==='member'&&state.memberSection===name;
  const adminOnSection=name=>Boolean(el('admin-section-'+name)?.classList.contains('active'));
  const activeHofType=()=>document.querySelector('.hof-type-tab.active')?.dataset.hofType||'weekly';
  const missingFn=e=>/could not find the function|does not exist|PGRST202|42883/i.test(String((e&&(e.message||e.code))||e));

  function setDot(host,on){
    if(!host)return;
    let d=host.querySelector(':scope>.gvg-dot');
    if(on&&!d){
      d=document.createElement('i');d.className='gvg-dot';d.setAttribute('aria-hidden','true');host.appendChild(d);
      try{if(d.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)d.animate([{boxShadow:'0 0 0 0 rgba(34,224,107,.85)'},{boxShadow:'0 0 0 12px rgba(34,224,107,0)'}],{duration:1500,iterations:Infinity});}catch{}
    }
    if(d)d.hidden=!on;
  }
  function paint(){
    dots['hall-of-fame']=hofNew.weekly||hofNew.monthly;
    const any=Object.values(dots).some(Boolean);
    const menu=el('nav-menu');
    setDot(menu,any);
    if(menu)menu.setAttribute('aria-label',any?'Open menu (new updates)':'Open menu');
    Object.keys(dots).forEach(k=>setDot(document.querySelector(`.drawer-item[data-member-section="${k}"]`),dots[k]));
    setDot(document.querySelector('.hof-type-tab[data-hof-type="weekly"]'),hofNew.weekly);
    setDot(document.querySelector('.hof-type-tab[data-hof-type="monthly"]'),hofNew.monthly);
    const aAny=Object.values(adminDots).some(Boolean);
    setDot(el('admin-menu-btn'),aAny);
    Object.keys(adminDots).forEach(k=>setDot(document.querySelector(`#admin-drawer .drawer-item[data-admin-section="${k}"]`),adminDots[k]));
  }
  function clearMember(){
    Object.keys(dots).forEach(k=>{dots[k]=false;});
    hofNew.weekly=hofNew.monthly=false;hofRows=[];
    latest.ch='';latest.rs='';toned.ch=null;toned.rs=null;pendingKeys.clear();lastPulse=0;lastHof=0;paint();
  }

  /* ---- Challenges + Results (tiny RPC) ---- */
  async function pulse(){
    const vk=vkey();
    if(!vk||state.guest||pulseMissing||busyP)return;
    busyP=true;
    try{
      const res=await db.rpc('get_gvg_activity_pulse');
      if(res.error){
        if(missingFn(res.error)){pulseMissing=true;console.info('Challenge / Result green dots need gvg_v47_pulses.sql to be run once in the Supabase SQL Editor.');}
        return;
      }
      if(vkey()!==vk)return;
      const d=Array.isArray(res.data)?res.data[0]:res.data;
      if(!d||typeof d!=='object')return;
      latest.ch=d.ch||'';latest.rs=d.rs||'';
      // sounds: the first check after opening the site is silent, later news plays its own tone
      if(toned.ch===null){toned.ch=latest.ch;toned.rs=latest.rs;}
      else{
        if(isNewer(latest.ch,toned.ch)){toned.ch=latest.ch;if(window.gvgPlayTone)window.gvgPlayTone('challenge','ch');}
        if(isNewer(latest.rs,toned.rs)){toned.rs=latest.rs;if(window.gvgPlayTone)window.gvgPlayTone('result','rs');}
      }
      const seen=load(DOT_STORE+vk)||{};
      let changed=false;
      if(seen.ch===undefined){seen.ch=latest.ch;changed=true;}   // first visit: silent baseline
      if(seen.rs===undefined){seen.rs=latest.rs;changed=true;}
      const chNew=isNewer(latest.ch,seen.ch), rsNew=isNewer(latest.rs,seen.rs);
      if(chNew&&onSection('challenges')){
        seen.ch=latest.ch;changed=true;dots.challenges=false;
        loadSectionCached('member:challenges',loadLiveChallenges,0); // the person is looking at the list: show the new one
      }else dots.challenges=chNew;
      if(rsNew&&onSection('results')){
        seen.rs=latest.rs;changed=true;dots.results=false;
        loadSectionCached('member:approved-results',loadApprovedResults,0);
      }else dots.results=rsNew;
      if(changed)save(DOT_STORE+vk,seen);
      paint();
    }catch(error){console.warn('Activity dots could not check for updates:',error);}
    finally{busyP=false;lastPulse=Date.now();}
  }

  /* ---- Hall of Fame (new champion) ---- */
  const awardKey=a=>`${a.award_type}|${a.award_year}|${a.period_key||a.period_number}|${normalizeGuild(a.guild_name_normalized||a.guild_name)}`;
  async function hofCheck(){
    const vk=vkey();
    if(!vk||busyH)return;
    busyH=true;
    try{
      const sres=await readRpc('get_gvg_hof_settings');
      const s=sres&&!sres.error?(Array.isArray(sres.data)?sres.data[0]:sres.data):null;
      const year=Number(s?.season_year)||new Date().getFullYear();
      const [w,m]=await Promise.all([
        readRpc('get_gvg_hall_of_fame',{p_award_type:'weekly',p_award_year:year}),
        readRpc('get_gvg_hall_of_fame',{p_award_type:'monthly',p_award_year:year})
      ]);
      if(!w||!m||w.error||m.error||vkey()!==vk)return;
      const rows=[...(Array.isArray(w.data)?w.data:[]),...(Array.isArray(m.data)?m.data:[])].filter(a=>a&&a.guild_name);
      const keys=rows.map(awardKey);
      hofRows=rows;
      const store=CHAMP_STORE+vk;
      let rec=load(store);
      if(!rec){rec={k:keys.slice(),s:keys.slice()};save(store,rec);hofNew.weekly=hofNew.monthly=false;paint();return;} // first visit: silent baseline
      const announced=new Set(rec.k||[]), opened=new Set(rec.s||[]);
      const fresh=rows.filter(a=>!announced.has(awardKey(a))&&!pendingKeys.has(awardKey(a)));
      if(fresh.length){
        fresh.sort((a,b)=>(Number(b.award_year)-Number(a.award_year))||((b.award_type==='monthly')-(a.award_type==='monthly'))||(Number(b.period_number)-Number(a.period_number)));
        const show=fresh.slice(0,MAX_CHAMP_CARDS), skip=fresh.slice(MAX_CHAMP_CARDS);
        skip.forEach(a=>announced.add(awardKey(a)));
        show.forEach((a,i)=>{
          const key=awardKey(a), norm=normalizeGuild(a.guild_name_normalized||a.guild_name);
          pendingKeys.add(key);
          window.gvgAnnounce&&window.gvgAnnounce({
            champion:true,order:i,v:vnorm(),norm:'champion',mission:'c:'+key,key,
            type:a.award_type,period:Number(a.period_number)||String(a.period_key||'').replace(/\D/g,''),year:a.award_year,
            name:a.guild_name,trophy:a.trophy_label||'',mine:norm===vnorm()?1:0,
            onShow:()=>{
              pendingKeys.delete(key);
              const r=load(store)||{k:[],s:[]};if(!(r.k||[]).includes(key))(r.k=r.k||[]).push(key);save(store,r);
              if(window.gvgPlayTone)window.gvgPlayTone('champion');
            }
          });
        });
        { const cur=load(store)||rec; cur.k=[...new Set([...(cur.k||[]),...announced])]; cur.s=cur.s||rec.s||[]; save(store,cur); rec=cur; } // v48.2 FIX: merge, never overwrite - the first champion card saves its own 'seen' mark while it opens, and the old line erased it (so the popup came back on every visit)
      }
      if(onSection('hall-of-fame')){ // the visible tab counts as seen
        const t=activeHofType();
        rows.filter(a=>a.award_type===t).forEach(a=>opened.add(awardKey(a)));
        { const cur=load(store)||rec; cur.s=[...new Set([...(cur.s||[]),...opened])]; cur.k=cur.k||rec.k||[]; save(store,cur); rec=cur; } // v48.2 FIX: merge, keep the 'shown' list
      }
      hofNew.weekly=rows.some(a=>a.award_type==='weekly'&&!opened.has(awardKey(a)));
      hofNew.monthly=rows.some(a=>a.award_type==='monthly'&&!opened.has(awardKey(a)));
      paint();
    }catch(error){console.warn('Hall of Fame dot could not check for new champions:',error);}
    finally{busyH=false;lastHof=Date.now();}
  }
  function markHof(type){
    const vk=vkey();if(!vk)return;
    const store=CHAMP_STORE+vk, rec=load(store);if(!rec)return;
    const s=new Set(rec.s||[]);
    hofRows.filter(a=>a.award_type===type).forEach(a=>s.add(awardKey(a)));
    rec.s=[...s];save(store,rec);
    hofNew[type]=false;paint();
  }
  document.addEventListener('click',e=>{
    const t=e.target.closest?.('.hof-type-tab');
    if(t&&t.dataset.hofType)setTimeout(()=>markHof(t.dataset.hofType),0);
  });

  /* ---- Admin (new guild / name change / result to review) ---- */
  async function adminPulse(){
    if(adminMissing||busyA||!state.adminOk||typeof adminDb==='undefined')return;
    const dash=el('admin-dashboard');if(!dash||dash.classList.contains('hidden'))return;
    busyA=true;
    try{
      const res=await adminDb.rpc('get_gvg_admin_pulse');
      if(res.error){
        if(missingFn(res.error)){adminMissing=true;console.info('Admin green dots need gvg_v47_pulses.sql to be run once in the Supabase SQL Editor.');}
        return;
      }
      const d=Array.isArray(res.data)?res.data[0]:res.data;
      if(!d||typeof d!=='object')return;
      const seen=load(ADMIN_STORE)||{};let changed=false;
      const map={g:'guilds',n:'name-changes',r:'results'};
      for(const k of ['g','n','r']){
        const v=d[k]||'';adminLatest[k]=v;
        if(seen[k]===undefined){seen[k]=v;changed=true;}
        const sec=map[k], fresh=isNewer(v,seen[k]);
        if(fresh&&adminOnSection(sec)){seen[k]=v;changed=true;adminDots[sec]=false;}
        else adminDots[sec]=fresh;
      }
      if(changed)save(ADMIN_STORE,seen);
      paint();
    }catch(error){console.warn('Admin dots could not check for updates:',error);}
    finally{busyA=false;lastAdmin=Date.now();}
  }
  window.gvgAdminDotSeen=function(section){
    if(!(section in adminDots))return;
    const key={guilds:'g','name-changes':'n',results:'r'}[section];
    const seen=load(ADMIN_STORE);
    if(seen&&adminLatest[key]){seen[key]=adminLatest[key];save(ADMIN_STORE,seen);}
    adminDots[section]=false;paint();
    setTimeout(()=>{lastAdmin=0;adminPulse();},600);
  };

  /* ---- called when a leader opens a section ---- */
  window.gvgDotSeen=function(section){
    const vk=vkey();
    if(!vk||!(section in dots))return;
    if(section==='hall-of-fame'){
      markHof(activeHofType());   // the tab that is on screen is seen; the other tab keeps its dot
      setTimeout(()=>{lastHof=0;hofCheck();},600);
      return;
    }
    const seen=load(DOT_STORE+vk);
    if(seen){if(section==='challenges'&&latest.ch)seen.ch=latest.ch;if(section==='results'&&latest.rs)seen.rs=latest.rs;save(DOT_STORE+vk,seen);}
    setTimeout(()=>{lastPulse=0;pulse();},400); // refresh so a challenge posted a moment ago is not left as a dot
    dots[section]=false;paint();
  };

  function tick(){
    if(document.hidden)return;
    const now=Date.now();
    if(state.adminOk){
      if(now-lastAdmin>=POLL_MS-1000)adminPulse();
    }else if(Object.values(adminDots).some(Boolean)){Object.keys(adminDots).forEach(k=>{adminDots[k]=false;});paint();}
    const vk=vkey();
    if(vk!==lastViewer){clearMember();lastViewer=vk;}
    if(!vk)return;
    if(now-lastPulse>=POLL_MS-1000)pulse();
    if(now-lastHof>=HOF_POLL_MS-1000)hofCheck();
  }
  window.gvgDotsKick=()=>setTimeout(tick,1200);
  setInterval(tick,POLL_MS);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
})();


/* ===== v46/v47: PHONE ALERTS (OneSignal web push) =====
   Switches (menu footer AND Settings > SOUND & ALERTS, both always show the same state):
   - ENABLE PHONE ALERTS      : one tap, the phone asks "Allow"
   - CHALLENGE ALERTS ON/OFF  : a new challenge from another guild (tap = chat with the challenger on WhatsApp)
   - RESULT ALERTS ON/OFF     : an approved result where your guild is the winner or the loser (tap = Results section)
   Weekly / Monthly champion alerts have no switch (tap = Hall of Fame).
   The OneSignal script is loaded only for people who turned alerts on, so everybody else downloads nothing extra.
   This phone is described to OneSignal with 4 small tags: m=1 (a leader is logged in), g=guild, ch=1/0, rs=1/0.
   The database trigger (gvg_v46_push.sql) sends each alert to the matching tags. */
(function(){
  'use strict';
  const APP_ID='7fe96a3a-ed06-4e09-bf69-9ca540b3c111';
  const SDK_URL='https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
  const K_CH='gvg-push-ch-v1', K_RS='gvg-push-rs-v1', K_SB='gvg-push-sb-v1', K_TAG='gvg-push-tagged-v1';
  const DEEP=['challenges','results','hall-of-fame'];
  const SETS=[
    {box:'push-box',enable:'push-enable',ch:'push-ch',rs:'push-rs',note:'push-note'},
    {box:'set-push-box',enable:'set-push-enable',ch:'set-push-ch',rs:'set-push-rs',note:'set-push-note'}
  ];
  const supported=('Notification' in window)&&('serviceWorker' in navigator)&&('PushManager' in window);
  const el=id=>document.getElementById(id);
  const readOn=k=>{try{return localStorage.getItem(k)!=='off';}catch{return true;}};
  const writeKey=(k,v)=>{try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch{}};
  const wasTagged=()=>{try{return localStorage.getItem(K_TAG)==='1';}catch{return false;}};
  let chOn=readOn(K_CH), rsOn=readOn(K_RS), sbOn=readOn(K_SB), sdkPromise=null, lastLeader='', lastPending='', conn='idle', connMsg='';
  const pendingId=()=>(!state.guest&&state.user&&state.guild&&state.guild.approval_status==='pending')?String(state.user.id||''):''; // a guild waiting for approval
  window.gvgAlertOn=k=>k==='ch'?chOn:(k==='rs'?rsOn:(k==='sb'?sbOn:true)); // used by the in-page alert sounds
  const cspHits=[];
  document.addEventListener('securitypolicyviolation',e=>{
    const m=/\/\/([^\/]+)/.exec(String(e.blockedURI||''));
    if(!m||!/onesignal/i.test(m[1]))return;
    const k=`${m[1]} (${e.violatedDirective})`;
    if(!cspHits.includes(k)&&cspHits.length<3){cspHits.push(k);try{paint();}catch{}}
  });

  const leader=()=>{
    if(state.guest||!state.user||!state.guild||state.guild.approval_status!=='approved') return '';
    return normalizeGuild(state.guild.guild_name_normalized||state.guild.guild_name);
  };

  function loadSdk(){
    if(sdkPromise) return sdkPromise;
    sdkPromise=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('OneSignal did not start in time')),20000);
      window.OneSignalDeferred=window.OneSignalDeferred||[];
      window.OneSignalDeferred.push(async OneSignal=>{
        try{
          await OneSignal.init({appId:APP_ID,serviceWorkerPath:'OneSignalSDKWorker.js',notifyButton:{enable:false},welcomeNotification:{disable:true}});
          // v48: while the site is open, an alert that carries a kind (sb = result posted against you, reg = guild approved) also plays its own sound
          try{OneSignal.Notifications.addEventListener('foregroundWillDisplay',ev=>{try{const d=ev&&ev.notification&&ev.notification.additionalData,k=d&&d.k;if(k==='sb'&&window.gvgPlayTone)window.gvgPlayTone('against','sb');else if(k==='reg'&&window.gvgPlayTone)window.gvgPlayTone('approved');}catch{}});}catch{}
          clearTimeout(timer);resolve(OneSignal);
        }catch(error){clearTimeout(timer);reject(error);}
      });
      let cspHit='';
      const onCsp=e=>{if(/onesignal/i.test(e.blockedURI||''))cspHit=e.violatedDirective||'csp';};
      document.addEventListener('securitypolicyviolation',onCsp);
      const s=document.createElement('script');
      s.src=SDK_URL;s.defer=true;
      s.onerror=()=>{
        clearTimeout(timer);document.removeEventListener('securitypolicyviolation',onCsp);
        reject(new Error(cspHit?`blocked by the site security policy: ${cspHit}`:'blocked on this phone: ad-blocker, Private DNS or data saver'));
      };
      document.head.appendChild(s);
    }).catch(error=>{sdkPromise=null;throw error;});
    return sdkPromise;
  }

  function setTags(OneSignal,on){
    const g=leader();
    if(on&&g){
      OneSignal.User.addTags({m:'1',g,ch:chOn?'1':'0',rs:rsOn?'1':'0',sb:sbOn?'1':'0'});
      writeKey(K_TAG,'1');
    }else{
      OneSignal.User.addTags({m:'0'});
      writeKey(K_TAG,null);
    }
  }

  async function activate(){
    conn='connecting';paint();
    try{
      const OneSignal=await loadSdk();
      try{if(Notification.permission==='granted'&&!OneSignal.User.PushSubscription.optedIn)await OneSignal.User.PushSubscription.optIn();}catch{}
      try{const uid=state.user&&state.user.id;if(uid)await OneSignal.login(String(uid));}catch(error){console.warn('Alert service could not link this phone to the account:',error);} // lets the Admin approval alert find this phone
      setTags(OneSignal,true);
      if(!leader())writeKey(K_TAG,'1'); // a guild waiting for approval: remember to unlink this phone on logout
      setTimeout(()=>checkConn(OneSignal),4000);
      setTimeout(()=>checkConn(OneSignal),12000);
    }catch(error){conn='fail';connMsg=String((error&&error.message)||error||'unknown').slice(0,110);paint();throw error;}
  }
  function checkConn(OneSignal){
    try{const sub=OneSignal.User.PushSubscription;conn=(sub.id&&sub.optedIn)?'ok':'wait';}catch{conn='wait';}
    paint();
  }

  function paint(){
    const g=leader();
    const perm=supported?Notification.permission:'unsupported';
    let msg='';
    if(perm==='unsupported') msg='Phone alerts need Chrome on Android. On iPhone, first add this site to the Home Screen.';
    else if(perm==='denied') msg='Alerts are blocked for this site. Allow Notifications in your browser site settings, then open this menu again.';
    else if(perm==='granted'){
      const base='Weekly and monthly champion alerts are always on.';
      msg=conn==='ok'?'\u2705 Connected. Alerts will reach this phone. '+base
        :conn==='connecting'?'Connecting to the alert service...'
        :conn==='wait'?'Allowed, but this phone is not registered yet. Close the site, open it again and wait a minute. If this stays, tell the Admin.'+(cspHits.length?' Blocked: '+cspHits.join(', ')+'.':'')
        :conn==='fail'?`Could not connect (${connMsg}). `+(/security policy/.test(connMsg)?'The site headers must allow cdn.onesignal.com.':/this phone/.test(connMsg)?'Turn off the ad-blocker, Private DNS or data saver for this site, or open the site in Chrome.':'Check that OneSignalSDKWorker.js is in the main folder of the site.')+(cspHits.length?' Blocked: '+cspHits.join(', ')+'.':'')
        :base;
    }
    SETS.forEach(S=>{
      const box=el(S.box),enable=el(S.enable),ch=el(S.ch),rs=el(S.rs),note=el(S.note);
      if(!box) return;
      if(S.box==='push-box') box.hidden=!g;
      if(!g){[enable,ch,rs,note].forEach(x=>{if(x)x.hidden=true;});return;}
      if(enable) enable.hidden=perm!=='default';
      if(ch){ch.hidden=perm!=='granted';ch.textContent=chOn?'\u{1F514} CHALLENGE ALERTS ON':'\u{1F515} CHALLENGE ALERTS OFF';ch.setAttribute('aria-pressed',chOn?'true':'false');}
      if(rs){rs.hidden=perm!=='granted';rs.textContent=rsOn?'\u{1F514} RESULT ALERTS ON':'\u{1F515} RESULT ALERTS OFF';rs.setAttribute('aria-pressed',rsOn?'true':'false');}
      if(note){note.textContent=msg;note.hidden=!msg;}
    });
  }

  async function sync(){
    const g=leader();
    paint();
    if(!supported) return;
    const pend=pendingId();
    if(g&&Notification.permission==='granted'){
      if(g!==lastLeader){
        lastLeader=g;lastPending='';
        try{await activate();}catch(error){console.warn('Phone alerts could not start:',error);}
      }
    }else if(pend&&Notification.permission==='granted'){
      if(pend!==lastPending){
        lastPending=pend;
        try{await activate();}catch(error){console.warn('Phone alerts could not start:',error);}
      }
    }else if(!g&&lastLeader){
      lastLeader='';
      stopAlerts();
    }else if(!g&&!pend&&lastPending){
      lastPending='';
      stopAlerts();
    }
  }
  function stopAlerts(){
    if(!supported||Notification.permission!=='granted'||!wasTagged()) return;
    loadSdk().then(OneSignal=>{setTags(OneSignal,false);try{OneSignal.logout();}catch{}}).catch(()=>{}); // v48: also unlink this phone from the account
  }

  async function enableAlerts(btn){
    if(btn) btn.disabled=true;
    try{
      const result=await Notification.requestPermission(); // must run inside the tap
      if(result==='granted'){lastLeader=leader();lastPending=pendingId();await activate();}
    }catch(error){console.warn('Phone alerts permission failed:',error);}
    finally{if(btn)btn.disabled=false;paint();}
  }
  function flip(which){
    if(which==='ch'){chOn=!chOn;writeKey(K_CH,chOn?'on':'off');}
    else{rsOn=!rsOn;writeKey(K_RS,rsOn?'on':'off');}
    paint();
    loadSdk().then(OneSignal=>setTags(OneSignal,true)).catch(error=>console.warn('Alert switch could not be saved:',error));
  }
  SETS.forEach(S=>{
    el(S.enable)?.addEventListener('click',()=>enableAlerts(el(S.enable)));
    el(S.ch)?.addEventListener('click',()=>flip('ch'));
    el(S.rs)?.addEventListener('click',()=>flip('rs'));
  });
  // logging out: this phone stops receiving alerts for that leader
  ['nav-logout','drawer-logout'].forEach(id=>el(id)?.addEventListener('click',stopAlerts,true));
  el('nav-menu')?.addEventListener('click',paint);
  document.addEventListener('click',e=>{if(e.target.closest?.('[data-member-section="settings"]'))setTimeout(paint,50);});

  /* tapping a notification opens  <site>/#go=results  or  #go=hall-of-fame  : jump straight to that section */
  let tries=0;
  function clearHash(){try{history.replaceState(null,'',location.pathname+location.search);}catch{}}
  function goFromHash(){
    const m=/^#go=([a-z-]+)$/.exec(location.hash||'');
    if(!m) return true;
    if(!DEEP.includes(m[1])){clearHash();return true;}
    if(state.view!=='member'||!leader()) return false; // not logged in yet: try again shortly
    openMemberSection(m[1]);clearHash();return true;
  }
  function watchHash(){
    tries=0;
    const timer=setInterval(()=>{ if(goFromHash()||++tries>40)clearInterval(timer); },1000);
  }
  window.addEventListener('hashchange',watchHash);
  watchHash();

  window.gvgPushKick=()=>setTimeout(sync,800);
  /* v48: small hand-over to the Alert & Sound menu and the waiting-for-approval screen */
  window.gvgPushApi={
    get:k=>k==='ch'?chOn:(k==='rs'?rsOn:(k==='sb'?sbOn:true)),
    set(o){
      if('ch' in o){chOn=!!o.ch;writeKey(K_CH,chOn?'on':'off');}
      if('rs' in o){rsOn=!!o.rs;writeKey(K_RS,rsOn?'on':'off');}
      if('sb' in o){sbOn=!!o.sb;writeKey(K_SB,sbOn?'on':'off');}
      paint();
      loadSdk().then(OneSignal=>setTags(OneSignal,true)).catch(error=>console.warn('Alert switch could not be saved:',error));
    },
    perm:()=>supported?Notification.permission:'unsupported',
    enable:()=>enableAlerts(null)
  };
  setInterval(()=>{if(!document.hidden)sync();},60000);
})();


/* ===== v39: side menu (3 lines), Dashboard, Settings ===== */
const MEMBER_SECTIONS={
  'dashboard':'DASHBOARD','challenges':'CHALLENGES','results':'RESULTS','guess':'GUESS NUMBER','ranking':'RANKING',
  'guild-profiles':'ALL GUILDS','hall-of-fame':'HALL OF FAME','report':'REPORT','rules':'RULES & GUIDELINES','settings':'SETTINGS','about':'ABOUT'
};
const GUEST_SECTIONS=['guild-profiles','hall-of-fame','about'];

function syncMenuButton(){
  const btn=$('nav-menu'); if(!btn) return;
  const inMember=state.view==='member', show=inMember&&memberDashboardAllowed();
  btn.classList.toggle('hidden',!show);
  $('nav-moderator')?.classList.toggle('hidden',show);
  document.body.dataset.guest=state.guest?'1':'';
  const g=$('drawer-guild'); if(g) g.textContent=state.guest?`GUEST • ${state.guest.guild_name}`:(state.guild?.guild_name||'GVG MENU');
  const lo=$('drawer-logout'); if(lo) lo.textContent=state.guest?'EXIT GUEST':'LOGOUT';
  document.querySelectorAll('.drawer-item').forEach(el=>el.classList.toggle('hidden',Boolean(state.guest)&&!GUEST_SECTIONS.includes(el.dataset.memberSection)));
  if(window.gvgDotsKick)window.gvgDotsKick();
  if(window.gvgPushKick)window.gvgPushKick();
}
function openDrawer(){
  const d=$('side-drawer'),bk=$('drawer-backdrop'),btn=$('nav-menu'); if(!d||!bk) return;
  bk.hidden=false;
  requestAnimationFrame(()=>{d.classList.add('open');bk.classList.add('open');});
  d.setAttribute('aria-hidden','false'); btn?.setAttribute('aria-expanded','true');
  document.body.classList.add('drawer-open');
  pushOverlay();
  setTimeout(()=>d.querySelector('.drawer-item.active:not(.hidden)')?.focus({preventScroll:true}),80);
}
function closeDrawer({silent=false,fromPop=false}={}){
  const d=$('side-drawer'),bk=$('drawer-backdrop'),btn=$('nav-menu'); if(!d||!bk||!d.classList.contains('open')) return;
  d.classList.remove('open'); bk.classList.remove('open');
  d.setAttribute('aria-hidden','true'); btn?.setAttribute('aria-expanded','false');
  document.body.classList.remove('drawer-open');
  setTimeout(()=>{if(!d.classList.contains('open')) bk.hidden=true;},260);
  if(!silent) btn?.focus({preventScroll:true});
  if(!fromPop) popOverlay();
}
$('nav-menu')?.addEventListener('click',()=>($('side-drawer')?.classList.contains('open')?closeDrawer():openDrawer()));
$('drawer-close')?.addEventListener('click',()=>closeDrawer());
$('drawer-backdrop')?.addEventListener('click',()=>closeDrawer());
$('drawer-logout')?.addEventListener('click',()=>{closeDrawer({silent:true});$('nav-logout')?.click();});
document.addEventListener('keydown',e=>{if(e.key==='Escape') closeDrawer();});
(function(){ /* swipe left on the open menu to close it */
  let x0=null;
  const d=$('side-drawer'); if(!d) return;
  d.addEventListener('touchstart',e=>{x0=e.touches[0].clientX;},{passive:true});
  d.addEventListener('touchend',e=>{if(x0!==null&&e.changedTouches[0].clientX-x0<-60) closeDrawer(); x0=null;},{passive:true});
})();

/* ----- Dashboard ----- */
async function loadDashboard(){
  if(!state.user||!state.guild) return;
  const hub=loadMyGuildHub();
  try{ await loadSectionCached('member:guild-profiles',loadPublicGuildProfiles,30000); }catch(error){ console.warn('Dashboard profile data:',error); }
  renderDashboardExtras();
  loadDashboardTeamAndRival();
  if(window.gvgAnnLoad) window.gvgAnnLoad();
  await hub;
}
function gvgHofIcon(a){
  const url=a.guild_logo_url||guildBadgeInfo({guild_name:a.guild_name})?.guild_logo_url;
  return url?`<img class="pt-logo" src="${escapeHtml(url)}" alt="" loading="lazy" onerror="this.replaceWith('🏆')">`:'🏆';
}
function gvgDashFrame(){
  const hub=document.getElementById('my-guild-hub'),name=state.guild?.guild_name;
  if(!hub||!name)return;
  const html=gvgFrame(name),old=hub.querySelector(':scope>.gvg-fr');
  if((old?.outerHTML||'')===html)return;
  old?.remove();hub.insertAdjacentHTML('afterbegin',html);
}
function renderDashboardExtras(){
  gvgDashFrame();
  if(!state.badgeByGuild?.size)Promise.resolve(loadChallengeTitles()).then(gvgDashFrame);
  try{syncHubIdentity();}catch{}
  const rec=$('dash-record'),tit=$('dash-titles'),bad=$('dash-badges');
  if(!rec||!tit||!bad) return;
  const p=myGuildProfileRow();
  if(!p||p.profile_incomplete){
    const msg='<div class="empty">Your public profile data will appear here after your first approved match.</div>';
    rec.innerHTML=msg; tit.innerHTML=msg; bad.innerHTML=msg; return;
  }
  const info=guildBadgeInfo(p), unlocked=info?.score||0;
  rec.innerHTML=`<div class="guild-profile-kpis"><div class="guild-profile-kpi"><span>Played</span><strong>${numberMetric(p,'total_played')}</strong></div><div class="guild-profile-kpi"><span>Wins</span><strong>${numberMetric(p,'wins')}</strong></div><div class="guild-profile-kpi"><span>Losses</span><strong>${numberMetric(p,'losses')}</strong></div><div class="guild-profile-kpi"><span>Win Rate</span><strong>${Number(p.win_rate||0).toFixed(1)}%</strong></div></div>
    <div class="guild-profile-kpis"><div class="guild-profile-kpi"><span>Top 10 weeks</span><strong>${numberMetric(p,'top10_weeks')}</strong></div><div class="guild-profile-kpi"><span>Longest streak</span><strong>${numberMetric(p,'max_win_streak')}</strong></div><div class="guild-profile-kpi"><span>UID</span><strong class="kpi-small">${escapeHtml(p.guild_uid||'—')}</strong></div><div class="guild-profile-kpi"><span>Badges</span><strong>${unlocked}/100</strong></div></div>`;
  const wk=numberMetric(p,'weekly_trophies'),mo=numberMetric(p,'monthly_trophies');
  tit.innerHTML=`<div class="trophy-tiles"><div class="trophy-tile"><i>&#127942;</i><b>${wk}</b><small>WEEKLY CHAMPION${wk===1?'':'S'}</small></div><div class="trophy-tile"><i>&#128081;</i><b>${mo}</b><small>MONTHLY CHAMPION${mo===1?'':'S'}</small></div></div>
    <div class="title-line"><span>DISPLAY TITLE</span>${titleChipMarkup(info?.title)||'<em>No rank title earned yet</em>'}</div>`;
  bad.innerHTML=renderAchievements(p);
}
async function loadDashboardTeamAndRival(){
  const roster=$('dash-roster'),rivalBox=$('dash-rival'),count=$('dash-roster-count');
  const norm=normalizeGuild(state.guild?.guild_name_normalized||state.guild?.guild_name||'');
  const safe=x=>Promise.resolve(x).catch(error=>({data:null,error}));
  const [rosterRes,rivalRes,uidRes]=await Promise.all([safe(db.rpc('get_my_gvg_roster')),safe(readRpc('get_gvg_guild_rival',{p_norm:norm})),safe(db.rpc('get_my_gvg_roster_uids'))]);
  const uidList=Array.isArray(uidRes.data)?uidRes.data.map(x=>String(x||'')):[];
  if(roster){
    const r=(Array.isArray(rosterRes.data)?rosterRes.data[0]:rosterRes.data)||{};
    const members=Array.isArray(r.members)?r.members.filter(Boolean):[];
    if(count) count.textContent=String(members.length);
    roster.innerHTML=members.length
      ?`<ol class="pp-roster dash-roster-list">${members.map((n,i)=>`<li><span class="n">${i+1}</span><b>${escapeHtml(n)}</b>${/^[0-9]{5,15}$/.test(uidList[i]||'')?`<small class="pp-uid">UID ${escapeHtml(uidList[i])}</small>`:''}</li>`).join('')}</ol>`
      :'<div class="empty">No guild members yet. Add your players in <button type="button" class="link-btn" data-member-section="settings">SETTINGS</button>.</div>';
  }
  if(rivalBox){
    const rv=Array.isArray(rivalRes.data)?rivalRes.data[0]:rivalRes.data;
    rivalBox.innerHTML=(rv&&Number(rv.matches)>=2)
      ?`<div class="pp-rival">${guildAvatarMarkup(rv,true)}<div class="pp-rival-main"><div class="pp-rival-name">${escapeHtml(rv.guild_name||'')}</div><div class="pp-rival-meta">${Number(rv.matches)} matches played &bull; ${Number(rv.wins)} won &bull; ${Number(rv.losses)} lost</div></div></div>`
      :'<div class="empty">A rival appears after your guild plays the same opponent at least 2 times.</div>';
  }
}

/* ----- Settings ----- */
function loadSettings(){
  if(!state.user||!state.guild) return;
  refreshMyProfileForm();
  loadMyTitleOptions();
  loadMyRoster();
}
async function handlePasswordChange(e){
  e.preventDefault();
  clearStatus('pw-status');
  const current=$('pw-current')?.value||'',next=$('pw-new')?.value||'',confirm=$('pw-confirm')?.value||'';
  if(!current||!next||!confirm){showStatus('pw-status','error','Fill in all three password fields.');return;}
  if(next.length<8){showStatus('pw-status','error','The new password must be at least 8 characters.');return;}
  if(next!==confirm){showStatus('pw-status','error','The new password and its confirmation do not match.');return;}
  if(next===current){showStatus('pw-status','error','Choose a new password that is different from the current one.');return;}
  const email=state.user?.email; if(!email){showStatus('pw-status','error','Please login again.');return;}
  try{
    setBusy('pw-save',true,'UPDATE PASSWORD');
    const check=await db.auth.signInWithPassword({email,password:current,options:{captchaToken:await getCaptchaToken('password')}});
    if(check.error) throw new Error('Your current password is not correct.');
    const {error}=await db.auth.updateUser({password:next});
    if(error) throw error;
    ['pw-current','pw-new','pw-confirm'].forEach(id=>{const el=$(id); if(el) el.value='';});
    showStatus('pw-status','ok','Password updated successfully.');
  }catch(error){
    showStatus('pw-status','error',humanizeError(error));
  }finally{
    setBusy('pw-save',false,'UPDATE PASSWORD');
  }
}
$('password-form')?.addEventListener('submit',handlePasswordChange);


/* ===== v39: touch feel - ripple circle, click sound and button shine =====
   Everything is generated in the browser (no audio files, no downloads). Motion uses the Web Animations API because
   style.css disables CSS animations site-wide. Sound can be switched off from the menu (remembered on this device). */
(function(){
  'use strict';
  const CLICKABLE='.btn,.gs-btn,.day-tab,.drawer-item,.menu-btn,.ff-tile,.rules-tab,.ranking-mode-button,.hof-type-tab,.hof-year-tile,.hof-period-tile,.ach-tab,.ach-cell,.guest-toggle,.close-btn,.dots-btn,.dots-menu button,.time-picker-trigger,.time-picker-ampm button,.link-btn,.wa-btn,.social-btn,.app-dialog-btn,.app-dialog-close,.title-opt,.autocomplete-item,.ban-appeal,.moderator-action-btn,.admin-tab,.moderator-section-tab';
  const KEY='gvg-sound-v1';
  let soundOn=true; try{soundOn=localStorage.getItem(KEY)!=='off';}catch{}
  const reduced=()=>{try{return matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};
  let ctx=null;
  function audio(){
    if(!ctx){const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return null; try{ctx=new AC();}catch{return null;}}
    if(ctx.state==='suspended') ctx.resume().catch(()=>{});
    return ctx;
  }
  /* A short, soft "game UI" click: a quick pitch drop plus a tiny high tick. */
  function click(strong){
    if(!soundOn) return;
    const c=audio(); if(!c) return;
    const t=c.currentTime,out=c.createGain();
    out.gain.setValueAtTime(0.0001,t);
    out.gain.exponentialRampToValueAtTime(strong?0.16:0.11,t+0.006);
    out.gain.exponentialRampToValueAtTime(0.0001,t+0.11);
    out.connect(c.destination);
    const o=c.createOscillator(); o.type='triangle';
    o.frequency.setValueAtTime(strong?980:820,t); o.frequency.exponentialRampToValueAtTime(strong?420:360,t+0.075);
    o.connect(out); o.start(t); o.stop(t+0.12);
    const o2=c.createOscillator(),g2=c.createGain(); o2.type='sine';
    o2.frequency.setValueAtTime(2400,t); g2.gain.setValueAtTime(0.05,t); g2.gain.exponentialRampToValueAtTime(0.0001,t+0.03);
    o2.connect(g2); g2.connect(c.destination); o2.start(t); o2.stop(t+0.04);
  }
  function ripple(el,e){
    if(reduced()||typeof el.animate!=='function') return;
    if(getComputedStyle(el).position==='static') el.style.position='relative';
    let layer=el.querySelector(':scope > .fx-layer');
    if(!layer){layer=document.createElement('span'); layer.className='fx-layer'; layer.setAttribute('aria-hidden','true'); el.appendChild(layer);}
    const r=el.getBoundingClientRect();
    const x=(e.clientX||r.left+r.width/2)-r.left,y=(e.clientY||r.top+r.height/2)-r.top;
    const size=Math.max(r.width,r.height)*2.2;
    const dot=document.createElement('span'); dot.className='fx-ripple';
    dot.style.cssText=`left:${x-size/2}px;top:${y-size/2}px;width:${size}px;height:${size}px`;
    layer.appendChild(dot);
    const a=dot.animate([{transform:'scale(.05)',opacity:.55},{transform:'scale(1)',opacity:0}],{duration:560,easing:'cubic-bezier(.2,.7,.25,1)'});
    a.onfinish=()=>dot.remove(); a.oncancel=()=>dot.remove();
  }
  /* v40: sound + ripple + vibration only for a real TAP. Press-and-drag, scroll and swipe stay silent. */
  let tap=null,lastFx=0;
  document.addEventListener('pointerdown',e=>{
    tap=null; if(e.button>0) return;
    const el=e.target.closest?.(CLICKABLE);
    if(!el||el.disabled||el.getAttribute('aria-disabled')==='true') return;
    tap={el,x:e.clientX,y:e.clientY,t:performance.now(),id:e.pointerId};
    if(soundOn&&!ctx){try{audio();}catch{}}
  },{passive:true});
  document.addEventListener('pointermove',e=>{if(tap&&e.pointerId===tap.id&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>9) tap=null;},{passive:true});
  ['pointercancel','scroll','touchmove','dragstart','contextmenu'].forEach(n=>document.addEventListener(n,()=>{tap=null;},{passive:true,capture:true}));
  document.addEventListener('pointerup',e=>{
    const t0=tap; tap=null;
    if(!t0||e.pointerId!==t0.id||!t0.el.isConnected) return;
    const now=performance.now(); if(now-t0.t>650||now-lastFx<70) return;
    if(t0.el.disabled||t0.el.getAttribute('aria-disabled')==='true') return;
    lastFx=now; ripple(t0.el,e);
    click(t0.el.matches('.btn-primary,.btn-gold,.gs-btn.active,.wa-btn,.social-btn'));
    if(soundOn&&navigator.vibrate&&e.pointerType==='touch'){try{navigator.vibrate(8);}catch{}}
  },{passive:true});

  /* sound switch (menu footer + Settings) */
  const SWITCHES=['sound-toggle','set-sound'];
  function paintSwitch(){
    SWITCHES.forEach(id=>{
      const b=document.getElementById(id); if(!b) return;
      b.textContent=soundOn?'\u{1F50A} SOUND ON':'\u{1F507} SOUND OFF';
      b.setAttribute('aria-pressed',soundOn?'true':'false');
    });
  }
  SWITCHES.forEach(id=>document.getElementById(id)?.addEventListener('click',()=>{
    soundOn=!soundOn; try{localStorage.setItem(KEY,soundOn?'on':'off');}catch{}
    paintSwitch(); if(soundOn) setTimeout(()=>click(true),30);
  }));
  paintSwitch();

  /* v47: every event has its own tone, so you know what happened without looking.
     challenge = two rising "ding-ding"; result = a happy four-note climb; champion = a short fanfare.
     (They play only while the site is open. When the site is closed, the phone uses its normal notification sound.) */
  const NOTES={
    challenge:[[784,0,.16],[1047,.14,.24]],
    result:[[523,0,.13],[659,.11,.13],[784,.22,.13],[1047,.33,.3]],
    champion:[[523,0,.15],[659,.15,.15],[784,.3,.15],[1047,.45,.2],[784,.66,.12],[1319,.78,.6]],
    /* v48: every action and every new alert has its own sound.
       sentChallenge = "da-da-DAA" (your challenge is posted)   sentResult = stamp chime (your result is sent)
       error = low buzzer (something went wrong)               against = alarm beeps (a result was posted against you)
       approved = bright three-note chime (your guild was approved) */
    sentChallenge:[[659,0,.07],[659,.09,.07],[988,.2,.22]],
    sentResult:[[1047,0,.08],[784,.09,.08],[1047,.18,.08],[1568,.27,.3]],
    error:[[196,0,.14],[147,.17,.32]],
    against:[[880,0,.1],[698,.12,.1],[880,.24,.1],[698,.36,.2]],
    approved:[[659,0,.1],[880,.1,.1],[1319,.2,.35]],
    /* v53 Guess Number: wrong guess = rough buzzer, correct = rising fanfare, no chances left = sad falling notes */
    guessWrong:[[233,0,.1],[165,.13,.26]],
    guessRight:[[659,0,.1],[784,.1,.1],[988,.2,.1],[1319,.3,.14],[1568,.44,.5]],
    guessLose:[[392,0,.16],[330,.18,.16],[262,.36,.16],[196,.54,.45]]
  };
  const WAVE={error:['sawtooth','square',0.09,0.12],guessWrong:['sawtooth','square',0.1,0.14],guessLose:['triangle','sine',0.2,0.25]}; // [wave 1, wave 2, loudness, overtone mix] - the error buzzer sounds rougher than the chimes
  function tone(kind){
    if(!soundOn) return;
    const seq=NOTES[kind]; if(!seq) return;
    const c=audio(); if(!c) return;
    const w=WAVE[kind]||['sine','sine',0.2,0.3];
    const t0=c.currentTime+0.03;
    seq.forEach(([f,at,len])=>{
      const g=c.createGain(),h=c.createGain(),o=c.createOscillator(),o2=c.createOscillator();
      o.type=w[0];o2.type=w[1];
      o.frequency.setValueAtTime(f,t0+at);o2.frequency.setValueAtTime(f*2.01,t0+at);
      g.gain.setValueAtTime(0.0001,t0+at);
      g.gain.exponentialRampToValueAtTime(w[2],t0+at+0.012);
      g.gain.exponentialRampToValueAtTime(0.0001,t0+at+len+0.2);
      h.gain.value=w[3];
      o.connect(g);o2.connect(h);h.connect(g);g.connect(c.destination);
      o.start(t0+at);o2.start(t0+at);o.stop(t0+at+len+0.25);o2.stop(t0+at+len+0.25);
    });
  }
  window.gvgPlayTone=(kind,alertKey)=>{try{if(alertKey&&window.gvgAlertOn&&!window.gvgAlertOn(alertKey))return;if(window.gvgSoundKindOn&&!window.gvgSoundKindOn(kind))return;tone(kind);}catch{}};

  /* a soft light sweep across the main buttons that are on screen (only a few at a time, never in the background) */
  function sheenTick(){
    if(document.hidden||reduced()) return;
    const vh=innerHeight;
    let n=0;
    document.querySelectorAll('.btn-primary:not(:disabled),.btn-gold:not(:disabled)').forEach(btn=>{
      if(n>=4) return;
      const r=btn.getBoundingClientRect(); if(r.bottom<0||r.top>vh||r.width<40) return;
      n+=1;
      let sh=btn.querySelector(':scope > .fx-sheen');
      if(!sh){sh=document.createElement('i'); sh.className='fx-sheen'; sh.setAttribute('aria-hidden','true'); btn.appendChild(sh);}
      if(sh._busy) return;
      sh._busy=true;
      const a=sh.animate([{transform:'translateX(-140%) skewX(-22deg)'},{transform:'translateX(360%) skewX(-22deg)'}],{duration:900,delay:Math.random()*900,easing:'ease-in-out'});
      a.onfinish=()=>{sh._busy=false;}; a.oncancel=()=>{sh._busy=false;};
    });
  }
  setInterval(sheenTick,3800);
  setTimeout(sheenTick,1200);
})();

/* ===== v54: a saved login is NOT lost when the network fails =====
   supabase-js answers "no session" when the login token is old and the refresh request fails on a bad network. The old code
   then showed the login page although nobody logged out (and the next login attempt failed with "Failed to fetch").
   Now: the saved login is kept, the refresh is tried again quietly, and if the network is still down a small bar says
   "reconnecting" and keeps trying (also when the phone comes online again) until the account opens by itself. */
const LEADER_SESSION_KEY='7th-universe-guild-session-v2',ADMIN_SESSION_KEY='7th-universe-admin-session-v2',MODERATOR_SESSION_KEY='7th-universe-moderator-session-v1';
function hasStoredSession(key){try{return !!localStorage.getItem(key);}catch{return false;}}
async function getSessionPatient(client,storageKey){
  let r;
  try{r=await client.auth.getSession();}catch(error){r={data:{session:null},error};}
  for(const wait of [900,2000]){
    if(r.data.session||!hasStoredSession(storageKey))break;
    await sbSleep(wait);
    try{r=await client.auth.getSession();}catch(error){r={data:{session:null},error};}
  }
  return r;
}
function showConnBanner(message){
  let b=document.getElementById('gvg-conn');
  if(!message){if(b)b.remove();return;}
  if(!b){
    b=document.createElement('div');b.id='gvg-conn';b.className='gvg-conn';
    b.innerHTML='<span id="gvg-conn-text"></span><button type="button" id="gvg-conn-retry">RETRY NOW</button>';
    document.body.appendChild(b);
    document.getElementById('gvg-conn-retry').addEventListener('click',()=>{clearTimeout(sessionWatch);sessionWatch=null;sessionRetryNow();});
  }
  document.getElementById('gvg-conn-text').textContent=message;
}
async function startMemberFromSession(session){
  state.user=session.user;clearSectionCache('member:');
  await loadMyGuild();
  if(state.guildNetFail) return false;
  await completePendingRegistration();
  await enterMember({skipGuildReload:true});
  syncRegisterNav();
  return true;
}
let sessionWatch=null,sessionWatchWait=3000,sessionWatchBound=false;
async function sessionRetryNow(){
  clearTimeout(sessionWatch);sessionWatch=null;
  if(!hasStoredSession(LEADER_SESSION_KEY)){stopSessionWatcher();return;}
  showConnBanner('Reconnecting to your account...');
  let ok=false;
  try{
    const {data:{session}}=await db.auth.getSession();
    if(session) ok=await startMemberFromSession(session);
  }catch(error){console.warn('Reconnect failed:',error);}
  if(ok||!hasStoredSession(LEADER_SESSION_KEY)){stopSessionWatcher();return;}
  state.user=null;state.guild=null;
  sessionWatchWait=Math.min(sessionWatchWait*1.6,20000);
  showConnBanner('Connection problem. Your login is saved. Trying again...');
  sessionWatch=setTimeout(sessionRetryNow,sessionWatchWait);
}
function startSessionWatcher(){
  if(sessionWatch) return;
  sessionWatchWait=3000;
  showConnBanner('Connection problem. Your login is saved. Reconnecting...');
  const cover=document.getElementById('gvg-conn');
  if(cover&&!cover.dataset.full){
    cover.dataset.full='1';
    cover.style.cssText='position:fixed;inset:0;max-width:none;margin:0;transform:none;border:0;border-radius:0;z-index:99990;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;background:#0a0204;color:#fff';
    const skip=document.createElement('button');skip.type='button';skip.textContent='VIEW WEBSITE';
    skip.style.cssText='background:none;border:0;color:#bbb;text-decoration:underline;padding:10px';
    skip.onclick=()=>{cover.style.cssText='';skip.remove();};
    cover.appendChild(skip);
  }
  sessionWatch=setTimeout(sessionRetryNow,sessionWatchWait);
  if(!sessionWatchBound){
    sessionWatchBound=true;
    const soon=()=>{if(sessionWatch){clearTimeout(sessionWatch);sessionWatch=setTimeout(sessionRetryNow,250);}};
    window.addEventListener('online',soon);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)soon();});
  }
}
function stopSessionWatcher(){clearTimeout(sessionWatch);sessionWatch=null;showConnBanner('');}

(async function boot(){
  renderRules();renderWeaponSkillChoices();
  const linkCodeAtBoot=linkBootCode(); // WhatsApp link  <site>/?c=CODE
  const {data:{session}}=await getSessionPatient(db,LEADER_SESSION_KEY);
  let entered=false;
  if(session){clearSectionCache('member:');entered=await startMemberFromSession(session);}
  if(!entered){
    const saved=Boolean(session)||hasStoredSession(LEADER_SESSION_KEY);
    state.user=null;state.guild=null;syncRegisterNav();openView('public');await restoreGuest();
    if(linkCodeAtBoot&&!saved)showRegisterGate();
    if(saved)startSessionWatcher();   // saved login but no connection yet: keep trying in the background
  }
  await restoreAdmin();
  if(window.gvgSplashHide) window.gvgSplashHide();
})();

/* ===== v47: Settings as collapsed buttons, Admin left menu (3 lines) ===== */
(function(){
  'use strict';
  /* Settings: each card is one button; tap to open it, only one stays open */
  const cards=[...document.querySelectorAll('#member-section-settings .settings-stack>.card')];
  cards.forEach(card=>{
    const head=card.querySelector(':scope>.panel-head');
    if(!head) return;
    card.classList.add('set-acc');
    head.setAttribute('role','button');head.tabIndex=0;head.setAttribute('aria-expanded','false');
    const toggle=()=>{
      const open=!card.classList.contains('open');
      cards.forEach(c=>{c.classList.remove('open');c.querySelector(':scope>.panel-head')?.setAttribute('aria-expanded','false');});
      if(open){card.classList.add('open');head.setAttribute('aria-expanded','true');setTimeout(()=>head.scrollIntoView({block:'start',behavior:'smooth'}),60);}
    };
    head.addEventListener('click',toggle);
    head.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}});
  });

  /* Admin: the same left menu as the leaders have */
  const d=()=>document.getElementById('admin-drawer'), bk=()=>document.getElementById('admin-backdrop'), btn=()=>document.getElementById('admin-menu-btn');
  window.openAdminDrawer=function(){
    const dr=d(),b=bk();if(!dr||!b||dr.classList.contains('open'))return;
    b.hidden=false;
    requestAnimationFrame(()=>{dr.classList.add('open');b.classList.add('open');});
    dr.setAttribute('aria-hidden','false');btn()?.setAttribute('aria-expanded','true');
    document.body.classList.add('drawer-open');
    pushOverlay();
  };
  window.closeAdminDrawer=function({fromPop=false}={}){
    const dr=d(),b=bk();if(!dr||!b||!dr.classList.contains('open'))return;
    dr.classList.remove('open');b.classList.remove('open');
    dr.setAttribute('aria-hidden','true');btn()?.setAttribute('aria-expanded','false');
    document.body.classList.remove('drawer-open');
    setTimeout(()=>{if(!dr.classList.contains('open'))b.hidden=true;},260);
    if(!fromPop)popOverlay();
  };
  btn()?.addEventListener('click',()=>(d()?.classList.contains('open')?window.closeAdminDrawer():window.openAdminDrawer()));
  document.getElementById('admin-drawer-close')?.addEventListener('click',()=>window.closeAdminDrawer());
  bk()?.addEventListener('click',()=>window.closeAdminDrawer());
  d()?.addEventListener('click',e=>{if(e.target.closest('[data-admin-section]'))window.closeAdminDrawer();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')window.closeAdminDrawer();});
  let x0=null;
  d()?.addEventListener('touchstart',e=>{x0=e.touches[0].clientX;},{passive:true});
  d()?.addEventListener('touchend',e=>{if(x0!==null&&e.changedTouches[0].clientX-x0<-60)window.closeAdminDrawer();x0=null;},{passive:true});
})();

/* The three-dot menu of a guild is drawn on top of everything (position: fixed), so no card can cut it off. */
function placeDotsMenu(menu,button){
  const r=button.getBoundingClientRect(),w=Math.min(190,innerWidth-16);
  menu.style.width=w+'px';menu.style.right='auto';
  const h=menu.offsetHeight||160;
  const left=Math.max(8,Math.min(innerWidth-w-8,r.right-w));
  let top=r.bottom+6;
  if(top+h>innerHeight-8)top=Math.max(8,r.top-h-6);
  menu.style.left=left+'px';menu.style.top=top+'px';
}
window.addEventListener('scroll',()=>{document.querySelectorAll('.dots-menu.open').forEach(x=>x.classList.remove('open'));},{passive:true,capture:true});

/* ===== v48: ALERT & SOUND MENU, CHAMPION FULL SCREEN, "GUILD APPROVED" ALERT BUTTON =====
   1) SETTINGS > SOUND & ALERTS > ALERT & SOUND MENU: one switch for every phone alert and every sound, plus ALL ON / ALL OFF.
      (The weekly / monthly champion phone alert has no switch: it stays on for every guild.)
   2) A new weekly or monthly champion covers the WHOLE screen for 5 seconds (gold card, confetti, fanfare) and is shown only
      ONCE per guild on this device. The timer counts only while the tab is visible, so nobody can miss it.
   3) A guild that is still waiting for approval gets an ENABLE ALERTS button on the waiting screen, so its phone is told the
      moment the Admin approves it.
   No images, no audio files, no extra network calls: everything is drawn / generated in the browser. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  const SK='gvg-snd-v2';
  const PUSH_ROWS=[
    ['ch','Challenge alerts','A new challenge from another guild. Tap opens the challenger on WhatsApp.'],
    ['rs','Approved result alerts','A result of your guild was approved by the Admin.'],
    ['sb','Result posted against you','Another guild posted a result for a match with your guild.']
  ];
  const SOUND_ROWS=[
    ['challenge','New challenge','Two quick dings'],
    ['result','New approved result','Happy four-note climb'],
    ['against','Result posted against you','Alarm beeps'],
    ['sentChallenge','Your challenge is posted','Da-da-DAA'],
    ['sentResult','Your result is sent','Stamp chime'],
    ['error','Error while posting','Low buzzer'],
    ['champion','New champion','Fanfare']
  ];
  const readSnd=()=>{try{const o=JSON.parse(localStorage.getItem(SK)||'{}');return o&&typeof o==='object'?o:{};}catch{return {};}};
  const writeSnd=o=>{try{localStorage.setItem(SK,JSON.stringify(o));}catch{}};
  window.gvgSoundKindOn=kind=>readSnd()[kind]!==0;           // used by gvgPlayTone
  const masterOn=()=>el('set-sound')?.getAttribute('aria-pressed')!=='false';
  const reduced=()=>{try{return matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};

  /* ---------- 1) ALERT & SOUND MENU ---------- */
  function rowHtml(key,title,hint,on,locked){
    return `<button type="button" class="am-row${locked?' am-locked':''}" role="switch" aria-checked="${on?'true':'false'}" data-am-key="${key}"${locked?' disabled':''}><span class="am-txt"><b>${title}</b><small>${hint}</small></span><i class="am-sw" aria-hidden="true"></i></button>`;
  }
  function bodyHtml(){
    const api=window.gvgPushApi, perm=api?api.perm():'unsupported', snd=readSnd();
    let h='<div class="am-quick"><button class="btn btn-gold btn-small" type="button" data-am="all-on">ALL ON</button><button class="btn btn-ghost btn-small" type="button" data-am="all-off">ALL OFF</button></div>';
    h+='<div class="am-group">PHONE ALERTS</div>';
    if(perm==='granted'&&api){
      const ps=el('set-push-note'); if(ps&&!ps.hidden&&ps.textContent.trim()) h+='<div class="am-note">'+escapeHtml(ps.textContent.trim())+'</div>';
      PUSH_ROWS.forEach(([k,t,s])=>{h+=rowHtml('push:'+k,t,s,api.get(k));});
      h+=rowHtml('lock:champ','Weekly &amp; monthly champion','Always on for every guild.',true,true);
    }else if(perm==='default'){
      h+='<div class="am-note">Phone alerts are not allowed on this phone yet.</div><button class="btn btn-gold btn-small am-enable" type="button" data-am="enable">&#128276; ENABLE PHONE ALERTS</button>';
    }else if(perm==='denied'){
      h+='<div class="am-note">Alerts are blocked for this site. Allow Notifications in your browser site settings, then open this menu again.</div>';
    }else{
      h+='<div class="am-note">Phone alerts need Chrome on Android. On iPhone, first add this site to the Home Screen.</div>';
    }
    h+='<div class="am-group">SOUNDS</div>';
    h+=rowHtml('snd:all','All sounds','Master switch: taps and every alert sound.',masterOn());
    SOUND_ROWS.forEach(([k,t,s])=>{h+=rowHtml('snd:'+k,t,s,snd[k]!==0);});
    return h;
  }
  function updateSummary(){ // the one-line status shown on the Settings button
    const s=el('alerts-summary'); if(!s) return;
    const api=window.gvgPushApi, perm=api?api.perm():'unsupported';
    const a=perm==='granted'?'Phone alerts ON':perm==='default'?'Phone alerts OFF':perm==='denied'?'Phone alerts blocked':'Phone alerts not available';
    const t=a+' \u00b7 Sound '+(masterOn()?'ON':'OFF');
    if(s.textContent!==t) s.textContent=t;
  }
  window.gvgAlertsSummary=updateSummary;
  setInterval(()=>{if(!document.hidden&&document.body.dataset.section==='settings')updateSummary();},3000);
  setTimeout(updateSummary,1500);
  function render(){const b=el('am-body');if(b)b.innerHTML=bodyHtml();updateSummary();}
  function openMenu(){
    openModal('<div class="modal-head"><div><div class="kicker">This device</div><h3>ALERTS &amp; SOUNDS</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div><div id="am-body" class="am-body"></div>');
    render();
  }
  function setSound(kind,on){const o=readSnd();if(on)delete o[kind];else o[kind]=0;writeSnd(o);}
  // the whole ALERTS & SOUNDS card in Settings is one button that opens the menu (caught before the accordion handler)
  (function(){
    const h=document.querySelector('#alerts-card>.panel-head');
    if(h){h.removeAttribute('aria-expanded');h.setAttribute('aria-haspopup','dialog');}
    document.addEventListener('click',e=>{const x=e.target.closest&&e.target.closest('#alerts-card>.panel-head');if(x){e.preventDefault();e.stopImmediatePropagation();openMenu();}},true);
    document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target&&e.target.matches&&e.target.matches('#alerts-card>.panel-head')){e.preventDefault();e.stopImmediatePropagation();openMenu();}},true);
  })();
  document.addEventListener('click',e=>{
    const t=e.target; if(!t||!t.closest) return;
    if(t.closest('#set-alert-menu')){openMenu();return;}
    const api=window.gvgPushApi;
    const row=t.closest('#modal [data-am-key]');
    if(row&&!row.disabled){
      const parts=String(row.dataset.amKey).split(':'), type=parts[0], k=parts[1];
      const on=row.getAttribute('aria-checked')!=='true';
      if(type==='push'&&api) api.set({[k]:on});
      else if(type==='snd'&&k==='all') el('set-sound')?.click();
      else if(type==='snd'){setSound(k,on);if(on&&window.gvgPlayTone)setTimeout(()=>window.gvgPlayTone(k),40);} // switching a sound ON plays it once as a preview
      render();return;
    }
    const act=t.closest('#modal [data-am]');
    if(!act) return;
    const a=act.dataset.am;
    if(a==='enable'&&api){act.disabled=true;Promise.resolve(api.enable()).catch(()=>{}).then(render);return;}
    if(a==='all-on'||a==='all-off'){
      const on=a==='all-on';
      if(api&&api.perm()==='granted') api.set({ch:on,rs:on,sb:on});
      const o={};if(!on)SOUND_ROWS.forEach(([k])=>{o[k]=0;});writeSnd(o);
      if(masterOn()!==on) el('set-sound')?.click();
      render();
    }
  });

  /* ---------- 2) CHAMPION FULL SCREEN (5 seconds, once per guild) ---------- */
  const champQueue=[];let champBusy=false,champWait=false;
  function showChampion(ev){
    return new Promise(resolve=>{
      const weekly=ev.type!=='monthly';
      const n=String(ev.period||'').replace(/\D/g,'');
      const title=weekly?(n?`WEEK ${n} CHAMPION`:'WEEKLY CHAMPION'):(n?`SEASON ${n} CHAMPION`:'MONTHLY CHAMPION');
      const root=document.createElement('div');
      root.className='champ-screen'+(ev.mine?' champ-mine':'');
      root.setAttribute('role','alertdialog');
      root.setAttribute('aria-label',`${title}: ${ev.name||''}`);
      root.innerHTML=`<div class="champ-rays"></div><div class="champ-conf"></div>
        <div class="champ-body">
          <div class="champ-medal">${weekly?'\u{1F3C6}':'\u{1F451}'}</div>
          <div class="champ-title">${escapeHtml(title)}</div>
          <div class="champ-name">${escapeHtml(ev.name||'')}</div>
          ${ev.trophy?`<div class="champ-trophy">${escapeHtml(ev.trophy)}</div>`:''}
          <div class="champ-cheer">${ev.mine?'Congratulations! Your guild is the champion.':'Congratulations to the new champion!'}</div>
        </div>
        <div class="champ-bar"><i></i></div>
        <div class="champ-hint">TAP TO CLOSE</div>`;
      document.body.appendChild(root);
      const fx=!reduced()&&typeof root.animate==='function';
      if(fx){
        root.animate([{opacity:0},{opacity:1}],{duration:320,easing:'ease-out'});
        root.querySelector('.champ-medal').animate([{transform:'scale(.2) rotate(-14deg)',opacity:0},{transform:'scale(1.18) rotate(4deg)',opacity:1,offset:.6},{transform:'scale(1) rotate(0deg)',opacity:1}],{duration:760,easing:'cubic-bezier(.2,.9,.3,1)',fill:'backwards'});
        root.querySelectorAll('.champ-title,.champ-name,.champ-trophy,.champ-cheer').forEach((x,i)=>x.animate([{opacity:0,transform:'translateY(18px)'},{opacity:1,transform:'none'}],{duration:480,delay:260+i*140,easing:'ease-out',fill:'backwards'}));
        const conf=root.querySelector('.champ-conf'),cols=['#f6dc8f','#e9c46a','#fff1c2','#e3193c','#ff8aa0'],H=innerHeight||700;
        for(let i=0;i<26;i++){
          const p=document.createElement('i');
          p.style.left=(Math.random()*100)+'%';p.style.background=cols[i%cols.length];
          conf.appendChild(p);
          p.animate([
            {transform:'translate3d(0,0,0) rotate(0deg)',opacity:1},
            {transform:`translate3d(${Math.round((Math.random()-.5)*90)}px,${H+60}px,0) rotate(${(Math.random()>.5?1:-1)*Math.round(360+Math.random()*540)}deg)`,opacity:.9}
          ],{duration:2600+Math.random()*2200,delay:Math.random()*900,easing:'cubic-bezier(.3,.1,.6,1)',fill:'both'});
        }
      }
      const DURATION=5000,STEP=200,t0=Date.now(),bar=root.querySelector('.champ-bar i');
      let elapsed=0,closed=false,timer=null;
      const onKey=e=>{if(e.key==='Escape')finish();};
      function finish(){
        if(closed) return; closed=true;
        clearInterval(timer);document.removeEventListener('keydown',onKey);
        const done=()=>{root.remove();resolve();};
        if(fx){const a=root.animate([{opacity:1},{opacity:0}],{duration:300,easing:'ease-in',fill:'forwards'});a.onfinish=done;a.oncancel=done;setTimeout(done,450);}
        else done();
      }
      document.addEventListener('keydown',onKey);
      root.addEventListener('click',()=>{if(Date.now()-t0>800)finish();}); // an accidental tap in the first moment does not close it
      timer=setInterval(()=>{ // counts only while the tab is visible, so the 5 seconds are really seen
        if(document.hidden) return;
        elapsed+=STEP;
        if(bar) bar.style.transform=`scaleX(${Math.max(0,1-elapsed/DURATION)})`;
        if(elapsed>=DURATION) finish();
      },STEP);
      try{ev.onShow&&ev.onShow();}catch{} // marks this champion as shown (once) and plays the champion fanfare
    });
  }
  function pumpChamp(){
    if(champBusy||!champQueue.length) return;
    if(document.hidden){
      if(!champWait){
        champWait=true;
        const w=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',w);champWait=false;pumpChamp();}};
        document.addEventListener('visibilitychange',w);
      }
      return;
    }
    champBusy=true;
    showChampion(champQueue.shift()).catch(()=>{}).then(()=>{champBusy=false;setTimeout(pumpChamp,350);});
  }
  const prevAnnounce=window.gvgAnnounce;
  window.gvgAnnounce=function(ev){ // champion events take the full screen; badge unlock cards keep working as before
    if(ev&&ev.champion){champQueue.push(ev);pumpChamp();return;}
    return prevAnnounce?prevAnnounce.apply(this,arguments):undefined;
  };

  /* ---------- 3) waiting-for-approval screen: ENABLE ALERTS ---------- */
  const pendingNow=()=>Boolean(!state.guest&&state.user&&state.guild&&state.guild.approval_status==='pending');
  function paintGate(){
    const box=el('gate-alerts'),btn=el('gate-alerts-btn'),note=el('gate-alerts-note');
    if(!box) return;
    const api=window.gvgPushApi, perm=api?api.perm():'unsupported', show=pendingNow();
    box.hidden=!show;
    if(!show) return;
    if(btn) btn.hidden=perm!=='default';
    if(note){
      note.textContent=perm==='granted'?'\u2705 Alerts are on. This phone will get a notification the moment the Admin approves your guild.'
        :perm==='denied'?'Alerts are blocked for this site. Allow Notifications in your browser site settings to be told when your guild is approved.'
        :perm==='unsupported'?'Phone alerts need Chrome on Android. On iPhone, first add this site to the Home Screen.'
        :'Get a phone notification the moment the Admin approves your guild.';
      note.hidden=false;
    }
  }
  el('gate-alerts-btn')?.addEventListener('click',async()=>{
    const api=window.gvgPushApi,b=el('gate-alerts-btn'); if(!api||!b) return;
    b.disabled=true;try{await api.enable();}catch{}b.disabled=false;paintGate();
  });
  const kick0=window.gvgPushKick;
  window.gvgPushKick=()=>{if(kick0)kick0();setTimeout(paintGate,900);}; // syncMenuButton() calls this whenever the screen state changes
  setInterval(()=>{if(!document.hidden)paintGate();},30000);
})();

/* ===== v50: GUILD ANNOUNCEMENTS (rank privilege) =====
   A guild that earned a RANK TITLE can post ONE short announcement per ranking week from its Dashboard:
   Bronze 10 letters, Silver 20, Golden 30, Platinum 40, Diamond 50. Everybody who is logged in sees this week's
   announcements on the Dashboard. The rules are enforced in the database (gvg_v50_announcements.sql); this file only
   draws the card and mirrors the rules so mistakes are caught before sending. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  const TIERS={1:{name:'BRONZE',icon:'\u{1F949}'},2:{name:'SILVER',icon:'\u{1F948}'},3:{name:'GOLDEN',icon:'\u{1F947}'},4:{name:'PLATINUM',icon:'\u{1F4A0}'},5:{name:'DIAMOND',icon:'\u{1F48E}'}};
  const LIMITS=[[1,10],[2,20],[3,30],[4,40],[5,50]];
  const OK_CHARS=/^[A-Za-z0-9 .,!?'-]+$/;
  let status=null,list=[],busy=false,loadedAt=0;

  const pkt=(iso,opts)=>{try{return new Date(iso).toLocaleString('en-GB',Object.assign({timeZone:'Asia/Karachi'},opts));}catch{return '';}};
  const when=iso=>pkt(iso,{weekday:'short',hour:'2-digit',minute:'2-digit',hour12:true});

  function ladderHtml(active){
    return `<div class="ann-ladder">${LIMITS.map(([t,n])=>`<span class="${t===active?'on':''}">${TIERS[t].icon} ${TIERS[t].name}<b>${n}</b></span>`).join('')}</div>`;
  }
  function composeHtml(){
    if(!status) return '<div class="empty">Loading...</div>';
    if(!status.tier){
      return `<div class="ann-locked"><b>&#128274; LOCKED</b><span>Finish all 20 Bronze badges to earn a rank title. Then your guild can post one announcement every week. The higher your rank, the longer your message.</span>${ladderHtml(0)}</div>`;
    }
    const t=TIERS[status.tier]||TIERS[1];
    if(status.posted){
      return `<div class="ann-done"><div class="ann-done-top"><span class="rank-chip tier-${status.tier}">${t.icon} ${t.name}</span><small>POSTED ${escapeHtml(when(status.posted_at))}</small></div><p>&ldquo;${escapeHtml(status.message||'')}&rdquo;</p><small>Your guild&rsquo;s announcement for this week is live. The next one opens on <b>${escapeHtml(pkt(status.next_at,{weekday:'long',hour:'2-digit',minute:'2-digit',hour12:true}))}</b>.</small></div>`;
    }
    if(!status.can_post){
      return `<div class="ann-locked"><b>&#9940; NOT AVAILABLE</b><span>Your guild cannot announce right now.</span></div>`;
    }
    return `<form id="ann-form" novalidate><div class="ann-box"><div class="ann-head"><span class="rank-chip tier-${status.tier}">${t.icon} ${t.name}</span><small>UP TO ${status.max_len} LETTERS &bull; ONE PER WEEK</small></div>
      <div class="ann-input"><input id="ann-text" type="text" maxlength="${status.max_len}" autocomplete="off" autocapitalize="sentences" spellcheck="false" placeholder="Write your announcement" aria-label="Announcement text" /><span id="ann-count">0/${status.max_len}</span></div>
      <button id="ann-send" class="btn btn-gold" type="submit">&#128226; ANNOUNCE</button>
      <div id="ann-status" class="status"></div>
      <small class="ann-hint">English letters, numbers, spaces and . , ! ? - only. No links or phone numbers. It cannot be edited after posting.</small></div></form>`;
  }
  function listHtml(){
    if(!list.length) return '<div class="empty">No announcements this week yet.</div>';
    return list.map(a=>{
      const t=TIERS[a.tier]||TIERS[1];
      return `<div class="ann-item tier-${Number(a.tier)||1}${a.mine?' mine':''}"><div class="ann-top"><b>${escapeHtml(a.guild_name)}</b><span class="rank-chip tier-${Number(a.tier)||1}">${t.icon} ${t.name}</span></div><p>${escapeHtml(a.message)}</p><small>${escapeHtml(when(a.created_at))}</small></div>`;
    }).join('');
  }
  function paint(){
    const c=el('ann-compose'),l=el('ann-list'); if(!c||!l) return;
    const keep=el('ann-text')?el('ann-text').value:'';
    c.innerHTML=composeHtml();
    l.innerHTML=listHtml();
    const inp=el('ann-text'); if(inp&&keep){inp.value=keep;updateCount();}
    const badge=el('ann-week-badge'); if(badge){badge.hidden=!list.length;badge.textContent=`${list.length} THIS WEEK`;}
  }
  function updateCount(){
    const inp=el('ann-text'),cnt=el('ann-count'); if(!inp||!cnt) return;
    const clean=inp.value.replace(/[^A-Za-z0-9 .,!?'-]/g,'');
    if(clean!==inp.value) inp.value=clean;
    cnt.textContent=`${inp.value.length}/${status?status.max_len:0}`;
  }
  async function load(force){
    if(!state.user||state.guest||!state.guild||state.guild.approval_status!=='approved') return;
    if(!force&&Date.now()-loadedAt<20000) return;
    loadedAt=Date.now();
    try{
      const [st,ls]=await Promise.all([db.rpc('get_my_gvg_announce_status'),db.rpc('get_gvg_announcements')]);
      if(st.error) throw st.error;
      status=(Array.isArray(st.data)?st.data[0]:st.data)||{tier:0};
      list=Array.isArray(ls.data)?ls.data:[];
      paint();
    }catch(error){
      console.warn('Announcements could not load:',error);
      const c=el('ann-compose'); if(c&&!status) c.innerHTML='<div class="empty">Announcements are not available yet.</div>';
      const l=el('ann-list'); if(l&&!list.length) l.innerHTML='';
    }
  }
  async function submit(e){
    e.preventDefault(); if(busy||!status) return;
    const inp=el('ann-text'); if(!inp) return;
    const msg=inp.value.replace(/\s+/g,' ').trim();
    clearStatus('ann-status');
    if(msg.length<3) return showStatus('ann-status','error','Write at least 3 letters.');
    if(msg.length>status.max_len) return showStatus('ann-status','error',`Your rank allows ${status.max_len} letters (you wrote ${msg.length}).`);
    if(!OK_CHARS.test(msg)) return showStatus('ann-status','error','Use only English letters, numbers, spaces and . , ! ? - characters.');
    if(/(http|www|\.(com|net|org|pk|gg|io|me|link|tk|ly|co)\b)/i.test(msg)||/[0-9]{7,}/.test(msg)) return showStatus('ann-status','error','Links and phone numbers are not allowed.');
    const ok=await appConfirm(`Post this announcement for your guild?\n\n\u201c${msg}\u201d\n\nYou can post only one per week and it cannot be edited.`,{title:'Announce to everyone',confirmText:'POST IT'});
    if(!ok) return;
    busy=true;
    try{
      setBusy('ann-send',true,'POSTING');
      const {error}=await db.rpc('post_my_gvg_announcement',{p_message:msg});
      if(error) throw error;
      if(window.gvgPlayTone) window.gvgPlayTone('sentChallenge');
      await load(true);
      if(window.gvgAnnPopupKick) window.gvgAnnPopupKick();
    }catch(error){
      showStatus('ann-status','error',humanizeError(error));
      if(window.gvgPlayTone) window.gvgPlayTone('error');
    }finally{ busy=false; setBusy('ann-send',false,'\u{1F4E2} ANNOUNCE'); }
  }
  document.addEventListener('input',e=>{if(e.target&&e.target.id==='ann-text')updateCount();});
  document.addEventListener('submit',e=>{if(e.target&&e.target.id==='ann-form')submit(e);});
  window.gvgAnnLoad=load;
})();

/* ===== v51: INSTALL APP (turns the website into an installed app on the phone) =====
   The manifest + icons make Chrome offer "Install app". This adds a clear button for it: one tap when the phone allows it,
   otherwise a short how-to with the exact steps for Android, iPhone and computers. Hidden when the app is already installed. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  let deferred=null;
  const ua=navigator.userAgent||'';
  const isIOS=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const isAndroid=/Android/i.test(ua);
  const standalone=()=>{try{return matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches||window.navigator.standalone===true||String(document.referrer).startsWith('android-app://');}catch{return false;}};

  function paint(){
    const inst=standalone();
    const land=el('install-landing'); if(land) land.hidden=inst;
    const card=el('install-card'); if(card) card.hidden=inst;
    const grp=el('install-group'); if(grp) grp.hidden=inst;
    const sum=el('install-summary'); if(sum) sum.textContent=deferred?'Tap to install in one step':'Tap to see how to install';
  }
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;paint();});
  window.addEventListener('appinstalled',()=>{deferred=null;paint();});
  try{matchMedia('(display-mode: standalone)').addEventListener('change',paint);}catch{}

  function stepsFor(kind){
    if(kind==='ios') return ['Open this site in <b>Safari</b>.','Tap the <b>Share</b> button (the square with an arrow).','Choose <b>Add to Home Screen</b>, then tap <b>Add</b>.'];
    if(kind==='android') return ['Tap the <b>&#8942;</b> menu at the top right of Chrome.','Tap <b>Install app</b> (or <b>Add to Home screen</b>).','Tap <b>Install</b>. The app appears on your home screen.'];
    return ['Look for the <b>install icon</b> at the right end of the address bar, or open the browser menu.','Choose <b>Install 7TH UNIVERSE</b>.','Confirm. The app opens in its own window.'];
  }
  function openHowTo(){
    if(deferred){ // the phone allows one-tap install
      const d=deferred; deferred=null;
      try{d.prompt();(d.userChoice||Promise.resolve()).then(()=>{},()=>{}).then(paint);}catch{paint();}
      return;
    }
    const kind=isIOS?'ios':(isAndroid?'android':'desktop');
    const li=a=>a.map(s=>`<li><span>${s}</span></li>`).join('');
    openModal(`<div class="modal-head"><div><div class="kicker">Free &bull; no store needed</div><h3>INSTALL APP</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div>
      <ol class="inst-steps">${li(stepsFor(kind))}</ol>
      <div class="inst-perks"><span>&#9889; Opens full screen</span><span>&#128276; Alerts like a real app</span><span>&#128260; Always the latest version</span></div>
      ${kind==='ios'?'<div class="am-note">iPhone alerts work only after the app is added to the Home Screen (iOS 16.4 or newer).</div>':''}
      ${kind!=='android'?'<details class="inst-more"><summary>Android phone?</summary><ol class="inst-steps">'+li(stepsFor('android'))+'</ol></details>':''}
      ${kind!=='ios'?'<details class="inst-more"><summary>iPhone?</summary><ol class="inst-steps">'+li(stepsFor('ios'))+'</ol></details>':''}`);
  }
  // the Settings card is one button (caught before the accordion handler), and so is the button on the login screen
  document.addEventListener('click',e=>{
    const t=e.target; if(!t||!t.closest) return;
    if(t.closest('#install-card>.panel-head')){e.preventDefault();e.stopImmediatePropagation();openHowTo();return;}
  },true);
  document.addEventListener('keydown',e=>{
    if((e.key==='Enter'||e.key===' ')&&e.target&&e.target.matches&&e.target.matches('#install-card>.panel-head')){e.preventDefault();e.stopImmediatePropagation();openHowTo();}
  },true);
  document.addEventListener('click',e=>{ if(e.target&&e.target.closest&&e.target.closest('#install-landing-btn')) openHowTo(); });
  (function(){const h=document.querySelector('#install-card>.panel-head'); if(h){h.removeAttribute('aria-expanded');h.setAttribute('aria-haspopup','dialog');}})();
  // v52: register the site worker early (its tiny fetch handler is what lets Chrome offer one-tap install; OneSignal alerts use this same file)
  try{if('serviceWorker' in navigator&&location.protocol==='https:'){const reg=()=>{navigator.serviceWorker.register('OneSignalSDKWorker.js').catch(()=>{});};if(document.readyState==='complete')reg();else window.addEventListener('load',reg,{once:true});}}catch{}
  setTimeout(paint,600);
})();


/* ===== v52: GUILD ANNOUNCEMENT POP-UP =====
   Every logged-in leader sees each guild announcement ONCE as a golden pop-up: the guild logo, the guild name, its rank
   and the message in a golden box, for a few seconds, then it closes (tap anywhere or the X to close sooner).
   A new announcement (for example the same guild posting again in a new week) is a new pop-up, once for everybody.
   "Seen" is remembered on the phone. The data is the same get_gvg_announcements call the Dashboard uses (checked every
   4 minutes while the site is open), so the rules stay in the database and nothing new is needed there. */
(function(){
  'use strict';
  const SEEN='gvg-ann-seen:',CHECK_MS=4*60*1000,MAX_SHOW=4;
  const NAMES={1:'BRONZE',2:'SILVER',3:'GOLDEN',4:'PLATINUM',5:'DIAMOND'};
  const queue=[];let cur=null,pending=false,busy=false,lastCheck=0,lastViewer='';
  const viewer=()=>(state.user&&state.user.id)||'';
  const keyOf=a=>String(a.created_at)+'|'+normalizeGuild(a.guild_name);
  const readSeen=()=>{try{return JSON.parse(localStorage.getItem(SEEN+viewer())||'[]');}catch{return [];}};
  const writeSeen=list=>{try{localStorage.setItem(SEEN+viewer(),JSON.stringify(list.slice(-80)));}catch{}};
  const reduced=()=>{try{return matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};

  async function logoFor(name){
    const n=normalizeGuild(name);
    const find=list=>(list||[]).find(p=>normalizeGuild(p.guild_name_normalized||p.guild_name)===n);
    let p=find(state.guildProfiles);
    if(!p||!p.guild_logo_url){
      try{const {data,error}=await readRpc('get_gvg_public_guild_profiles');if(!error&&Array.isArray(data))p=find(data)||p;}catch{}
    }
    return (p&&p.guild_logo_url)||'';
  }

  async function check(force){
    const v=viewer();
    if(!v||state.guest||!state.guild||state.guild.approval_status!=='approved')return;
    if(v!==lastViewer){lastViewer=v;force=true;}
    if(busy||(!force&&Date.now()-lastCheck<CHECK_MS))return;
    busy=true;lastCheck=Date.now();
    try{
      const {data,error}=await db.rpc('get_gvg_announcements');
      if(error||!Array.isArray(data)||viewer()!==v)return;
      const seen=new Set(readSeen());
      const fresh=data.filter(a=>a&&a.message&&a.created_at&&!seen.has(keyOf(a))&&!queue.some(q=>keyOf(q)===keyOf(a)))
        .sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
      if(!fresh.length)return;
      const extra=fresh.slice(0,Math.max(0,fresh.length-MAX_SHOW)); // a long backlog is not replayed: only the newest few
      if(extra.length){extra.forEach(a=>seen.add(keyOf(a)));writeSeen([...seen]);}
      fresh.slice(extra.length).forEach(a=>queue.push(a));
      pump();
    }catch(error){console.warn('Announcement pop-up could not check:',error);}
    finally{busy=false;}
  }

  async function pump(){
    if(cur||pending||!queue.length||document.hidden)return;
    pending=true;
    const a=queue.shift();
    const seen=readSeen();seen.push(keyOf(a));writeSeen(seen); // marked as seen the moment it is shown: never repeats
    let logo='';try{logo=await logoFor(a.guild_name);}catch{}
    pending=false;
    present(a,logo);
  }

  function present(a,logo){
    const tier=Math.min(5,Math.max(1,Number(a.tier)||1));
    const layer=document.createElement('div');
    layer.className='gap-layer';layer.setAttribute('role','dialog');layer.setAttribute('aria-label','Guild announcement');
    const safeLogo=/^https?:\/\//i.test(logo)?logo:'';
    layer.innerHTML=`<div class="gap-card tier-${tier}"><button class="gap-x" type="button" aria-label="Close">&times;</button>`
      +`<div class="gap-eyebrow">&#128226; ${a.mine?'YOUR ANNOUNCEMENT IS LIVE':'GUILD ANNOUNCEMENT'}</div>`
      +`<div class="gap-who"><div class="gap-logo">${safeLogo?`<img src="${escapeHtml(safeLogo)}" alt="" decoding="async" />`:'&#128737;&#65039;'}</div>`
      +`<div class="gap-name">${escapeHtml(a.guild_name)}</div>`
      +`<span class="rank-chip rc-crowned tier-${tier}"><span class="rc-top">${GVG_CROWN_SVG.repeat(tier)}</span>${NAMES[tier]}</span></div>`
      +`<div class="gap-msg">${escapeHtml(a.message)}</div><i class="gap-bar"></i></div>`;
    document.body.appendChild(layer);
    const card=layer.firstElementChild,dur=Math.min(14000,6500+String(a.message).length*90);
    const rec={layer,done:false,timer:null,anim:null};
    cur=rec;
    layer.addEventListener('click',e=>{if(e.target===layer||(e.target.closest&&e.target.closest('.gap-x')))finish(rec);});
    if(!reduced()&&typeof card.animate==='function'){
      card.animate([{transform:'scale(.86)',opacity:0},{transform:'scale(1)',opacity:1}],{duration:260,easing:'cubic-bezier(.16,.84,.3,1)',fill:'both'});
      rec.anim=card.querySelector('.gap-bar').animate([{transform:'scaleX(1)'},{transform:'scaleX(0)'}],{duration:dur,easing:'linear',fill:'both'});
      rec.anim.onfinish=()=>finish(rec);
    }else rec.timer=setTimeout(()=>finish(rec),dur);
    hold();
  }
  function hold(){ // the countdown waits while the tab is hidden, so nobody misses it
    const rec=cur;if(!rec||!rec.anim)return;
    if(document.hidden){if(rec.anim.playState==='running')rec.anim.pause();}
    else if(rec.anim.playState==='paused')rec.anim.play();
  }
  function finish(rec){
    if(!rec||rec.done)return;
    rec.done=true;clearTimeout(rec.timer);try{rec.anim&&rec.anim.cancel();}catch{}
    rec.layer.remove();if(cur===rec)cur=null;
    setTimeout(pump,700);
  }

  window.gvgAnnPopupKick=()=>check(true);
  setInterval(()=>{if(!document.hidden)check(false);},30000);
  document.addEventListener('visibilitychange',()=>{hold();if(!document.hidden){pump();check(false);}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&cur)finish(cur);});
  setTimeout(()=>check(false),5000);
})();


/* ===== v53: GUESS NUMBER (daily mini game) =====
   Each leader plays ONE game a day (the day changes at 10:00 AM). The leader picks a range (1-100 = 5 chances,
   1-500 = 8, 1-1000 = 10) and guesses the secret number. A wrong guess plays a buzzer and says TOO BIG or TOO SMALL;
   a correct guess gives the guild +3 points. After the game a countdown shows when the next one opens.
   The secret number, the one-game-a-day rule and the points all live in the database (gvg_v53_guess_number.sql);
   this file only draws the screen. The WhatsApp message is sent by the bridge when the game ends. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  const RANGES=[{max:100,tries:5,tag:'EASY'},{max:500,tries:8,tag:'MEDIUM'},{max:1000,tries:10,tag:'HARD'}];
  const reduced=()=>{try{return matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};
  const tone=k=>{try{if(window.gvgPlayTone)window.gvgPlayTone(k);}catch{}};
  const pad=n=>String(n).padStart(2,'0');
  let st=null,busy=false,tick=null,resetAt=0,picked=0,floats=[];

  async function call(name,args){
    const {data,error}=await db.rpc(name,args||{});
    if(error) throw error;
    return data;
  }
  const one=d=>Array.isArray(d)?d[0]:d;
  const setState=d=>{st=one(d);resetAt=Date.now()+(Number(st&&st.reset_in)||0)*1000;};

  /* ---------- pieces of the screen ---------- */
  function digitsHtml(max,guess,cls){
    const n=String(max).length,s=guess?String(guess):'';
    let cells='';
    for(let i=0;i<n;i++){const ch=s?(s.length>=n-i?s[s.length-(n-i)]:''):'?';cells+=`<span class="gn-dg">${ch}</span>`;}
    return `<div class="gn-digits ${cls||''}" id="gn-digits">${cells}</div>`;
  }
  function chipsHtml(g){
    const list=Array.isArray(g.guesses)?g.guesses:[];
    if(!list.length) return '';
    return `<div class="gn-history">${list.map((x,i)=>{
      const k=x.h==='correct'?'ok':x.h==='high'?'hi':'lo';
      const t=x.h==='correct'?'&#10004; RIGHT':x.h==='high'?'&#9660; BIG':'&#9650; SMALL';
      return `<span class="gn-chip ${k}">#${i+1} &middot; ${Number(x.n)} &middot; ${t}</span>`;
    }).join('')}</div>`;
  }
  function pipsHtml(g){
    let s='';for(let i=0;i<g.max_tries;i++)s+=`<i class="gn-pip${i<g.tries_used?' off':''}"></i>`;
    return `<div class="gn-pips" aria-label="${g.tries_left} chances left">${s}</div><div class="gn-left">${g.tries_left} OF ${g.max_tries} CHANCES LEFT</div>`;
  }
  /* day streak / correct / win rate (numbers come from get_my_gvg_guess_state -> stats) */
  function statsHtml(){
    const s=st&&st.stats;
    if(!s||!Number(s.played))return '';
    return `<div class="gn-stats"><div class="gn-stat hot"><b>&#128293; ${Number(s.streak)||0}</b><span>DAY STREAK</span></div><div class="gn-stat"><b>${Number(s.correct)||0}</b><span>CORRECT</span></div><div class="gn-stat"><b>${Number(s.win_rate)||0}%</b><span>WIN RATE</span></div></div>`;
  }
  function introHtml(){
    return `<div class="gn-arena" id="gn-arena"><div class="gn-pickhead">CHOOSE YOUR RANGE</div>${statsHtml()}
      <div class="gn-tiles">${RANGES.map(r=>`<button type="button" class="gn-tile${picked===r.max?' sel':''}" data-range="${r.max}"><b>1 - ${r.max}</b><span>${r.tries} CHANCES</span><i>${r.tag}</i></button>`).join('')}</div>
      <button id="gn-start" class="btn btn-gold gn-start" type="button"${picked?'':' disabled'}>START GAME</button>
      <div id="gn-status" class="status"></div>
      <div class="gn-rules">One game per leader every day. A new day starts at 10:00 AM.<br>Correct guess = <b>+1 point</b>. Wrong = nothing. Bad luck, try next time!</div></div>`;
  }
  function padHtml(g){
    let lo=1,hi=Number(g.range);
    (g.guesses||[]).forEach(x=>{if(x.h==='high')hi=Math.min(hi,x.n-1);else if(x.h!=='correct')lo=Math.max(lo,Number(x.n)+1);});
    const key=(k,label)=>`<button type="button" data-pad="${k}" style="min-height:52px;font:800 22px 'Barlow Condensed',sans-serif;color:#fff;background:#2a0a12;border:1px solid #f0c36a66;border-radius:10px">${label||k}</button>`;
    return `<div style="margin:10px 0;text-align:center">SECRET IS BETWEEN <b style="color:#f0c36a">${lo}</b> AND <b style="color:#f0c36a">${hi}</b></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:300px;margin:10px auto">${[1,2,3,4,5,6,7,8,9].map(n=>key(n)).join('')}${key('clr','CLEAR')}${key(0)}${key('del','&#9003;')}</div>`;
  }
  document.addEventListener('click',e=>{
    const k=e.target.closest&&e.target.closest('[data-pad]');if(!k)return;
    const inp=document.getElementById('gn-input');if(!inp||inp.disabled)return;
    const v=k.dataset.pad;
    inp.value=v==='clr'?'':v==='del'?inp.value.slice(0,-1):(inp.value+v).slice(0,inp.maxLength);
    inp.dispatchEvent(new Event('input',{bubbles:true}));
  });
  function playHtml(g){
    const last=g.guesses&&g.guesses.length?g.guesses[g.guesses.length-1]:null;
    const cls=last?(last.h==='high'?'hi':'lo'):'';
    const hint=!last?'Type a number and press GUESS.'
      :last.h==='high'?`&#128315; TOO BIG! ${Number(last.n)} is a BIG number. Try a smaller one.`
      :`&#128316; TOO SMALL! ${Number(last.n)} is a SMALL number. Try a bigger one.`;
    return `<div class="gn-arena" id="gn-arena"><div class="gn-range">SECRET NUMBER &middot; 1 - ${g.range}</div>
      ${digitsHtml(g.range,last&&last.n,cls)}
      <div class="gn-hint ${cls}" id="gn-hint">${hint}</div>
      ${pipsHtml(g)}
      <form id="gn-form" class="gn-form" novalidate>
        <input id="gn-input" type="text" inputmode="none" pattern="[0-9]*" enterkeyhint="go" maxlength="${String(g.range).length}" placeholder="1 - ${g.range}" autocomplete="off" aria-describedby="gn-help" />
        <button id="gn-go" class="btn btn-gold dim" type="submit">GUESS</button>
      </form>
      ${padHtml(g)}
      <div id="gn-help" class="gn-help">Enter a number between 1 and ${g.range}.</div>
      <div id="gn-status" class="status"></div>${chipsHtml(g)}</div>`;
  }
  function doneHtml(g){
    const won=g.status==='won',last=g.guesses&&g.guesses.length?g.guesses[g.guesses.length-1]:null;
    return `<div class="gn-arena gn-done ${won?'gn-win':'gn-lose'}" id="gn-arena">
      <div class="gn-big">${won?'&#129395; YOU GOT IT!':'&#128148; BAD LUCK!'}</div>
      ${won?digitsHtml(g.range,last&&last.n,'ok')+`<div class="gn-found">Found in <b>${Number(g.tries_used)}/${Number(g.max_tries)}</b> tries</div>`:''}
      <div class="gn-note">${won?(Number(g.points)>0?'+1 POINT ADDED TO YOUR RANKING &#128293;':'RIGHT NUMBER!'):'Try next time.'}</div>
      ${statsHtml()}
      <div class="gn-timer"><small>NEXT GAME IN</small><b id="gn-clock">--:--:--</b><small>A new day starts every morning at 10:00 AM</small></div>
      ${chipsHtml(g)}</div>`;
  }
  /* the guess must be a whole number from 1 to the range: anything else cannot be sent (and never costs a chance) */
  function validateGuess(force){
    const inp=el('gn-input');if(!inp||!st||!st.game)return false;
    const max=Number(st.game.range)||0;
    inp.value=inp.value.replace(/\D/g,'').slice(0,String(max).length);
    const raw=inp.value,n=Number(raw),empty=raw==='',ok=!empty&&Number.isInteger(n)&&n>=1&&n<=max;
    const help=el('gn-help'),btn=el('gn-go');
    const bad=!ok&&(!empty||force===true);   // an empty box turns red only when somebody taps GUESS
    inp.classList.toggle('bad',bad);
    inp.classList.toggle('good',ok);
    inp.setAttribute('aria-invalid',bad?'true':'false');
    if(help){
      help.className='gn-help'+(bad?' bad':ok?' ok':'');
      help.textContent=bad?`The number must be between 1 and ${max}.`:ok?`\u2714 ${n} is a valid guess. Press GUESS.`:`Enter a number between 1 and ${max}.`;
    }
    if(btn)btn.classList.toggle('dim',!ok);   // looks dim when the number is not valid, but a tap still explains why it is refused
    return ok;
  }

  function render(){
    const body=el('gn-body');if(!body)return;
    stopTick();
    if(!st){body.innerHTML='<div class="empty">Loading...</div>';return;}
    const g=st.game;
    if(!g){body.innerHTML=introHtml();return;}
    if(g.status==='active'){body.innerHTML=playHtml(g);return;}
    body.innerHTML=doneHtml(g);
    startTick();
  }

  /* ---------- countdown to the next 10:00 AM ---------- */
  function stopTick(){if(tick){clearInterval(tick);tick=null;}}
  function startTick(){
    stopTick();
    const paint=()=>{
      const c=el('gn-clock');
      if(!c||state.memberSection!=='guess'){stopTick();return;}
      const s=Math.max(0,Math.round((resetAt-Date.now())/1000));
      c.textContent=`${pad(Math.floor(s/3600))}:${pad(Math.floor((s%3600)/60))}:${pad(s%60)}`;
      if(s<=0){stopTick();load();}
    };
    paint();tick=setInterval(paint,1000);
  }

  /* ---------- effects (Web Animations: the site switches CSS animations off to stay light) ---------- */
  function floatBtns(){
    floats.forEach(a=>{try{a.cancel();}catch{}});floats=[];
    if(reduced())return;
    ['gn-btn-top','gn-btn-today'].forEach((id,i)=>{
      const b=el(id);if(!b||typeof b.animate!=='function')return;
      floats.push(b.animate([
        {transform:'translateY(0)'},{transform:'translateY(-5px)',offset:.25},{transform:'translateY(0)',offset:.5},
        {transform:'translateY(3px)',offset:.62},{transform:'translateY(-3px)',offset:.72},{transform:'translateY(3px)',offset:.82},{transform:'translateY(0)'}
      ],{duration:2200,delay:i*500,iterations:Infinity,easing:'ease-in-out'}));
    });
  }
  function shake(){
    const a=el('gn-arena');if(!a||reduced()||typeof a.animate!=='function')return;
    a.animate([{transform:'translateX(0)'},{transform:'translateX(-9px)'},{transform:'translateX(8px)'},{transform:'translateX(-6px)'},{transform:'translateX(4px)'},{transform:'translateX(0)'}],{duration:380,easing:'ease-out'});
  }
  function confetti(){
    if(reduced())return;
    const layer=document.createElement('div');layer.className='gn-confetti';
    const em=['\u{1F389}','\u2728','\u{1F973}','\u{1F525}','\u2B50','\u{1F38A}'];
    for(let i=0;i<22;i++){
      const s=document.createElement('i');s.textContent=em[i%em.length];s.style.left=(Math.random()*94)+'%';layer.appendChild(s);
      if(typeof s.animate==='function')s.animate([
        {transform:'translateY(0) rotate(0deg)',opacity:1},
        {transform:`translateY(${innerHeight+50}px) rotate(${Math.round(Math.random()*540-270)}deg)`,opacity:.9}
      ],{duration:1500+Math.random()*1300,delay:Math.random()*350,easing:'cubic-bezier(.3,.1,.6,1)',fill:'forwards'});
    }
    document.body.appendChild(layer);setTimeout(()=>layer.remove(),3400);
  }

  /* ---------- actions ---------- */
  async function load(){
    try{
      setState(await call('get_my_gvg_guess_state'));
      render();
    }catch(error){
      const b=el('gn-body');
      if(b)b.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;
    }
  }
  async function startGame(){
    if(busy||!picked)return;
    busy=true;setBusy('gn-start',true,'STARTING');
    try{
      setState(await call('start_my_gvg_guess',{p_range:picked}));
      picked=0;render();tone('sentChallenge');
      setTimeout(()=>{const i=el('gn-input');if(i)i.focus();},60);
    }catch(error){
      if(el('gn-status'))showStatus('gn-status','error',humanizeError(error));
      tone('error');
      if(/already played|no game|game is finished/i.test(String(error&&error.message)))load();
    }finally{busy=false;if(el('gn-start'))setBusy('gn-start',false,'START GAME');}
  }
  async function submitGuess(e){
    e.preventDefault();
    if(busy||!st||!st.game)return;
    const inp=el('gn-input'),max=st.game.range;
    clearStatus('gn-status');
    if(!validateGuess(true)){tone('error');shake();return;}   // the red line under the box already says why
    const n=Number(inp.value);
    busy=true;setBusy('gn-go',true,'...');
    // v56: digits spin like a slot machine while the answer is on its way
    const cells=[...document.querySelectorAll('#gn-digits .gn-dg')],old=cells.map(c=>c.textContent);
    const spin=reduced()?0:setInterval(()=>cells.forEach(c=>{c.textContent=Math.floor(Math.random()*10);}),70);
    try{
      const [res]=await Promise.all([call('guess_my_gvg_number',{p_guess:n}),new Promise(r=>setTimeout(r,spin?700:0))]);
      clearInterval(spin);
      const d=one(res);
      setState(d);
      const hint=d&&d.last&&d.last.hint,status=st.game&&st.game.status;
      render();
      if(hint==='correct'){tone('guessRight');confetti();}
      else if(status==='lost'){tone('guessLose');shake();}
      else{tone('guessWrong');shake();}
      if(status==='active')setTimeout(()=>{const i=el('gn-input');if(i)i.focus();},60);
    }catch(error){
      clearInterval(spin);cells.forEach((c,i)=>{c.textContent=old[i];});
      if(el('gn-status'))showStatus('gn-status','error',humanizeError(error));
      tone('error');
      if(/finished|no game|start a game/i.test(String(error&&error.message)))load();
    }finally{busy=false;if(el('gn-go')){setBusy('gn-go',false,'GUESS');validateGuess();}}
  }

  /* ---------- TOP 10 and TODAY lists ---------- */
  const avatar=(logo,name)=>`<span class="gn-av">${/^https?:\/\//i.test(logo||'')?`<img src="${escapeHtml(logo)}" alt="" loading="lazy" decoding="async" />`:'&#128737;&#65039;'}</span>`;
  function modal(title,sub){
    openModal(`<div class="modal-head"><div><div class="kicker">${sub}</div><h3>${title}</h3></div><button class="close-btn" type="button" data-action="close-modal" aria-label="Back">&#8592; BACK</button></div><div id="gn-modal-body"><div class="empty">Loading...</div></div>`);
  }
  async function openTop(){
    modal('TOP 10 GUILDS','Guess Number &middot; most correct guesses');
    try{
      const rows=await call('get_gvg_guess_top10');
      const b=el('gn-modal-body');if(!b)return;
      const medals=['\u{1F947}','\u{1F948}','\u{1F949}'];
      b.innerHTML=Array.isArray(rows)&&rows.length
        ?`<div class="gn-list">${rows.map(r=>`<div class="gn-row r${Number(r.rank)<=3?Number(r.rank):0}"><span class="gn-rk">${medals[Number(r.rank)-1]||('#'+Number(r.rank))}</span>${avatar(r.logo,r.guild)}<span class="gn-gn">${escapeHtml(r.guild)}</span><span class="gn-ct"><b>${Number(r.correct)}</b>CORRECT<br>of ${Number(r.played)} played</span></div>`).join('')}</div>`
        :'<div class="empty">No correct guesses yet. Be the first on the list!</div>';
    }catch(error){const b=el('gn-modal-body');if(b)b.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;}
  }
  async function openToday(){
    modal('TODAY','Guess Number &middot; since 10:00 AM');
    try{
      const rows=await call('get_gvg_guess_today');
      const b=el('gn-modal-body');if(!b)return;
      const list=Array.isArray(rows)?rows:[];
      if(!list.length){b.innerHTML='<div class="empty">Nobody has played yet today.</div>';return;}
      const grp=(key,cls,title,extra)=>{
        const items=list.filter(x=>x.status===key);
        if(!items.length)return '';
        return `<div class="gn-grp ${cls}">${title} (${items.length})</div><div class="gn-list">${items.map(x=>`<div class="gn-row">${avatar(x.logo,x.guild)}<span class="gn-gn">${escapeHtml(x.guild)}</span><span class="gn-ct"><b>${Number(x.tries)}/${Number(x.max)}</b>${extra} &middot; 1-${Number(x.range)}</span></div>`).join('')}</div>`;
      };
      const c=n=>list.filter(x=>x.status===n).length;
      b.innerHTML=`<div class="gn-sum"><span style="color:#7ff0b8">&#9989; ${c('won')} CORRECT</span><span style="color:#ff8da0">&#10060; ${c('lost')} WRONG</span><span style="color:#ffd24a">&#127918; ${c('active')} PLAYING</span></div>`
        +grp('won','ok','&#9989; GUESSED RIGHT','TRIES')+grp('lost','bad','&#10060; GUESSED WRONG','TRIES')+grp('active','live','&#127918; PLAYING NOW','TRIES');
    }catch(error){const b=el('gn-modal-body');if(b)b.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;}
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click',e=>{
    const t=e.target;if(!t||!t.closest)return;
    const tile=t.closest('.gn-tile');
    if(tile){
      picked=Number(tile.dataset.range)||0;tone('challenge');
      document.querySelectorAll('.gn-tile').forEach(x=>x.classList.toggle('sel',x===tile));
      const s=el('gn-start');if(s)s.disabled=!picked;
      return;
    }
    if(t.closest('#gn-start')){startGame();return;}
    if(t.closest('#gn-btn-top')){openTop();return;}
    if(t.closest('#gn-btn-today')){openToday();return;}
  });
  document.addEventListener('submit',e=>{if(e.target&&e.target.id==='gn-form')submitGuess(e);});
  document.addEventListener('input',e=>{if(e.target&&e.target.id==='gn-input')validateGuess();});
  window.gvgGuessOpen=function(){picked=0;floatBtns();load();};
})();


/* ===== v56: ask every ~25 seconds whether this phone is still the logged-in one ===== */
(function(){
  const run=()=>{if(!document.hidden)checkSingleSession();};
  setInterval(run,25000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(run,600);});
  window.addEventListener('online',()=>setTimeout(run,800));
  setTimeout(run,5000);
})();


/* ===== v55: REPORT A GUILD =====
   Leader side: a form (own guild, WhatsApp number, guild reported, 500 characters, one screenshot) and a list of my reports.
   Admin side: the REPORTS panel with VIEW SCREENSHOT and COMPLETE. While a report is open the database refuses to
   approve any result between the two guilds (trigger in gvg_v55_reports.sql). COMPLETE first deletes the screenshot from
   Storage (so the free storage space is given back), then marks the report completed. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  const BUCKET='report-proofs';
  let busy=false,namesAt=0;

  async function call(client,name,args){
    const {data,error}=await client.rpc(name,args||{});
    if(error) throw error;
    return data;
  }

  /* ---------- leader: form + my reports ---------- */
  function fillForm(){
    const g=state.guild||{};
    const a=el('rp-guild');if(a)a.value=g.guild_name||'';
    const c=el('rp-contact');if(c&&!c.value)c.value=g.contact||g.contact_number||'';
  }
  let names=[];
  async function loadNames(){
    if(Date.now()-namesAt<60000)return;
    try{
      const rows=await call(db,'get_gvg_report_guild_names');
      if(Array.isArray(rows)){names=rows.map(String);namesAt=Date.now();}
    }catch(error){console.warn('Guild names could not load:',error);}
  }
  /* suggestions: after 2 letters the matching guild names appear; names that START with the letters come first */
  function hideSuggest(){const b=el('rp-suggest');if(b){b.hidden=true;b.innerHTML='';}}
  function suggest(){
    const box=el('rp-suggest'),inp=el('rp-target');if(!box||!inp)return;
    const raw=inp.value.trim().replace(/\s+/g,' '),q=raw.toLowerCase();
    if(q.length<2){hideSuggest();return;}
    const starts=[],inside=[];
    names.forEach(n=>{const k=n.toLowerCase();if(k.startsWith(q))starts.push(n);else if(k.includes(q))inside.push(n);});
    const list=starts.slice(0,8);
    if(list.length===1&&list[0].toLowerCase()===q){hideSuggest();return;}   // already the full name
    box.innerHTML=list.length
      ?list.map(n=>{const i=n.toLowerCase().indexOf(q);
          const label=i<0?escapeHtml(n):`${escapeHtml(n.slice(0,i))}<b>${escapeHtml(n.slice(i,i+q.length))}</b>${escapeHtml(n.slice(i+q.length))}`;
          return `<button type="button" class="rp-sg" role="option" data-rp-name="${escapeHtml(n)}">${label}</button>`;}).join('')
      :'<div class="rp-sg-none">No registered guild has these letters. Check the spelling.</div>';
    box.hidden=false;
  }
  function pickName(name){const inp=el('rp-target');if(inp){inp.value=name;}hideSuggest();}
  const SEEN='gvg-report-seen';
  const seen=()=>{try{return JSON.parse(localStorage.getItem(SEEN))||[];}catch{return [];}};
  let inbox=[];
  function dot(){
    const s=seen(),on=inbox.some(r=>r.direction==='received'&&!s.includes(r.id));
    document.querySelectorAll('[data-member-section="report"]').forEach(x=>x.classList.toggle('rp-dot',on));
    document.body.classList.toggle('rp-new',on);
  }
  function markSeen(id){const s=seen();if(!s.includes(id)){s.push(id);try{localStorage.setItem(SEEN,JSON.stringify(s.slice(-100)));}catch{}}dot();}
  function mineHtml(r){
    const done=r.status==='completed',got=r.direction==='received',fresh=got&&!seen().includes(r.id);
    return `<details class="rp-item" data-rp-id="${escapeHtml(r.id)}"><summary><b>${got?'FROM: '+escapeHtml(r.reporter):'AGAINST: '+escapeHtml(r.against)}</b>${fresh?'<i class="rp-new-dot"></i>':''}<span class="rp-chip ${done?'done':'open'}">${done?'REPORT COMPLETE':'OPEN'}</span></summary>`
      +`<div class="rp-item-meta">${escapeHtml(formatDateTime(r.created_at))}</div><div class="rp-item-text">${escapeHtml(r.details)}</div>`
      +(r.admin_message?`<div class="rp-reply"><small>ADMIN MESSAGE</small>${escapeHtml(r.admin_message)}</div>`:'')+`</details>`;
  }
  async function loadMine(){
    const box=el('rp-list');
    try{
      const rows=await call(db,'get_my_gvg_reports');
      inbox=Array.isArray(rows)?rows:[];dot();
      if(!box)return;
      const open=[...box.querySelectorAll('details[open]')].map(d=>d.dataset.rpId);
      box.innerHTML=inbox.length?inbox.map(mineHtml).join(''):'<div class="empty">No reports this week.</div>';
      open.forEach(id=>box.querySelector(`details[data-rp-id="${id}"]`)?.setAttribute('open',''));
    }catch(error){if(box)box.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;}
  }
  const poll=()=>{if(state.guild?.guild_name&&!state.guest&&!document.hidden)loadMine();};
  setTimeout(poll,5000);setInterval(poll,90000);
  document.addEventListener('toggle',e=>{const d=e.target;if(d.open&&d.dataset&&d.dataset.rpId){d.querySelector('.rp-new-dot')?.remove();markSeen(d.dataset.rpId);}},true);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    clearStatus('rp-status');
    const target=(el('rp-target').value||'').trim().replace(/\s+/g,' ');
    const contact=(el('rp-contact').value||'').trim();
    const details=(el('rp-details').value||'').trim();
    if(!target)return showStatus('rp-status','error','Choose the guild you are reporting.');
    if(names.length&&!names.some(n=>normalizeGuild(n)===normalizeGuild(target)))return showStatus('rp-status','error','Pick the guild name from the suggestions (type 2 letters and tap the name).');
    if(!/^[0-9+\-\s]{10,20}$/.test(contact))return showStatus('rp-status','error','Enter a valid WhatsApp number.');
    if(details.length<10)return showStatus('rp-status','error','Write at least 10 characters about the problem.');
    const sure=await appConfirm(`Send this report against ${target}?\n\nUntil the Admin completes it, no result between your guild and ${target} can be approved.`,{title:'Send report',confirmText:'SEND REPORT'});
    if(!sure)return;
    busy=true;setBusy('rp-form',true,'SENDING');
    try{
      await call(db,'submit_gvg_report',{p_reported_guild:target,p_contact:contact,p_details:details});
      el('rp-form').reset();fillForm();count();hideSuggest();
      showStatus('rp-status','ok','Report sent. The Admin will check it.');
      tone('sentResult');
      loadMine();
    }catch(error){
      showStatus('rp-status','error',humanizeError(error));
      tone('error');
    }finally{busy=false;setBusy('rp-form',false,'SUBMIT REPORT');}
  }
  const tone=k=>{try{if(window.gvgPlayTone)window.gvgPlayTone(k);}catch{}};
  function count(){const d=el('rp-details'),c=el('rp-count');if(d&&c)c.textContent=`${d.value.length} / 500`;}
  window.gvgReportOpen=function(){fillForm();count();hideSuggest();loadNames().then(suggest);loadMine();};

  /* ---------- admin: reports panel ---------- */
  let rows=[];
  function cardHtml(r){
    const open=r.status==='open',id=escapeHtml(r.id),num=String(r.reporter_contact||'').replace(/\D/g,'');
    return `<div class="rp-item rp-admin ${open?'open':'done'}"><div class="rp-item-top"><span class="rp-chip ${open?'open':'done'}">${open?'OPEN &middot; BLOCKING RESULTS':'COMPLETED'}</span><span class="rp-item-meta">${escapeHtml(formatDateTime(open?r.created_at:(r.completed_at||r.created_at)))}</span></div>`
      +`<div class="rp-pair"><span><small>REPORTER</small><b>${escapeHtml(r.reporter_guild)}</b></span><span class="rp-vs">VS</span><span><small>REPORTED</small><b>${escapeHtml(r.reported_guild)}</b></span></div>`
      +`<div class="rp-item-meta">WhatsApp: ${num?`<a href="https://wa.me/${num}" target="_blank" rel="noopener">+${num}</a>`:'-'}</div>`
      +`<div class="rp-item-text">${escapeHtml(r.details)}</div>`
      +(open?`<textarea class="rp-msg" id="rp-msg-${id}" maxlength="500" rows="3" placeholder="Message to the reporter (optional)"></textarea><div class="rp-actions"><button class="btn btn-green btn-small" type="button" data-rp-complete="${id}">&#10003; REPORT COMPLETE</button></div>`
        :(r.admin_message?`<div class="rp-reply"><small>YOUR MESSAGE</small>${escapeHtml(r.admin_message)}</div>`:''))
      +`</div>`;
  }
  function badge(n){
    const t=document.querySelector('#admin-drawer .drawer-item[data-admin-section="reports"] .di-txt')||document.querySelector('.drawer-item[data-admin-section="reports"] .di-txt');
    if(t)t.textContent=n>0?`REPORTS (${n})`:'REPORTS';
    const tab=el('admin-reports-tab');if(tab)tab.textContent=n>0?`REPORTS (${n})`:'REPORTS';
  }
  async function loadAdmin(){
    const box=el('admin-reports-list');if(!box)return;
    try{
      const data=await call(adminDb,'admin_get_gvg_reports');
      rows=Array.isArray(data)?data:[];
      badge(rows.filter(r=>r.status==='open').length);
      box.innerHTML=rows.length?rows.map(cardHtml).join(''):'<div class="empty">No reports.</div>';
    }catch(error){box.innerHTML=`<div class="empty">${escapeHtml(humanizeError(error))}</div>`;}
  }
  async function complete(id){
    const r=rows.find(x=>String(x.id)===String(id));if(!r)return;
    const msg=(el('rp-msg-'+id)?.value||'').trim();
    const ok=await appConfirm(`Complete this report?\n\n${r.reporter_guild}  vs  ${r.reported_guild}`,{title:'Complete report',confirmText:'YES, COMPLETE'});
    if(!ok)return;
    clearStatus('admin-reports-status');
    try{
      await call(adminDb,'admin_complete_gvg_report',{p_id:id,p_message:msg});
      if(window.gvgReportPairsReset)window.gvgReportPairsReset();
      showStatus('admin-reports-status','ok','Report completed.');
      await loadAdmin();
    }catch(error){showStatus('admin-reports-status','error',humanizeError(error));}
  }
  window.gvgAdminReportsLoad=function(){loadAdmin();};
  window.gvgAdminReportsBadge=async function(){
    try{const data=await call(adminDb,'admin_get_gvg_reports');badge(Array.isArray(data)?data.filter(r=>r.status==='open').length:0);}catch{}
  };

  /* ---------- admin + moderator: results that are blocked by an open report ---------- */
  let pairs=new Set(),pairsAt=0;
  const pairKey=(a,b)=>[normalizeGuild(a),normalizeGuild(b)].sort().join('|');
  window.gvgReportPairsReset=()=>{pairsAt=0;};
  async function refreshPairs(client){
    if(Date.now()-pairsAt<15000)return;
    try{
      const {data,error}=await client.rpc('get_gvg_open_report_pairs');
      if(!error&&Array.isArray(data)){pairs=new Set(data.map(p=>pairKey(p.a,p.b)));pairsAt=Date.now();}
    }catch{}
  }
  async function markBlocked(tableId,client,getRows,selector){
    const body=el(tableId);if(!body)return;
    await refreshPairs(client);
    const list=getRows()||[];
    body.querySelectorAll(selector).forEach(btn=>{
      if(btn.dataset.rpChecked==='1')return;
      const r=list.find(x=>String(x.id)===String(btn.dataset.id));
      if(!r)return;
      btn.dataset.rpChecked='1';
      if(pairs.has(pairKey(r.winner_guild,r.loser_guild))){
        btn.disabled=true;btn.title='Blocked: open report between these guilds';
        btn.insertAdjacentHTML('afterend','<div class="rp-block">&#9888; REPORT OPEN. Cannot approve until the Admin completes the report.</div>');
      }
    });
  }
  function watch(tableId,client,getRows,selector){
    const body=el(tableId);if(!body||typeof MutationObserver==='undefined')return;
    let t=null;
    new MutationObserver(()=>{clearTimeout(t);t=setTimeout(()=>markBlocked(tableId,client(),getRows,selector),60);}).observe(body,{childList:true});
  }
  watch('admin-result-table',()=>adminDb,()=>state.results,'button[data-action="approve-result"]');
  watch('moderator-result-table',()=>moderatorDb,()=>state.moderatorResults,'button[data-action="mod-approve-result"]');

  /* ---------- wiring ---------- */
  document.addEventListener('submit',e=>{if(e.target&&e.target.id==='rp-form')submit(e);});
  document.addEventListener('input',e=>{
    if(!e.target)return;
    if(e.target.id==='rp-details')count();
    if(e.target.id==='rp-target')suggest();
  });
  document.addEventListener('focusin',e=>{if(e.target&&e.target.id==='rp-target'){loadNames().then(suggest);}});
  document.addEventListener('pointerdown',e=>{   // a tap on a suggestion must not take the focus away before it is chosen
    const s=e.target&&e.target.closest&&e.target.closest('.rp-sg');
    if(s)e.preventDefault();
    else if(!(e.target&&e.target.closest&&e.target.closest('.rp-sugg-wrap')))hideSuggest();
  });
  document.addEventListener('keydown',e=>{
    if(!e.target||e.target.id!=='rp-target')return;
    if(e.key==='Escape'){hideSuggest();return;}
    if(e.key==='Enter'){const first=document.querySelector('#rp-suggest .rp-sg');if(first){e.preventDefault();pickName(first.dataset.rpName);}}
  });
  document.addEventListener('click',e=>{
    const t=e.target;if(!t||!t.closest)return;
    const sg=t.closest('.rp-sg');if(sg){pickName(sg.dataset.rpName);return;}
    const c=t.closest('[data-rp-complete]');if(c){complete(c.dataset.rpComplete);return;}
    if(t.closest('#admin-reports-refresh')){loadAdmin();}
  });
})();


/* ========================================================================
   v52.0 — Fine-pointer 3D panel interaction
   Delegated listeners cover both static and Supabase-rendered cards. No
   timers or continuous animation loops; one short frame is queued per move.
   ======================================================================== */
(function initGVG3DPanelTilt(){
  const motionQuery=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  const pointerQuery=window.matchMedia&&window.matchMedia('(hover: hover) and (pointer: fine)');
  if((motionQuery&&motionQuery.matches)||(pointerQuery&&!pointerQuery.matches))return;
  const selector='.card,.admin-panel,.admin-section,.guild-profile-card,.hof-year-tile,.hof-period-tile,.rank-table tbody tr.rk';
  const controlSelector='button,a,input,select,textarea,[contenteditable="true"],[data-no-tilt]';
  let active=null,frame=0,pending=null;
  const clear=el=>{
    if(!el)return;
    el.classList.remove('gvg-tilt-active');
    el.style.removeProperty('--gvg-tilt-x');
    el.style.removeProperty('--gvg-tilt-y');
    el.style.removeProperty('--gvg-light-x');
    el.style.removeProperty('--gvg-light-y');
  };
  const flush=()=>{
    frame=0;if(!pending)return;
    const {el,x,y,w,h}=pending;pending=null;
    if(!el.isConnected)return;
    const px=Math.max(0,Math.min(1,x/w)),py=Math.max(0,Math.min(1,y/h));
    const tiltX=(.5-py)*5.2,tiltY=(px-.5)*6.4;
    el.style.setProperty('--gvg-tilt-x',tiltX.toFixed(2)+'deg');
    el.style.setProperty('--gvg-tilt-y',tiltY.toFixed(2)+'deg');
    el.style.setProperty('--gvg-light-x',(px*100).toFixed(1)+'%');
    el.style.setProperty('--gvg-light-y',(py*100).toFixed(1)+'%');
  };
  document.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse')return;
    const target=e.target&&e.target.closest?e.target:null;
    const el=target&&!target.closest(controlSelector)?target.closest(selector):null;
    if(!el){if(active){clear(active);active=null;}pending=null;return;}
    if(active!==el){clear(active);active=el;active.classList.add('gvg-tilt-card','gvg-tilt-active');}
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height)return;
    pending={el,x:e.clientX-r.left,y:e.clientY-r.top,w:r.width,h:r.height};
    if(!frame)frame=requestAnimationFrame(flush);
  },{passive:true});
  document.addEventListener('pointerout',e=>{
    if(!active)return;
    const left=e.target&&e.target.closest?e.target.closest(selector):null;
    const next=e.relatedTarget&&e.relatedTarget.closest?e.relatedTarget.closest(selector):null;
    if((left===active||active.contains(e.target))&&(!next||!active.contains(e.relatedTarget))){clear(active);active=null;pending=null;}
  },{passive:true});
  window.addEventListener('blur',()=>{clear(active);active=null;pending=null;});
  if(motionQuery&&motionQuery.addEventListener)motionQuery.addEventListener('change',e=>{if(e.matches){clear(active);active=null;pending=null;}});
})();
