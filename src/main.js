import './index.css';
import { getNeonClient, isNeonConfigured, authSignIn, authSignUp, authSignOut, authUpdatePassword, authGetUser, fetchUserProfile, upsertUserProfile, fetchAllUsers, updateUserProfile, deleteUserProfile, saveUserSettings, loadUserSettings, loadSiteConfig, saveSiteConfig } from './lib/neonClient.js';
import { neonSql } from './lib/neon.js';

// ========== HIJRI ==========
function gregorianToHijri(gY,gM,gD){const jd=Math.floor(365.25*(gY+4716))+Math.floor(30.6001*(gM<3?gM+13:gM+1))+gD-1524.5;const l=Math.floor(jd-1948439.5+10632);const n=Math.floor((l-1)/10631);const r=l-10631*n+354;const j=Math.floor((10985-r)/5316)*Math.floor((50*r)/17719)+Math.floor(r/5670)*Math.floor((43*r)/15238);const rr=r-Math.floor((30-j)/15)*Math.floor((17719*j)/50)-Math.floor(j/16)*Math.floor((15238*j)/43)+29;const hm=Math.floor((24*rr)/709);const hd=rr-Math.floor((709*hm)/24);const hy=30*n+j-30;return{year:hy,month:hm,day:hd}}
const HIJRI_M=['Muharram','Safar','Rabiul Awal','Rabiul Akhir','Jumadil Awal','Jumadil Akhir','Rajab','Syakban','Ramadhan','Syawal','Dzulqa\'dah','Dzulhijjah'];

// ========== DARK MODE ==========
function applyDarkMode(isDark){
    document.documentElement.classList.toggle('dark', !!isDark);
    const ic=$('darkModeIcon'); if(ic) ic.textContent=isDark?'light_mode':'dark_mode';
    const btn=$('darkModeToggle'); if(btn) btn.title=isDark?'Light mode':'Dark mode';
}
function toggleDarkMode(){
    const cur=document.documentElement.classList.contains('dark');
    const next=!cur;
    applyDarkMode(next);
    try{ localStorage.setItem('mp_theme', next?'dark':'light'); }catch(e){}
}
window.toggleDarkMode=toggleDarkMode;
(function initDarkMode(){
    try{
        const saved=localStorage.getItem('mp_theme');
        if(saved==='dark'||saved==='light') applyDarkMode(saved==='dark');
        else if(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches) applyDarkMode(true);
    }catch(e){}
})();

// ========== UTILS ==========
const $=id=>document.getElementById(id);
const formatTime=s=>{if(!s||isNaN(s))return'0:00';const m=Math.floor(s/60);return m+':'+(Math.floor(s%60)+'').padStart(2,'0')};
const formatSize=b=>(b/1048576).toFixed(2)+' MB';
const genId=()=>crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).substr(2,9);
const toast=m=>{const t=$('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2500)};
function closeModal(id){const m=$(id);if(m)m.classList.remove('active')}
window.closeModal=closeModal;

// ========== LOCAL STORAGE ==========
const LS={
    get:(k,d)=>{try{const v=localStorage.getItem('mp_'+k);return v?JSON.parse(v):d}catch{return d}},
    set:(k,v)=>{try{localStorage.setItem('mp_'+k,JSON.stringify(v));return true}catch(e){console.warn('LocalStorage tidak bisa menyimpan (kuota penuh?):',k,e);return false}},
    del:k=>{try{localStorage.removeItem('mp_'+k)}catch(e){}}
};

// ========== STATE ==========
let currentUser=null, tracks=[], playlists=[], upacaras=[], schedules=[];
// Filter daftar library: 'audio' (musik) atau 'video'. Video bersumber dari library yang sama.
let libMediaFilter='audio';
// Jeda Adzan (tombol di menu Broadcast): ON = adzan tidak bunyi + tidak ada stop H-5 menit.
let eventAdzanMuted=false;
try{ eventAdzanMuted=LS.get('eventAdzanMuted',false)===true; }catch{}
let currentPlaylist=[], currentPlaylistIndex=-1, isPlaying=false, isPrayerTime=false, autoPlayEnabled=false, pausedPosition=0, stopAfterPlaylist=false, loopPlaylist=false, stopAfterCurrentSong=false, silencedUntil=0;
let adzanPlayedToday={};
try{ if(LS.get('adzanDay','')===new Date().toDateString()){const ap=LS.get('adzanPlayed',{})||{};if(typeof ap==='object'&&ap!==null)adzanPlayedToday=ap;} }catch{}
let schedPlayedOnce={};
try{ if(LS.get('schedOnceDay','')===new Date().toDateString()){const sp=LS.get('schedOncePlayed',{})||{};if(typeof sp==='object'&&sp!==null)schedPlayedOnce=sp;} }catch{}
let prayerTimes={}, editingId=null, editingType='', editingPlaylistIds=[];
let activeScheduleId=null, manualPauseKey=null, activeScheduleVolumePct=100;
// true saat pengguna sedang memutar lagu dari Library (playTrack/playAllTracks).
// Saat lagu berhenti, jangan lanjut ke lagu berikutnya — cukup berhenti.
let isLibraryPlaying=false;
let manualOverrideUntil=0;
let _dashTick=0;
// Boot silent: saat auto-refresh tengah malam, jangan auto-putar musik selama beberapa detik agar refresh tidak membunyikan apa pun
let _bootSilent=false,_bootTime=Date.now();
// Bacaan auto-play YouTube host hanya aktif saat perintah 'play' (bukan saat 'load'), agar tidak auto-putar sebelum admin menekan Play
let _hsWantPlay=false;
const audio=new Audio();
audio.onerror=(e)=>{
    console.error('Audio error:', audio.error, e);
    const cur = currentPlaylist[currentPlaylistIndex];
    toast('Gagal memutar audio: ' + (cur?.name || 'File'));
    isPlaying = false;
    updatePlayPauseBtn();
};
const DAY_NAMES=['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const PRAYER_NAMES=['Imsak','Subuh','Terbit','Dzuhur','Ashar','Maghrib','Isya'];
const DEFAULT_PASSWORD='12345678';
let settings={volume:70,shuffle:false,repeat:false,lat:-6.2088,lng:106.8456,timeOffset:0,prayerOffsets:{Imsak:0,Subuh:0,Terbit:0,Dzuhur:0,Ashar:0,Maghrib:0,Isya:0},adzanSubuhVolume:90,adzanUmumVolume:80,doaVolume:70,doaEnabled:false,playAfterAdzan:false,afterAdzanDelay:10,adzanSubuhTrackId:null,adzanUmumTrackId:null,doaTrackId:null,autoPlay:true,pauseMusicOnHoliday:true,customHolidays:{},ignoredHolidays:[],adzanVolumes:{Subuh:90,Dzuhur:80,Ashar:80,Maghrib:80,Isya:80},adzanTracks:{Subuh:null,Dzuhur:null,Ashar:null,Maghrib:null,Isya:null}};
const ADZAN_PRAYERS=['Subuh','Dzuhur','Ashar','Maghrib','Isya'];
// ========== MEDIA KIND (audio/video) ==========
// tracks lama tidak punya media_kind -> dianggap 'audio'.
function mediaKindOf(t){ return t&&t.media_kind==='video' ? 'video' : 'audio'; }
function isVideoTrack(t){ return mediaKindOf(t)==='video'; }
function guessMediaKindFromName(name,url){
    const s=((name||'')+' '+(url||'')).toLowerCase();
    if(/youtube\.com|youtu\.be|\.mp4|\.webm|\.mov|\.m3u8|video/.test(s)) return 'video';
    return 'audio';
}
function findAutoMatchAdzanTrack(kind){
    const pool = (tracks && tracks.length) ? tracks : [];
    if(!pool.length) return null;
    const isSubuh = kind === 'Subuh' || kind === 'subuh';
    const isDoa = kind === 'doa';
    
    if(isDoa){
        return pool.find(t => {
            const n = (t.name || '').toLowerCase();
            return (n.includes('doa') && (n.includes('adzan') || n.includes('azan') || n.includes('setelah')));
        }) || pool.find(t => (t.name || '').toLowerCase().includes('doa')) || null;
    }

    if(isSubuh){
        return pool.find(t => {
            const n = (t.name || '').toLowerCase();
            return n.includes('subuh') && (n.includes('adzan') || n.includes('azan'));
        }) || pool.find(t => (t.name || '').toLowerCase().includes('subuh')) || null;
    }

    const kLower = String(kind).toLowerCase();
    const specific = pool.find(t => {
        const n = (t.name || '').toLowerCase();
        return n.includes(kLower) && (n.includes('adzan') || n.includes('azan'));
    });
    if(specific) return specific;

    const reguler = pool.find(t => {
        const n = (t.name || '').toLowerCase();
        return (n.includes('adzan') || n.includes('azan')) && !n.includes('subuh');
    });
    if(reguler) return reguler;

    return pool.find(t => {
        const n = (t.name || '').toLowerCase();
        return n.includes('adzan') || n.includes('azan');
    }) || null;
}

function migrateAdzanSettings(){
    if(!settings.adzanVolumes||typeof settings.adzanVolumes!=='object') settings.adzanVolumes={Subuh:90,Dzuhur:80,Ashar:80,Maghrib:80,Isya:80};
    if(!settings.adzanTracks||typeof settings.adzanTracks!=='object') settings.adzanTracks={Subuh:null,Dzuhur:null,Ashar:null,Maghrib:null,Isya:null};
    // Migrasi volume lama -> per-waktu
    if(typeof settings.adzanSubuhVolume==='number'&&settings.adzanVolumes.Subuh==null) settings.adzanVolumes.Subuh=settings.adzanSubuhVolume;
    if(typeof settings.adzanUmumVolume==='number'){
        for(const p of ['Dzuhur','Ashar','Maghrib','Isya']) if(settings.adzanVolumes[p]==null||settings.adzanVolumes[p]===80) settings.adzanVolumes[p]=settings.adzanUmumVolume;
    }
    // Migrasi track lama -> per-waktu
    if(settings.adzanSubuhTrackId&&!settings.adzanTracks.Subuh) settings.adzanTracks.Subuh=settings.adzanSubuhTrackId;
    if(settings.adzanUmumTrackId){
        for(const p of ['Dzuhur','Ashar','Maghrib','Isya']) if(!settings.adzanTracks[p]) settings.adzanTracks[p]=settings.adzanUmumTrackId;
    }
    // Auto-match dari library jika masih null / belum dipilih
    for(const p of ADZAN_PRAYERS){
        if(settings.adzanVolumes[p]==null) settings.adzanVolumes[p]=p==='Subuh'?90:80;
        const curId = settings.adzanTracks[p];
        const valid = curId && tracks.length ? tracks.some(t => t.id === curId) : !!curId;
        if(!valid){
            const auto = findAutoMatchAdzanTrack(p);
            if(auto) settings.adzanTracks[p] = auto.id;
        }
    }
    const curDoa = settings.doaTrackId;
    const validDoa = curDoa && tracks.length ? tracks.some(t => t.id === curDoa) : !!curDoa;
    if(!validDoa){
        const autoDoa = findAutoMatchAdzanTrack('doa');
        if(autoDoa) settings.doaTrackId = autoDoa.id;
    }
}
function getAdzanTrackIdForPrayer(name){
    if(settings.adzanTracks&&settings.adzanTracks[name]){
        const exists = tracks.length ? tracks.some(t => t.id === settings.adzanTracks[name]) : true;
        if(exists) return settings.adzanTracks[name];
    }
    if(name==='Subuh'&&settings.adzanSubuhTrackId){
        const exists = tracks.length ? tracks.some(t => t.id === settings.adzanSubuhTrackId) : true;
        if(exists) return settings.adzanSubuhTrackId;
    }
    if(settings.adzanUmumTrackId){
        const exists = tracks.length ? tracks.some(t => t.id === settings.adzanUmumTrackId) : true;
        if(exists) return settings.adzanUmumTrackId;
    }
    const auto = findAutoMatchAdzanTrack(name);
    if(auto) return auto.id;
    return null;
}
function getAdzanVolumeForPrayer(name){
    if(settings.adzanVolumes&&typeof settings.adzanVolumes[name]==='number') return settings.adzanVolumes[name];
    if(name==='Subuh'&&typeof settings.adzanSubuhVolume==='number') return settings.adzanSubuhVolume;
    if(typeof settings.adzanUmumVolume==='number') return settings.adzanUmumVolume;
    return 80;
}

// ========== INDEXEDDB (local media blobs, unlimited) ==========
const MP_DB='musikpintar_db', MP_STORE='offline_blobs';
function openBlobDB(){return new Promise((res,rej)=>{const r=indexedDB.open(MP_DB,1);r.onupgradeneeded=e=>{if(!e.target.result.objectStoreNames.contains(MP_STORE))e.target.result.createObjectStore(MP_STORE)};r.onsuccess=e=>res(r.result);r.onerror=e=>rej(r.error)})}
async function putBlob(id,blob){const db=await openBlobDB();return new Promise((res,rej)=>{const tx=db.transaction(MP_STORE,'readwrite');tx.objectStore(MP_STORE).put(blob,id);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error)})}
async function getBlob(id){const db=await openBlobDB();return new Promise((res,rej)=>{const tx=db.transaction(MP_STORE,'readonly');const rq=tx.objectStore(MP_STORE).get(id);rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error)})}
async function deleteBlob(id){const db=await openBlobDB();return new Promise((res)=>{const tx=db.transaction(MP_STORE,'readwrite');tx.objectStore(MP_STORE).delete(id);tx.oncomplete=()=>res()})}

// ========== AUTH (Supabase Auth) ==========
async function doLogin(){
    const input=$('loginEmail').value.trim();
    const password=$('loginPassword').value;
    if(!input||!password){toast('Isi email/username & password');return}
    if(!isNeonConfigured()){toast('Neon Auth belum dikonfigurasi');return}
    try{
        let email=input;
        // Jika input bukan email (tidak ada @), cari email dari username
        if(!input.includes('@')){
            let foundEmail=null;
            if(neonSql){
                try{
                    const rows=await neonSql`SELECT email FROM users WHERE LOWER(username) = LOWER(${input}) LIMIT 1`;
                    if(rows&&rows.length>0&&rows[0].email){
                        foundEmail=rows[0].email;
                    }
                }catch(e){console.warn('neonSql lookup failed:',e)}
            }
            if(!foundEmail){
                try{
                    const sb=getNeonClient();
                    if(sb){
                        const {data:found}=await sb.from('users').select('email').ilike('username',input).single();
                        if(found&&found.email) foundEmail=found.email;
                    }
                }catch(e){}
            }
            if(!foundEmail){toast('Username tidak ditemukan');return}
            email=foundEmail;
        }
        const authData=await authSignIn(email,password);
        const profile=await fetchUserProfile(authData.user.id);
        const detectedRole=(profile&&profile.role)||authData.user.role||'user';
        if(!profile){
            await upsertUserProfile({id:authData.user.id,email,username:input,name:authData.user.name||input,role:detectedRole,storage_limit:500,force_change_password:false});
            currentUser={id:authData.user.id,email,username:input,name:authData.user.name||input,role:detectedRole,storage_limit:500,force_change_password:false};
        }else{
            currentUser={id:profile.id,email:profile.email||email,username:profile.username||input,name:profile.name,role:detectedRole,storage_limit:profile.storage_limit||0,force_change_password:profile.force_change_password};
        }
        LS.set('currentUser',currentUser);
        if(currentUser.force_change_password){showChangePasswordModal();return}
        onLoginSuccess();
    }catch(e){toast('Login gagal: '+(e.message||e))}
}
window.doLogin=doLogin;

function showChangePasswordModal(){
    toast('Anda harus mengubah password');
    $('changePasswordModal').classList.add('active');
    $('changePasswordNew').value='';
    $('changePasswordConfirm').value='';
}
window.showChangePasswordModal=showChangePasswordModal;

async function doChangePassword(){
    const newP=$('changePasswordNew').value;
    const confirmP=$('changePasswordConfirm').value;
    if(!newP||!confirmP){toast('Semua field wajib diisi');return}
    if(newP.length<6){toast('Password minimal 6 karakter');return}
    if(newP!==confirmP){toast('Password baru tidak cocok');return}
    try{
        await authUpdatePassword(newP);
        await updateUserProfile(currentUser.id,{force_change_password:false});
        currentUser.force_change_password=false;
        LS.set('currentUser',currentUser);
        closeModal('changePasswordModal');
        toast('Password berhasil diubah');
        onLoginSuccess();
    }catch(e){toast('Gagal: '+e.message)}
}
window.doChangePassword=doChangePassword;

function onLoginSuccess(){
    $('loginPage').style.display='none';
    $('appPage').style.display='';
    document.querySelector('.sidebar').style.display='';
    document.querySelector('.main-content header').style.display='';
    updateUI();
    syncData().then(()=>{
        loadSettingsUI();renderTracks();renderPlaylists();renderUpacaras();try{renderBcAdzanBtn();}catch{}renderSchedules();renderPrayerGrid();renderDashboard();
        showPage('dashboard');
    });
    toast('Selamat datang, '+currentUser.name);
}

async function logout(){
    if(isDesktopMode){
        if(!confirm('Matikan aplikasi Musik Pintar sepenuhnya?\n(Musik & jadwal otomatis akan berhenti hingga aplikasi dibuka kembali)')) return;
        try{ audio.pause(); }catch{}
        if(window.electronAPI?.shutdownApp){
            await window.electronAPI.shutdownApp();
        }
        return;
    }
    try{bcStopAdminRealtime()}catch(e){}
    try{hsStopHostSession()}catch(e){}
    currentUser=null;LS.del('currentUser');
    if(isNeonConfigured())await authSignOut();
    $('appPage').style.display='none';
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    $('loginPage').style.display='';
    document.querySelector('.sidebar').style.display='none';
    document.querySelector('.main-content header').style.display='none';
    audio.pause();isPlaying=false;
    try{stopEventVideo();}catch{}
    try{closeVideoModal();}catch{}
    try{BC.playlists=[];BC.activePl=null;BC.plLoaded=false;BC.playing=null;BC.sel.clear()}catch{}
}
window.logout=logout;

function updateUI(){
    if(!currentUser)return;
    $('sidebarUserName').textContent=currentUser.name||currentUser.email||'User';
    $('sidebarUserRole').textContent=isDesktopMode?'Database Lokal':(currentUser.role==='admin'?'Administrator':'User');
    $('sidebarAvatar').textContent=(currentUser.name||currentUser.email||'U').substring(0,2).toUpperCase();
    $('navAdmin').style.display=(!isDesktopMode&&currentUser.role==='admin')?'':'none';
    if($('navBroadcast'))$('navBroadcast').style.display=isDesktopMode?'none':'';
    const eb=$('editDesktopNameBtn');
    if(eb){eb.classList.toggle('hidden',!isDesktopMode);eb.classList.toggle('inline-flex',isDesktopMode);}
    if($('onlineUrlCard'))$('onlineUrlCard').style.display=isDesktopMode?'none':'';
    const otb=$('libTabOnlineBtn');
    if(otb&&isDesktopMode)otb.innerHTML='<span class="material-symbols-outlined text-[15px]">drive_file_move</span><span>Google Drive</span>';
}
function openRenameDesktopModal(){
    if(!isDesktopMode||!currentUser)return;
    const inp=$('renameDesktopInput');
    if(inp){inp.value=currentUser.name||'';setTimeout(()=>inp.focus(),50);}
    $('renameDesktopModal')?.classList.add('active');
}
window.openRenameDesktopModal=openRenameDesktopModal;
function saveDesktopName(){
    const val=($('renameDesktopInput')?.value||'').trim();
    if(!val){toast('Nama tidak boleh kosong');return;}
    currentUser.name=val;
    LS.set('currentUser',currentUser);
    try{ saveDesktopDiskDb(); }catch{}
    updateUI();
    updateClock();
    closeModal('renameDesktopModal');
    toast('Nama profil diubah menjadi: '+val);
}
window.saveDesktopName=saveDesktopName;

// ========== DATA SYNC ==========
async function syncData(){
    if(!currentUser)return;
    if(isNeonConfigured()){
        try{
            const sb=getNeonClient();
            const uid=currentUser.id;
            const [t,p,u,s]=await Promise.all([
                sb.from('tracks').select('*').or(`owner.eq.${uid},owner.eq.shared,type.eq.gdrive`),
                sb.from('playlists').select('*').eq('owner',uid),
                sb.from('upacaras').select('*').eq('owner',uid),
                sb.from('schedules').select('*').eq('owner',uid)
            ]);
            tracks=t.data||[];playlists=p.data||[];upacaras=u.data||[];schedules=s.data||[];
            if((!tracks||tracks.length===0)&&neonSql){
                try{
                    const [ft,fp,fu,fs_rows]=await Promise.all([
                        neonSql`SELECT * FROM tracks WHERE owner = ${uid} OR owner = 'shared' OR type = 'gdrive'`,
                        neonSql`SELECT * FROM playlists WHERE owner = ${uid}`,
                        neonSql`SELECT * FROM upacaras WHERE owner = ${uid}`,
                        neonSql`SELECT * FROM schedules WHERE owner = ${uid}`
                    ]);
                    if(ft&&ft.length) tracks=ft;
                    if(fp&&fp.length) playlists=fp;
                    if(fu&&fu.length) upacaras=fu;
                    if(fs_rows&&fs_rows.length) schedules=fs_rows;
                }catch(err){console.warn('Fallback syncData neonSql failed:',err)}
            }
        }catch(e){
            console.error('Sync error:',e);
            if(neonSql){
                try{
                    const uid=currentUser.id;
                    const [ft,fp,fu,fs_rows]=await Promise.all([
                        neonSql`SELECT * FROM tracks WHERE owner = ${uid} OR type = 'gdrive'`,
                        neonSql`SELECT * FROM playlists WHERE owner = ${uid}`,
                        neonSql`SELECT * FROM upacaras WHERE owner = ${uid}`,
                        neonSql`SELECT * FROM schedules WHERE owner = ${uid}`
                    ]);
                    tracks=ft||[];playlists=fp||[];upacaras=fu||[];schedules=fs_rows||[];
                }catch(err){}
            }
        }
        // Pengaturan dimuat TERPISAH agar tetap ter-load walau salah satu tabel error
        try{
            const dbSettings=await loadUserSettings(currentUser.id);
            if(dbSettings&&Object.keys(dbSettings).length)settings={...settings,...dbSettings};
        }catch(e){console.error('Settings load error:',e)}
        // Lokasi sholat: satu untuk semua device (site_config id=1) — override per-user
        try{
            const site=await loadSiteConfig();
            if(site){
                // Cegah timpa lokasi yang baru saja disimpan user jika site_config belum ter-update (penyebab "lokasi selalu berubah")
                let shouldOverride=true;
                try{
                    const saved=LS.get('site_loc_saved',null);
                    if(saved && typeof saved.lat==='number' && typeof saved.lng==='number' && Date.now()- (saved.t||0) < 300000){
                        if(Math.abs(saved.lat - site.lat)>0.0001 || Math.abs(saved.lng - site.lng)>0.0001){
                            shouldOverride=false;
                            // coba push lagi lokasi yang baru disimpan
                            saveSiteLocationNow().catch(()=>{});
                        }
                    }
                }catch(e){}
                if(shouldOverride){
                    if(typeof site.lat==='number'&&typeof site.lng==='number'){settings.lat=site.lat; settings.lng=site.lng;}
                    if(typeof site.time_offset==='number')settings.timeOffset=site.time_offset;
                    if(site.prayer_offsets&&typeof site.prayer_offsets==='object')settings.prayerOffsets={...settings.prayerOffsets,...site.prayer_offsets};
                }
            }
        }catch(e){console.error('Site config load error:',e)}
        try{ migrateAdzanSettings(); }catch(e){}
        // Simpan ke cache lokal & hitung ulang jadwal sholat dengan lokasi final
        try{ LS.set('settings_'+currentUser.id,settings); }catch{}
        try{ prayerTimes=calcPrayerTimes(settings.lat,settings.lng); }catch{}
        try{ refreshLocationDisplays(); }catch(e){}
        for(const t of tracks){
            if(t.type==='gdrive'){t.src=normalizeGdrive(t.src);continue}
            if(t.type==='offline'){
                t.src='';
                const b=await getBlob(t.id);
                if(b){t.src=URL.createObjectURL(b);t._localAvailable=true}
                else{t._localAvailable=false}
            }
        }
        try{ migrateAdzanSettings(); }catch(e){}
        populateAdzanSelectors();
        await updateAdzanAvailability();
        ensureTrackDurations();
    }else{
        if(isDesktopMode){
            try{
                const res=await fetch('/api/local-db',{cache:'no-store'});
                if(res.ok){
                    const diskDb=await res.json();
                    const hasDiskData=diskDb&&(Array.isArray(diskDb.tracks)||Array.isArray(diskDb.schedules)||diskDb.settings);
                    const lsEmpty=LS.get('tracks_'+currentUser.id,[]).length===0&&LS.get('schedules_'+currentUser.id,[]).length===0;
                    const newerSeed=(diskDb?.seedVersion||0)>LS.get('localDbSeedVersion',0);
                    if(hasDiskData&&(lsEmpty||newerSeed)){
                        if(diskDb.currentUser?.name){currentUser.name=diskDb.currentUser.name;LS.set('currentUser',currentUser);}
                        if(Array.isArray(diskDb.tracks))LS.set('tracks_'+currentUser.id,diskDb.tracks);
                        if(Array.isArray(diskDb.playlists))LS.set('playlists_'+currentUser.id,diskDb.playlists);
                        if(Array.isArray(diskDb.upacaras))LS.set('upacaras_'+currentUser.id,diskDb.upacaras);
                        if(Array.isArray(diskDb.schedules))LS.set('schedules_'+currentUser.id,diskDb.schedules);
                        if(diskDb.settings)LS.set('settings_'+currentUser.id,diskDb.settings);
                        if(diskDb.locationName)LS.set('locationName',diskDb.locationName);
                        if(diskDb.site_loc_name)LS.set('site_loc_name',diskDb.site_loc_name);
                        if(diskDb.site_loc_saved)LS.set('site_loc_saved',diskDb.site_loc_saved);
                        if(diskDb.seedVersion)LS.set('localDbSeedVersion',diskDb.seedVersion);
                        try{updateUI();}catch{}
                    }
                }
            }catch(e){console.warn('Gagal membaca local-db.json:',e);}
        }
        tracks=LS.get('tracks_'+currentUser.id,[]);
        playlists=LS.get('playlists_'+currentUser.id,[]);
        upacaras=LS.get('upacaras_'+currentUser.id,[]);
        schedules=LS.get('schedules_'+currentUser.id,[]);
        for(const t of tracks){if(t.type==='gdrive'){t.src=normalizeGdrive(t.src)}else if(t.type==='offline'&&(!t.src||t.src==='')){const b=await getBlob(t.id);if(b){t.src=URL.createObjectURL(b);t._localAvailable=true}else{t._localAvailable=false}}}
        settings=LS.get('settings_'+currentUser.id,settings);
        try{ migrateAdzanSettings(); }catch(e){}
        try{ refreshLocationDisplays(); }catch(e){}
        if(!LS.get('site_loc_saved', null)){
            detectLocationByIP().catch(()=>{});
        }
        await updateAdzanAvailability();
        ensureTrackDurations();
        if(isDesktopMode&&(tracks.length>0||schedules.length>0)){
            try{ saveDesktopDiskDb(); }catch{}
        }
    }
    // Saklar Putar Otomatis disimpan di pengaturan (tersimpan ke database), default AKTIF
    autoPlayEnabled=settings.autoPlay!==false;
}
let _saveTimer=null;
let _diskSaveTimer=null;
function saveDesktopDiskDb(){
    if(!isDesktopMode||!currentUser)return;
    if(_diskSaveTimer)clearTimeout(_diskSaveTimer);
    _diskSaveTimer=setTimeout(async()=>{
        try{
            const safeTracks=tracks.map(t=>t.type==='offline'&&t.src&&t.src.startsWith('blob:')?{...t,src:'',_localAvailable:undefined}:t);
            const payload={
                seedVersion:LS.get('localDbSeedVersion',1),
                updatedAt:Date.now(),
                currentUser:{id:currentUser.id,name:currentUser.name,username:currentUser.username,role:currentUser.role},
                tracks:safeTracks,
                playlists,
                upacaras,
                schedules,
                settings,
                locationName:LS.get('locationName',''),
                site_loc_name:LS.get('site_loc_name',''),
                site_loc_saved:LS.get('site_loc_saved',null)
            };
            await fetch('/api/local-db',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        }catch(e){console.warn('Gagal menyimpan local-db.json:',e);}
    },300);
}
function saveLocal(){
    if(!currentUser)return;
    LS.set('settings_'+currentUser.id,settings);
    if(isNeonConfigured()){
        if(_saveTimer)clearTimeout(_saveTimer);
        _saveTimer=setTimeout(async()=>{
            await Promise.allSettled([saveUserSettingsNow(), saveSiteLocationNow(), syncAllToSupabase()]);
        },500);
        return;
    }
    const safeTracks=tracks.map(t=>t.type==='offline'&&t.src&&t.src.startsWith('blob:')?{...t,src:'',_localAvailable:undefined}:t);
    LS.set('tracks_'+currentUser.id,safeTracks);
    LS.set('playlists_'+currentUser.id,playlists);
    LS.set('upacaras_'+currentUser.id,upacaras);
    LS.set('schedules_'+currentUser.id,schedules);
    if(isDesktopMode)saveDesktopDiskDb();
}
// Tampilkan lokasi di berbagai tempat (topbar, dashboard jam digital, halaman Sholat)
function refreshLocationDisplays(){
    const lat=settings.lat, lng=settings.lng;
    const coord=`${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
    const place=LS.get('locationName','')||LS.get('site_loc_name','');
    const displayName=place||coord;
    const isDefault=Math.abs(lat+6.2088)<0.01 && Math.abs(lng-106.8456)<0.01;
    const label=place|| (isDefault?'Jakarta (default)':coord);
    const cc=$('dashDigitalCoords'); if(cc) cc.textContent=coord;
    const dl=$('dashDigitalLocation'); if(dl) dl.textContent=label;
    const tl=$('topbarLocationText'); if(tl) tl.textContent=label;
    const ls=$('locationStatus'); if(ls) ls.textContent='Lokasi: '+label+' • '+coord;
}
// Simpan pengaturan user ke database SEKARANG (tanpa debounce), hasilnya true/false.
// Read-modify-write agar tidak menimpa pengaturan yang baru di-save dari device lain.
async function saveUserSettingsNow(){
    if(!currentUser||!isNeonConfigured())return true;
    if(_saveTimer){clearTimeout(_saveTimer);_saveTimer=null}
    try{
        let toSave=settings;
        try{
            const existing=await loadUserSettings(currentUser.id);
            if(existing&&typeof existing==='object') toSave={...existing, ...settings};
        }catch{}
        const ok=await saveUserSettings(currentUser.id,toSave);
        if(!ok)console.error('Settings sync gagal (cek kolom users.settings / RLS)');
        return !!ok;
    }catch(e){console.error('Settings sync error:',e);return false}
}
async function saveSiteLocationNow(){
    if(!isNeonConfigured())return true;
    try{
        const ok=await saveSiteConfig({ lat:settings.lat, lng:settings.lng, time_offset:settings.timeOffset, prayer_offsets:settings.prayerOffsets, updated_by: currentUser?.id||null });
        if(!ok){ console.warn('Site config sync gagal'); toast('Gagal simpan lokasi global — cek sql/site_config.sql & RLS'); }
        else{ try{ LS.set('site_loc_saved',{lat:settings.lat,lng:settings.lng,t:Date.now()}); }catch(e){} }
        return !!ok;
    }catch(e){console.warn('Site config sync error:',e);toast('Gagal simpan lokasi global');return false}
}
// Sinkronkan penuh: semua data milik user ini (tracks/playlists/upacaras/schedules)
// di-upsert ke database + hapus baris DB yang tidak lagi ada di lokal.
async function syncAllToSupabase(){
    if(!currentUser||!isNeonConfigured())return;
    try{
        const sb=getNeonClient();
        const uid=currentUser.id;
        const owned=id=>!id||id===uid;
        const mkTracks=tracks.filter(t=>owned(t.owner)).map(t=>({id:t.id,name:t.name,type:t.type,src:t.type==='offline'?'':(t.src||''),duration:t.duration||0,size:t.size||'',volume:typeof t.volume==='number'?t.volume:100,media_kind:mediaKindOf(t),owner:uid}));
        const mkPlaylists=playlists.filter(p=>p.owner===uid).map(p=>({id:p.id,name:p.name,track_ids:p.track_ids||[],owner:uid}));
        const mkUpacaras=upacaras.filter(u=>u.owner===uid).map(u=>({id:u.id,name:u.name,track_ids:u.track_ids||[],play_once:u.play_once!==false,owner:uid}));
        const mkSchedules=schedules.filter(x=>x.owner===uid).map(x=>({id:x.id,title:x.title,start_time:x.start_time,end_time:x.end_time,days:x.days||[],source_type:x.source_type,source_id:x.source_id,loop:x.loop??true,volume:typeof x.volume==='number'?x.volume:100,enabled:x.enabled!==false,owner:uid}));
        if(mkTracks.length)await sb.from('tracks').upsert(mkTracks,{onConflict:'id'});
        if(mkPlaylists.length)await sb.from('playlists').upsert(mkPlaylists,{onConflict:'id'});
        if(mkUpacaras.length)await sb.from('upacaras').upsert(mkUpacaras,{onConflict:'id'});
        if(mkSchedules.length)await sb.from('schedules').upsert(mkSchedules,{onConflict:'id'});
        // Hapus baris DB milik user yang sudah tidak ada di lokal (sinkron penuh dua arah)
        const defs=[['tracks',mkTracks],['playlists',mkPlaylists],['upacaras',mkUpacaras],['schedules',mkSchedules]];
        for(const[table,rows]of defs){
            let ids=rows.map(r=>r.id);
            let data=null;
            try{ ({data}=await sb.from(table).select('id').eq('owner',uid)); }catch(e){ continue; }
            const stale=(data||[]).filter(d=>!ids.includes(d.id)).map(d=>d.id);
            if(stale.length){ try{ await sb.from(table).delete().in('id',stale); }catch(e){} }
        }
    }catch(e){console.error('syncAllToSupabase error:',e)}
}

// ========== SETTINGS ==========
function saveSettings(){
    settings.timeOffset=parseInt($('timeOffset')?.value)||0;
    if($('latInput')&&$('lngInput')){
        const la=parseFloat($('latInput').value),ln=parseFloat($('lngInput').value);
        if(!isNaN(la)&&!isNaN(ln)){
            const changed=Math.abs(settings.lat-la)>0.00001 || Math.abs(settings.lng-ln)>0.00001;
            settings.lat=la;settings.lng=ln;
            if(changed) try{ LS.set('site_loc_saved',{lat:la,lng:ln,t:Date.now()}); }catch(e){}
            prayerTimes=calcPrayerTimes(la,ln);renderPrayerGrid();updateCountdown(new Date()); refreshLocationDisplays();
        }
    }
    // --- Adzan per waktu (5 waktu) dari Library ---
    if(!settings.adzanVolumes) settings.adzanVolumes={}; if(!settings.adzanTracks) settings.adzanTracks={};
    for(const p of ADZAN_PRAYERS){
        const v=volValue('adzan_'+p);
        if(!isNaN(v)) settings.adzanVolumes[p]=Math.max(0,Math.min(100,Math.round(v)));
        const sel=$('adzanTrack_'+p);
        if(sel) settings.adzanTracks[p]=sel.value||null;
    }
    // sinkronisasi ke field lama agar tidak rusak jika dibuka di versi lama
    settings.adzanSubuhVolume=settings.adzanVolumes.Subuh;
    settings.adzanUmumVolume=settings.adzanVolumes.Dzuhur;
    settings.adzanSubuhTrackId=settings.adzanTracks.Subuh||null;
    settings.adzanUmumTrackId=settings.adzanTracks.Dzuhur||settings.adzanTracks.Ashar||settings.adzanTracks.Maghrib||settings.adzanTracks.Isya||null;
    // fallback baca field lama jika UI lama masih ada (backward compat)
    const legacySubVol=$('adsub_n')?volValue('adsub'):null; if(legacySubVol!=null&&$('adzanTrack_Subuh')==null) settings.adzanVolumes.Subuh=legacySubVol;
    const legacyUmumVol=$('adumum_n')?volValue('adumum'):null; if(legacyUmumVol!=null&&$('adzanTrack_Dzuhur')==null) for(const p of ['Dzuhur','Ashar','Maghrib','Isya']) settings.adzanVolumes[p]=legacyUmumVol;
    const legacySubTrack=$('adzanSubuhTrack')?.value; if(legacySubTrack&&!settings.adzanTracks.Subuh) settings.adzanTracks.Subuh=legacySubTrack;
    const legacyUmumTrack=$('adzanUmumTrack')?.value; if(legacyUmumTrack) for(const p of ['Dzuhur','Ashar','Maghrib','Isya']) if(!settings.adzanTracks[p]) settings.adzanTracks[p]=legacyUmumTrack;
    settings.doaVolume=volValue('doavol');
    settings.doaEnabled=$('doaEnabled')?.checked||false;
    settings.playAfterAdzan=$('playAfterAdzan')?.checked||false;
    settings.afterAdzanDelay=Math.max(0,parseInt($('afterAdzanDelay')?.value)||0);
    settings.doaTrackId=$('doaTrack')?.value||null;
    if($('doaEnabledLabel'))$('doaEnabledLabel').textContent=settings.doaEnabled?'Aktif':'Nonaktif';
    if($('playAfterAdzanLabel'))$('playAfterAdzanLabel').textContent=settings.playAfterAdzan?'Aktif':'Nonaktif';
    updateAdzanStatus();
    saveLocal();
}
// Tombol "Simpan Pengaturan Jadwal Sholat": beri indikator Menyimpan... -> ✓ Tersimpan / Gagal
async function saveSholatSettings(btn){
    const lbl=btn.querySelector('span');const old='Simpan Pengaturan Jadwal Sholat';
    btn.disabled=true;if(lbl)lbl.textContent='Menyimpan...';
    try{saveSettings()}catch(e){console.error('Save settings error:',e)}
    try{ refreshLocationDisplays(); }catch(e){}
    const [dbOk, siteOk]=await Promise.all([saveUserSettingsNow(), saveSiteLocationNow()]);
    btn.disabled=false;
    const st=$('sholatSaveStatus');
    const allOk=dbOk&&siteOk;
    if(allOk){
        if(lbl)lbl.textContent='✓ Tersimpan';
        setTimeout(()=>{if(btn.isConnected&&lbl)lbl.textContent=old},2000);
        if(st){st.classList.remove('hidden');st.style.color='#16a34a';st.textContent=(isNeonConfigured()?'Tersimpan ke database • ':'Tersimpan di perangkat ini • ')+new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}
        toast('Pengaturan jadwal sholat tersimpan — lokasi berlaku untuk semua device');
    }else if(dbOk){
        if(lbl)lbl.textContent='✓ Tersimpan (lokasi global gagal)';
        setTimeout(()=>{if(btn.isConnected&&lbl)lbl.textContent=old},2500);
        if(st){st.classList.remove('hidden');st.style.color='#d97706';st.textContent='Tersimpan ke akun, tapi lokasi global GAGAL — jalankan sql/site_config.sql di Supabase'}
        toast('Tersimpan, tapi lokasi global gagal');
    }else{
        if(lbl)lbl.textContent='Gagal simpan';
        btn.style.background='#ef4444';
        setTimeout(()=>{if(btn.isConnected){if(lbl)lbl.textContent=old;btn.style.background='#50C878'}},2500);
        if(st){st.classList.remove('hidden');st.style.color='#ef4444';st.textContent='Tersimpan lokal, tapi GAGAL ke database — cek koneksi / kolom users.settings'}
        toast('Tersimpan lokal, GAGAL ke database');
    }
}
window.saveSholatSettings=saveSholatSettings;
function loadSettingsUI(){
    if($('latInput'))$('latInput').value=settings.lat;
    if($('lngInput'))$('lngInput').value=settings.lng;
    if($('timeOffset'))$('timeOffset').value=settings.timeOffset;
    try{ migrateAdzanSettings(); }catch(e){}
    for(const p of ADZAN_PRAYERS) volSetValue('adzan_'+p, getAdzanVolumeForPrayer(p));
    // legacy fallback
    volSetValue('adsub',settings.adzanSubuhVolume);volSetValue('adumum',settings.adzanUmumVolume);
    volSetValue('doavol',settings.doaVolume);
    if($('masterVolume'))$('masterVolume').value=settings.volume;
    if($('doaEnabled'))$('doaEnabled').checked=settings.doaEnabled;
    if($('doaEnabledLabel'))$('doaEnabledLabel').textContent=settings.doaEnabled?'Aktif':'Nonaktif';
    if($('playAfterAdzan'))$('playAfterAdzan').checked=settings.playAfterAdzan;
    if($('playAfterAdzanLabel'))$('playAfterAdzanLabel').textContent=settings.playAfterAdzan?'Aktif':'Nonaktif';
    if($('afterAdzanDelay'))$('afterAdzanDelay').value=settings.afterAdzanDelay;
    if($('pauseHolidayToggle'))$('pauseHolidayToggle').checked=settings.pauseMusicOnHoliday!==false;
    populateAdzanSelectors();
    updateShuffleRepeatBtn();
}
function populateAdzanSelectors(){
    try{ migrateAdzanSettings(); }catch(e){}
    const ut=getUserAudios();
    const opts='<option value="">— pilih dari library —</option>'+ut.map(t=>`<option value="${t.id}">${t.name}${t.type==='online'?' (Online)':''}${t.type==='gdrive'?' (GDrive)':''}</option>`).join('');
    for(const p of ADZAN_PRAYERS){
        const el=$('adzanTrack_'+p); if(!el) continue;
        const sel=getAdzanTrackIdForPrayer(p);
        el.innerHTML=opts; if(sel) el.value=sel;
    }
    // legacy selectors (jika masih ada di HTML lama)
    const legacyMap=[['adzanSubuhTrack',settings.adzanSubuhTrackId],['adzanUmumTrack',settings.adzanUmumTrackId],['doaTrack',settings.doaTrackId]];
    for(const[id,sel]of legacyMap){const el=$(id);if(!el)continue;el.innerHTML=opts;if(sel)el.value=sel;}
    // doa track
    const doaEl=$('doaTrack');
    if(doaEl){
        const selDoa=getAdzanTrackId('doa');
        doaEl.innerHTML=opts;
        if(selDoa) doaEl.value=selDoa;
    }
    updateAdzanStatus();
}
function toggleShuffle(){settings.shuffle=!settings.shuffle;updateShuffleRepeatBtn();saveLocal()}
window.toggleShuffle=toggleShuffle;
function toggleRepeat(){settings.repeat=!settings.repeat;updateShuffleRepeatBtn();saveLocal()}
window.toggleRepeat=toggleRepeat;
function updateShuffleRepeatBtn(){
    const sb=$('shuffleBtn'),rb=$('repeatBtn');
    if(sb)sb.style.background=settings.shuffle?'#50C878':'';
    if(sb)sb.style.color=settings.shuffle?'#fff':'';
    if(rb)rb.style.background=settings.repeat?'#50C878':'';
    if(rb)rb.style.color=settings.repeat?'#fff':'';
}

// ========== NAVIGATION ==========
function showPage(page){
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('nav-active'));
    const el=$('page-'+page);if(el)el.classList.add('active');
    const nav=document.querySelector(`.nav-item[data-page="${page}"]`);if(nav)nav.classList.add('nav-active');
    // Topbar titik lokasi hanya tampil di Dashboard
    const tlb=$('topbarLocation'); if(tlb){ if(page==='dashboard'){ tlb.classList.remove('hidden'); tlb.classList.add('flex'); } else { tlb.classList.add('hidden'); tlb.classList.remove('flex'); } }
    if(page==='library')renderTracks();
    if(page==='playlist')renderPlaylists();
    if(page==='upacara'){try{activeUpacaraId=null;}catch{}renderUpacaras();}
    if(page==='jadwal')renderSchedules();
    if(page==='kalender')renderCalendar();
    if(page==='broadcast'){populateBcSelectors();bcEnsureAdminRealtime();renderBcAdzanBtn();}
    if(page==='sholat'){
        try{ migrateAdzanSettings(); }catch(e){}
        populateAdzanSelectors();
        renderPrayerGrid();
        updateAdzanStatus();
    }
    if(page==='admin')renderAdmin();
    if(page==='dashboard'){ renderDashboard(); refreshLocationDisplays(); }
    toggleMobileMenu(false); // tutup drawer di mobile setelah pindah halaman
}
window.showPage=showPage;
document.querySelectorAll('.nav-item').forEach(item=>{item.addEventListener('click',e=>{e.preventDefault();showPage(item.getAttribute('data-page'))})});
// ========== MENU MOBILE (hamburger -> drawer sidebar) ==========
window.toggleMobileMenu=open=>{
    const sb=document.querySelector('.sidebar'),bd=$('sidebarBackdrop');
    if(!sb)return;
    const willOpen=typeof open==='boolean'?open:!sb.classList.contains('open');
    sb.classList.toggle('open',willOpen);
    if(bd)bd.classList.toggle('show',willOpen);
};

// ========== CLOCK ==========
let _lastClockDay = new Date().toDateString();
function updateClock(){
    const now=new Date();
    const dayStr=now.toDateString();
    if(dayStr!==_lastClockDay){
        _lastClockDay=dayStr;
        adzanPlayedToday={};schedPlayedOnce={};manualPauseKey=null;silencedUntil=0;
        try{LS.set('adzanDay',dayStr);LS.set('adzanPlayed',adzanPlayedToday);LS.set('schedOnceDay',dayStr);LS.set('schedOncePlayed',schedPlayedOnce);}catch{}
    }
    const hh=String(now.getHours()).padStart(2,'0'), mm=String(now.getMinutes()).padStart(2,'0'), ss=String(now.getSeconds()).padStart(2,'0');
    // Top panel jam sudah dihapus per permintaan user (17.42.47 Sel, 1 Sep) — biarkan jika elemen masih ada (backward compat)
    const hc=$('headerClock');if(hc)hc.innerHTML=`${hh}:${mm}<span style="font-size:0.7em;opacity:0.6">.${ss}</span>`;
    const hd=$('headerDate');if(hd)hd.textContent=now.toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short'});
    const dd=$('dashDate');if(dd)dd.textContent=now.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    // Jam digital card di dashboard — format 17:41.25 detik kecil
    const ddc=$('dashDigitalClock'); if(ddc) ddc.innerHTML=`${hh}:${mm}<span style="font-size:0.55em;opacity:0.65;font-weight:400;vertical-align:super;margin-left:2px">.${ss}</span>`;
    const ddd=$('dashDigitalDate'); if(ddd) ddd.textContent=now.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    const ddh=$('dashDigitalHijri'); if(ddh){ const hd2=gregorianToHijri(now.getFullYear(),now.getMonth()+1,now.getDate()); ddh.textContent=`${hd2.day} ${HIJRI_M[hd2.month-1]} ${hd2.year} H`; }
    const h=now.getHours();let g='Selamat Datang';if(h>=4&&h<12)g='Selamat Pagi';else if(h>=12&&h<17)g='Selamat Siang';else if(h>=17&&h<20)g='Selamat Sore';else g='Selamat Malam';
    const gt=$('greetingText');if(gt)gt.textContent=`${g}, ${currentUser?.name||''}`;
    const hi=$('hijriDate');if(hi){const hd2=gregorianToHijri(now.getFullYear(),now.getMonth()+1,now.getDate());hi.textContent=`${hd2.day} ${HIJRI_M[hd2.month-1]} ${hd2.year} H`;}
    const ct=$('connectionText');if(ct)ct.textContent=isDesktopMode?'Database Lokal':(navigator.onLine?'Online':'Offline');
    const cb=$('connectionBadge');if(cb){const ic=cb.querySelector('.material-symbols-outlined');if(ic)ic.textContent=isDesktopMode?'storage':(navigator.onLine?'cloud_done':'cloud_off');}
    checkAutoPlay(now);
    enforceScheduleWindows(now);
    checkPrayerTime(now);
    updateCountdown(now);
    // Refresh kartu jadwal aktif di dashboard tiap ~15 detik agar status ikon/waktu terkini
    _dashTick++;if(_dashTick%15===0&&$('page-dashboard')?.classList.contains('active')){
        const ad=$('activeSchedulesDash');
        const dragging=document.activeElement&&document.activeElement.type==='range'&&ad&&ad.contains(document.activeElement);
        if(!dragging)renderDashboard();
    }
}

// ========== PRAYER TIMES (Aladhan API Method 20 - Kemenag RI + Astronomical Fallback) ==========
let _apiPrayerCache = {};
let _lastPrayerFetchDate = '';
let _prayerApiStatus = 'Menghitung astronomis Kemenag...';

function toRad(deg){return (deg * Math.PI)/180;}
function toDeg(rad){return (rad * 180)/Math.PI;}

function calcPrayTimesAstronomical(date, lat, lng, timezone){
    if(typeof timezone !== 'number'){
        timezone = lng < 110 ? 7 : (lng < 120 ? 8 : 9); // WIB = 7, WITA = 8, WIT = 9
    }
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();

    let Y = year, M = month, D = day;
    if(M <= 2){ Y -= 1; M += 12; }
    const A = Math.floor(Y / 100);
    const B = 2 - A + Math.floor(A / 4);
    const JD = Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + D + B - 1524.5;

    const d = JD - 2451545.0;
    const g = (357.529 + 0.98560028 * d) % 360;
    const q = (280.459 + 0.98564736 * d) % 360;
    const L = (q + 1.915 * Math.sin(toRad(g)) + 0.020 * Math.sin(toRad(2 * g))) % 360;
    const e = 23.439 - 0.00000036 * d;

    let RA = toDeg(Math.atan2(Math.cos(toRad(e)) * Math.sin(toRad(L)), Math.cos(toRad(L)))) / 15;
    if(RA < 0) RA += 24;
    const decl = toDeg(Math.asin(Math.sin(toRad(e)) * Math.sin(toRad(L))));
    const EqT = q / 15 - RA;

    const noon = 12 + timezone - lng / 15 - EqT;

    function sunAngleTime(angle, direction){
        const val = (Math.sin(toRad(angle)) - Math.sin(toRad(lat)) * Math.sin(toRad(decl))) /
                    (Math.cos(toRad(lat)) * Math.cos(toRad(decl)));
        if(val > 1 || val < -1) return null;
        const hourAngle = toDeg(Math.acos(val)) / 15;
        return direction === 'ccw' ? noon - hourAngle : noon + hourAngle;
    }

    function asrTime(){
        const alt = toDeg(Math.atan(1 / (1 + Math.tan(toRad(Math.abs(lat - decl))))));
        return sunAngleTime(alt, 'cw');
    }

    // Parameter Resmi Kemenag RI:
    // Subuh: -20 derajat
    // Isya: -18 derajat
    // Terbit/Maghrib: -0.833 derajat (refraksi matahari terbit/terbenam)
    const fajrHours = sunAngleTime(-20, 'ccw');
    const sunriseHours = sunAngleTime(-0.833, 'ccw');
    const dhuhrHours = noon;
    const asrHours = asrTime();
    const maghribHours = sunAngleTime(-0.833, 'cw');
    const ishaHours = sunAngleTime(-18, 'cw');

    function fmt(hours){
        if(hours == null) return '--:--';
        const totalMin = Math.round(hours * 60);
        const h = (Math.floor(totalMin / 60) + 24) % 24;
        const m = (totalMin % 60 + 60) % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }

    const imsakMin = Math.round(fajrHours * 60) - 10;
    const imsakH = (Math.floor(imsakMin / 60) + 24) % 24;
    const imsakM = (imsakMin % 60 + 60) % 60;

    return {
        Imsak: `${String(imsakH).padStart(2, '0')}:${String(imsakM).padStart(2, '0')}`,
        Subuh: fmt(fajrHours),
        Terbit: fmt(sunriseHours),
        Dzuhur: fmt(dhuhrHours),
        Ashar: fmt(asrHours),
        Maghrib: fmt(maghribHours),
        Isya: fmt(ishaHours)
    };
}

// Fetch official Aladhan API (Method 20: Kemenag RI) dengan auto cache harian
async function fetchOfficialPrayerTimes(lat, lng, force = false){
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const cacheKey = `mp_aladhan_${Number(lat).toFixed(3)}_${Number(lng).toFixed(3)}_${today}`;
    if(!force){
        const cached = LS.get(cacheKey, null);
        if(cached && cached.Subuh){
            _apiPrayerCache = cached;
            _prayerApiStatus = 'Kemenag RI (Aladhan Cache)';
            return cached;
        }
    }
    try{
        const ts = Math.floor(now.getTime() / 1000);
        const res = await fetch(`https://api.aladhan.com/v1/timings/${ts}?latitude=${lat}&longitude=${lng}&method=20`);
        const json = await res.json();
        if(json?.data?.timings){
            const raw = json.data.timings;
            const clean = (t) => t ? t.split(' ')[0].slice(0, 5) : null;
            const mapped = {
                Imsak: clean(raw.Imsak),
                Subuh: clean(raw.Fajr),
                Terbit: clean(raw.Sunrise),
                Dzuhur: clean(raw.Dhuhr),
                Ashar: clean(raw.Asr),
                Maghrib: clean(raw.Maghrib),
                Isya: clean(raw.Isha),
            };
            if(mapped.Subuh && mapped.Dzuhur){
                _apiPrayerCache = mapped;
                _prayerApiStatus = 'Kemenag RI (Aladhan API Terverifikasi)';
                LS.set(cacheKey, mapped);
                prayerTimes = calcPrayerTimes(lat, lng);
                renderPrayerGrid();
                const ls = $('locationStatus');
                if(ls && !ls.textContent.includes('Kemenag')) {
                    ls.textContent += ' • 🕌 Standar Kemenag RI (Aladhan API)';
                }
                return mapped;
            }
        }
    }catch(e){
        console.warn('Aladhan API fetch failed, using accurate astronomical calculation:', e);
        _prayerApiStatus = 'Kemenag RI (Astronomis Akurat)';
    }
    return null;
}
window.fetchOfficialPrayerTimes = fetchOfficialPrayerTimes;

function calcPrayerTimes(lat, lng){
    const off = settings.timeOffset || 0;
    const po = settings.prayerOffsets || {};
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    if(_lastPrayerFetchDate !== today){
        _lastPrayerFetchDate = today;
        fetchOfficialPrayerTimes(lat, lng);
    }

    let base = null;
    const cacheKey = `mp_aladhan_${Number(lat).toFixed(3)}_${Number(lng).toFixed(3)}_${today}`;
    const cached = (_apiPrayerCache && _apiPrayerCache.Subuh) ? _apiPrayerCache : LS.get(cacheKey, null);
    if(cached && cached.Subuh){
        base = cached;
    } else {
        base = calcPrayTimesAstronomical(now, lat, lng);
    }

    const t = {};
    for(const n of PRAYER_NAMES){
        const timeStr = base[n];
        if(!timeStr) continue;
        const [h, m] = timeStr.split(':').map(Number);
        let totalMin = h * 60 + m + off + (po[n] || 0);
        const finalH = (Math.floor(totalMin / 60) + 24) % 24;
        const finalM = (totalMin % 60 + 60) % 60;
        t[n] = `${String(finalH).padStart(2, '0')}:${String(finalM).padStart(2, '0')}`;
    }
    return t;
}
function getIndonesianDateAndHijri(){
    const now=new Date();
    const dayNames=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
    const monthNames=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    const dStr=`${dayNames[now.getDay()]}, ${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()}`;
    const h=gregorianToHijri(now.getFullYear(),now.getMonth()+1,now.getDate());
    const hijriMonths=['Muharram','Safar','Rabiul Awwal','Rabiul Akhir','Jumadil Ula','Jumadil Akhir','Rajab',"Sya'ban",'Ramadhan','Syawal',"Dzulqa'dah",'Dzulhijjah'];
    const hStr=`${h.day} ${hijriMonths[h.month-1]||''} ${h.year} H`;
    return `${dStr} • ${hStr}`;
}

function renderPrayerGrid(){
    prayerTimes=calcPrayerTimes(settings.lat,settings.lng);
    const now=new Date(),nm=now.getHours()*60+now.getMinutes();
    let nextP=null,nextM=Infinity;
    for(const[n,time]of Object.entries(prayerTimes)){
        const[hh,mm]=time.split(':').map(Number);
        const p=hh*60+mm;
        if(p>nm&&p<nextM){nextM=p;nextP=n}
    }
    if(!nextP)nextP='Subuh';

    // Update Date & Hijri Badge
    const dtEl=$('sholatDateText');
    if(dtEl) dtEl.textContent=getIndonesianDateAndHijri();

    // Icons & descriptions map
    const meta={
        Imsak: {
            icon: '<span class="text-slate-400 text-[10px]">Peringatan</span>',
            sub: '10 mnt sblm subuh'
        },
        Subuh: {
            icon: '<svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
            sub: 'Pagi hari'
        },
        Terbit: {
            icon: '<svg class="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 3v2m0 14v2m9-9h-2M5 12H3m14.828-5.828l-1.414 1.414M6.586 16.414l-1.414 1.414M17.414 17.414l-1.414-1.414M6.586 6.586L5.172 5.172" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
            sub: 'Dilarang sholat'
        },
        Dzuhur: {
            icon: '<svg class="w-3.5 h-3.5 text-amber-500" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20z"></path></svg>',
            sub: 'Siang hari'
        },
        Ashar: {
            icon: '<svg class="w-3.5 h-3.5 text-amber-600" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
            sub: 'Sore hari'
        },
        Maghrib: {
            icon: '<svg class="w-3.5 h-3.5 text-indigo-500" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
            sub: 'Petang / Berbuka'
        },
        Isya: {
            icon: '<svg class="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" stroke-linecap="round" stroke-linejoin="round"></path></svg>',
            sub: 'Malam hari'
        }
    };

    if($('prayerGrid')){
        $('prayerGrid').innerHTML=PRAYER_NAMES.map(n=>{
            const ov=(settings.prayerOffsets||{})[n]||0;
            const sign=ov>0?'+':'';
            const isNext=(n===nextP);
            const mInfo=meta[n]||{icon:'',sub:''};
            let subText=mInfo.sub;
            if(isNext&&nextM!==Infinity){
                const diff=nextM-nm;
                subText=diff>0?`Dalam ${diff} menit`:'Sekarang';
            }

            if(isNext){
                return `<div class="bg-gradient-to-b from-emerald-50/90 to-white rounded-xl border-2 border-emerald-500 p-3.5 flex flex-col justify-between shadow-sm relative prayer-card next">
                    <div class="absolute -top-2.5 right-3 bg-emerald-600 text-white font-bold text-[9px] uppercase tracking-wider px-2 py-0.5 rounded-full shadow-xs">
                        Selanjutnya
                    </div>
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-bold text-emerald-800">${n}</span>
                        ${mInfo.icon}
                    </div>
                    <div class="my-3 text-center">
                        <div class="text-2xl font-black tracking-tight text-emerald-700 font-mono prayer-time">${prayerTimes[n]||'--:--'}</div>
                        <span class="text-[10px] text-emerald-600 font-medium">${subText}</span>
                    </div>
                    <div class="flex items-center justify-between bg-white border border-emerald-200 rounded-lg p-1 text-xs">
                        <button class="w-6 h-6 flex items-center justify-center rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold transition shadow-xs" onclick="adjustPrayerOffset('${n}',-1)">-</button>
                        <span class="font-mono text-xs font-bold text-emerald-800">${sign}${ov}</span>
                        <button class="w-6 h-6 flex items-center justify-center rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold transition shadow-xs" onclick="adjustPrayerOffset('${n}',1)">+</button>
                    </div>
                </div>`;
            }

            return `<div class="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between hover:border-slate-300 transition shadow-2xs prayer-card">
                <div class="flex items-center justify-between">
                    <span class="text-xs font-semibold text-slate-700">${n}</span>
                    ${mInfo.icon}
                </div>
                <div class="my-3 text-center">
                    <div class="text-2xl font-black tracking-tight text-slate-800 font-mono prayer-time">${prayerTimes[n]||'--:--'}</div>
                    <span class="text-[10px] text-slate-400">${subText}</span>
                </div>
                <div class="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg p-1 text-xs">
                    <button class="w-6 h-6 flex items-center justify-center rounded bg-white hover:bg-slate-200 text-slate-600 font-bold transition shadow-xs" onclick="adjustPrayerOffset('${n}',-1)">-</button>
                    <span class="font-mono text-xs font-semibold text-slate-700">${sign}${ov}</span>
                    <button class="w-6 h-6 flex items-center justify-center rounded bg-white hover:bg-slate-200 text-slate-600 font-bold transition shadow-xs" onclick="adjustPrayerOffset('${n}',1)">+</button>
                </div>
            </div>`;
        }).join('');
    }

    // Update prayer times in Audio Adzan rows
    for (const p of ADZAN_PRAYERS) {
        const el = $('adzanTime_' + p);
        if (el) el.textContent = (prayerTimes[p] || '--:--') + ' WIB';
    }

    // Update Adzan Ready Badge
    const badge = $('adzanReadyBadge');
    if (badge) {
        const readyCount = ADZAN_PRAYERS.filter(p => {
            const tid = getAdzanTrackIdForPrayer(p);
            return (tid && tracks.some(t => t.id === tid)) || !!findAutoMatchAdzanTrack(p);
        }).length;
        if (readyCount === 5) {
            badge.className = 'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800';
            badge.textContent = '5 Audio Terpilih Siap';
        } else if (readyCount > 0) {
            badge.className = 'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800';
            badge.textContent = readyCount + '/5 Audio Siap';
        } else {
            badge.className = 'inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600';
            badge.textContent = 'Belum Ada Audio';
        }
    }

    const c=$('dashPrayerTimes');if(!c)return;
    c.innerHTML=PRAYER_NAMES.filter(n=>n!=='Imsak'&&n!=='Terbit').map(n=>{
        const isNext=n===nextP;
        if(isNext)return`<div class="flex justify-between items-center py-3 px-4 rounded-lg border my-1.5 font-bold shadow-sm" style="color:#50C878;border-color:#50C878;background:rgba(80,200,120,.06)"><div class="flex items-center gap-2.5"><span class="w-2 h-2 rounded-full animate-pulse" style="background:#50C878"></span><span>${n}</span></div><span>${prayerTimes[n]||'--:--'}</span></div>`;
        return`<div class="flex justify-between items-center p-3 rounded-lg hover:bg-gray-100 transition-colors text-on-surface-variant border border-transparent"><span class="text-sm">${n}</span><span class="text-sm font-medium">${prayerTimes[n]||'--:--'}</span></div>`;
    }).join('');
}
function adjustPrayerOffset(name,delta){
    if(!settings.prayerOffsets)settings.prayerOffsets={};
    settings.prayerOffsets[name]=(settings.prayerOffsets[name]||0)+delta;
    saveLocal();renderPrayerGrid();
}
window.adjustPrayerOffset=adjustPrayerOffset;

function resetSholatOffsets(){
    if(!confirm('Kembalikan koreksi waktu sholat ke default (0 menit)?')) return;
    settings.prayerOffsets = { Imsak:0, Subuh:0, Terbit:0, Dzuhur:0, Ashar:0, Maghrib:0, Isya:0 };
    saveLocal();
    renderPrayerGrid();
    toast('Koreksi waktu sholat dikembalikan ke 0');
}
window.resetSholatOffsets = resetSholatOffsets;

const PRESET_CITIES = [
    { name: 'Depok (Jawa Barat)', lat: -6.4025, lng: 106.7942 },
    { name: 'Jakarta (DKI)', lat: -6.2088, lng: 106.8456 },
    { name: 'Bogor (Kota/Kab)', lat: -6.5950, lng: 106.8166 },
    { name: 'Tangerang (Banten)', lat: -6.1783, lng: 106.6319 },
    { name: 'Bekasi (Jawa Barat)', lat: -6.2383, lng: 106.9756 },
    { name: 'Bandung (Jawa Barat)', lat: -6.9175, lng: 107.6191 },
    { name: 'Semarang (Jawa Tengah)', lat: -6.9667, lng: 110.4167 },
    { name: 'Yogyakarta (DIY)', lat: -7.7956, lng: 110.3695 },
    { name: 'Surabaya (Jawa Timur)', lat: -7.2575, lng: 112.7521 },
    { name: 'Medan (Sumatera Utara)', lat: 3.5952, lng: 98.6722 },
    { name: 'Palembang (Sumatera Selatan)', lat: -2.9761, lng: 104.7754 },
    { name: 'Makassar (Sulawesi Selatan)', lat: -5.1477, lng: 119.4327 },
    { name: 'Denpasar (Bali)', lat: -8.6705, lng: 115.2126 },
    { name: 'Banjarmasin (Kalimantan Selatan)', lat: -3.3194, lng: 114.5908 },
    { name: 'Balikpapan (Kalimantan Timur)', lat: -1.2379, lng: 116.8529 }
];
function selectPresetCity(idx){
    const c = PRESET_CITIES[idx];
    if(!c) return;
    settings.lat = c.lat;
    settings.lng = c.lng;
    if($('latInput')) $('latInput').value = c.lat;
    if($('lngInput')) $('lngInput').value = c.lng;
    try { LS.set('site_loc_saved', {lat: c.lat, lng: c.lng, t: Date.now()}); LS.set('locationName', c.name); LS.set('site_loc_name', c.name); } catch(e){}
    prayerTimes = calcPrayerTimes(settings.lat, settings.lng);
    saveLocal();
    saveSiteLocationNow();
    saveUserSettingsNow();
    renderPrayerGrid();
    refreshLocationDisplays();
    closeModal('cityPickerModal');
    toast('Lokasi diatur ke: ' + c.name);
}
window.selectPresetCity = selectPresetCity;
function filterCityPicker(q){
    const list = $('cityPickerList');
    if(!list) return;
    const kw = (q || '').trim().toLowerCase();
    const items = PRESET_CITIES.map((c, idx) => ({ ...c, idx })).filter(c => !kw || c.name.toLowerCase().includes(kw));
    if(!items.length){
        list.innerHTML = '<p class="text-xs text-slate-400 text-center py-4">Kota tidak ditemukan</p>';
        return;
    }
    list.innerHTML = items.map(c => `
        <button type="button" class="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/50 transition flex items-center justify-between gap-2" onclick="selectPresetCity(${c.idx})">
            <span class="text-xs font-semibold text-slate-800">${c.name}</span>
            <span class="text-[10px] font-mono text-slate-400">${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}</span>
        </button>
    `).join('');
}
window.filterCityPicker = filterCityPicker;
function openCityPicker(){
    if($('citySearchInput')) $('citySearchInput').value = '';
    filterCityPicker('');
    $('cityPickerModal')?.classList.add('active');
}
window.openCityPicker = openCityPicker;

function onManualLocationChange(){
    const lat = parseFloat($('latInput')?.value);
    const lng = parseFloat($('lngInput')?.value);
    if(!isNaN(lat) && !isNaN(lng)){
        settings.lat = lat;
        settings.lng = lng;
        prayerTimes = calcPrayerTimes(lat, lng);
        saveLocal();
        renderPrayerGrid();
        refreshLocationDisplays();
    }
}
window.onManualLocationChange = onManualLocationChange;
function updateCountdown(now){
    const nowSec=now.getHours()*3600+now.getMinutes()*60+now.getSeconds();
    let nextSec=Infinity,nextN='';
    for(const[n,time]of Object.entries(prayerTimes)){const[hh,mm]=time.split(':').map(Number);const p=hh*3600+mm*60;if(p>nowSec&&p<nextSec){nextSec=p;nextN=n}}
    if(nextSec===Infinity)nextSec=24*3600;
    const d=nextSec-nowSec;
    const cd=$('countdownDisplay');if(cd){
        const hh=String(Math.floor(d/3600)).padStart(2,'0'), mm=String(Math.floor((d%3600)/60)).padStart(2,'0'), ss=String(d%60).padStart(2,'0');
        const html=`${hh}<span class="cd-sep">:</span>${mm}<span class="cd-sec">.${ss}</span>`;
        if(cd.innerHTML!==html){ cd.innerHTML=html; cd.classList.remove('tick'); void cd.offsetWidth; cd.classList.add('tick'); setTimeout(()=>cd.classList.remove('tick'),400); }
    }
    const cl=$('countdownLabel');if(cl)cl.textContent=`hingga ${nextN} jam ${prayerTimes[nextN]||'--:--'}`;
    const nb=$('nextPrayerBadge');if(nb)nb.textContent=nextN||'--';
}
async function applyDetectedLocation(lat, lng, placeName){
    settings.lat = lat;
    settings.lng = lng;
    try{ LS.set('site_loc_saved',{lat:settings.lat,lng:settings.lng,t:Date.now()}); }catch(e){}
    saveLocal(); saveSiteLocationNow(); await saveUserSettingsNow();
    if($('latInput'))$('latInput').value=settings.lat;if($('lngInput'))$('lngInput').value=settings.lng;
    prayerTimes=calcPrayerTimes(settings.lat,settings.lng);renderPrayerGrid();
    let place = placeName || `${settings.lat.toFixed(4)}, ${settings.lng.toFixed(4)}`;
    if(!placeName){
        try{
            const r=await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${settings.lat}&longitude=${settings.lng}&localityLanguage=id`);
            const d=await r.json();
            place=d.city||d.locality||d.principalSubdivision||place;
            if(d.locality&&d.city&&d.city!==d.locality)place=d.locality+', '+d.city;
            else if(d.city)place=d.city;
            else if(d.locality)place=d.locality;
        }catch(e){}
    }
    try{ LS.set('locationName',place); LS.set('site_loc_name',place); }catch(e){}
    refreshLocationDisplays();
    toast('Lokasi terdeteksi: ' + place + ' — tersimpan untuk semua perangkat');
}

async function detectLocationByIP(){
    toast('Mendeteksi lokasi via Jaringan / IP...');
    try {
        let lat = null, lng = null, place = null;
        try {
            const r = await fetch('https://ipwho.is/');
            if(r.ok){
                const d = await r.json();
                if(d.success !== false && d.latitude && d.longitude){
                    lat = d.latitude; lng = d.longitude;
                    place = d.city ? (d.city + (d.region ? ', ' + d.region : '')) : d.country;
                }
            }
        } catch(e){}

        if(!lat || !lng){
            try {
                const r2 = await fetch('https://ipapi.co/json/');
                if(r2.ok){
                    const d2 = await r2.json();
                    if(d2.latitude && d2.longitude){
                        lat = d2.latitude; lng = d2.longitude;
                        place = d2.city || d2.region || 'Indonesia';
                    }
                }
            } catch(e){}
        }

        if(lat && lng){
            await applyDetectedLocation(lat, lng, place);
        } else {
            toast('GPS dibatasi di HTTP. Silakan gunakan tombol "Pilih Kota".');
        }
    } catch(err){
        toast('Gagal deteksi IP. Silakan gunakan tombol "Pilih Kota".');
    }
}

function autoDetectLocation(){
    if(!navigator.geolocation){
        detectLocationByIP();
        return;
    }
    toast('Mendeteksi lokasi GPS...');
    navigator.geolocation.getCurrentPosition(
        async p => {
            await applyDetectedLocation(p.coords.latitude, p.coords.longitude, null);
        },
        async err => {
            console.warn('GPS hardware gagal / dibatasi browser HTTP:', err.message);
            // Fallback otomatis ke deteksi IP jika kena error "Only secure origins are allowed" atau permission denied
            await detectLocationByIP();
        },
        { timeout: 7000 }
    );
}
window.autoDetectLocation=autoDetectLocation;

// ========== ADZAN ==========
// Semua audio adzan/doa bersumber dari LIBRARY. Yang tersimpan ke DATABASE hanya ID/judul track-nya.
const getAdzanKind=t=>{
    if(['Subuh','Dzuhur','Ashar','Maghrib','Isya'].includes(t)) return t;
    return t==='subuh'?'Subuh':t==='umum'?'Dzuhur':t==='doa'?'doa':t;
};
const getAdzanTrackId=k=>{
    if(['Subuh','Dzuhur','Ashar','Maghrib','Isya'].includes(k)) return getAdzanTrackIdForPrayer(k);
    if(k==='doa'){
        if(settings.doaTrackId){
            const exists = tracks.length ? tracks.some(t => t.id === settings.doaTrackId) : true;
            if(exists) return settings.doaTrackId;
        }
        const auto = findAutoMatchAdzanTrack('doa');
        if(auto) return auto.id;
        return null;
    }
    if(k==='subuh') return getAdzanTrackIdForPrayer('Subuh');
    if(k==='umum') return getAdzanTrackIdForPrayer('Dzuhur');
    return null;
};
// Bersihkan sisa file adzan lama (base64) dari localStorage versi sebelumnya,
// agar kuota localStorage tidak penuh dan pengaturan tetap bisa tersimpan ke database.
let _legacyAdzanCleaned=false;
async function cleanupLegacyAdzanAudio(){
    if(_legacyAdzanCleaned)return;_legacyAdzanCleaned=true;
    let changed=false;
    for(const k of ['adzan_subuh','adzan_umum','adzan_doa']){if(LS.get(k,null)!==null){LS.del(k);changed=true}}
    if(changed)saveLocal();
}
async function updateAdzanAvailability(){try{await cleanupLegacyAdzanAudio()}catch(e){}updateAdzanStatus()}
// status: 'none' = belum diatur | 'ok' = siap diputar | 'localMissing' = judul ada tapi file tidak ada di perangkat ini
async function resolveAdzan(kind){
    const id=getAdzanTrackId(kind);
    let t=id?tracks.find(x=>x.id===id):null;
    if(!t&&id&&isNeonConfigured()){try{t=(await getNeonClient().from('tracks').select('*').eq('id',id).single()).data}catch(e){}}
    if(!t){
        const auto=findAutoMatchAdzanTrack(kind);
        if(auto) t=auto;
    }
    if(t){
        if((t.type==='online'||t.type==='gdrive')&&t.src)return{src:normalizeGdrive(t.src),status:'ok',track:t};
        let b=null;try{b=await getBlob(t.id)}catch(e){}
        return b?{src:URL.createObjectURL(b),status:'ok',track:t}:{src:null,status:'localMissing',track:t};
    }
    return{src:null,status:'none'};
}
async function resolveAdzanSrc(kind){return(await resolveAdzan(kind)).src}
// ========== PENGAMAN BATAS JADWAL ==========
// Skenario sesuai permintaan:
//   1x (loop OFF) -> putar SAMPAI LAGU SELESAI, tidak dipotong jam (mis. Doa 07:30 durasi 2mnt -> 07:32)
//   Loop ON      -> putar loop dan berhenti TEPAT pukul "Jam Selesai" (mis. 07:45-09:59 -> stop 09:59)
// Semua skenario tetap berhenti 5 menit sebelum adzan (ditangani checkPrayerTime).
function enforceScheduleWindows(now){
    if(!activeScheduleId)return;
    const s=schedules.find(x=>x.id===activeScheduleId);
    if(!s)return;
    if(isMusicPausedForHoliday(now)){
        const title=s.title||'Jadwal';
        const wasPlaying=isPlaying;
        pausedPosition=0;audio.pause();isPlaying=false;
        activeScheduleId=null;loopPlaylist=false;stopAfterPlaylist=false;stopAfterCurrentSong=false;
        currentPlaylist=[];currentPlaylistIndex=-1;
        updatePlayPauseBtn();renderTracks();renderUpacaras();
        if(wasPlaying)toast('📅 Tanggal merah — "'+title+'" dijeda otomatis (Adzan tetap aktif)');
        return;
    }
    // 1x: jangan paksa stop berdasarkan jam — biarkan lagu selesai natural via audio.onended -> nextTrack().
    // Hanya jadwal Loop yang dipotong tepat di Jam Selesai.
    if(s.loop===false) return;
    const nm=now.getHours()*60+now.getMinutes(),td=now.getDay();
    const win=scheduleWindow(s);
    if(s.enabled&&s.days.includes(td)&&nm>=win.sM&&nm<win.eM)return;
    const title=s.title||'Jadwal';
    const wasPlaying=isPlaying;
    pausedPosition=0;audio.pause();isPlaying=false;
    activeScheduleId=null;loopPlaylist=false;stopAfterPlaylist=false;stopAfterCurrentSong=false;
    currentPlaylist=[];currentPlaylistIndex=-1;
    updatePlayPauseBtn();renderTracks();renderUpacaras();
    if(wasPlaying)toast('⏰ Jam selesai — "'+title+'" dihentikan otomatis');
}

function updateAdzanStatus(){
    const s=$('adzanStatus');if(!s)return;
    try{ migrateAdzanSettings(); }catch(e){}
    const rows=[...ADZAN_PRAYERS.map(p=>[p,'Adzan '+p]), ['doa','Doa']];
    s.innerHTML=rows.map(([k,label])=>{
        const id=getAdzanTrackId(k);
        let t=id?tracks.find(x=>x.id===id):null;
        if(!t) t=findAutoMatchAdzanTrack(k);
        if(!t) return '<span style="color:#94a3b8">'+label+': belum dipilih dari library</span>';
        if(t.type!=='online'&&t.type!=='gdrive'&&t._localAvailable===false) return '<span style="color:#ef4444">'+label+': '+t.name+' — file lokal tidak tersedia di perangkat ini</span>';
        const vol=k==='doa'?settings.doaVolume:getAdzanVolumeForPrayer(k);
        const tag=t.type==='online'?' (Online)':t.type==='gdrive'?' (GDrive)':'';
        return '<span style="color:#16a34a">'+label+': '+t.name+tag+' • '+vol+'%</span>';
    }).join('<br>');
}
let _previewAudio=null;
async function previewAdzan(type){
    if(_previewAudio){
        _previewAudio.pause();
        _previewAudio=null;
        toast('Stop preview');
        return;
    }
    const kind=getAdzanKind(type);
    let vol=0.8;
    if(kind==='doa') vol=settings.doaVolume/100;
    else if(['Subuh','Dzuhur','Ashar','Maghrib','Isya'].includes(kind)) vol=getAdzanVolumeForPrayer(kind)/100;
    else if(kind==='Subuh') vol=getAdzanVolumeForPrayer('Subuh')/100;
    else vol=getAdzanVolumeForPrayer('Dzuhur')/100;

    const r=await resolveAdzan(kind);
    if(r.status==='none'||!r.src){
        toast('Audio '+(kind==='doa'?'Doa':'Adzan '+kind)+' belum ada di Library atau belum dipilih');
        updateAdzanStatus();
        return;
    }
    try{
        if(audio&&isPlaying) audio.pause();
        _previewAudio=new Audio(r.src);
        _previewAudio.volume=vol;
        _previewAudio.onended=()=>{_previewAudio=null};
        _previewAudio.onerror=(err)=>{console.error('Audio preview error:',err);toast('Gagal memutar file audio');_previewAudio=null};
        await _previewAudio.play();
        const tName=r.track?r.track.name:kind;
        toast('▶ Memutar preview '+tName+' (klik Test lagi untuk stop)');
    }catch(err){
        console.error('previewAdzan play catch:',err);
        toast('Gagal memutar audio: '+(err.message||'Format tidak didukung'));
        _previewAudio=null;
    }
}
window.previewAdzan=previewAdzan;

// ========== PRAYER CHECK (5 MENIT SEBELUM ADZAN) ==========
// Jika Jeda Adzan (tombol di Broadcast) ON: seluruh logika jeda H-5 menit + bunyi adzan
// diberhentikan khusus selama toggle aktif (adzan tidak bunyi).
function checkPrayerTime(now){
    if(eventAdzanMuted) { if(isPrayerTime)isPrayerTime=false; return; }
    const nm=now.getHours()*60+now.getMinutes();
    for(const[n,time]of Object.entries(prayerTimes)){
        if(n==='Imsak'||n==='Terbit')continue;
        const[hh,mm]=time.split(':').map(Number);const pM=hh*60+mm;
        if(nm>=pM-5&&nm<pM+15){
            if(nm===pM){const k=n+'_'+now.toDateString();if(!adzanPlayedToday[k]){adzanPlayedToday[k]=true;LS.set('adzanPlayed',adzanPlayedToday);playAdzanForPrayer(n)}}
            isPrayerTime=true;
            if(isPlaying&&nm>=pM-5){
                pausedPosition=audio.currentTime;audio.pause();isPlaying=false;try{stopEventVideo();}catch{}updatePlayPauseBtn();toast('Musik berhenti untuk sholat');
            }
            setSilenceUntil(pM);
            return;
        }
    }
    if(isPrayerTime){isPrayerTime=false;}
}
function setSilenceUntil(pM){
    if(settings.playAfterAdzan){
        const d=new Date();d.setHours(Math.floor(pM/60),pM%60,0,0);
        silencedUntil=d.getTime()+(settings.afterAdzanDelay||0)*60000;
    }else{
        const endMs=getCurrentScheduleEndMs();
        silencedUntil=endMs||Date.now();
    }
}
function getCurrentScheduleEndMs(){
    const now=new Date();const nm=now.getHours()*60+now.getMinutes(),td=now.getDay();
    let endMs=0;
    for(const s of schedules){
        if(!s.enabled||!s.days.includes(td))continue;
        const win=scheduleWindow(s);
        if(nm>=win.sM&&nm<win.eM){const d=new Date();d.setHours(0,0,0,0);const ms=d.getTime()+win.eM*60000;if(ms>endMs)endMs=ms;}
    }
    return endMs;
}
function playAdzanForPrayer(name){
    const kind=name; // Subuh/Dzuhur/Ashar/Maghrib/Isya langsung
    resolveAdzan(kind).then(r=>{
        if(r.status==='localMissing'){toast('File lokal tidak tersedia (Adzan '+name+')');return}
        if(r.status!=='ok'||!r.src){toast('Adzan '+name+' belum dipilih dari Library');return}
        const a=new Audio(r.src);
        a.volume=getAdzanVolumeForPrayer(name)/100;
        a.onended=()=>{
            if(!settings.doaEnabled)return;
            resolveAdzanSrc('doa').then(ds=>{
                if(!ds)return;
                setTimeout(()=>{
                    const d=new Audio(ds); d.volume=settings.doaVolume/100;
                    d.play().catch(()=>{});toast('Doa setelah adzan');
                },2000);
            });
        };
        a.play().catch(()=>toast('Adzan '+name+' gagal diputar (browser memblokir suara otomatis)'));
        toast('Adzan '+name);
    });
}

// ========== LIBRARY TABS ==========
function switchLibTab(t,btn){
    // Hanya toggle grup storage (Offline/Online), JANGAN ganggu filter Musik/Video
    if(btn&&btn.parentElement){
        const bar=btn.parentElement;
        Array.from(bar.querySelectorAll('.tab-btn')).forEach(b=>{
            if(b.id!=='libFilterMusik'&&b.id!=='libFilterVideo') b.classList.remove('active');
        });
    }
    if(btn) btn.classList.add('active');
    $('libTabOffline').style.display=t==='offline'?'':'none';$('libTabOnline').style.display=t==='online'?'':'none';
}
window.switchLibTab=switchLibTab;
// Filter daftar: 'audio' (Daftar Musik) atau 'video' (Daftar Video). Sumber tetap library yang sama.
function switchLibMedia(kind,btn){
    libMediaFilter=(kind==='video')?'video':'audio';
    const m=$('libFilterMusik'),v=$('libFilterVideo');
    if(m)m.classList.toggle('active',libMediaFilter==='audio');
    if(v)v.classList.toggle('active',libMediaFilter==='video');
    renderTracks();
}
window.switchLibMedia=switchLibMedia;

// ========== SUPABASE UPLOAD ==========
async function uploadToSupabase(input){
    const f=input.files[0];if(!f)return;
    if(!isNeonConfigured()){toast('Supabase belum dikonfigurasi');return}
    if((f.type||'').startsWith('video')){toast('Video tidak bisa diupload ke Supabase — gunakan Offline, GDrive, atau URL video');input.value='';return}
    
    // Cek storage limit user
    if(currentUser.storage_limit>0){
        const usedSize=tracks.filter(t=>t.type==='online'&&t.owner===currentUser.id).reduce((acc,t)=>{const s=parseFloat(t.size)||0;return acc+s},0);
        const fileSize=parseFloat(formatSize(f.size));
        if(usedSize+fileSize>currentUser.storage_limit){
            toast(`Storage penuh! Limit: ${currentUser.storage_limit}MB, Terpakai: ${usedSize.toFixed(1)}MB`);
            return;
        }
    }
    
    $('supabaseStatus').textContent='Uploading...';
    const sb=getNeonClient();
    const path=`${currentUser.id}/${Date.now()}_${f.name}`;
    try{
        const {error}=await sb.storage.from('music').upload(path,f,{contentType:f.type});
        if(error)throw error;
        const {data:u}=sb.storage.from('music').getPublicUrl(path);
        const kind=(f.type||'').startsWith('video')?'video':'audio';
        const track={id:genId(),name:f.name.replace(/\.[^/.]+$/,''),src:u.publicUrl,type:'online',duration:0,size:formatSize(f.size),media_kind:kind,owner:currentUser.id};
        await sb.from('tracks').insert(track);
        tracks.unshift(track);ensureTrackDurations();
        renderTracks();$('supabaseStatus').textContent='Berhasil: '+f.name;toast('Upload berhasil');
    }catch(e){toast('Gagal: '+e.message);$('supabaseStatus').textContent='Error: '+e.message}
    input.value='';
}
window.uploadToSupabase=uploadToSupabase;
async function addOnlineTrack(){
    let url=$('onlineUrlInput').value.trim();
    let name=$('onlineNameInput').value.trim();
    if(!url){toast('Masukkan URL');return}
    
    let type='online';
    if(url.includes('drive.google.com')){
        const gSrc=convertGDriveToDirect(url);
        if(gSrc){
            url=gSrc;
            type='gdrive';
            if(!name) name='Google Drive Track';
        }
    }
    if(!name) name='Online Track';
    
    let kind='audio';
    const sel=$('onlineKindInput')?.value||'auto';
    if(sel==='video')kind='video';
    else if(sel==='audio')kind='audio';
    else kind=guessMediaKindFromName(name,url);
    
    const ownerId=currentUser?.id||'shared';
    const track={id:genId(),name,src:url,type,duration:0,size:type==='gdrive'?'GDrive':'Online',media_kind:kind,owner:ownerId,volume:100};
    
    try{
        await dbSaveTrack(track);
    }catch(e){
        console.warn('Online track db save failed:',e);
    }
    tracks.unshift(track);saveLocal();renderTracks();
    $('onlineUrlInput').value='';$('onlineNameInput').value='';
    toast(kind==='video'?'Video ditambahkan':'Musik ditambahkan');
    ensureTrackDurations();
}
window.addOnlineTrack=addOnlineTrack;
// ========== GOOGLE DRIVE ==========
// Google Drive memblokir pemutaran langsung dari browser (403 / CORP same-site),
// jadi file di-stream lewat proxy same-origin: /api/gdrive?id=<FILE_ID> (lihat server/gdrive-proxy.js).
function extractGDriveId(link){
    if(!link)return'';
    link=String(link).trim();
    if(!/drive\.google\.com|drive\.usercontent\.google\.com|^\/api\/gdrive/.test(link))return'';
    const m=link.match(/\/file\/d\/([\w-]+)/)||link.match(/[?&]id=([\w-]+)/)||link.match(/\/d\/([\w-]+)/);
    return m?m[1]:'';
}
function convertGDriveToDirect(link){
    const id=extractGDriveId(link);
    return id?'/api/gdrive?id='+id:'';
}
window.convertGDriveToDirect=convertGDriveToDirect;
function normalizeGdrive(src){
    return convertGDriveToDirect(src)||src;
}
window.normalizeGdrive=normalizeGdrive;

// Helper simpan track ke database (Neon Client + Fallback neonSql)
async function dbSaveTrack(track){
    let saved=false;
    if(isNeonConfigured()){
        try{
            const {error}=await getNeonClient().from('tracks').upsert(track);
            if(!error) saved=true;
        }catch(e){
            console.warn('Track save via neonClient failed, fallback to neonSql:',e);
        }
    }
    if(!saved && neonSql){
        try{
            await neonSql`
                INSERT INTO tracks (id, name, src, type, duration, size, volume, owner, media_kind)
                VALUES (${track.id}, ${track.name}, ${track.src}, ${track.type}, ${track.duration||0}, ${track.size||''}, ${track.volume||100}, ${track.owner}, ${track.media_kind||'audio'})
                ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    src = EXCLUDED.src,
                    duration = EXCLUDED.duration,
                    size = EXCLUDED.size,
                    media_kind = EXCLUDED.media_kind
            `;
            saved=true;
        }catch(err){
            console.error('Track save via neonSql failed:',err);
            throw err;
        }
    }
    return saved;
}

// Tambah track dari Google Drive (dibagikan untuk SEMUA user & admin)
async function addGDriveTrack(){
    const name=$('gdriveNameInput').value.trim();const link=$('gdriveLinkInput').value.trim();
    const kind=$('gdriveKindInput')?.value==='video'?'video':'audio';
    if(!name){toast(kind==='video'?'Masukkan judul video':'Masukkan judul lagu');return}
    if(!link){toast('Masukkan link share Google Drive');return}
    const src=convertGDriveToDirect(link);
    if(!src){toast('Link Google Drive tidak valid');return}
    
    // Pemilik: admin -> 'shared' (dibagikan utk SEMUA user); user biasa -> id user.
    const gOwner=(currentUser&&currentUser.role==='admin')?'shared':(currentUser?.id||'shared');
    const track={id:genId(),name,src,type:'gdrive',duration:0,size:'GDrive',media_kind:kind,owner:gOwner,volume:100};
    
    try{
        await dbSaveTrack(track);
    }catch(e){
        toast('Gagal simpan ke database: '+(e.message||e));
        console.error('GDrive save error:',e);
        return;
    }
    tracks.unshift(track);saveLocal();renderTracks();
    $('gdriveNameInput').value='';$('gdriveLinkInput').value='';
    try { fetch(src + '&action=preload').catch(()=>{}); } catch(e){}
    toast(kind==='video'?'Video Google Drive ditambahkan (menyimpan ke server...)':'Lagu Google Drive ditambahkan (menyimpan ke server...)');ensureTrackDurations();
}
window.addGDriveTrack=addGDriveTrack;

// ========== OFFLINE FILE UPLOAD ==========
const fileInput=$('fileInput'),uploadZone=$('uploadZone');
fileInput.addEventListener('change',e=>handleFiles(e.target.files));
uploadZone.addEventListener('dragover',e=>{e.preventDefault();uploadZone.classList.add('dragover')});
uploadZone.addEventListener('dragleave',()=>uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop',e=>{e.preventDefault();uploadZone.classList.remove('dragover');handleFiles(e.dataTransfer.files)});
function handleFiles(files){
    Array.from(files).forEach(async f=>{
        const id=genId();
        try{await putBlob(id,f);}catch(err){toast('Gagal simpan lokal: '+f.name);return}
        const objUrl=URL.createObjectURL(f);
        const isVid=(f.type||'').startsWith('video');
        const kind=isVid?'video':'audio';
        const done=async(dur)=>{
            const track={id,name:f.name.replace(/\.[^/.]+$/,''),src:objUrl,type:'offline',duration:dur||0,size:formatSize(f.size),media_kind:kind,owner:currentUser.id,volume:100,_localAvailable:true};
            tracks.unshift(track);saveLocal();renderTracks();renderDashboard();toast(f.name+' ditambahkan ('+track.size+')'+(kind==='video'?' ke Daftar Video':''));
            if(isNeonConfigured()){try{await getNeonClient().from('tracks').upsert({id:track.id,name:track.name,src:'',type:'offline',duration:track.duration,size:track.size,media_kind:kind,owner:track.owner,volume:track.volume})}catch(e){console.error('Track sync:',e)}}
        };
        if(isVid){
            const v=document.createElement('video');v.preload='metadata';v.muted=true;
            v.onloadedmetadata=()=>done(v.duration);
            v.onerror=()=>done(0);
            v.src=objUrl;
        }else{
            const a=new Audio(objUrl);
            a.onloadedmetadata=()=>done(a.duration);
            a.onerror=()=>{toast('Format tidak didukung: '+f.name)};
        }
    });
}

// ========== TRACK DURATION MEASUREMENT ==========
// Durasi track online/upload lama bisa 0 karena tidak pernah diukur.
// Fungsi ini mengukur otomatis (metadata saja) lalu menyimpan hasilnya ke database.
function measureAudioDuration(src){
    return new Promise(res=>{
        let done=false;
        const fin=d=>{if(done)return;done=true;d=(typeof d==='number'&&isFinite(d)&&d>0)?d:0;res(d)};
        try{
            const a=new Audio();a.preload='metadata';
            a.onloadedmetadata=()=>fin(a.duration);
            // Fallback elemen <video> (untuk file MP4/WebM yang gagal di <audio>)
            a.onerror=()=>{ try{
                const v=document.createElement('video');v.preload='metadata';v.muted=true;
                v.onloadedmetadata=()=>fin(v.duration);
                v.onerror=()=>fin(0);
                setTimeout(()=>fin(v.duration||0),8000);
                v.src=src;
            }catch(e){fin(0)} };
            setTimeout(()=>fin(a.duration||0),8000);
            a.src=src;
        }catch(e){fin(0)}
    });
}
let _durEnsuring=false;
async function ensureTrackDurations(){
    if(_durEnsuring)return;_durEnsuring=true;
    try{
        const need=tracks.filter(t=>!(t.duration>0)&&((t.type==='online'||t.type==='gdrive')?!!t.src:t._localAvailable!==false));
        for(const t of need){
            let src=t.src;
            if(t.type!=='online'&&t.type!=='gdrive'){
                let b=null;try{b=await getBlob(t.id)}catch(e){}
                if(!b)continue;
                src=URL.createObjectURL(b);
            }
            const d=await measureAudioDuration(src);
            if(d>0){
                t.duration=d;
                if(isNeonConfigured()){try{await getNeonClient().from('tracks').update({duration:d}).eq('id',t.id)}catch(e){}}
                renderTracks();
                const m=$('scheduleModal');if(m&&m.classList.contains('active'))updateScheduleDurationInfo();
            }
        }
    }finally{_durEnsuring=false}
}

// ========== RENDER TRACKS =========
function getUserTracks(){if(!currentUser)return[];if(currentUser.role==='admin')return tracks;return tracks.filter(t=>t.owner===currentUser.id||t.owner==='shared'||t.type==='gdrive')}
function getUserAudios(){return getUserTracks().filter(t=>!isVideoTrack(t))}
function renderTracks(){
    const list=$('trackList');if(!list)return;
    const all=getUserTracks();
    const isVid=libMediaFilter==='video';
    const ut=all.filter(t=>isVid?isVideoTrack(t):!isVideoTrack(t));
    const tc=$('trackCount');if(tc)tc.textContent=ut.length;
    const ttl=$('trackListTitle');if(ttl)ttl.textContent=isVid?'Daftar Video':'Daftar Lagu';
    if(!ut.length){list.innerHTML=`<div class="text-center py-6 text-on-surface-variant"><span class="material-symbols-outlined text-3xl block mb-1">${isVid?'movie':'music_note'}</span><p class="text-xs">${isVid?'Belum ada video — upload MP4/WebM, tempel URL video, atau tambah via Google Drive (jenis Video)':'Belum ada lagu'}</p></div>`;return}
    list.innerHTML=ut.map((t,i)=>{
        const gi=tracks.indexOf(t);
        const vid=isVideoTrack(t);
        const playing=!vid&&currentPlaylist.length&&currentPlaylist[currentPlaylistIndex]?.id===t.id;
        const icon=t.type==='offline'?'<span class="type-icon type-offline"><span class="material-symbols-outlined" style="font-size:12px">computer</span></span>':(t.type==='gdrive'?'<span class="type-icon type-online" style="background:#4285F4;color:#fff"><span class="material-symbols-outlined" style="font-size:12px">drive_file_move</span></span>':'<span class="type-icon type-online"><span class="material-symbols-outlined" style="font-size:12px">cloud</span></span>');
        if(playing){
            return`<div class="track-item track-row playing flex flex-col gap-1.5 p-2.5 rounded-lg bg-green-50 border-l-3 border-green-500" id="playingTrack">
                <div class="flex items-center gap-2.5">
                    <div class="w-7 h-7 rounded bg-green-100 flex items-center justify-center animate-pulse">${icon}</div>
                    <div class="flex-1 min-w-0"><p class="text-sm font-bold text-green-700 truncate">${t.name}</p><p class="text-[11px] text-on-surface-variant" id="playingTime">${formatTime(audio.currentTime||0)} / ${formatTime(audio.duration||0)}</p></div>
                    <div class="flex items-center gap-0.5">
                        <button class="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();prevTrack()"><span class="material-symbols-outlined text-[14px]">skip_previous</span></button>
                        <button class="w-8 h-8 rounded-full flex items-center justify-center text-white" style="background:#50C878" onclick="event.stopPropagation();togglePlayPause()"><span class="material-symbols-outlined text-[16px]" id="playPauseIcon">pause</span></button>
                        <button class="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();nextTrack()"><span class="material-symbols-outlined text-[14px]">skip_next</span></button>
                    </div>
                </div>
                <div class="flex items-center gap-2">
                    <div class="player-progress flex-1" onclick="event.stopPropagation();seekTrack(event)" style="height:4px"><div class="player-progress-fill" id="playerProgressFill"></div></div>
                    <div class="flex items-center gap-1">
                        <span class="material-symbols-outlined text-[12px]">volume_up</span>
                        ${volumePairLive('mv_trk',settings.volume,"setMasterVolume(volValue('mv_trk'))")}
                        <button class="w-5 h-5 rounded flex items-center justify-center hover:bg-gray-200 ${settings.shuffle?'text-green-600':''}" onclick="event.stopPropagation();toggleShuffle()"><span class="material-symbols-outlined text-[12px]">shuffle</span></button>
                        <button class="w-5 h-5 rounded flex items-center justify-center hover:bg-gray-200 ${settings.repeat?'text-green-600':''}" onclick="event.stopPropagation();toggleRepeat()"><span class="material-symbols-outlined text-[12px]">repeat</span></button>
                    </div>
                </div>
            </div>`;
        }
        const unavailable=t.type==='offline'&&t._localAvailable===false;
        const deletable=canDeleteTrack(t);
        const adminShared=t.type==='gdrive'&&t.owner&&t.owner!==currentUser.id;
        const typeLabel=t.type==='offline'?'Lokal':t.type==='gdrive'?'GDrive':'Online';
        const kindBadge=vid?'<span class="text-[9px] font-bold px-1.5 py-0.5 rounded ml-1" style="background:#000;color:#fff">VIDEO</span>':'';
        const metaParts=[];
        if(t.duration>0)metaParts.push(formatTime(t.duration));
        if(t.size)metaParts.push(t.size);
        metaParts.push(typeLabel);
        if(vid)metaParts.push('Video');
        const meta=metaParts.join(' • ');
        if(unavailable){
            return`<div class="track-item flex items-center gap-2.5 p-2.5 rounded-lg bg-red-50/60 border border-red-100">
                <div class="w-8 h-8 rounded-lg flex items-center justify-center bg-gray-200 shrink-0"><span class="material-symbols-outlined text-[16px] text-gray-400">block</span></div>
                <div class="flex-1 min-w-0"><p class="text-sm font-medium truncate">${t.name}${kindBadge}</p><p class="text-[11px] text-red-400 truncate">${t.size?t.size+' • ':''}File lokal tidak tersedia</p></div>
                ${deletable?`<button class="w-7 h-7 rounded flex items-center justify-center hover:bg-gray-100 text-on-surface-variant" title="Hapus" onclick="event.stopPropagation();removeTrack(${gi})"><span class="material-symbols-outlined text-[16px]">delete</span></button>`:''}
            </div>`;
        }
        const playCall=vid?`playVideoTrack(${gi})`:`playTrack(${gi})`;
        const playIcon=vid?'movie':'play_arrow';
        const playBg=vid?'#000':'#50C878';
        return`<div class="track-item flex items-center gap-2.5 p-2.5 rounded-lg hover:bg-gray-50 cursor-pointer" onclick="${playCall}">
            <button class="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0" style="background:${playBg}" title="Putar" onclick="event.stopPropagation();${playCall}"><span class="material-symbols-outlined text-[16px]">${playIcon}</span></button>
            <span class="shrink-0 cursor-default" title="${t.type==='offline'?(vid?'Video lokal (PC)':'Musik lokal (PC)'):t.type==='gdrive'?'Google Drive':(vid?'Video online':'Musik online')}">${icon}</span>
            <div class="flex-1 min-w-0">
                <p class="text-sm font-medium truncate">${t.name}${kindBadge}${adminShared?' <span class="text-[9px] font-bold px-1.5 py-0.5 rounded" style="background:#4285F4;color:#fff">ADMIN</span>':''}</p>
                <p class="text-[11px] text-on-surface-variant truncate">${meta}</p>
            </div>
            ${vid?'':`<div class="flex items-center gap-1.5 shrink-0" title="Volume lagu">${volumePair('trk_'+gi,typeof t.volume==='number'?t.volume:100,"setTrackVol("+gi+",volValue('trk_"+gi+"'))")}</div>`}
            ${deletable?`<button class="w-7 h-7 rounded flex items-center justify-center hover:bg-gray-100 text-on-surface-variant" title="Hapus" onclick="event.stopPropagation();removeTrack(${gi})"><span class="material-symbols-outlined text-[16px]">delete</span></button>`:''}
        </div>`;
    }).join('');
}
// Putar video dari Library dalam modal preview (sumber: file lokal / URL / GDrive)
function playVideoTrack(i){
    const t=tracks[i];if(!t)return;
    if(t.type==='offline'&&t._localAvailable===false){toast('File lokal tidak tersedia di perangkat ini');return}
    stopEventVideo();
    try{audio.pause();}catch{}
    isPlaying=false;updatePlayPauseBtn();
    openVideoModal(t.id);
}
window.playVideoTrack=playVideoTrack;
function openVideoModal(tid){
    const t=tracks.find(x=>x.id===tid);if(!t)return;
    const m=$('videoPlayerModal');if(!m){toast('Modal video tidak tersedia');return}
    const v=$('videoPlayerEl');
    const tt=$('videoPlayerTitle');if(tt)tt.textContent=t.name||'Video';
    const src=t.type==='gdrive'?normalizeGdrive(t.src):t.src;
    if(v){ try{v.pause()}catch{} v.src=src||''; try{v.dataset.tid='';}catch{} try{v.volume=(settings.volume||70)/100;}catch{} }
    m.classList.add('active');
    if(v&&src){ v.play().catch(()=>{}); }
}
window.openVideoModal=openVideoModal;
function closeVideoModal(){ const v=$('videoPlayerEl'); if(v){ try{v.pause()}catch{} } closeModal('videoPlayerModal'); }
window.closeVideoModal=closeVideoModal;
// ---- Kontrol volume: slider + input angka (bisa digeser atau diketik persen) ----
// volSetValue(key,v): sinkronkan slider+angka+label tanpa memanggil setter (untuk oninput live).
// volValue(key): baca nilai (clamped 0-100) dari input angka, untuk dipakai setter pada onchange.
window.volSetValue=function(key,v){
    let val=Math.max(0,Math.min(100,Math.round(+(v)||0)));
    const r=document.getElementById(key+'_r'),n=document.getElementById(key+'_n'),l=document.getElementById(key+'_l');
    if(r&&r.value!=val)r.value=val;
    if(n&&n.value!=val)n.value=val;
    if(l)l.textContent=val+'%';
};
window.volValue=function(key){const n=document.getElementById(key+'_n');return Math.max(0,Math.min(100,Math.round(+(n?n.value:0)||0)));};
// volumePair(key,value,changeCode): kembalikan HTML slider + input angka yang saling sinkron.
//   changeCode: ekspresi JS yang dipanggil saat nilai dikomit (pakai volValue('key') untuk nilai).
function volumePair(key,value,changeCode){
    const n=Number.isFinite(+(value))?Math.max(0,Math.min(100,Math.round(+(value)))):100;
    return `<div class="flex items-center gap-1.5" onclick="event.stopPropagation()" title="Volume">
        <input type="range" id="${key}_r" min="0" max="100" value="${n}" class="w-16" oninput="volSetValue('${key}',this.value)" onchange="${changeCode}">
        <input type="number" id="${key}_n" min="0" max="100" value="${n}" class="w-12 text-[10px] px-1 py-0.5 border border-outline-variant rounded text-center" oninput="volSetValue('${key}',this.value)" onchange="${changeCode}">
        <span id="${key}_l" class="text-[10px] w-7">${n}%</span>
    </div>`;
}
// volumePairLive: sama, tapi setter juga dipanggil saat digeser/ketik (untuk volume master tanpa re-render).
function volumePairLive(key,value,changeCode){
    const n=Number.isFinite(+(value))?Math.max(0,Math.min(100,Math.round(+(value)))):100;
    return `<div class="flex items-center gap-1.5" onclick="event.stopPropagation()" title="Volume">
        <input type="range" id="${key}_r" min="0" max="100" value="${n}" class="w-16" oninput="volSetValue('${key}',this.value);${changeCode}" onchange="${changeCode}">
        <input type="number" id="${key}_n" min="0" max="100" value="${n}" class="w-12 text-[10px] px-1 py-0.5 border border-outline-variant rounded text-center" oninput="volSetValue('${key}',this.value);${changeCode}" onchange="${changeCode}">
        <span id="${key}_l" class="text-[10px] w-7">${n}%</span>
    </div>`;
}
function setTrackVol(i,v){tracks[i].volume=parseInt(v);saveLocal();renderTracks();if(currentPlaylist[currentPlaylistIndex]?.id===tracks[i].id)audio.volume=v/100*settings.volume/100}
window.setTrackVol=setTrackVol;
// Aturan hapus track:
//  - Admin boleh hapus SEMUA.
//  - User biasa hanya boleh hapus track miliknya (owner=id user).
//  - Lagu gdrive yang dibagikan admin (owner='shared') TIDAK boleh dihapus user biasa.
function canDeleteTrack(t){
    if(!t)return false;
    if(currentUser&&currentUser.role==='admin')return true;
    if(t.type!=='gdrive')return true;              // upload lokal/online milik user sendiri
    return !!(t.owner&&t.owner===currentUser.id);  // gdrive: hanya milik sendiri
}
window.canDeleteTrack=canDeleteTrack;
async function removeTrack(i){
    const t=tracks?.[i];if(!t)return;
    if(!canDeleteTrack(t)){toast('Tidak bisa dihapus — lagu ini dibagikan oleh admin');return}
    if(!confirm('Hapus?'))return;
    if(t.type==='offline'){try{await deleteBlob(t.id)}catch(e){}}
    tracks.splice(i,1);saveLocal();renderTracks();toast('Dihapus');
}
window.removeTrack=removeTrack;
function playTrack(i){const t=tracks[i];if(!t)return;if(isVideoTrack(t)){playVideoTrack(i);return}if(t.type==='offline'&&t._localAvailable===false){toast('File lokal tidak tersedia di perangkat ini');return}isLibraryPlaying=true;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;activeScheduleId=null;manualPauseKey=null;activeScheduleVolumePct=100;manualOverrideUntil=Date.now()+7200000;currentPlaylist=getUserAudios().filter(x=>x._localAvailable!==false);currentPlaylistIndex=currentPlaylist.indexOf(t);if(currentPlaylistIndex<0)currentPlaylistIndex=0;loadAndPlay()}
window.playTrack=playTrack;
function playAllTracks(){const ut=getUserAudios().filter(x=>x._localAvailable!==false);if(!ut.length){toast(libMediaFilter==='video'?'Daftar Video tidak diputar dari sini — klik item untuk preview':'Tidak ada lagu');return}isLibraryPlaying=true;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;activeScheduleId=null;manualPauseKey=null;activeScheduleVolumePct=100;manualOverrideUntil=Date.now()+7200000;currentPlaylist=settings.shuffle?[...ut].sort(()=>Math.random()-.5):[...ut];currentPlaylistIndex=0;loadAndPlay()}
window.playAllTracks=playAllTracks;

// ========== PLAYER ==========
let _autoplayBlocked = false;
function _handlePlayPromise(p){
    if(p && typeof p.then === 'function'){
        p.then(()=>{
            _autoplayBlocked = false;
            isPlaying = true;
            updatePlayPauseBtn();
        }).catch(err=>{
            console.warn('audio.play() gagal:', err?.name, err?.message);
            isPlaying = false;
            if(err?.name === 'NotAllowedError'){
                _autoplayBlocked = true;
                toast('Klik di mana saja pada halaman untuk mengaktifkan audio otomatis');
            }
            updatePlayPauseBtn();
        });
    }
}
// Buka kunci audio otomatis jika sebelumnya terblokir Autoplay Policy browser
['click','keydown','touchstart'].forEach(ev=>{
    window.addEventListener(ev, ()=>{
        if(_autoplayBlocked){
            _autoplayBlocked = false;
            if(currentPlaylist.length && currentPlaylistIndex >= 0 && audio.paused){
                _handlePlayPromise(audio.play());
            } else {
                // Unlock audio context ringan
                try{ audio.play().then(()=>audio.pause()).catch(()=>{}); }catch{}
            }
        }
    }, { passive: true });
});

function loadAndPlay(resumePos){
    if(currentPlaylistIndex<0||currentPlaylistIndex>=currentPlaylist.length)return;
    const t=currentPlaylist[currentPlaylistIndex];
    if(isVideoTrack(t)){ playEventVideoCurrent(); return; }
    stopEventVideo();
    audio.src=normalizeGdrive(t.src);
    audio.volume=(activeScheduleVolumePct/100)*(t.volume||100)/100*(settings.volume/100);
    audio.onloadedmetadata=()=>{
        if(resumePos&&resumePos>0&&resumePos<audio.duration){audio.currentTime=resumePos}
        const cur=currentPlaylist[currentPlaylistIndex];
        if(cur&&!(cur.duration>0)&&audio.duration>0){
            cur.duration=audio.duration;
            if(isNeonConfigured()){try{getNeonClient().from('tracks').update({duration:cur.duration}).eq('id',cur.id)}catch(e){}}
        }
    };
    isPlaying=true;
    _handlePlayPromise(audio.play());
    updatePlayPauseBtn();renderTracks();renderUpacaras();
}
function resumePlaying(){
    if(currentPlaylistIndex<0||currentPlaylistIndex>=currentPlaylist.length)return;
    const t=currentPlaylist[currentPlaylistIndex];
    if(isVideoTrack(t)){ playEventVideoCurrent(); return; }
    stopEventVideo();
    audio.src=normalizeGdrive(t.src);
    audio.volume=(activeScheduleVolumePct/100)*(t.volume||100)/100*(settings.volume/100);
    audio.onloadedmetadata=()=>{if(pausedPosition>0&&pausedPosition<audio.duration){audio.currentTime=pausedPosition}};
    isPlaying=true;
    _handlePlayPromise(audio.play());
    updatePlayPauseBtn();renderTracks();renderUpacaras();
}
function togglePlayPause(){
    manualOverrideUntil=Date.now()+7200000;
    if(isPlaying){
        audio.pause();isPlaying=false;pausedPosition=audio.currentTime;
        manualPauseKey=new Date().toDateString()+'|'+(activeScheduleId||'-');
    }else{
        manualPauseKey=null;
        if(currentPlaylist.length>0&&currentPlaylistIndex>=0){resumePlaying()}
        else{audio.play().catch(()=>{});isPlaying=true}
    }
    updatePlayPauseBtn();
}
window.togglePlayPause=togglePlayPause;
function updateBottomPlayerBar(){
    const bar = $('bottomPlayerBar');
    if (!bar) return;
    const cur = currentPlaylist[currentPlaylistIndex];
    if ((isPlaying || pausedPosition > 0 || (audio.currentTime > 0 && !audio.ended)) && cur) {
        bar.classList.remove('hidden');
        
        const titleEl = $('bottomTrackTitle');
        if (titleEl && titleEl.textContent !== cur.name) titleEl.textContent = cur.name;
        
        const badgeEl = $('bottomTrackBadge');
        if (badgeEl) {
            const isGdrive = cur.type === 'gdrive';
            const isOffline = cur.type === 'offline';
            badgeEl.textContent = isOffline ? 'Lokal' : (isGdrive ? 'GDrive' : 'Online');
            badgeEl.className = isOffline 
                ? 'px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-100 text-emerald-800'
                : (isGdrive 
                    ? 'px-1.5 py-0.2 rounded text-[9px] font-semibold bg-blue-100 text-blue-800'
                    : 'px-1.5 py-0.2 rounded text-[9px] font-semibold bg-purple-100 text-purple-800');
        }
        
        const iconEl = $('bottomTrackIcon');
        if (iconEl) iconEl.textContent = cur.type === 'gdrive' ? 'drive_file_move' : (cur.type === 'offline' ? 'computer' : 'music_note');

        const pi = $('bottomPlayPauseIcon');
        if (pi) pi.textContent = isPlaying ? 'pause' : 'play_arrow';
        
        const shufBtn = $('bottomShuffleBtn');
        if (shufBtn) shufBtn.className = settings.shuffle 
            ? 'p-1.5 text-emerald-600 hover:text-emerald-700 transition' 
            : 'p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition';
            
        const repBtn = $('bottomRepeatBtn');
        if (repBtn) repBtn.className = settings.repeat 
            ? 'p-1.5 text-emerald-600 hover:text-emerald-700 transition' 
            : 'p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition';
            
        const volSlider = $('bottomVolumeSlider');
        if (volSlider && document.activeElement !== volSlider) volSlider.value = settings.volume;
        const volLbl = $('bottomVolumeLabel');
        if (volLbl) volLbl.textContent = settings.volume + '%';
        const volIco = $('bottomVolumeIcon');
        if (volIco) volIco.textContent = settings.volume === 0 ? 'volume_off' : (settings.volume < 40 ? 'volume_down' : 'volume_up');
    } else {
        bar.classList.add('hidden');
    }
}
window.updateBottomPlayerBar = updateBottomPlayerBar;

let _prevVolume = 70;
function toggleMute(){
    if (settings.volume > 0) {
        _prevVolume = settings.volume;
        setMasterVolume(0);
    } else {
        setMasterVolume(_prevVolume || 70);
    }
}
window.toggleMute = toggleMute;

function stopPlayback(){
    audio.pause();
    isPlaying=false;
    pausedPosition=0;
    activeScheduleId=null;
    manualPauseKey=null;
    manualOverrideUntil=0;
    isLibraryPlaying=false;
    currentPlaylist=[];
    currentPlaylistIndex=-1;
    updatePlayPauseBtn();
    renderTracks();
    renderUpacaras();
}
window.stopPlayback=stopPlayback;

function updatePlayPauseBtn(){
    const pi=$('playPauseIcon');if(pi)pi.textContent=isPlaying?'pause':'play_arrow';
    document.querySelectorAll('[data-sched-icon]').forEach(el=>{el.textContent=(isPlaying&&activeScheduleId===el.getAttribute('data-sched-icon'))?'pause':'play_arrow'});
    renderUpacaras();
    updateBottomPlayerBar();
}
function nextTrack(){
    if(currentPlaylistIndex<currentPlaylist.length-1){
        if(stopAfterCurrentSong){isPlaying=false;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;stopEventVideo();updatePlayPauseBtn();renderUpacaras();return}
        currentPlaylistIndex++;pausedPosition=0;loadAndPlay()
    }else if(!stopAfterPlaylist&&!stopAfterCurrentSong&&(settings.repeat||loopPlaylist)){
        currentPlaylistIndex=0;pausedPosition=0;loadAndPlay()
    }else{
        isPlaying=false;pausedPosition=0;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;
        activeScheduleId=null;currentPlaylist=[];currentPlaylistIndex=-1;
        stopEventVideo();updatePlayPauseBtn();renderUpacaras();
    }
}
window.nextTrack=nextTrack;
function prevTrack(){const cur=currentPlaylist[currentPlaylistIndex];if(cur&&isVideoTrack(cur)){if(currentPlaylistIndex>0){currentPlaylistIndex--;pausedPosition=0;loadAndPlay()}return}if(audio.currentTime>3){audio.currentTime=0;return}if(currentPlaylistIndex>0){currentPlaylistIndex--;pausedPosition=0;loadAndPlay()}}
window.prevTrack=prevTrack;
function seekTrack(e){
    const bar=e.currentTarget;
    const rect=bar.getBoundingClientRect();
    const pct=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
    if(audio.duration){audio.currentTime=pct*audio.duration;pausedPosition=0}
}
window.seekTrack=seekTrack;
function setMasterVolume(v){
    const val = parseInt(v) || 0;
    settings.volume = val;
    if(currentPlaylist[currentPlaylistIndex]) audio.volume = (currentPlaylist[currentPlaylistIndex].volume||100)/100*(val/100);
    const ev = eventVideoEl(); if(ev) try{ ev.volume = val/100; }catch{}
    const pv = $('videoPlayerEl'); if(pv) try{ pv.volume = val/100; }catch{}
    const volSlider = $('bottomVolumeSlider');
    if(volSlider && volSlider.value != val) volSlider.value = val;
    const volLbl = $('bottomVolumeLabel');
    if(volLbl) volLbl.textContent = val + '%';
    const volIco = $('bottomVolumeIcon');
    if(volIco) volIco.textContent = val === 0 ? 'volume_off' : (val < 40 ? 'volume_down' : 'volume_up');
    saveLocal();
}
window.setMasterVolume=setMasterVolume;
audio.ontimeupdate=()=>{
    if(audio.duration){
        const pct = (audio.currentTime/audio.duration*100)+'%';
        const timeTxt = formatTime(audio.currentTime)+' / '+formatTime(audio.duration);
        
        const pf=$('playerProgressFill');if(pf)pf.style.width=pct;
        const pc=$('playingTime');if(pc)pc.textContent=timeTxt;
        const bpf=$('bottomPlayerProgress');if(bpf)bpf.style.width=pct;
        const bpt=$('bottomTrackTime');if(bpt)bpt.textContent=timeTxt;
        
        const dpf=$('dashPlayerFill');if(dpf)dpf.style.width=pct;
        const dpt=$('dashPlayerTime');if(dpt)dpt.textContent=timeTxt;
        const upf=$('upProgressFill');if(upf)upf.style.width=pct;
        const upt=$('upPlayingTime');if(upt)upt.textContent=timeTxt;
        const upn=$('upTrackName');if(upn){const c=currentPlaylist[currentPlaylistIndex];if(c)upn.textContent=c.name}
        const upi=$('upPlayPauseIcon');if(upi)upi.textContent=isPlaying?'pause':'play_arrow';
        const evf=$('evProgressFill');if(evf)evf.style.width=pct;
        const evt=$('evPlayingTime');if(evt)evt.textContent=timeTxt;
        const evn=$('evTrackName');if(evn){const c2=currentPlaylist[currentPlaylistIndex];if(c2)evn.textContent=c2.name}
        const evi=$('evPlayPauseIcon');if(evi)evi.textContent=isPlaying?'pause':'play_arrow';
    }
    const dptr=$('dashPlayerTrack');if(dptr){const cur=currentPlaylist[currentPlaylistIndex];if(cur&&dptr.textContent!==cur.name)dptr.textContent=cur.name}
    const bpi=$('bottomPlayPauseIcon');if(bpi&&bpi.textContent!==(isPlaying?'pause':'play_arrow'))bpi.textContent=isPlaying?'pause':'play_arrow';
};
// Lanjutkan otomatis ke lagu berikutnya ketika satu lagu selesai diputar (playlist/jadwal).
// Khusus pemutaran dari Library (playTrack/playAllTracks): cukup BERHENTI, tidak lanjut ke lagu berikutnya.
audio.onended=()=>{if(isPrayerTime)return;if(isLibraryPlaying){isLibraryPlaying=false;audio.currentTime=0;pausedPosition=0;isPlaying=false;stopAfterPlaylist=false;loopPlaylist=false;activeScheduleId=null;manualPauseKey=null;manualOverrideUntil=0;updatePlayPauseBtn();renderTracks();renderUpacaras();return}nextTrack()};

// ========== PLAYLIST ==========
function openPlaylistModal(id){
    editingType='playlist';editingId=id||null;
    $('playlistModalTitle').textContent=id?'Edit Playlist':'Buat Playlist';
    $('playlistNameInput').value=id?playlists.find(p=>p.id===id)?.name||'':'';
    editingPlaylistIds=id?[...playlists.find(p=>p.id===id)?.track_ids||[]]:[];
    renderPlaylistPicker();
    $('playlistModal').classList.add('active');
}
window.openPlaylistModal=openPlaylistModal;
function renderPlaylistPicker(){
    const ut=getUserAudios();const sel=$('playlistTrackSelect');
    const c=document.createElement('div');c.className='space-y-1';
    if(!ut.length){c.innerHTML='<p class="text-xs text-on-surface-variant py-1">Upload lagu dulu ke Library</p>'}
    else ut.forEach(t=>{
        const unavailable=t.type==='offline'&&t._localAvailable===false;
        const row=document.createElement('label');
        row.className='flex items-center gap-2 p-1.5 rounded hover:bg-gray-50 cursor-pointer text-xs';
        row.style.cssText='border:1px solid transparent;'+(editingPlaylistIds.includes(t.id)?'border-color:#50C878;background:#eef6f0;':'');
        const cb=document.createElement('input');
        cb.type='checkbox';cb.value=t.id;cb.checked=editingPlaylistIds.includes(t.id);
        cb.className='shrink-0 accent-[#50C878]';
        cb.addEventListener('change',()=>togglePlaylistTrack(t.id));
        row.appendChild(cb);
        const info=document.createElement('span');
        info.className='flex-1 min-w-0';
        info.textContent=t.name+(unavailable?' (file lokal tidak tersedia)':'');
        if(unavailable)info.classList.add('text-red-400');
        row.appendChild(info);
        c.appendChild(row);
    });
    sel.replaceChildren(c);
    renderPlaylistOrder();
}
window.renderPlaylistPicker=renderPlaylistPicker;
function renderPlaylistOrder(){
    const ord=$('playlistOrderList');if(!ord)return;
    ord.innerHTML=editingPlaylistIds.length?editingPlaylistIds.map((tid,i)=>{
        const t=tracks.find(x=>x.id===tid);if(!t)return'';
        return`<div class="flex items-center gap-1.5 p-1.5 rounded text-xs" style="background:#eef6f0">
            <span class="w-4 text-center text-on-surface-variant font-bold">${i+1}</span>
            <span class="flex-1 min-w-0 truncate">${t.name}</span>
            <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();movePlaylistTrack(${i},-1)" ${i===0?'disabled':''}><span class="material-symbols-outlined text-[14px]">arrow_upward</span></button>
            <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();movePlaylistTrack(${i},1)" ${i===editingPlaylistIds.length-1?'disabled':''}><span class="material-symbols-outlined text-[14px]">arrow_downward</span></button>
            <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-200 text-red-500" onclick="event.stopPropagation();removePlaylistTrack('${tid}')"><span class="material-symbols-outlined text-[14px]">close</span></button>
        </div>`;
    }).join(''):'<p class="text-[11px] text-on-surface-variant py-1">Belum ada lagu dipilih</p>';
}
function togglePlaylistTrack(id){
    if(editingPlaylistIds.includes(id))editingPlaylistIds=editingPlaylistIds.filter(x=>x!==id);
    else editingPlaylistIds.push(id);
    // Jangan render ulang seluruh daftar — cukup sinkronkan status checkbox & urutan,
    // agar checkbox tidak hilang/kehilangan fokus saat memilih beberapa lagu.
    syncPlaylistCheckboxes();
    renderPlaylistOrder();
}
window.togglePlaylistTrack=togglePlaylistTrack;
function movePlaylistTrack(i,dir){const j=i+dir;if(j<0||j>=editingPlaylistIds.length)return;[editingPlaylistIds[i],editingPlaylistIds[j]]=[editingPlaylistIds[j],editingPlaylistIds[i]];syncPlaylistCheckboxes();renderPlaylistOrder();}
window.movePlaylistTrack=movePlaylistTrack;
function removePlaylistTrack(id){editingPlaylistIds=editingPlaylistIds.filter(x=>x!==id);syncPlaylistCheckboxes();renderPlaylistOrder();}
window.removePlaylistTrack=removePlaylistTrack;
function syncPlaylistCheckboxes(){
    const sel=$('playlistTrackSelect');if(!sel)return;
    sel.querySelectorAll('input[type=checkbox]').forEach(cb=>{cb.checked=editingPlaylistIds.includes(cb.value);const lab=cb.closest('label');if(lab){lab.style.borderColor=cb.checked?'#50C878':'transparent';lab.style.background=cb.checked?'#eef6f0':'';}});
}
async function savePlaylist(){
    const name=$('playlistNameInput').value.trim();if(!name){toast('Nama harus diisi');return}
    const ids=[...editingPlaylistIds];
    if(!ids.length){toast('Pilih minimal 1 lagu');return}
    if(editingId){
        if(isNeonConfigured())await getNeonClient().from('playlists').update({name,track_ids:ids}).eq('id',editingId);
        const p=playlists.find(p=>p.id===editingId);if(p){p.name=name;p.track_ids=ids}
    }else{
        const pl={id:genId(),name,track_ids:ids,owner:currentUser.id};
        if(isNeonConfigured()){await getNeonClient().from('playlists').insert(pl);playlists.unshift(pl)}
        else playlists.push(pl);
    }
    saveLocal();renderPlaylists();closeModal('playlistModal');toast('Tersimpan');
}
window.savePlaylist=savePlaylist;
function renderPlaylists(){
    const c=$('playlistList');
    const up=currentUser?.role==='admin'?playlists:playlists.filter(p=>p.owner===currentUser.id);
    if(!up.length){c.innerHTML='<div class="glass-card rounded-xl p-8 text-center text-on-surface-variant"><span class="material-symbols-outlined text-3xl text-slate-300 mb-1">queue_music</span><p class="text-xs font-medium">Belum ada playlist. Klik "+ Buat Playlist" untuk memulai.</p></div>';return}
    c.innerHTML=up.map(p=>{
        const tn=p.track_ids.map(id=>tracks.find(t=>t.id===id)?.name||'?').join(', ') || 'Belum ada lagu';
        return`<div class="glass-card rounded-xl p-3.5 sm:p-4 hover:border-slate-300 transition-colors">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="flex items-center gap-3.5 min-w-0 flex-1">
                    <div class="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-[20px]">queue_music</span></div>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <h3 class="text-sm font-bold text-slate-900 truncate">${p.name}</h3>
                            <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold shrink-0">${p.track_ids.length} lagu</span>
                        </div>
                        <p class="text-xs text-on-surface-variant truncate mt-0.5">${tn}</p>
                    </div>
                </div>
                <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100 sm:pt-0 sm:border-t-0 shrink-0">
                    <button class="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg text-white hover:opacity-95 transition" style="background:#50C878" onclick="playPlaylist('${p.id}')"><span class="material-symbols-outlined text-[15px]">play_arrow</span>Putar</button>
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition" onclick="openPlaylistModal('${p.id}')"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition" onclick="removePlaylist('${p.id}')"><span class="material-symbols-outlined text-[14px]">delete</span>Hapus</button>
                </div>
            </div>
        </div>`;
    }).join('');
}
function playPlaylist(id){const p=playlists.find(p=>p.id===id);if(!p)return;const plTracks=p.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean).filter(x=>x.type==='online'||x.type==='gdrive'||x._localAvailable!==false);if(!plTracks.length){toast('Kosong / file lokal tidak tersedia');return}isLibraryPlaying=false;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;activeScheduleId=null;manualPauseKey=null;activeScheduleVolumePct=100;manualOverrideUntil=Date.now()+7200000;currentPlaylist=settings.shuffle?[...plTracks].sort(()=>Math.random()-.5):[...plTracks];currentPlaylistIndex=0;loadAndPlay();toast('Putar: '+p.name)}
window.playPlaylist=playPlaylist;
async function removePlaylist(id){if(!confirm('Hapus?'))return;playlists=playlists.filter(p=>p.id!==id);saveLocal();renderPlaylists();toast('Dihapus')}
window.removePlaylist=removePlaylist;

// ========== UPACARA ==========
function openUpacaraModal(id){
    editingType='upacara';editingId=id||null;
    $('upacaraModalTitle').textContent=id?'Edit Nama Upacara':'Buat Upacara';
    $('upacaraName').value=id?upacaras.find(u=>u.id===id)?.name||'':'';
    $('upacaraModal').classList.add('active');
}
window.openUpacaraModal=openUpacaraModal;
async function saveUpacara(){
    const name=$('upacaraName').value.trim();if(!name){toast('Nama harus diisi');return}
    if(editingId){
        if(isNeonConfigured())await getNeonClient().from('upacaras').update({name}).eq('id',editingId);
        const u=upacaras.find(u=>u.id===editingId);if(u)u.name=name;
    }else{
        const up={id:genId(),name,track_ids:[],play_once:true,owner:currentUser.id};
        if(isNeonConfigured()){await getNeonClient().from('upacaras').insert(up);upacaras.unshift(up)}
        else upacaras.push(up);
        activeUpacaraId=up.id;
    }
    saveLocal();renderUpacaras();closeModal('upacaraModal');toast('Tersimpan');
}
window.saveUpacara=saveUpacara;
let upacaraAddTarget=null;
let activeUpacaraId=null;
function openUpacara(uid){activeUpacaraId=uid;renderUpacaras();}
window.openUpacara=openUpacara;
function backFromUpacara(){activeUpacaraId=null;renderUpacaras();}
window.backFromUpacara=backFromUpacara;
function setTrackVolById(tid,v){const gi=tracks.findIndex(t=>t.id===tid);if(gi>=0){setTrackVol(gi,v);renderUpacaras();}}
window.setTrackVolById=setTrackVolById;
function openAddSongToUpacara(uid){upacaraAddTarget=uid;$('upacaraTrackModal').classList.add('active');renderUpacaraSongPicker(uid)}
window.openAddSongToUpacara=openAddSongToUpacara;
function renderUpacaraSongPicker(uid){
    const u=upacaras.find(u=>u.id===uid);const ex=new Set(u?.track_ids||[]);
    const ut=getUserAudios();const c=$('upacaraSongPicker');
    if(!ut.length){c.innerHTML='<p class="text-xs text-on-surface-variant">Belum ada lagu di library</p>';return}
    c.innerHTML=ut.map(t=>`<label class="flex items-center gap-2 p-1.5 rounded hover:bg-gray-50 cursor-pointer text-xs"><input type="checkbox" value="${t.id}" ${ex.has(t.id)?'checked':''}> ${t.name}</label>`).join('');
}
window.renderUpacaraSongPicker=renderUpacaraSongPicker;
async function addSongsToUpacara(){
    const u=upacaras.find(u=>u.id===upacaraAddTarget);if(!u)return;
    const ids=Array.from($('upacaraSongPicker').querySelectorAll('input:checked')).map(c=>c.value);
    const merged=Array.from(new Set([...u.track_ids,...ids]));
    u.track_ids=merged;
    if(isNeonConfigured())await getNeonClient().from('upacaras').update({track_ids:merged}).eq('id',u.id);
    saveLocal();closeModal('upacaraTrackModal');renderUpacaras();toast('Lagu ditambahkan');
}
window.addSongsToUpacara=addSongsToUpacara;
function removeSongFromUpacara(uid,tid){
    const u=upacaras.find(u=>u.id===uid);if(!u)return;
    u.track_ids=u.track_ids.filter(id=>id!==tid);
    if(isNeonConfigured())getNeonClient().from('upacaras').update({track_ids:u.track_ids}).eq('id',uid);
    saveLocal();renderUpacaras();
}
window.removeSongFromUpacara=removeSongFromUpacara;
async function moveUpacaraSong(uid,tid,dir){
    const u=upacaras.find(u=>u.id===uid);if(!u)return;
    const i=u.track_ids.indexOf(tid);const j=i+dir;
    if(i<0||j<0||j>=u.track_ids.length)return;
    [u.track_ids[i],u.track_ids[j]]=[u.track_ids[j],u.track_ids[i]];
    if(isNeonConfigured())await getNeonClient().from('upacaras').update({track_ids:u.track_ids}).eq('id',u.id);
    saveLocal();renderUpacaras();
}
window.moveUpacaraSong=moveUpacaraSong;
window.removeSongFromUpacara=removeSongFromUpacara;
function toggleUpacaraSong(uid,tid){
    const u=upacaras.find(u=>u.id===uid);if(!u)return;
    const list=u.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean);
    const idx=list.findIndex(t=>t.id===tid);
    const currentlyPlaying=isPlaying&&currentPlaylist.length&&currentPlaylist[currentPlaylistIndex]?.id===tid&&stopAfterPlaylist;
    if(currentlyPlaying){audio.pause();isPlaying=false;pausedPosition=audio.currentTime;updatePlayPauseBtn();renderUpacaras();return}
    if(idx<0)return;
    stopAfterPlaylist=true;loopPlaylist=false;stopAfterCurrentSong=true;activeScheduleId=null;manualPauseKey=null;activeScheduleVolumePct=100;currentPlaylist=list;currentPlaylistIndex=idx;pausedPosition=0;loadAndPlay();renderUpacaras();
}
window.toggleUpacaraSong=toggleUpacaraSong;
function renderUpacaras(){
    const c=$('upacaraList');
    if(activeUpacaraId){
        const u=upacaras.find(u=>u.id===activeUpacaraId);
        if(!u){activeUpacaraId=null;return renderUpacaras();}
        const list=u.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean);
        const songs=list.length?list.map((t,idx)=>{
            const playingThis=isPlaying&&currentPlaylist.length&&currentPlaylist[currentPlaylistIndex]?.id===t.id&&stopAfterPlaylist;
            const vol=typeof t.volume==='number'?t.volume:100;
            return`<div class="flex items-center gap-2 p-2 rounded-lg" style="background:#eef6f0">
                <button class="w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0" style="background:#50C878" onclick="toggleUpacaraSong('${u.id}','${t.id}')"><span class="material-symbols-outlined text-[16px]">${playingThis?'pause':'play_arrow'}</span></button>
                <div class="flex-1 min-w-0"><p class="text-sm font-medium truncate">${t.name}</p><p class="text-[11px] text-on-surface-variant">${t.type==='online'?'Online':formatTime(t.duration)}</p></div>
                ${volumePair('up_'+t.id,vol,"setTrackVolById('"+t.id+"',volValue('up_"+t.id+"'))")}
                <div class="flex items-center gap-0.5">
                    <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();moveUpacaraSong('${u.id}','${t.id}',-1)" ${idx===0?'disabled':''}><span class="material-symbols-outlined text-[14px]">arrow_upward</span></button>
                    <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-200" onclick="event.stopPropagation();moveUpacaraSong('${u.id}','${t.id}',1)" ${idx===list.length-1?'disabled':''}><span class="material-symbols-outlined text-[14px]">arrow_downward</span></button>
                    <button class="w-6 h-6 rounded flex items-center justify-center hover:bg-gray-100 text-on-surface-variant" onclick="removeSongFromUpacara('${u.id}','${t.id}')"><span class="material-symbols-outlined text-[14px]">delete</span></button>
                </div>
            </div>`;
        }).join(''):'<p class="text-xs text-on-surface-variant py-2">Belum ada lagu. Klik "+ Lagu" untuk menambah.</p>';
        const cur=currentPlaylist[currentPlaylistIndex];
        const curInUp=cur&&u.track_ids.includes(cur.id);
        const upPlaying=isPlaying;
        const upBar=curInUp?`<div class="glass-card rounded-xl p-3 mb-3" style="background:#eef6f0">
                <div class="flex items-center gap-2 mb-2">
                    <div class="w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0" style="background:#50C878"><span class="material-symbols-outlined text-[16px]">${upPlaying?'graphic_eq':'music_note'}</span></div>
                    <div class="flex-1 min-w-0"><p class="text-sm font-bold text-green-700 truncate" id="upTrackName">${cur.name}</p><p class="text-[11px] text-on-surface-variant" id="upPlayingTime">${formatTime(audio.currentTime||0)} / ${formatTime(audio.duration||0)}</p></div>
                    <div class="flex items-center gap-0.5">
                        <button class="w-7 h-7 rounded-full bg-white flex items-center justify-center hover:bg-gray-100" onclick="event.stopPropagation();prevTrack()"><span class="material-symbols-outlined text-[14px]">skip_previous</span></button>
                        <button class="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0" style="background:#50C878" onclick="event.stopPropagation();togglePlayPause()"><span class="material-symbols-outlined text-[16px]" id="upPlayPauseIcon">${upPlaying?'pause':'play_arrow'}</span></button>
                        <button class="w-7 h-7 rounded-full bg-white flex items-center justify-center hover:bg-gray-100" onclick="event.stopPropagation();nextTrack()"><span class="material-symbols-outlined text-[14px]">skip_next</span></button>
                    </div>
                </div>
                <div class="flex items-center gap-2">
                    <div class="player-progress flex-1" onclick="event.stopPropagation();seekTrack(event)" style="height:4px"><div class="player-progress-fill" id="upProgressFill" style="width:${cur.duration>0?(audio.currentTime/cur.duration*100):0}%"></div></div>
                    <div class="flex items-center gap-1">
                        <span class="material-symbols-outlined text-[12px] text-on-surface-variant">volume_up</span>
                        ${volumePairLive('mv_up',settings.volume,"setMasterVolume(volValue('mv_up'))")}
                    </div>
                </div>
            </div>`:'';
        c.innerHTML=`<div class="flex items-center gap-2 mb-3">
                <button class="text-sm flex items-center gap-1 text-on-surface-variant" onclick="backFromUpacara()"><span class="material-symbols-outlined text-[18px]">arrow_back</span>Kembali</button>
                <button class="ml-auto text-[11px] px-2.5 py-1 rounded border border-outline-variant" onclick="openUpacaraModal('${u.id}')">Edit Nama</button>
            </div>
            ${upBar}
            <div class="glass-card rounded-xl p-4 mb-3">
                <h3 class="text-base font-bold mb-1">${u.name}</h3>
                <p class="text-[11px] text-on-surface-variant mb-3">${list.length} lagu • 1x putar (tanpa loop)</p>
                <div class="space-y-1.5 mb-3">${songs}</div>
                <div class="flex flex-wrap gap-1.5">
                    <button class="text-[11px] px-3 py-1.5 rounded border border-outline-variant" onclick="openAddSongToUpacara('${u.id}')">+ Lagu</button>
                </div>
            </div>`;
        return;
    }
    const uu=currentUser?.role==='admin'?upacaras:upacaras.filter(u=>u.owner===currentUser.id);
    if(!uu.length){c.innerHTML='<div class="glass-card rounded-xl p-8 text-center text-on-surface-variant"><span class="material-symbols-outlined text-3xl text-slate-300 mb-1">event</span><p class="text-xs font-medium">Belum ada upacara. Klik "+ Buat Upacara", lalu klik kartu untuk menambah lagu.</p></div>';return}
    c.innerHTML=uu.map(u=>{
        const n=u.track_ids.length;
        return`<div class="glass-card rounded-xl p-3.5 sm:p-4 cursor-pointer hover:border-slate-300 transition-colors" onclick="openUpacara('${u.id}')">
            <div class="flex justify-between items-center gap-3">
                <div class="flex items-center gap-3.5 min-w-0 flex-1">
                    <div class="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><span class="material-symbols-outlined text-[20px]">event</span></div>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <h3 class="text-sm font-bold text-slate-900 truncate">${u.name}</h3>
                            <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold shrink-0">${n} lagu</span>
                        </div>
                        <p class="text-xs text-on-surface-variant mt-0.5">Putar 1x berurutan &bull; Klik kartu untuk kelola lagu</p>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0" onclick="event.stopPropagation()">
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition" onclick="openUpacaraModal('${u.id}')"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition" onclick="removeUpacara('${u.id}')"><span class="material-symbols-outlined text-[14px]">delete</span>Hapus</button>
                </div>
            </div>
        </div>`;
    }).join('');
}
window.renderUpacaras=renderUpacaras;
async function removeUpacara(id){if(!confirm('Hapus?'))return;upacaras=upacaras.filter(u=>u.id!==id);if(activeUpacaraId===id)activeUpacaraId=null;saveLocal();renderUpacaras();toast('Dihapus')}
window.removeUpacara=removeUpacara;

// ========== VIDEO PLAYER (modal) untuk item video di playlist/jadwal/library ==========
// Video diputar di modal #videoPlayerModal agar tidak mengganggu pemutar audio utama.
let isEventVideoPlaying=false;
function eventVideoEl(){ return document.getElementById('videoPlayerEl'); }
function stopEventVideo(){
    isEventVideoPlaying=false;
    const v=eventVideoEl();
    if(v){ try{ v.pause(); }catch{} }
}
window.stopEventVideo=stopEventVideo;
function wireModalVideo(){
    const v=eventVideoEl();if(!v||v._mvWired)return;v._mvWired=true;
    v.addEventListener('ended',()=>{
        isEventVideoPlaying=false;
        const cur=currentPlaylist[currentPlaylistIndex];
        // Hanya lanjutkan playlist bila video yang selesai memang item aktif playlist.
        // Preview manual (library/broadcast) tidak boleh mengganggu playlist utama.
        if(!(v.dataset&&cur&&v.dataset.tid===cur.id))return;
        if(isPrayerTime)return;
        if(isLibraryPlaying){
            isLibraryPlaying=false;isPlaying=false;pausedPosition=0;
            stopAfterPlaylist=false;loopPlaylist=false;activeScheduleId=null;manualPauseKey=null;manualOverrideUntil=0;
            updatePlayPauseBtn();renderTracks();renderUpacaras();return;
        }
        if(stopAfterCurrentSong){isPlaying=false;stopAfterPlaylist=false;loopPlaylist=false;stopAfterCurrentSong=false;updatePlayPauseBtn();renderUpacaras();return}
        nextTrack();
    });
    v.addEventListener('play',()=>{ isEventVideoPlaying=true; });
    v.addEventListener('pause',()=>{ if(v.ended)return; isEventVideoPlaying=!v.paused&&!v.ended; });
}
// Putar item video yang sedang aktif di currentPlaylist (dipakai loadAndPlay/next/prev)
function playEventVideoCurrent(){
    const t=currentPlaylist[currentPlaylistIndex];
    if(!t||!isVideoTrack(t)) return;
    try{ audio.pause(); }catch{}
    isPlaying=false; pausedPosition=0;
    isLibraryPlaying=false; stopAfterPlaylist=true; loopPlaylist=false;
    const v=eventVideoEl();
    if(!v){ toast('Pemutar video tidak tersedia'); updatePlayPauseBtn(); return; }
    wireModalVideo();
    try{ v.volume=(settings.volume||70)/100; }catch{}
    const src=(t.type==='gdrive')?normalizeGdrive(t.src):(t.src||'');
    if(!src){ toast('File video tidak tersedia'); updatePlayPauseBtn(); return; }
    const curSrc=v.currentSrc||v.src||'';
    if(curSrc!==src&&(v.getAttribute('src')||'')!==src){ v.src=src; try{ v.load(); }catch{} }
    try{ v.dataset.tid=t.id; }catch{}
    const tt=$('videoPlayerTitle');if(tt)tt.textContent=t.name||'Video';
    $('videoPlayerModal').classList.add('active');
    const pp=v.play(); if(pp&&pp.then)pp.then(()=>{isEventVideoPlaying=true;}).catch(()=>{isEventVideoPlaying=true;});
    toast('Memutar video: '+t.name);
    updatePlayPauseBtn();
}
window.playEventVideoCurrent=playEventVideoCurrent;
// ========== JEDA ADZAN (tombol di menu Broadcast) ==========
// ON = adzan tidak bunyi + logika jeda 5 menit sebelum adzan diberhentikan.
function renderBcAdzanBtn(){
    const b=$('bcAdzanBtn');if(!b)return;
    b.textContent=eventAdzanMuted?'🕔 Jeda Adzan: ON':'🔔 Jeda Adzan: OFF';
    b.style.background=eventAdzanMuted?'#ef4444':'';
    b.style.color=eventAdzanMuted?'#fff':'';
    b.style.borderColor=eventAdzanMuted?'#ef4444':'';
}
window.renderBcAdzanBtn=renderBcAdzanBtn;
function toggleBcAdzan(){
    eventAdzanMuted=!eventAdzanMuted;
    try{ LS.set('eventAdzanMuted',eventAdzanMuted); }catch{}
    renderBcAdzanBtn();
    toast(eventAdzanMuted?'Jeda Adzan ON — adzan tidak bunyi & jeda H-5 menit dimatikan':'Jeda Adzan OFF — jadwal adzan normal kembali');
}
window.toggleBcAdzan=toggleBcAdzan;
// ========== SCHEDULES ==========
function openScheduleModal(id){
    editingType='schedule';editingId=id||null;
    $('scheduleModalTitle').textContent=id?'Edit Jadwal Musik':'Tambah Jadwal Musik';
    const s=id?schedules.find(s=>s.id===id):null;
    $('scheduleTitle').value=s?.title||'';
    $('scheduleStart').value=(s?.start_time||'08:00').slice(0,5);
    $('scheduleEnd').value=(s?.end_time||'17:00').slice(0,5);
    $('scheduleLoop').checked=s?.loop??true;
    const svol=typeof s?.volume==='number'?s.volume:100;
    volSetValue('schedModal',svol);
    $('scheduleSourceType').value=s?.source_type||'single';
    updateScheduleSourceUI();
    updateScheduleLoopUI();
    if(s)setTimeout(()=>{$('scheduleSourceId').value=s.source_id||'';updateScheduleDurationInfo()},50);
    const days=s?.days||[1,2,3,4,5];
    document.querySelectorAll('.day-check').forEach(c=>c.checked=days.includes(parseInt(c.value)));
    $('scheduleModal').classList.add('active');
}
window.openScheduleModal=openScheduleModal;
function updateScheduleSourceUI(){
    const type=$('scheduleSourceType').value;const sel=$('scheduleSourceId');
    const ut=getUserTracks();
    if(type==='single')sel.innerHTML=ut.map(t=>`<option value="${t.id}">${t.name}</option>`).join('')||'<option value="">(Belum ada lagu)</option>';
    else sel.innerHTML=playlists.filter(p=>p.owner===currentUser.id||currentUser?.role==='admin').map(p=>`<option value="${p.id}">${p.name}</option>`).join('')||'<option value="">(Belum ada playlist)</option>';
    updateScheduleDurationInfo();
}
window.updateScheduleSourceUI=updateScheduleSourceUI;
function getSourceIds(type,id){
    if(type==='single')return id?[id]:[];
    if(type==='playlist'){const p=playlists.find(p=>p.id===id);return p?[...p.track_ids]:[]}
    const u=upacaras.find(u=>u.id===id);return u?[...u.track_ids]:[];
}
function computeSourceDuration(type,id){
    return getSourceIds(type,id).reduce((a,tid)=>a+((tracks.find(t=>t.id===tid)?.duration)||0),0);
}
function updateScheduleLoopUI(){
    const loop=!$('scheduleLoop')||$('scheduleLoop').checked;
    const end=$('scheduleEnd');
    if(end){end.disabled=!loop;end.style.display=loop?'':'none'}
    const note=$('loopStopNote');if(note)note.style.display=loop?'none':'';
    updateScheduleDurationInfo();
}
window.updateScheduleLoopUI=updateScheduleLoopUI;
function formatExactEndTime(startTimeStr, durSec){
    const [sh, sm] = (startTimeStr || '00:00').split(':').map(Number);
    const totalSec = (sh * 3600) + (sm * 60) + Math.round(durSec || 0);
    const eh = Math.floor(totalSec / 3600) % 24;
    const em = Math.floor((totalSec % 3600) / 60);
    const es = totalSec % 60;
    return `${String(eh).padStart(2,'0')}:${String(em).padStart(2,'0')}:${String(es).padStart(2,'0')}`;
}
function updateScheduleDurationInfo(){
    const info=$('scheduleDurationInfo');if(!info)return;
    if(!$('scheduleLoop')||$('scheduleLoop').checked){info.textContent='Loop aktif — musik diulang hingga Jam Selesai.';info.style.color='';return}
    const type=$('scheduleSourceType').value,id=$('scheduleSourceId').value;
    if(!id){info.textContent='Pilih lagu / playlist / upacara terlebih dahulu.';info.style.color='#d97706';return}
    const ids=getSourceIds(type,id);
    const dur=computeSourceDuration(type,id);
    const unknown=ids.filter(tid=>{const t=tracks.find(x=>x.id===tid);return !(t&&t.duration>0)}).length;
    if(!dur){
        info.textContent='Durasi belum diketahui — sedang diukur otomatis dari file...';
        info.style.color='#d97706';
        ensureTrackDurations();
        return;
    }
    const startStr = $('scheduleStart').value || '00:00';
    const exactEnd = formatExactEndTime(startStr, dur);
    let txt=`Durasi ${formatTime(dur)} • Mulai ${startStr} → Selesai ${exactEnd} (1x tepat lagu)`;
    if(unknown>0){txt+=` (+${unknown} durasi belum diketahui)`;info.style.color='#d97706';ensureTrackDurations()}
    else info.style.color='';
    info.textContent=txt;
}
window.updateScheduleDurationInfo=updateScheduleDurationInfo;
async function saveSchedule(){
    const title=$('scheduleTitle').value.trim();if(!title){toast('Judul harus diisi');return}
    const days=Array.from(document.querySelectorAll('.day-check:checked')).map(c=>parseInt(c.value));
    if(!days.length){toast('Pilih minimal 1 hari');return}
    const type=$('scheduleSourceType').value,sid=$('scheduleSourceId').value,startT=$('scheduleStart').value;
    const loop=$('scheduleLoop').checked;
    let endT=$('scheduleEnd').value;
    if(!loop){
        // Tanpa loop: hitung jam selesai persis ke detik dari durasi lagu (tanpa pembulatan)
        const dur=computeSourceDuration(type,sid);
        endT=dur>0?formatExactEndTime(startT,dur):startT;
    }
    const data={title,start_time:startT,end_time:endT,days,source_type:type,source_id:sid,loop,volume:volValue('schedModal'),enabled:true,owner:currentUser.id};
    if(editingId){
        if(isNeonConfigured())await getNeonClient().from('schedules').update(data).eq('id',editingId);
        const s=schedules.find(s=>s.id===editingId);if(s)Object.assign(s,data);
    }else{
        data.id=genId();
        if(isNeonConfigured()){await getNeonClient().from('schedules').insert(data);schedules.unshift(data)}
        else schedules.push(data);
    }
    saveLocal();renderSchedules();closeModal('scheduleModal');toast('Tersimpan');
}
window.saveSchedule=saveSchedule;
function renderSchedules(){
    const c=$('scheduleList');
    populateAdzanSelectors();
    const tg=$('autoPlayToggle');if(tg)tg.checked=autoPlayEnabled;
    const hb=$('scheduleHolidayBanner'), hbt=$('scheduleHolidayBannerText');
    if(hb&&hbt){
        const nowCheck=typeof getCorrectedNow==='function'?getCorrectedNow():new Date();
        const hol=getHolidayForDate(nowCheck);
        if(isMusicPausedForHoliday(nowCheck)){
            hbt.textContent=`Hari ini Tanggal Merah (${hol.name}) — Jadwal musik dijeda otomatis. Adzan tetap aktif.`;
            hb.classList.remove('hidden');
        }else{
            hb.classList.add('hidden');
        }
    }
    const us=currentUser?.role==='admin'?schedules:schedules.filter(s=>s.owner===currentUser.id);
    if(!us.length){c.innerHTML='<div class="glass-card rounded-xl p-6 text-center text-on-surface-variant"><p class="text-xs">Belum ada jadwal</p></div>';return}
    const sorted=[...us].sort((a,b)=>{
        const[ah,am]=(a.start_time||'00:00').split(':').map(Number); const[bh,bm]=(b.start_time||'00:00').split(':').map(Number);
        const d=(ah*60+am)-(bh*60+bm); if(d!==0) return d;
        const[ae,ae2]=(a.end_time||a.start_time||'00:00').split(':').map(Number); const[be,be2]=(b.end_time||b.start_time||'00:00').split(':').map(Number);
        const de=(ae*60+ae2)-(be*60+be2); if(de!==0) return de;
        return (a.title||'').localeCompare(b.title||'');
    });
    const now=new Date();
    c.innerHTML=sorted.map(s=>{
        const win=scheduleWindow(s);
        const nm=now.getHours()*60+now.getMinutes();
        const active=s.enabled&&s.days.includes(now.getDay())&&nm>=win.sM&&nm<win.eM;
        const sc=active?'badge-active':s.enabled?'badge-waiting':'badge-disabled';
        const st=active?'Aktif':s.enabled?'Menunggu':'Nonaktif';
        let sourceName='?';
        if(s.source_type==='single')sourceName=tracks.find(t=>t.id===s.source_id)?.name||'?';
        else if(s.source_type==='playlist')sourceName=playlists.find(p=>p.id===s.source_id)?.name||'?';
        else if(s.source_type==='upacara')sourceName=upacaras.find(u=>u.id===s.source_id)?.name||'? (upacara)';
        const vol = typeof s.volume==='number'?s.volume:100;
        const durSec = computeSourceDuration(s.source_type,s.source_id);
        const durStr = durSec>0 ? formatTime(durSec) : '—';
        const exactEnd = (s.loop===false && durSec>0) ? formatExactEndTime(s.start_time, durSec) : null;
        const winDur = (()=>{ if(s.loop===false) return durStr; const[sh,sm]=s.start_time.split(':').map(Number); const[eh,em]=s.end_time.split(':').map(Number); const m=(eh*60+em)-(sh*60+sm); return m>0?`${Math.floor(m/60)}j ${m%60}m`:`${m}m`; })();
        const durLabel = s.loop===false ? durStr : `${durStr} • ${winDur}`;
        const timeSub = s.loop===false ? (exactEnd || '1x') : s.end_time;
        const timeIndicator = s.loop===false
            ? (exactEnd ? `Mulai ${s.start_time} → Selesai ${exactEnd} (1x)` : `Mulai ${s.start_time} • Selesai saat musik habis (1x)`)
            : `Mulai ${s.start_time} → Selesai ${s.end_time} (Loop)`;
        const borderAccent = active ? 'border-l-4 border-l-emerald-500' : (!s.enabled ? 'opacity-70' : '');
        return`<div class="glass-card rounded-xl p-3.5 sm:p-4 hover:border-slate-300 transition-colors ${borderAccent}">
            <div class="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
                <div class="flex items-start gap-3.5 min-w-0 flex-1">
                    <div class="shrink-0 w-20 rounded-xl bg-slate-50 border border-slate-200/80 px-2 py-2 text-center tabular-nums">
                        <div class="text-sm font-bold text-slate-900 leading-tight">${s.start_time}</div>
                        <div class="text-[10px] font-medium text-slate-500 mt-0.5">${timeSub}</div>
                    </div>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2 flex-wrap">
                            <h4 class="text-sm font-bold text-slate-900 truncate">${s.title}</h4>
                            <span class="text-[10px] px-2 py-0.5 rounded-full font-bold ${sc} shrink-0">${st}</span>
                        </div>
                        <p class="text-xs text-on-surface-variant truncate mt-0.5">${sourceName} <span class="text-slate-300 mx-1">&bull;</span> <span class="font-medium text-slate-700">${timeIndicator}</span></p>
                        <div class="flex flex-wrap items-center gap-1.5 mt-2.5">
                            <span class="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-slate-900 text-white font-semibold shrink-0"><span class="material-symbols-outlined text-[12px]">volume_up</span> ${vol}%</span>
                            <span class="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold shrink-0"><span class="material-symbols-outlined text-[12px]">schedule</span> ${durLabel}</span>
                            <span class="inline-flex gap-1 flex-wrap ml-0.5">${[0,1,2,3,4,5,6].map(d=>`<span class="text-[10px] px-1.5 py-0.5 rounded-md font-medium ${s.days.includes(d)?'bg-slate-900 text-white':'bg-slate-100 text-slate-400'}">${DAY_NAMES[d]}</span>`).join('')}</span>
                        </div>
                    </div>
                </div>
                <div class="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-100 md:pt-0 md:border-t-0 shrink-0">
                    <label class="toggle-switch mr-1" title="${s.enabled?'Nonaktifkan':'Aktifkan'}"><input type="checkbox" ${s.enabled?'checked':''} onchange="toggleSchedule('${s.id}',this.checked)"><span class="toggle-slider"></span></label>
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition" onclick="openScheduleModal('${s.id}')"><span class="material-symbols-outlined text-[14px]">edit</span>Edit</button>
                    <button class="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition" onclick="removeSchedule('${s.id}')"><span class="material-symbols-outlined text-[14px]">delete</span>Hapus</button>
                </div>
            </div>
        </div>`;
    }).join('');
}
function toggleSchedule(id,en){const s=schedules.find(s=>s.id===id);if(s){s.enabled=en;saveLocal();renderSchedules();renderDashboard()}}
window.toggleSchedule=toggleSchedule;
async function removeSchedule(id){if(!confirm('Hapus?'))return;if(isNeonConfigured()){try{await getNeonClient().from('schedules').delete().eq('id',id)}catch(e){}}schedules=schedules.filter(s=>s.id!==id);saveLocal();renderSchedules();toast('Dihapus')}
window.removeSchedule=removeSchedule;

// ========== EXPORT & IMPORT JADWAL ==========
function exportSchedules(){
    const us=currentUser?.role==='admin'?schedules:schedules.filter(s=>s.owner===currentUser?.id);
    if(!us.length){toast('Belum ada jadwal untuk di-export');return}
    const exportData = {
        app: 'smart-audio',
        version: '4.0',
        exported_at: new Date().toISOString(),
        total: us.length,
        schedules: us.map(s => {
            let source_name = '';
            if(s.source_type==='single') source_name = tracks.find(t=>t.id===s.source_id)?.name || '';
            else if(s.source_type==='playlist') source_name = playlists.find(p=>p.id===s.source_id)?.name || '';
            else if(s.source_type==='upacara') source_name = upacaras.find(u=>u.id===s.source_id)?.name || '';
            return {
                title: s.title,
                start_time: s.start_time,
                end_time: s.end_time,
                days: s.days || [],
                source_type: s.source_type,
                source_id: s.source_id,
                source_name: source_name,
                loop: s.loop !== false,
                volume: typeof s.volume === 'number' ? s.volume : 100,
                enabled: s.enabled !== false
            };
        })
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const dateStr = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
    a.href = url;
    a.download = `jadwal-musik-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(`${us.length} jadwal berhasil di-export`);
}
window.exportSchedules = exportSchedules;

let pendingImportSchedules = [];

function handleScheduleImport(event){
    const file = event.target.files?.[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            let items = Array.isArray(data) ? data : (data.schedules || []);
            if(!Array.isArray(items) || !items.length){
                toast('Format file tidak valid atau data jadwal kosong');
                return;
            }
            items = items.filter(x => x && x.title && x.start_time);
            if(!items.length){
                toast('Tidak ada jadwal valid yang ditemukan di file');
                return;
            }
            pendingImportSchedules = items;
            const countEl = $('importScheduleCount');
            if(countEl) countEl.textContent = items.length;
            const modal = $('importScheduleModal');
            if(modal) modal.classList.add('active');
            else {
                if(confirm(`Ditemukan ${items.length} jadwal. Gabungkan dengan jadwal yang sudah ada?`)){
                    applyImportSchedules('merge');
                }
            }
        } catch(err){
            toast('Gagal membaca file JSON: ' + (err.message || ''));
        } finally {
            event.target.value = '';
        }
    };
    reader.readAsText(file);
}
window.handleScheduleImport = handleScheduleImport;

async function applyImportSchedules(mode){
    if(!pendingImportSchedules.length) return;
    closeModal('importScheduleModal');
    const uid = currentUser?.id || 'admin';
    const newItems = pendingImportSchedules.map(item => {
        let sid = item.source_id;
        if(item.source_type === 'single' && (!sid || !tracks.some(t => t.id === sid))){
            const found = tracks.find(t => t.name === item.source_name);
            if(found) sid = found.id;
        } else if(item.source_type === 'playlist' && (!sid || !playlists.some(p => p.id === sid))){
            const found = playlists.find(p => p.name === item.source_name);
            if(found) sid = found.id;
        } else if(item.source_type === 'upacara' && (!sid || !upacaras.some(u => u.id === sid))){
            const found = upacaras.find(u => u.name === item.source_name);
            if(found) sid = found.id;
        }
        return {
            id: genId(),
            title: item.title,
            start_time: item.start_time,
            end_time: item.end_time || item.start_time,
            days: Array.isArray(item.days) ? item.days : [1,2,3,4,5],
            source_type: item.source_type || 'single',
            source_id: sid || '',
            loop: item.loop !== false,
            volume: typeof item.volume === 'number' ? item.volume : 100,
            enabled: item.enabled !== false,
            owner: uid
        };
    });

    if(mode === 'replace'){
        if(isNeonConfigured()){
            try {
                const sb = getNeonClient();
                const toDel = schedules.filter(s => currentUser?.role === 'admin' ? true : s.owner === uid);
                for(const d of toDel){
                    await sb.from('schedules').delete().eq('id', d.id);
                }
            } catch(e){
                console.warn('Gagal menghapus jadwal lama di Neon:', e);
            }
        }
        if(currentUser?.role === 'admin') schedules = newItems;
        else schedules = schedules.filter(s => s.owner !== uid).concat(newItems);
    } else {
        schedules = [...newItems, ...schedules];
    }

    if(isNeonConfigured()){
        try {
            await getNeonClient().from('schedules').insert(newItems);
        } catch(e){
            console.warn('Gagal insert jadwal import ke Neon:', e);
        }
    }

    saveLocal();
    renderSchedules();
    renderDashboard();
    toast(`Berhasil mengimpor ${newItems.length} jadwal (${mode === 'replace' ? 'Gantikan Semua' : 'Gabungkan'})`);
    pendingImportSchedules = [];
}
window.applyImportSchedules = applyImportSchedules;

// ========== AUTO PLAY ==========
function toggleAutoPlay(){autoPlayEnabled=$('autoPlayToggle')?.checked||false;settings.autoPlay=autoPlayEnabled;saveLocal();if(autoPlayEnabled)checkAutoPlay(new Date())}
window.toggleAutoPlay=toggleAutoPlay;
// Jendela aktif jadwal: kalau Loop ON pakai jam mulai–selesai,
// kalau Loop OFF otomatis berhenti saat musik selesai (durasi dari library).
function scheduleWindow(s){
    const[sh,sm]=(s.start_time||'00:00').split(':').map(Number),sM=sh*60+sm;
    if(s.loop!==false){const[eh,em]=(s.end_time||s.start_time||'00:00').split(':').map(Number);return{sM,eM:eh*60+em}}
    const durMin=Math.max(Math.ceil(computeSourceDuration(s.source_type,s.source_id)/60),1);
    return{sM,eM:sM+durMin};
}
const schedPauseKey=s=>new Date().toDateString()+'|'+(s?.id||'-');
const schedOnceKey=s=>new Date().toDateString()+'|'+(s?.id||'-')+'|'+(s?.start_time||'');
function checkAutoPlay(now){
    // Boot silent (auto-refresh tengah malam): jangan auto-putar musik beberapa detik agar refresh tidak membunyikan apa pun
    if(_bootSilent&&Date.now()-_bootTime<30000)return;
    if(!autoPlayEnabled||isPrayerTime||Date.now()<silencedUntil||isMusicPausedForHoliday(now))return;
    const nm=now.getHours()*60+now.getMinutes(),td=now.getDay();
    const ordered=[...schedules].sort((a,b)=>{
        const[ah,am]=(a.start_time||'00:00').split(':').map(Number); const[bh,bm]=(b.start_time||'00:00').split(':').map(Number);
        return (ah*60+am)-(bh*60+bm);
    });
    for(const s of ordered){
        if(!s.enabled||!s.days.includes(td))continue;
        const win=scheduleWindow(s);
        if(nm<win.sM||nm>=win.eM)continue;
        // Jangan ulangi jadwal 1x yang sudah diputar pada jam ini hari ini
        if(s.loop===false&&schedPlayedOnce[schedOnceKey(s)])continue;
        // Jangan lanjut otomatis jika pengguna menjeda jadwal ini secara manual hari ini
        if(manualPauseKey&&manualPauseKey===schedPauseKey(s))continue;
        // Jika sedang tidak memutar (atau jadwal berganti ke jadwal baru setelah Ashar/jeda)
        if(!isPlaying||!currentPlaylist.length||(activeScheduleId&&activeScheduleId!==s.id&&!isLibraryPlaying&&Date.now()>manualOverrideUntil)){
            let sourceTracks=[];
            if(s.source_type==='single'){const t=tracks.find(t=>t.id===s.source_id);if(t&&(t.type==='online'||t.type==='gdrive'||t._localAvailable!==false))sourceTracks=[t]}
            else if(s.source_type==='playlist'){const p=playlists.find(p=>p.id===s.source_id);if(p)sourceTracks=p.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean).filter(x=>x.type==='online'||x.type==='gdrive'||x._localAvailable!==false)}
            else{const u=upacaras.find(u=>u.id===s.source_id);if(u)sourceTracks=u.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean).filter(x=>x.type==='online'||x.type==='gdrive'||x._localAvailable!==false)}
            if(sourceTracks.length){
                const isSameSched = (activeScheduleId === s.id);
                if(!isSameSched) pausedPosition = 0;
                currentPlaylist=s.loop?(settings.shuffle?[...sourceTracks].sort(()=>Math.random()-.5):sourceTracks):sourceTracks;
                isLibraryPlaying=false;loopPlaylist=!!s.loop;stopAfterPlaylist=!s.loop;stopAfterCurrentSong=false;activeScheduleId=s.id;activeScheduleVolumePct=(typeof s.volume==='number'?s.volume:100);
                manualPauseKey=null;
                if(s.loop===false){
                    schedPlayedOnce[schedOnceKey(s)]=true;
                    try{LS.set('schedOnceDay',now.toDateString());LS.set('schedOncePlayed',schedPlayedOnce);}catch{}
                }
                if(isSameSched && pausedPosition>0){resumePlaying();toast('Lanjut: '+s.title)}
                else{currentPlaylistIndex=0;loadAndPlay();toast('Auto: '+s.title)}
            }
        }
        return;
    }
}

// ========== ADMIN - USER MANAGEMENT ==========
let allUsersList=[];
async function renderAdmin(){
    $('statTracks').textContent=tracks.length;$('statPlaylist').textContent=playlists.length;$('statUpacara').textContent=upacaras.length;$('statSchedules').textContent=schedules.length;
    allUsersList=await fetchAllUsers();
    $('userTableBody').innerHTML=allUsersList.map(u=>{
        const onlineTracks=tracks.filter(t=>t.owner===u.id&&t.type==='online');
        const usedSize=onlineTracks.reduce((a,t)=>a+(parseFloat(t.size)||0),0);
        return`<tr class="border-b border-outline-variant"><td class="py-2 font-bold text-sm">${u.name||'-'}</td><td class="py-2 text-xs text-on-surface-variant">${u.username||'-'}</td><td class="py-2"><span class="text-[10px] px-1.5 py-0.5 rounded ${u.role==='admin'?'bg-black text-white':'bg-gray-100'}">${u.role||'user'}</span></td><td class="py-2 text-xs">${(u.storage_limit||0)===0?'Unlimited':u.storage_limit+' MB'}</td><td class="py-2 text-xs">${usedSize.toFixed(1)} MB</td><td class="py-2 flex gap-1 flex-wrap"><button class="text-[10px] px-1.5 py-0.5 rounded border border-outline-variant" onclick="editUser('${u.id}')">Edit</button><button class="text-[10px] px-1.5 py-0.5 rounded border border-yellow-300 text-yellow-600" onclick="resetUserPassword('${u.id}')">Reset PW</button><button class="text-[10px] px-1.5 py-0.5 rounded border border-red-300 text-red-500" onclick="removeUser('${u.id}')">Hapus</button></td></tr>`;
    }).join('');
}
function openUserModal(userId){
    editingType='user';editingId=userId||null;
    $('userModalTitle').textContent=userId?'Edit User':'Tambah User';
    if(userId){
        const u=allUsersList.find(u=>u.id===userId);
        $('userModalFullname').value=u?.name||'';$('userModalUsername').value=u?.username||'';
        $('userModalPassword').value='';$('userModalPassword').placeholder='Kosongkan jika tidak diubah';
        $('userModalRole').value=u?.role||'user';$('userModalStorage').value=u?.storage_limit||0;
    }else{
        $('userModalFullname').value='';$('userModalUsername').value='';
        $('userModalPassword').value='';$('userModalPassword').placeholder='Wajib diisi';
        $('userModalRole').value='user';$('userModalStorage').value=500;
    }
    $('userModal').classList.add('active');
}
window.openUserModal=openUserModal;
function editUser(id){openUserModal(id)}
window.editUser=editUser;

async function saveUser(){
    const name=$('userModalFullname').value.trim(),username=$('userModalUsername').value.trim(),password=$('userModalPassword').value,role=$('userModalRole').value,storageLimit=parseInt($('userModalStorage').value)||0;
    if(!name||!username){toast('Nama & username wajib');return}
    const email=username.toLowerCase()+'@musikpintar.app';
    if(editingId){
        const updates={name,username,role,storage_limit:storageLimit};
        const ok=await updateUserProfile(editingId,updates);
        if(ok)toast('Tersimpan');else toast('Gagal update');
    }else{
        if(!password){toast('Password wajib');return}
        if(allUsersList.some(u=>u.username===username)){toast('Username sudah dipakai');return}
        try{
            const authData=await authSignUp(email,password);
            if(!authData?.user){toast('Gagal buat akun (cek email/RLS)');return}
            await upsertUserProfile({id:authData.user.id,email,username,name,role,storage_limit:storageLimit});
            toast('User dibuat: '+username);
        }catch(e){toast('Gagal: '+e.message);return}
    }
    renderAdmin();closeModal('userModal');
}
window.saveUser=saveUser;

async function resetUserPassword(userId){
    const u=allUsersList.find(u=>u.id===userId);
    if(!u)return;
    if(!confirm(`Reset password user "${u.username}" ke default (12345678)? User akan dipaksa ubah password saat login.`))return;
    const ok=await updateUserProfile(userId,{force_change_password:true});
    if(ok){toast('Reset berhasil - user akan ubah password saat login');renderAdmin()}
    else toast('Gagal reset');
}
window.resetUserPassword=resetUserPassword;

async function removeUser(userId){
    const u=allUsersList.find(u=>u.id===userId);
    if(!u)return;
    if(!confirm(`Hapus profil ${u.email}? (Akun Supabase Auth tetap ada)`))return;
    const ok=await deleteUserProfile(userId);
    if(ok){toast('Profil dihapus');renderAdmin()}
    else toast('Gagal hapus');
}
window.removeUser=removeUser;

// ========== CLEAR ==========
async function clearAllData(){if(!confirm('Hapus SEMUA data?'))return;tracks=[];playlists=[];upacaras=[];schedules=[];try{stopEventVideo();}catch{}saveLocal();if(isNeonConfigured()){try{const sb=getNeonClient();await sb.from('tracks').delete();await sb.from('playlists').delete();await sb.from('upacaras').delete();await sb.from('schedules').delete();}catch(e){toast('DB gagal dihapus: '+(e.message||''))}}audio.pause();isPlaying=false;currentPlaylist=[];renderTracks();renderPlaylists();renderUpacaras();renderSchedules();renderDashboard();toast('Semua data dihapus')}
window.clearAllData=clearAllData;

function nextScheduleStartMin(s,now=new Date()){const nm=now.getHours()*60+now.getMinutes(),td=now.getDay();for(let d=0;d<7;d++){const cd=(td+d)%7;if(s.days.includes(cd)){const[sh,sm]=s.start_time.split(':').map(Number);const startMin=sh*60+sm;if(d===0){if(startMin>nm)return startMin-nm}else return(24*60-nm)+(d-1)*24*60+startMin}}return Infinity}
// ========== DASHBOARD ==========
const RING_LEN=289; // keliling lingkaran r=46 (2*PI*46≈289)
function setStorageRing(ratio,color){
    const ring=$('storageRing');if(!ring)return;
    ratio=Math.max(0,Math.min(ratio||0,1));
    ring.setAttribute('stroke',color);
    ring.style.strokeDashoffset=String(RING_LEN*(1-ratio));
}
function renderStorageCard(){
    const ut=getUserTracks();
    const onlineMB=ut.filter(t=>t.type==='online').reduce((a,t)=>a+(parseFloat(t.size)||0),0);
    const localMB=ut.filter(t=>t.type==='offline').reduce((a,t)=>a+(parseFloat(t.size)||0),0);
    const gdriveTracks=ut.filter(t=>t.type==='gdrive');
    const gdriveCount=gdriveTracks.length;
    const gdriveMB=gdriveTracks.reduce((a,t)=>a+(parseFloat(t.size)||0),0);
    if($('storageLocalSize'))$('storageLocalSize').textContent=localMB.toFixed(1)+' MB';
    if($('storageOnlineSize'))$('storageOnlineSize').textContent=onlineMB.toFixed(1)+' MB';
    if($('storageGdriveSize')){
        if(gdriveMB>0) $('storageGdriveSize').textContent=gdriveCount+' file • '+gdriveMB.toFixed(1)+' MB';
        else $('storageGdriveSize').textContent=gdriveCount+' file';
    }
    const onlineMode=isNeonConfigured()&&currentUser&&(currentUser.storage_limit||0)>0;
    let usedMB=0;
    if(onlineMode){
        usedMB=tracks.filter(t=>t.type==='online'&&t.owner===currentUser.id).reduce((a,t)=>a+(parseFloat(t.size)||0),0);
    }else{
        usedMB=tracks.reduce((a,t)=>a+(parseFloat(t.size)||0),0);
    }
    const lim=currentUser?.storage_limit||0;
    if(onlineMode){
        const remaining=Math.max(lim-usedMB,0);
        const ratio=lim>0?Math.min(usedMB/lim,1):0;
        $('storageUsedText').textContent=usedMB.toFixed(1)+' MB Terpakai';
        $('storageMaxLabel').textContent='Kuota '+lim+' MB • Sisa '+remaining.toFixed(1)+' MB';
        setStorageRing(ratio,ratio>0.9?'#ef4444':'#50C878');
        $('storageModeLabel').textContent='Online (Supabase)';
        $('storageIcon').textContent='cloud';
    }else{
        const ratio=Math.min(usedMB/2000,1);
        $('storageUsedText').textContent=usedMB.toFixed(1)+' MB Terpakai';
        $('storageMaxLabel').textContent='Tanpa Batas';
        setStorageRing(Math.max(ratio,0.04),'#50C878');
        $('storageModeLabel').textContent='Offline • Tanpa batas kuota';
        $('storageIcon').textContent='cloud';
    }
}
function renderDashboard(){
    renderStorageCard();
    const c=$('activeSchedulesDash');if(!c)return;
    const now=typeof getCorrectedNow==='function'?getCorrectedNow():new Date(),nm=now.getHours()*60+now.getMinutes(),td=now.getDay();
    const holidayPause=isMusicPausedForHoliday(now);
    const todayHol=getHolidayForDate(now);
    const holBanner=holidayPause?`<div class="mb-3 rounded-lg border border-rose-200 bg-rose-50/80 dark:bg-rose-950/40 dark:border-rose-800/60 px-3 py-2 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-200"><span class="material-symbols-outlined text-[16px] shrink-0">event_busy</span><span class="truncate"><b>Tanggal Merah (${todayHol.name})</b> — Jadwal musik dijeda, Adzan tetap aktif.</span></div>`:'';
    const isActive=s=>{if(!s.enabled||!s.days.includes(td))return false;const win=scheduleWindow(s);return nm>=win.sM&&nm<win.eM};
    const as=schedules.filter(isActive).sort((a,b)=>{
        const[ah,am]=(a.start_time||'00:00').split(':').map(Number); const[bh,bm]=(b.start_time||'00:00').split(':').map(Number);
        return (ah*60+am)-(bh*60+bm);
    });
    const srcLabel=s=>{
        if(s.source_type==='single'){const t=tracks.find(t=>t.id===s.source_id);return t?t.name:'Lagu'}
        if(s.source_type==='playlist'){const p=playlists.find(p=>p.id===s.source_id);return p?'Playlist: '+p.name:'Playlist'}
        const u=upacaras.find(u=>u.id===s.source_id);return u?'Upacara: '+u.name:'Upacara';
    };
    if(!as.length){c.innerHTML=holBanner+'<div class="flex-1 flex flex-col items-center justify-center p-6 border-2 border-dashed border-outline-variant rounded-lg text-on-surface-variant opacity-60"><span class="material-symbols-outlined mb-2">add_task</span><p class="text-xs">Tidak ada jadwal musik aktif</p></div>';}
    else{c.innerHTML=holBanner+as.map(s=>{
        const playing=isPlaying&&activeScheduleId===s.id;
        const vol=typeof s.volume==='number'?s.volume:100;
        const vIcon=vol==0?'volume_off':(vol<50?'volume_down':'volume_up');
        let mini='';
        if(playing){
            const ct=currentPlaylist[currentPlaylistIndex];
            const pct=(ct&&audio.duration)?(audio.currentTime/audio.duration*100):0;
            mini=`<div class="mt-3"><div class="flex justify-between items-center gap-2 mb-1.5"><span class="text-[10px] font-medium text-on-surface truncate" id="dashPlayerTrack">${ct?ct.name:''}</span><span class="text-[10px] text-on-surface-variant shrink-0 tabular-nums" id="dashPlayerTime">${formatTime(audio.currentTime||0)} / ${formatTime(audio.duration||0)}</span></div><div class="player-progress" style="height:5px" onclick="event.stopPropagation();seekDash(event)"><div class="player-progress-fill" id="dashPlayerFill" style="width:${pct.toFixed(1)}%"></div></div></div>`;
        }
        return`<div class="group rounded-lg border transition-colors p-4 ${playing?'border-green-400 bg-green-50/40':'bg-white border-outline-variant hover:border-black'}"><div class="flex items-center justify-between gap-3"><div class="flex items-center gap-4 min-w-0"><div class="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-on-surface-variant group-hover:text-black transition-colors shrink-0"><span class="material-symbols-outlined">music_note</span></div><div class="min-w-0"><p class="font-bold text-sm text-on-surface truncate">${s.title}${s.loop?' <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-900 text-white align-middle">LOOP</span>':' <span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-on-surface-variant align-middle">1X</span>'}</p><p class="text-[11px] text-on-surface-variant truncate mt-0.5">${srcLabel(s)}</p></div></div><div class="flex items-center gap-3 shrink-0"><button onclick="toggleSchedulePlay('${s.id}')" title="${playing?'Jeda':'Putar'}" class="w-9 h-9 rounded-full text-white flex items-center justify-center hover:scale-105 transition-transform" style="background:#50C878"><span class="material-symbols-outlined text-sm" data-sched-icon="${s.id}">${playing?'pause':'play_arrow'}</span></button><div class="text-right leading-tight"><p class="font-bold text-sm text-on-surface">${s.start_time}</p><p class="text-[10px] text-on-surface-variant whitespace-nowrap">${s.loop!==false?('s.d. '+s.end_time):'musik selesai'}</p></div></div></div>${mini}<div class="${mini?'mt-2.5':'mt-3'} flex items-center gap-2"><span class="material-symbols-outlined text-[15px] text-on-surface-variant">${vIcon}</span>${volumePair('sched_'+s.id,vol,"setScheduleVolume('"+s.id+"',volValue('sched_"+s.id+"'))")}</div></div>`;
    }).join('');}
    // Next 2 upcoming schedules
    const upcoming=schedules.filter(s=>s.enabled&&!isActive(s)).map(s=>({s,min:nextScheduleStartMin(s,now)})).filter(x=>x.min>0&&x.min<Infinity).sort((a,b)=>a.min-b.min).slice(0,2);
    if(upcoming.length){
        let uh='<div class="mt-3 pt-3 border-t border-outline-variant"><p class="text-[10px] font-bold text-on-surface-variant mb-1.5 uppercase tracking-wider">Akan Datang</p>';
        uh+=upcoming.map(x=>{const s=x.s,vol=typeof s.volume==='number'?s.volume:100,vIcon=vol==0?'volume_off':(vol<50?'volume_down':'volume_up'),hh=Math.floor(x.min/60),mm=x.min%60;return `<div class="rounded-lg border border-outline-variant bg-white p-3 flex items-center justify-between"><div class="flex items-center gap-2.5 min-w-0"><div class="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-on-surface-variant shrink-0"><span class="material-symbols-outlined text-sm">music_note</span></div><div class="min-w-0"><p class="font-bold text-sm text-on-surface truncate">${s.title}</p><p class="text-[10px] text-on-surface-variant truncate">${hh}j ${mm}m lagi</p></div></div><div class="flex items-center gap-1.5"><span class="material-symbols-outlined text-[13px] text-on-surface-variant">${vIcon}</span><span class="text-[10px] font-bold text-on-surface-variant">${vol}%</span></div></div>`}).join('');
        uh+='</div>';
        c.innerHTML+=uh;
    }
}
function playScheduleNow(id){
    const s=schedules.find(x=>x.id===id);if(!s)return;
    let sourceTracks=[];
    if(s.source_type==='single'){const t=tracks.find(t=>t.id===s.source_id);if(t)sourceTracks=[t]}
    else if(s.source_type==='playlist'){const p=playlists.find(p=>p.id===s.source_id);if(p)sourceTracks=p.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean)}
    else{const u=upacaras.find(u=>u.id===s.source_id);if(u)sourceTracks=u.track_ids.map(id=>tracks.find(t=>t.id===id)).filter(Boolean)}
    sourceTracks=sourceTracks.filter(x=>x.type==='online'||x._localAvailable!==false);
    if(!sourceTracks.length){toast('File lokal tidak tersedia / daftar kosong');return}
    // Hormati flag loop jadwal: 1x -> stop setelah playlist, Loop -> loop hingga jam selesai
    loopPlaylist=!!s.loop;stopAfterPlaylist=!s.loop;stopAfterCurrentSong=false;
    activeScheduleId=id;manualPauseKey=null;activeScheduleVolumePct=(typeof s.volume==='number'?s.volume:100);
    isLibraryPlaying=false;
    // Jangan blok enforceScheduleWindows dengan 2 jam override untuk jadwal — jadwal harus tetap stop tepat di Jam Selesai
    manualOverrideUntil=0;
    currentPlaylist=s.loop?(settings.shuffle?[...sourceTracks].sort(()=>Math.random()-.5):sourceTracks):[...sourceTracks];
    currentPlaylistIndex=0;loadAndPlay();toast('Putar: '+s.title+(s.loop?' (Loop)':' (1x)'));
}
function toggleSchedulePlay(id){
    if(activeScheduleId===id&&currentPlaylist.length>0&&currentPlaylistIndex>=0){togglePlayPause();return}
    playScheduleNow(id);
}
window.toggleSchedulePlay=toggleSchedulePlay;
// Volume per-jadwal: disimpan ke database & langsung mengubah suara jika jadwal ini sedang diputar
async function setScheduleVolume(id,v){
    const s=schedules.find(x=>x.id===id);if(!s)return;
    s.volume=Math.max(0,parseInt(v)||0);
    if(isNeonConfigured()){try{await getNeonClient().from('schedules').update({volume:s.volume}).eq('id',id)}catch(e){}}
    saveLocal();
    if(activeScheduleId===id){
        activeScheduleVolumePct=s.volume;
        const t=currentPlaylist[currentPlaylistIndex];
        if(t)audio.volume=(activeScheduleVolumePct/100)*((t.volume||100)/100)*(settings.volume/100);
    }
}
window.setScheduleVolume=setScheduleVolume;
// Seek pada mini player dashboard
function seekDash(e){
    const bar=e.currentTarget,rect=bar.getBoundingClientRect();
    const pct=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
    if(audio.duration){audio.currentTime=pct*audio.duration;pausedPosition=0}
}
window.seekDash=seekDash;
window.playScheduleNow=playScheduleNow;

// ========== KALENDER & LIBUR NASIONAL INDONESIA ==========
const ID_MONTH_NAMES=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const ID_DAY_LONG=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
// Daftar Hari Libur Nasional Indonesia (fallback offline 2025–2027 + dapat diperbarui online)
const ID_HOLIDAYS_BUILTIN={
    // 2025
    '2025-01-01':'Tahun Baru 2025 Masehi',
    '2025-01-27':'Isra Mikraj Nabi Muhammad SAW',
    '2025-01-29':'Tahun Baru Imlek 2576 Kongzili',
    '2025-03-29':'Hari Suci Nyepi (Tahun Baru Saka 1947)',
    '2025-03-31':'Hari Raya Idul Fitri 1446 H',
    '2025-04-01':'Hari Raya Idul Fitri 1446 H',
    '2025-04-18':'Wafat Yesus Kristus',
    '2025-04-20':'Kebangkitan Yesus Kristus (Paskah)',
    '2025-05-01':'Hari Buruh Internasional',
    '2025-05-12':'Hari Raya Waisak 2569 BE',
    '2025-05-29':'Kenaikan Yesus Kristus',
    '2025-06-01':'Hari Lahir Pancasila',
    '2025-06-06':'Hari Raya Idul Adha 1446 H',
    '2025-06-27':'Tahun Baru Islam 1447 H',
    '2025-08-17':'Hari Kemerdekaan Republik Indonesia',
    '2025-09-05':'Maulid Nabi Muhammad SAW',
    '2025-12-25':'Kelahiran Yesus Kristus (Hari Natal)',
    // 2026
    '2026-01-01':'Tahun Baru 2026 Masehi',
    '2026-01-16':'Isra Mikraj Nabi Muhammad SAW',
    '2026-02-17':'Tahun Baru Imlek 2577 Kongzili',
    '2026-03-19':'Hari Suci Nyepi (Tahun Baru Saka 1948)',
    '2026-03-20':'Hari Raya Idul Fitri 1447 H',
    '2026-03-21':'Hari Raya Idul Fitri 1447 H',
    '2026-04-03':'Wafat Yesus Kristus',
    '2026-04-05':'Kebangkitan Yesus Kristus (Paskah)',
    '2026-05-01':'Hari Buruh Internasional',
    '2026-05-14':'Kenaikan Yesus Kristus',
    '2026-05-27':'Hari Raya Idul Adha 1447 H',
    '2026-05-31':'Hari Raya Waisak 2570 BE',
    '2026-06-01':'Hari Lahir Pancasila',
    '2026-06-16':'Tahun Baru Islam 1448 H',
    '2026-08-17':'Hari Kemerdekaan Republik Indonesia',
    '2026-08-25':'Maulid Nabi Muhammad SAW',
    '2026-12-25':'Kelahiran Yesus Kristus (Hari Natal)',
    // 2027
    '2027-01-01':'Tahun Baru 2027 Masehi',
    '2027-01-05':'Isra Mikraj Nabi Muhammad SAW',
    '2027-02-06':'Tahun Baru Imlek 2578 Kongzili',
    '2027-03-08':'Hari Suci Nyepi (Tahun Baru Saka 1949)',
    '2027-03-10':'Hari Raya Idul Fitri 1448 H',
    '2027-03-11':'Hari Raya Idul Fitri 1448 H',
    '2027-03-26':'Wafat Yesus Kristus',
    '2027-03-28':'Kebangkitan Yesus Kristus (Paskah)',
    '2027-05-01':'Hari Buruh Internasional',
    '2027-05-06':'Kenaikan Yesus Kristus',
    '2027-05-17':'Hari Raya Idul Adha 1448 H',
    '2027-05-20':'Hari Raya Waisak 2571 BE',
    '2027-06-01':'Hari Lahir Pancasila',
    '2027-06-06':'Tahun Baru Islam 1449 H',
    '2027-08-15':'Maulid Nabi Muhammad SAW',
    '2027-08-17':'Hari Kemerdekaan Republik Indonesia',
    '2027-12-25':'Kelahiran Yesus Kristus (Hari Natal)'
};
function formatDateKey(d){
    const y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
    return `${y}-${m}-${day}`;
}
function getNationalHolidaysMap(year){
    const cached=LS.get('id_holidays_'+year, null);
    const merged={};
    for(const [k,v] of Object.entries(ID_HOLIDAYS_BUILTIN)){
        if(k.startsWith(year+'-')) merged[k]=v;
    }
    if(cached&&typeof cached==='object'){
        for(const [k,v] of Object.entries(cached)){
            if(k.startsWith(year+'-')&&v) merged[k]=v;
        }
    }
    return merged;
}
function getHolidayForDate(date){
    const d=date instanceof Date?date:new Date(date);
    const key=formatDateKey(d);
    const ignored=Array.isArray(settings.ignoredHolidays)?settings.ignoredHolidays:[];
    if(ignored.includes(key)) return {isHoliday:false,name:'',source:null,key};
    const custom=settings.customHolidays&&typeof settings.customHolidays==='object'?settings.customHolidays:{};
    if(custom[key]) return {isHoliday:true,name:custom[key],source:'custom',key};
    const nat=getNationalHolidaysMap(d.getFullYear());
    if(nat[key]) return {isHoliday:true,name:nat[key],source:'national',key};
    return {isHoliday:false,name:'',source:null,key};
}
function isMusicPausedForHoliday(now){
    if(settings.pauseMusicOnHoliday===false) return false;
    const d=now||(typeof getCorrectedNow==='function'?getCorrectedNow():new Date());
    return getHolidayForDate(d).isHoliday;
}
let _calViewDate=new Date();
let _calSelectedKey=formatDateKey(new Date());
function togglePauseMusicOnHoliday(){
    const el=$('pauseHolidayToggle');
    settings.pauseMusicOnHoliday=el?!!el.checked:true;
    saveLocal();
    renderCalendar();
    renderSchedules();
    renderDashboard();
    toast(settings.pauseMusicOnHoliday?'Jeda musik saat tanggal merah AKTIF (Adzan tetap jalan)':'Jeda musik saat tanggal merah NONAKTIF');
}
window.togglePauseMusicOnHoliday=togglePauseMusicOnHoliday;
async function refreshNationalHolidaysOnline(silent){
    const year=_calViewDate.getFullYear();
    try{
        const res=await fetch(`https://api-harilibur.vercel.app/api?year=${year}`);
        if(!res.ok) throw new Error('HTTP '+res.status);
        const list=await res.json();
        if(!Array.isArray(list)) throw new Error('Format tidak valid');
        const map={};
        for(const item of list){
            if(item&&item.holiday_date&&item.holiday_name&&item.is_national_holiday!==false){
                const parts=item.holiday_date.split('-');
                if(parts.length===3){
                    const norm=`${parts[0]}-${parts[1].padStart(2,'0')}-${parts[2].padStart(2,'0')}`;
                    map[norm]=item.holiday_name;
                }
            }
        }
        LS.set('id_holidays_'+year, map);
        renderCalendar();
        if(!silent) toast(`Daftar libur nasional ${year} diperbarui (${Object.keys(map).length} hari)`);
    }catch(e){
        if(!silent) toast('Menggunakan daftar libur nasional offline ('+(e.message||'offline')+')');
    }
}
window.refreshNationalHolidaysOnline=refreshNationalHolidaysOnline;
function calPrevMonth(){_calViewDate=new Date(_calViewDate.getFullYear(),_calViewDate.getMonth()-1,1);renderCalendar();}
function calNextMonth(){_calViewDate=new Date(_calViewDate.getFullYear(),_calViewDate.getMonth()+1,1);renderCalendar();}
function calGoToday(){
    const now=typeof getCorrectedNow==='function'?getCorrectedNow():new Date();
    _calViewDate=new Date(now.getFullYear(),now.getMonth(),1);
    _calSelectedKey=formatDateKey(now);
    renderCalendar();
}
function calSelectDate(key){_calSelectedKey=key;renderCalendar();}
function toggleDateHoliday(key){
    if(!settings.customHolidays||typeof settings.customHolidays!=='object') settings.customHolidays={};
    if(!Array.isArray(settings.ignoredHolidays)) settings.ignoredHolidays=[];
    const [y,m,d]=key.split('-').map(Number);
    const dt=new Date(y,m-1,d);
    const nat=getNationalHolidaysMap(y);
    const cur=getHolidayForDate(dt);
    if(cur.isHoliday){
        if(cur.source==='custom'){
            delete settings.customHolidays[key];
        }else if(cur.source==='national'){
            if(!settings.ignoredHolidays.includes(key)) settings.ignoredHolidays.push(key);
        }
        toast('Tanggal merah dibatalkan untuk '+key);
    }else{
        const idx=settings.ignoredHolidays.indexOf(key);
        if(idx>=0) settings.ignoredHolidays.splice(idx,1);
        if(!nat[key]){
            const label=prompt('Nama hari libur / keterangan tanggal merah:', 'Hari Libur Khusus');
            if(label===null) return;
            settings.customHolidays[key]=(label.trim()||'Hari Libur Khusus');
        }
        toast('Ditandai sebagai tanggal merah: '+key);
    }
    saveLocal();
    renderCalendar();
    renderSchedules();
    renderDashboard();
}
window.calPrevMonth=calPrevMonth;window.calNextMonth=calNextMonth;window.calGoToday=calGoToday;window.calSelectDate=calSelectDate;window.toggleDateHoliday=toggleDateHoliday;
function renderCalendar(){
    const grid=$('calGrid');if(!grid)return;
    const year=_calViewDate.getFullYear(), month=_calViewDate.getMonth();
    const title=$('calMonthTitle');
    if(title) title.textContent=`${ID_MONTH_NAMES[month]} ${year}`;
    const tg=$('pauseHolidayToggle');
    if(tg) tg.checked=settings.pauseMusicOnHoliday!==false;
    const now=typeof getCorrectedNow==='function'?getCorrectedNow():new Date();
    const todayKey=formatDateKey(now);
    const todayHol=getHolidayForDate(now);
    const badge=$('calTodayStatusBadge');
    if(badge){
        if(todayHol.isHoliday){
            badge.textContent='Tanggal Merah: '+todayHol.name;
            badge.className='text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700';
        }else{
            badge.textContent='Hari Biasa (Musik Normal)';
            badge.className='text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700';
        }
    }
    // Offset mulai Senin: getDay() 0=Min->6, 1=Sen->0, ..., 6=Sab->5
    const firstDay=new Date(year,month,1);
    const startOffset=(firstDay.getDay()+6)%7;
    const daysInMonth=new Date(year,month+1,0).getDate();
    let cells=[];
    for(let i=0;i<startOffset;i++){
        cells.push('<div class="h-14 sm:h-16 rounded-xl bg-slate-50/50 dark:bg-slate-800/30 opacity-40"></div>');
    }
    const monthHols=[];
    for(let day=1;day<=daysInMonth;day++){
        const d=new Date(year,month,day);
        const key=formatDateKey(d);
        const dow=d.getDay();
        const isSunday=dow===0;
        const hol=getHolidayForDate(d);
        const isToday=key===todayKey;
        const isSel=key===_calSelectedKey;
        if(hol.isHoliday) monthHols.push({day,dow,key,name:hol.name,source:hol.source});
        let cls='h-14 sm:h-16 rounded-xl p-1.5 flex flex-col justify-between text-left border transition cursor-pointer ';
        if(isSel){
            cls+='ring-2 ring-emerald-500 border-emerald-500 ';
        }else if(isToday){
            cls+='border-emerald-400 ';
        }else{
            cls+='border-slate-200/80 dark:border-slate-700 ';
        }
        if(hol.isHoliday){
            cls+='bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100/80 ';
        }else{
            cls+='bg-white dark:bg-slate-800/70 hover:bg-slate-50 ';
        }
        const numCls=hol.isHoliday||isSunday?'text-rose-600 dark:text-rose-400 font-bold':'text-slate-800 dark:text-slate-100 font-semibold';
        const todayDot=isToday?'<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" title="Hari Ini"></span>':'';
        const holTag=hol.isHoliday?`<span class="text-[9px] leading-tight text-rose-600 dark:text-rose-300 font-medium truncate w-full">${hol.name}</span>`:'';
        cells.push(`<button type="button" onclick="calSelectDate('${key}')" class="${cls}" title="${hol.isHoliday?hol.name:key}"><div class="flex items-center justify-between w-full"><span class="text-xs sm:text-sm ${numCls}">${day}</span>${todayDot}</div>${holTag}</button>`);
    }
    grid.innerHTML=cells.join('');
    // Detail tanggal dipilih
    const det=$('calSelectedDetail');
    if(det&&_calSelectedKey){
        const [sy,sm,sd]=_calSelectedKey.split('-').map(Number);
        const sDate=new Date(sy,sm-1,sd);
        const sHol=getHolidayForDate(sDate);
        const dateLabel=`${ID_DAY_LONG[sDate.getDay()]}, ${sd} ${ID_MONTH_NAMES[sm-1]} ${sy}`;
        const statusHtml=sHol.isHoliday
            ?`<div class="mt-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200"><p class="font-bold">${sHol.name}</p><p class="text-[11px] mt-0.5">${sHol.source==='custom'?'Libur Kustom':'Libur Nasional Indonesia'} • Jadwal musik ${settings.pauseMusicOnHoliday!==false?'dijeda':'tetap jalan'}</p></div>`
            :`<p class="mt-1.5 text-[11px] text-slate-500">Bukan tanggal merah — jadwal musik berjalan sesuai hari aktif.</p>`;
        const btnLabel=sHol.isHoliday?'Batalkan Tanggal Merah':'Tandai Tanggal Merah';
        det.innerHTML=`<p class="font-bold text-sm text-slate-900 dark:text-white">${dateLabel}</p>${statusHtml}<button type="button" onclick="toggleDateHoliday('${_calSelectedKey}')" class="mt-3 w-full py-2 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 transition">${btnLabel}</button>`;
    }
    // Daftar libur bulan ini
    const listEl=$('calMonthHolidaysList');
    if(listEl){
        if(!monthHols.length){
            listEl.innerHTML='<p class="text-slate-400 text-[11px]">Tidak ada tanggal merah pada bulan ini.</p>';
        }else{
            listEl.innerHTML=monthHols.map(h=>`<button type="button" onclick="calSelectDate('${h.key}')" class="w-full text-left p-2.5 rounded-xl border border-rose-100 dark:border-rose-900/50 bg-rose-50/60 dark:bg-rose-950/30 hover:bg-rose-100/70 transition flex items-start gap-2.5"><span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white font-bold text-[11px] shrink-0">${String(h.day).padStart(2,'0')}</span><div class="min-w-0"><p class="font-semibold text-slate-800 dark:text-slate-100 leading-snug">${h.name}</p><p class="text-[10px] text-slate-500">${ID_DAY_LONG[h.dow]}</p></div></button>`).join('');
        }
    }
}
window.renderCalendar=renderCalendar;

// ========== INIT ==========
const isDesktopMode = typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);
const savedUser = LS.get('currentUser', null) || (isDesktopMode ? { id: 'local-desktop', name: 'Desktop Lokal', username: 'local', role: 'admin', storage_limit: 0 } : null);
if(savedUser){
    if(isDesktopMode){
        LS.set('currentUser', savedUser);
        const lb=$('sidebarLogoutBtn');
        if(lb){
            lb.className='flex items-center gap-3 px-3 py-2.5 text-red-600 hover:bg-red-50 rounded-lg transition-all text-sm font-semibold';
            lb.innerHTML='<span class="material-symbols-outlined text-[20px]">power_settings_new</span>Shutdown App';
            lb.title='Matikan aplikasi sepenuhnya';
        }
    }
    currentUser=savedUser;
    $('loginPage').style.display='none';
    $('appPage').style.display='';
    updateUI();
    syncData().then(()=>{loadSettingsUI();renderTracks();renderPlaylists();renderUpacaras();try{renderBcAdzanBtn();}catch{}renderSchedules();renderPrayerGrid();renderDashboard();showPage('dashboard')});
}else{
    document.querySelector('.sidebar').style.display='none';
    document.querySelector('.main-content header').style.display='none';
}
// Deteksi boot silent (dipicu auto-refresh tengah malam) agar refresh tidak membunyikan musik.
// Flag ditulis ke localStorage sesaat sebelum location.reload(), lalu dibaca di sini.
try{
    const _st=parseInt(localStorage.getItem('mp_silentReload')||'0',10);
    localStorage.removeItem('mp_silentReload');
    _bootSilent=!!_st&&(Date.now()-_st)<20000;
}catch(e){_bootSilent=false}
// Auto-refresh halaman TEPAT jam 00:00 setiap hari (reset harian adzan, dll.)
(function scheduleMidnightRefresh(){
    const now=new Date();
    const next=new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,1,0); // 00:00:01
    if(next.getTime()<=now.getTime())next.setDate(next.getDate()+1);
    setTimeout(()=>{
        try{localStorage.setItem('mp_silentReload',String(Date.now()))}catch(e){}
        location.reload();
    },Math.max(next.getTime()-now.getTime(),1000));
})();
// Auto-refresh setiap 3 jam hanya pada jendela 17:00–03:00 WIB (17:00, 20:00, 23:00, 02:00)
(function scheduleWindowedRefresh(){
    function nextWindowed(now){
        const cand=[];
        for(let d=-1;d<3;d++){
            const base=new Date(now.getFullYear(),now.getMonth(),now.getDate()+d,0,0,1,0);
            cand.push(new Date(base.getFullYear(),base.getMonth(),base.getDate(),2,0,1,0));
            cand.push(new Date(base.getFullYear(),base.getMonth(),base.getDate(),17,0,1,0));
            cand.push(new Date(base.getFullYear(),base.getMonth(),base.getDate(),20,0,1,0));
            cand.push(new Date(base.getFullYear(),base.getMonth(),base.getDate(),23,0,1,0));
        }
        cand.sort((a,b)=>a-b);
        for(const c of cand) if(c.getTime()>now.getTime()) return c;
        return null;
    }
    const now=new Date();
    const nxt=nextWindowed(now);
    if(!nxt) return;
    const delay=Math.max(nxt.getTime()-now.getTime(),1000);
    setTimeout(()=>{
        try{localStorage.setItem('mp_silentReload',String(Date.now()))}catch(e){}
        location.reload();
    }, delay);
})();
// Auto-refresh harian setiap pukul 12:58 agar jadwal musik siang (13:00) selalu siap & segar
function checkDailyNoonRefresh(){
    const now=typeof getCorrectedNow==='function'?getCorrectedNow():new Date();
    if(now.getHours()===12&&now.getMinutes()===58){
        const todayStr=now.toDateString();
        try{
            if(localStorage.getItem('mp_noonReloadDay')!==todayStr){
                localStorage.setItem('mp_noonReloadDay',todayStr);
                localStorage.setItem('mp_silentReload',String(Date.now()));
                location.reload();
            }
        }catch(e){}
    }
}
// Gunakan Web Worker ticker agar timer tidak di-throttle browser saat tab di-minimize / background
(function startReliableTicker(){
    let workerStarted = false;
    try {
        const blob = new Blob(['setInterval(() => postMessage(1), 1000);'], { type: 'application/javascript' });
        const w = new Worker(URL.createObjectURL(blob));
        w.onmessage = () => { updateClock(); checkDailyNoonRefresh(); };
        workerStarted = true;
    } catch (e) {}
    if (!workerStarted) {
        setInterval(() => { updateClock(); checkDailyNoonRefresh(); }, 1000);
    }
    updateClock();
})();

// Jaga layar/tab tetap aktif (Screen Wake Lock) selama aplikasi terbuka
let _wakeLock = null;
async function requestAppWakeLock(){
    try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible' && !_wakeLock) {
            _wakeLock = await navigator.wakeLock.request('screen');
            _wakeLock.addEventListener('release', () => { _wakeLock = null; });
        }
    } catch (e) {}
}
requestAppWakeLock();
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        requestAppWakeLock();
        updateClock();
    }
});
document.querySelectorAll('.modal-overlay').forEach(o=>o.addEventListener('click',e=>{if(e.target===o)o.classList.remove('active')}));
const today=new Date().toDateString();if(LS.get('adzanDay','')!==today){adzanPlayedToday={};LS.set('adzanDay',today);LS.set('adzanPlayed',adzanPlayedToday)}
// ========== PWA SETUP & INSTALL PROMPT ==========
let deferredPwaPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const btn = $('pwaInstallBtn');
    if (btn) {
        btn.classList.remove('hidden');
        btn.classList.add('inline-flex');
    }
});
window.addEventListener('appinstalled', () => {
    deferredPwaPrompt = null;
    const btn = $('pwaInstallBtn');
    if (btn) {
        btn.classList.add('hidden');
        btn.classList.remove('inline-flex');
    }
    toast('Aplikasi Musik Pintar berhasil diinstal!');
});
async function promptPwaInstall() {
    if (!deferredPwaPrompt) {
        toast('Gunakan menu browser (titik 3) lalu pilih "Instal Musik Pintar"');
        return;
    }
    deferredPwaPrompt.prompt();
    const choice = await deferredPwaPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
        toast('Memasang aplikasi...');
    }
    deferredPwaPrompt = null;
    const btn = $('pwaInstallBtn');
    if (btn) btn.classList.add('hidden');
}
window.promptPwaInstall = promptPwaInstall;

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').then((reg) => {
            console.log('[PWA] Service Worker registered:', reg.scope);
        }).catch((err) => {
            console.warn('[PWA] Service Worker failed:', err);
        });
    });
}
window.addEventListener('online',()=>{$('connectionText').textContent='Online';$('connectionBadge').querySelector('.material-symbols-outlined').textContent='cloud_done'});
window.addEventListener('offline',()=>{$('connectionText').textContent='Offline';$('connectionBadge').querySelector('.material-symbols-outlined').textContent='cloud_off'});

// ==================================================================
// BROADCAST CONTROL SYSTEM (fitur internal - Admin + Mode Host)
// Admin : halaman side-menu "Broadcast" (user login = pemilik host)
// Host  : overlay layar penuh tanpa login (#hostScreen)
// ==================================================================
const BC={hosts:[],sel:new Set(),ch:null,tick:null,offMs:null,offAt:0};
const HS={active:false,row:null,name:'',ch:null,hbT:null,reT:null,cmdPoll:null,lastCmdAt:null,player:null,driveEl:null,driveSrc:null,curType:null,curUrl:null,playingVid:null,pending:new Map(),vol:null,muted:false,mediaShown:false,queue:null,qIdx:0,qHold:false};
const bcSb=()=>isNeonConfigured()?getNeonClient():null;
function bcEsc(s){return String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}

// --- estimasi waktu server (fondasi Play serentak) ---
const BC_ENV=(import.meta.env||{});
const bcRestUrl=()=>(BC_ENV.VITE_NEON_DATA_API_URL||'');
async function bcServerNow(){
    if(BC.offMs!==null&&Date.now()-BC.offAt<300000)return Date.now()+BC.offMs;
    return Date.now();
}
// --- YouTube IFrame API (dimuat hanya saat dibutuhkan) ---
let _ytLoading=null;
let bcMediaUrlValue='';
function loadYouTubeAPI(){
    if(window.YT&&window.YT.Player)return Promise.resolve();
    if(_ytLoading)return _ytLoading;
    _ytLoading=new Promise(res=>{
        const s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';document.head.appendChild(s);
        const iv=setInterval(()=>{if(window.YT&&window.YT.Player){clearInterval(iv);res()}},200);
    });
    return _ytLoading;
}
// --- parser URL media ---
function parseBroadcastUrl(u){
    u=(u||'').trim();if(!u)return null;
    let m=u.match(/(?:youtube\.com\/(?:watch\?[^#\s]*v=|live\/|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
    if(m)return{type:'youtube',id:m[1]};
    m=u.match(/[?&]list=([\w-]+)/);
    if(m&&/youtube\.com/.test(u))return{type:'youtube_playlist',id:m[1]};
    m=u.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
    if(m)return{type:'drive',id:'https://drive.google.com/file/d/'+m[1]+'/preview'};
    return{type:'url',id:u};
}

// =========================== ADMIN ===========================
const bcIsOnline=h=>!!h.last_seen&&(Date.now()-new Date(h.last_seen).getTime())<45000;
function bcUpsertLocal(row){const i=BC.hosts.findIndex(h=>h.id===row.id);if(i>=0)BC.hosts[i]={...BC.hosts[i],...row};else BC.hosts.push({...row,_on:bcIsOnline(row)})}
async function bcFetchHosts(){
    const sb=bcSb();if(!sb||!currentUser)return;
    const {data}=await sb.from('broadcast_hosts').select('*').eq('owner_id',currentUser.id).order('created_at');
    if(data){BC.hosts=data.map(h=>({...h,_on:bcIsOnline(h)}));
        const valid=new Set(data.map(h=>h.id));BC.sel=new Set([...BC.sel].filter(id=>valid.has(id)));
        renderBcHosts();
    }
}
function bcEnsureAdminRealtime(){
    const sb=bcSb();
    $('bcNoSupabase').classList.toggle('hidden',!!sb);
    if(!sb||!currentUser)return;
    if(!BC.tick){
        bcFetchHosts();
        BC.tick=setInterval(()=>{
            if(!$('page-broadcast')?.classList.contains('active'))return;
            let ch=false;
            BC.hosts.forEach(h=>{const on=bcIsOnline(h);if(!!h._on!==on){h._on=on;ch=true}});
            if(ch)renderBcHosts();
            else bcFetchHosts();
        },5000);
    }else bcFetchHosts();
}
function bcStopAdminRealtime(){
    clearInterval(BC.tick);BC.tick=null;
    BC.ch=null;
}
function renderBcHosts(){
    const g=$('bcHostGrid');if(!g)return;
    const cc=$('bcHostCount');if(cc)cc.textContent=BC.hosts.length;
    if(!BC.hosts.length){
        g.innerHTML='<div class="text-center py-8"><span class="material-symbols-outlined text-3xl text-slate-300">desktop_access_disabled</span><p class="text-[11px] text-slate-400 mt-2 leading-relaxed">Belum ada Host.<br>Buka <b>📟 Mode Host</b> di PC tujuan, lalu masukkan kode 6 digitnya di atas.</p></div>';
        return;
    }
    g.innerHTML=BC.hosts.map(h=>{
        const on=h._on;
        const dot=on?'bg-emerald-500':'bg-slate-300';
        const st=!on?'<span class="text-rose-500 font-semibold">OFFLINE</span>':h.media_status==='playing'?'<span class="text-emerald-600 font-semibold">PLAYING</span>':h.media_status==='paused'?'<span class="text-amber-500 font-semibold">PAUSED</span>':'<span class="text-slate-400 font-semibold">SIAGA</span>';
        const hv=h.volume??70;
        const hlabel=h.muted?'🔇 MUTE':hv+'%';
        return `<div class="p-3 rounded-xl border ${BC.sel.has(h.id)?'border-emerald-400 ring-1 ring-emerald-200':'border-slate-200'} bg-white transition flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0 cursor-pointer" onclick="bcToggleSel('${h.id}',!BC.sel.has('${h.id}'))">
                    <input type="checkbox" class="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 shrink-0" ${BC.sel.has(h.id)?'checked':''} onclick="event.stopPropagation()" onchange="bcToggleSel('${h.id}',this.checked)">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full ${dot} shrink-0"></span><span class="text-sm font-semibold text-slate-800 truncate">${bcEsc(h.host_name||'(Belum dinamai)')}</span></div>
                        <div class="text-[11px] font-mono text-slate-400 flex items-center gap-1.5"><span>${bcEsc(h.host_code||'')}</span><span>•</span><span>${st}</span></div>
                    </div>
                </div>
                <div class="flex items-center gap-0.5 shrink-0">
                    ${on?`<button class="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition" title="Fullscreen host ini" onclick="bcSendCommand('fullscreen','${h.id}')">⛶</button>`:''}
                    <button class="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition" title="Ganti nama host" onclick="bcRename('${h.id}')">✏️</button>
                    <button class="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition" title="Lepas host" onclick="bcDelete('${h.id}')">🗑️</button>
                </div>
            </div>
            <div class="flex items-center gap-2 pt-2 border-t border-slate-100">
                <span class="text-slate-400 text-xs shrink-0">🔊</span>
                <input type="range" min="0" max="100" value="${hv}" class="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-600" oninput="bcHostVolume('${h.id}',this.value)" title="Volume host ini">
                <span class="text-[11px] font-mono font-medium text-slate-500 shrink-0 w-10 text-right" data-bcvol-label="${h.id}">${hlabel}</span>
            </div>
        </div>`;
    }).join('');
}
window.bcToggleSel=(id,on)=>{on?BC.sel.add(id):BC.sel.delete(id);renderBcHosts()};
window.bcSelectMode=m=>{BC.sel.clear();if(m==='all')BC.hosts.forEach(h=>BC.sel.add(h.id));renderBcHosts()};
window.bcClaimHost=async()=>{
    const sb=bcSb();if(!sb){toast('Supabase belum dikonfigurasi');return}
    const inp=$('bcPairCode');const code=inp.value.replace(/\D/g,'');
    if(code.length!==6){toast('Masukkan kode 6 digit yang tampil di Mode Host');return}
    const {data:cand}=await sb.from('broadcast_hosts').select('*').eq('host_code',code).order('created_at').limit(2);
    const h=cand&&cand[0];
    if(!h){toast('❌ Kode tidak ditemukan (atau sudah dipasang ulang)');inp.value='';return}
    if(h.owner_id&&h.owner_id!==currentUser.id){toast('❌ Host sudah diklaim akun lain');inp.value='';return}
    await sb.from('broadcast_hosts').update({owner_id:currentUser.id,status:'online'}).eq('id',h.id);
    try{await sb.from('broadcast_sessions').insert({admin_id:currentUser.id,host_id:h.id,status:'active'})}catch(e){}
    inp.value='';
    bcUpsertLocal({...h,owner_id:currentUser.id});renderBcHosts();
    toast('✅ "'+(h.host_name||'Host baru')+'" berhasil ditambahkan');
};
window.bcRename=async id=>{
    const h=BC.hosts.find(x=>x.id===id);if(!h)return;
    const name=prompt('Nama untuk Host ini:',h.host_name||'');
    if(name===null)return;
    const sb=bcSb();if(!sb)return;
    await sb.from('broadcast_hosts').update({host_name:name.trim()}).eq('id',id);
    bcUpsertLocal({id,host_name:name.trim()});renderBcHosts();toast('Nama disimpan');
};
window.bcDelete=async id=>{
    if(!confirm('Lepaskan host ini dari daftar Anda?\n(Host dapat ditambahkan ulang dengan kode yang sama)'))return;
    const sb=bcSb();if(!sb)return;
    await sb.from('broadcast_hosts').update({owner_id:null,host_name:'',status:'offline',media_status:'stopped'}).eq('id',id);
    BC.sel.delete(id);bcFetchHosts();toast('Host dilepas');
};
let _bcVolT=null;
window.bcVolumeChange=()=>{
    const v=+$('bcVolSlider').value;$('bcVolLabel').textContent=v+'%';
    clearTimeout(_bcVolT);_bcVolT=setTimeout(()=>bcSendCommand('volume'),400);
};
// Volume per-host (slider di tiap kartu host)
let _bcHostVolT={};
window.bcHostVolume=(id,v)=>{
    const lab=document.querySelector('[data-bcvol-label="'+id+'"]');
    if(lab)lab.textContent=v+'%';
    clearTimeout(_bcHostVolT[id]);
    _bcHostVolT[id]=setTimeout(()=>bcSendCommand('volume',id,null,null,{vol:+v,quiet:true}),400);
};
// Tab Tambah Media (URL vs File Offline) di kartu Multimedia
window.bcMediaTab=tab=>{
    const isUrl=tab!=='file';
    const bu=$('tab-url-btn'),bf=$('tab-file-btn'),pu=$('panel-url'),pf=$('panel-file');
    const on='py-1.5 rounded-md bg-white text-slate-800 shadow-xs text-center transition';
    const off='py-1.5 rounded-md text-slate-500 hover:text-slate-800 text-center transition';
    if(bu)bu.className=isUrl?on:off;
    if(bf)bf.className=isUrl?off:on;
    if(pu)pu.classList.toggle('hidden',!isUrl);
    if(pf)pf.classList.toggle('hidden',isUrl);
};
window.bcSendCommand=async(cmd,target,overrideMedia,overrideUrl,extra)=>{
    const sb=bcSb();if(!sb||!currentUser)return;
    const ids=target?[target]:[...BC.sel];
    const targets=BC.hosts.filter(h=>ids.includes(h.id));
    if(!targets.length){toast('Pilih minimal satu Host terlebih dahulu');return}
    let vol=null,mediaType=null,mediaUrl=null,startAt=null;
    if(cmd==='volume')vol=(extra&&extra.vol!=null)?extra.vol:+$('bcVolSlider').value;
    if(cmd==='load'){
        if(extra&&extra.media){mediaType=extra.media.t;mediaUrl=extra.media.u;}
        else{
            const rawUrl=overrideUrl||$('bcMediaUrl')?.value||bcMediaUrlValue||'';
            const p=parseBroadcastUrl(rawUrl);
            if(!p){toast('URL tidak dikenali. Gunakan link YouTube, Google Drive, atau pilih dari Library.');return}
            mediaType=overrideMedia||p.type;
            mediaUrl=mediaType==='youtube'?('https://www.youtube.com/watch?v='+p.id):mediaType==='youtube_playlist'?('https://www.youtube.com/watch?v=&list='+p.id):p.id;
        }
    }
    // Aturan delay: 1 host -> putar langsung tanpa delay; >1 host -> serentak via timestamp server (+2 detik)
    if(cmd==='play'&&targets.length>1)startAt=new Date(await bcServerNow()+2000).toISOString();
    if(cmd==='load'&&extra&&extra.startAt)startAt=extra.startAt;
    const mkBase=()=>targets.map(h=>({host_id:h.id,command:cmd,media_type:mediaType,media_url:mediaUrl,volume:vol,start_at:startAt,created_by:'admin:'+currentUser.id}));
    let rows=mkBase();
    const withQueue=cmd==='load'&&extra&&extra.queue&&extra.queue.length;
    if(withQueue)rows=rows.map(r=>({...r,queue:extra.queue,queue_index:extra.queue_index||0}));
    let {error}=await sb.from('broadcast_commands').insert(rows);
    if(error&&withQueue&&/queue/i.test(error.message||'')){
        // Kolom queue belum ada (migrasi sql/migration_broadcast_queue.sql belum dijalankan):
        // kirim sebagai single-load agar item pertama tetap tampil di host.
        const r2=await sb.from('broadcast_commands').insert(mkBase());
        if(r2.error){toast('Gagal mengirim perintah: '+r2.error.message);return}
        error=null;
        toast('⚠️ Antrian penuh butuh migrasi DB: jalankan sql/migration_broadcast_queue.sql agar host lanjut otomatis');
    }
    if(error){toast('Gagal mengirim perintah: '+error.message);return}
    targets.forEach(h=>{
        if(mediaType){h.media_type=mediaType;h.media_url=mediaUrl}
        if(cmd==='play')h.media_status='playing';
        else if(cmd==='pause')h.media_status='paused';
        else if(cmd==='stop')h.media_status='stopped';
        else if(cmd==='mute')h.muted=!h.muted;
        else if(cmd==='volume'){h.volume=vol;h.muted=false}
    });
    renderBcHosts();
    if(!(extra&&extra.quiet))toast('📡 '+cmd.toUpperCase()+' terkirim ke '+targets.length+' host'+(startAt?' • eksekusi bersamaan dalam 2 detik':''));
};
window.bcLoadMedia=()=>bcSendCommand('load');
// Kirim SATU perintah load yang sekaligus memutar di host (anti-balapan load vs play).
// - 1 host -> start_at ~+400ms (tampil langsung, tanpa delay 2 detik)
// - >1 host -> start_at +2000ms (serentak, toleransi 2 detik)
async function bcSendLoadPlay(media,queue){
    const n=[...BC.sel].length;
    if(!n){toast('Pilih minimal satu Host terlebih dahulu');return false}
    const startAt=new Date(await bcServerNow()+(n>1?2000:400)).toISOString();
    await bcSendCommand('load',null,null,null,{media,queue:queue&&queue.length?queue:undefined,queue_index:0,startAt,quiet:true});
    return true;
}
// ========== MULTIMEDIA: satu playlist audio + video untuk ditampilkan ke host ==========
// Playlist: {id, name, items:[{lib:'trackId'} | {t,u,n,k}]}
// - {lib} = item dari library (boleh offline/GDrive/Online)
// - {t,u,n,k} = item URL langsung (t: youtube|youtube_playlist|drive|url; k: video|audio)
BC.playlists=[];BC.activePl=null;BC.plLoaded=false;BC.playing=null;
function bcPlKey(s){return 'bcPl_'+s+'_'+(currentUser?currentUser.id:'anon')}
function bcPlState(){
    if(BC.plLoaded)return;
    BC.plLoaded=true;
    try{
        const p=LS.get(bcPlKey('lists'),[]);
        if(Array.isArray(p))BC.playlists=p.filter(x=>x&&x.id&&Array.isArray(x.items));
        const a=LS.get(bcPlKey('active'),null);
        if(a&&BC.playlists.some(x=>x.id===a))BC.activePl=a;
    }catch(e){BC.playlists=[]}
    if(!BC.activePl&&BC.playlists.length)BC.activePl=BC.playlists[0].id;
}
function bcPlSave(){try{LS.set(bcPlKey('lists'),BC.playlists);LS.set(bcPlKey('active'),BC.activePl)}catch(e){}}
// Selalu ada tepat satu playlist aktif ("Playlist Utama") — dibuat otomatis,
// playlist lama (bila ada) digabung isinya agar tidak hilang.
function bcActivePl(){
    bcPlState();
    let pl=BC.playlists.find(x=>x.id===BC.activePl)||null;
    if(pl)return pl;
    const merged=[];const seen=new Set();
    for(const p of BC.playlists){for(const it of (p.items||[])){
        const key=it&&(it.lib?('lib:'+it.lib):('url:'+(it.u||'')));
        if(key&&!seen.has(key)){seen.add(key);merged.push(it)}
    }}
    pl={id:(BC.playlists[0]&&BC.playlists[0].id)||genId(),name:'Playlist Utama',items:merged,owner:currentUser?currentUser.id:null};
    BC.playlists=[pl];BC.activePl=pl.id;
    bcPlSave();
    return pl;
}
// Uraikan item playlist menjadi media siap putar.
// Hasil: {t,u,n,k,off,tid,missing} — off=true berarti file offline (hanya preview lokal di PC admin).
function bcResolvePlItem(it){
    if(!it)return{t:'url',u:'',n:'(kosong)',k:'audio',missing:true};
    if(it.lib){
        const t=tracks.find(x=>x.id===it.lib);
        if(!t)return{t:'url',u:'',n:'Item library tidak tersedia di perangkat ini',k:'audio',missing:true};
        const vid=isVideoTrack(t);
        if(t.type==='offline')return{t:'offline',u:'',n:t.name||'Tanpa judul',k:vid?'video':'audio',off:true,tid:t.id};
        let src=t.src;
        if(t.type==='gdrive')src=normalizeGdrive(src);
        const p=parseBroadcastUrl(src||'');
        if(!p)return{t:'url',u:'',n:t.name||'Tanpa judul',k:vid?'video':'audio',missing:true};
        return{t:p.type,u:bcCanonUrl(p),n:t.name||'Tanpa judul',k:vid?'video':'audio',off:false,tid:t.id};
    }
    return{t:it.t||'url',u:it.u||'',n:it.n||'Tanpa judul',k:it.k==='video'?'video':'audio',off:false};
}
function bcKindBadge(k){
    return k==='video'
        ?'<span class="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0" style="background:#000;color:#fff">VIDEO</span>'
        :'<span class="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0" style="background:#50C878;color:#fff">MUSIK</span>';
}
function bcPlSourceBadge(r,it){
    if(r.missing)return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 shrink-0">Hilang</span>';
    if(r.off)return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 shrink-0">Offline</span>';
    if(r.t==='youtube'||r.t==='youtube_playlist')return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-700 shrink-0">YouTube</span>';
    if(r.t==='drive')return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700 shrink-0">GDrive</span>';
    if(r.k==='video')return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700 shrink-0">Video URL</span>';
    return '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 shrink-0">Audio URL</span>';
}
function bcPlSubLine(r){
    if(r.missing)return bcEsc(r.n);
    const kind=r.k==='video'?'Video':'Musik';
    if(r.off)return kind+' • File lokal PC ini (preview lokal)';
    if(r.t==='youtube')return kind+' • youtube.com';
    if(r.t==='youtube_playlist')return kind+' • playlist YouTube';
    if(r.t==='drive')return kind+' • Google Drive';
    try{const uo=new URL(r.u);return kind+' • '+(uo.hostname.replace(/^www\./,'')).slice(0,28)}catch(e){return kind}
}
function renderBcQueue(){
    const box=$('bcQueueList');const now=$('bcQNow');const cnt=$('bcPlCount');
    const pl=bcActivePl();
    if(cnt)cnt.textContent=pl.items.length+' Item';
    if(!box)return;
    if(!pl.items.length){
        box.innerHTML='<p class="text-[11px] text-slate-400 text-center py-3">Playlist kosong — tambah musik/video dari URL atau file di bawah.</p>';
        if(now)now.textContent='Playlist kosong';
        return;
    }
    if(now&&!(BC.playing&&BC.playing.plId===pl.id))now.textContent=pl.name+' • '+pl.items.length+' item';
    box.innerHTML=pl.items.map((it,i)=>{
        const r=bcResolvePlItem(it);
        const playing=BC.playing&&BC.playing.plId===pl.id&&BC.playing.idx===i&&!BC.playing.paused;
        const card=playing
            ?'flex items-center justify-between p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50 transition gap-2'
            :'flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 transition gap-2';
        const btn=playing
            ?'w-9 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs transition text-sm'
            :'w-9 h-9 rounded-lg bg-slate-100 hover:bg-emerald-600 text-slate-700 hover:text-white flex items-center justify-center shrink-0 transition text-sm';
        const sub=playing
            ?`<span class="flex items-center gap-1 text-emerald-700"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>Memutar sekarang</span><span>•</span><span>${bcPlSubLine(r)}</span>`
            :bcPlSubLine(r);
        return `<div class="${card}">
            <div class="flex items-center gap-3 min-w-0">
                <button class="${btn}" title="${playing?'Klik untuk Pause':'Putar item ini'}" onclick="bcPlToggle(${i})">${playing?'⏸':'▶'}</button>
                <div class="min-w-0">
                    <div class="flex items-center gap-2">
                        <h4 class="text-xs sm:text-sm ${playing?'font-bold text-slate-900':'font-semibold text-slate-800'} truncate">${bcEsc(r.n)}</h4>
                        ${bcPlSourceBadge(r,it)}
                    </div>
                    <div class="text-[11px] ${playing?'text-emerald-700':'text-slate-400'} flex items-center gap-2 truncate"><span class="truncate">${sub}</span></div>
                </div>
            </div>
            <div class="flex items-center gap-0.5 shrink-0 ml-2">
                <button class="w-6 h-6 rounded hover:bg-gray-100 text-[11px] text-slate-500" title="Naik" onclick="bcPlMove(${i},-1)" ${i===0?'disabled style="opacity:.3"':''}>▲</button>
                <button class="w-6 h-6 rounded hover:bg-gray-100 text-[11px] text-slate-500" title="Turun" onclick="bcPlMove(${i},1)" ${i===pl.items.length-1?'disabled style="opacity:.3"':''}>▼</button>
                <button class="p-1.5 text-slate-400 hover:text-emerald-600 rounded-lg hover:bg-white/80 text-xs" title="Ganti nama item" onclick="bcPlRenameItem(${i})">✏️</button>
                <button class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-white/80 text-xs" title="Hapus dari Playlist" onclick="bcPlRemove(${i})">✕</button>
            </div>
        </div>`;
    }).join('');
}
function bcPlRenameItem(i){
    const pl=bcActivePl();if(!pl)return;
    const it=pl.items[i];if(!it)return;
    if(it.lib){toast('Nama item library mengikuti nama di Library');return}
    const name=(prompt('Nama baru item ini:',it.n||'')||'').trim();
    if(!name||name===it.n)return;
    it.n=name;bcPlSave();renderBcQueue();
    toast('Nama item diperbarui');
}
window.bcPlRenameItem=bcPlRenameItem;
window.bcPlMove=(i,dir)=>{
    const pl=bcActivePl();if(!pl)return;
    const j=i+dir;
    if(i<0||j<0||j>=pl.items.length)return;
    const a=pl.items;[a[i],a[j]]=[a[j],a[i]];
    if(BC.playing&&BC.playing.plId===pl.id)BC.playing=null;
    bcPlSave();renderBcQueue();
};
window.bcPlRemove=i=>{const pl=bcActivePl();if(!pl)return;pl.items.splice(i,1);if(BC.playing&&BC.playing.plId===pl.id)BC.playing=null;bcPlSave();renderBcQueue()};
window.bcPlClear=()=>{const pl=bcActivePl();if(!pl||!pl.items.length)return;if(!confirm('Bersihkan seluruh isi playlist "'+pl.name+'"?'))return;pl.items=[];BC.playing=null;bcPlSave();renderBcQueue()};
function bcPlAddLibrary(){
    const pl=bcActivePl();
    const tid=$('bcQTrack')?.value;
    if(!tid){toast('Pilih dulu item dari library');return}
    const t=tracks.find(x=>x.id===tid);
    if(!t){toast('Item tidak ditemukan');return}
    if(t.type==='offline'&&t._localAvailable===false){toast('File lokal tidak tersedia di perangkat ini');return}
    if(pl.items.some(x=>x.lib===tid)){toast('Item ini sudah ada di playlist');return}
    pl.items.push({lib:tid});
    $('bcQTrack').value='';
    bcPlSave();renderBcQueue();
    toast((isVideoTrack(t)?'🎬 Video':'🎵 Musik')+' ditambahkan ke "'+pl.name+'"'+(t.type==='offline'?' (offline — preview lokal saja)':''));
}
window.bcPlAddLibrary=bcPlAddLibrary;
function bcPlAddUrl(){
    const pl=bcActivePl();
    const inp=$('bcQUrl');const url=(inp?.value||'').trim();
    if(!url){toast('Tempel dulu URL audio/video');return}
    const p=parseBroadcastUrl(url);
    if(!p){toast('URL tidak dikenali');return}
    const curl=bcCanonUrl(p);
    if(pl.items.some(x=>x.u===curl)){toast('URL ini sudah ada di playlist');return}
    const sel=$('bcQKind')?.value||'auto';
    const k=sel==='video'?'video':sel==='audio'?'audio':bcGuessKind(null,curl,curl);
    let name=curl;
    try{
        const uo=new URL(curl);
        if(p.type==='youtube')name='YouTube • '+p.id;
        else if(p.type==='youtube_playlist')name='Playlist YouTube • '+p.id;
        else if(p.type==='drive')name='Google Drive • '+p.id.slice(-8);
        else name=(uo.hostname.replace(/^www\./,'')+' • '+uo.pathname.split('/').filter(Boolean).pop()).slice(0,60);
    }catch(e){name=curl.slice(0,60)}
    pl.items.push({t:p.type,u:curl,n:name,k});
    inp.value='';
    bcPlSave();renderBcQueue();
    toast((k==='video'?'🎬 Video':'🎵 Musik')+' ditambahkan ke "'+pl.name+'"');
}
window.bcPlAddUrl=bcPlAddUrl;
// Tambah file lokal: simpan ke library offline SEKALIGUS masuk playlist aktif
async function bcPlAddFiles(input){
    const pl=bcActivePl();
    const files=Array.from(input.files||[]);
    if(!files.length||!currentUser){input.value='';return}
    let added=0;
    for(const f of files){
        const id=genId();
        try{await putBlob(id,f)}catch(err){toast('Gagal simpan lokal: '+f.name);continue}
        const objUrl=URL.createObjectURL(f);
        const isVid=(f.type||'').startsWith('video');
        const track={id,name:f.name.replace(/\.[^/.]+$/,''),src:objUrl,type:'offline',duration:0,size:formatSize(f.size),media_kind:isVid?'video':'audio',owner:currentUser.id,volume:100,_localAvailable:true};
        tracks.unshift(track);
        pl.items.push({lib:id});added++;
        // Lengkapi durasi belakangan tanpa menghambat
        try{
            if(isVid){
                const v=document.createElement('video');v.preload='metadata';v.muted=true;
                v.onloadedmetadata=()=>{track.duration=v.duration||0;saveLocal()};
                v.onerror=()=>{};
                v.src=objUrl;
            }else{
                const a=new Audio(objUrl);
                a.onloadedmetadata=()=>{track.duration=a.duration||0;saveLocal()};
                a.onerror=()=>{};
            }
        }catch(e){}
    }
    saveLocal();renderTracks();bcPlSave();renderBcQueue();populateBcQTrack();
    input.value='';
    if(added)toast(added+' file offline ditambahkan ke "'+pl.name+'" (preview lokal saja)');
}
window.bcPlAddFiles=bcPlAddFiles;
// Isi dropdown library di kartu Multimedia (termasuk file offline)
function populateBcQTrack(){
    const sel=$('bcQTrack');if(!sel)return;
    const keep=sel.value;
    const ut=getUserTracks();
    sel.innerHTML='<option value="">— dari library (URL & offline) —</option>'+ut.map(t=>{
        const tag=t.type==='offline'?'Lokal':(isVideoTrack(t)?'VIDEO':t.type==='gdrive'?'GDrive':'Online');
        return `<option value="${t.id}">${bcEsc(t.name)} [${tag}]</option>`;
    }).join('');
    if(keep)sel.value=keep;
}
// Putar / jeda SATU item playlist.
// - Item URL/online + ada host terpilih -> tampil di host (load + putar serentak).
// - Item offline, atau tanpa host terpilih -> preview lokal di PC admin.
async function bcPlToggle(i){
    const pl=bcActivePl();if(!pl)return;
    const it=pl.items[i];if(!it)return;
    const r=bcResolvePlItem(it);
    if(r.missing||!r.u&&!r.off){toast(r.n||'Item tidak tersedia');return}
    // Item yang sedang bunyi -> jeda
    if(BC.playing&&BC.playing.plId===pl.id&&BC.playing.idx===i&&!BC.playing.paused){
        if(BC.playing.target==='hosts')await bcSendCommand('pause');
        else bcPreviewStopLocal();
        BC.playing.paused=true;renderBcQueue();return;
    }
    if(r.off||![...BC.sel].length){
        bcPreviewPlay(r);
        BC.playing={plId:pl.id,idx:i,target:'local',paused:false};
        renderBcQueue();return;
    }
    await bcSendLoadPlay({t:r.t,u:r.u},null);
    BC.playing={plId:pl.id,idx:i,target:'hosts',paused:false};
    const now=$('bcQNow');
    if(now)now.textContent='▶ "'+pl.name+'" • '+(i+1)+'/'+pl.items.length+' • '+r.n;
    renderBcQueue();
    toast('▶ "'+r.n+'" diputar ke '+[...BC.sel].length+' host');
}
window.bcPlToggle=bcPlToggle;
// ---- Preview lokal (PC admin) untuk file offline / saat tanpa host terpilih ----
let bcPrevAudio=null;
function bcPreviewAudioEl(){
    if(!bcPrevAudio){
        bcPrevAudio=new Audio();bcPrevAudio.preload='auto';
        bcPrevAudio.onended=()=>{if(BC.playing&&BC.playing.target==='local'){BC.playing=null;renderBcQueue()}};
    }
    return bcPrevAudio;
}
function bcPreviewStopLocal(){
    try{if(bcPrevAudio)bcPrevAudio.pause()}catch(e){}
    try{const v=$('videoPlayerEl');if(v)v.pause()}catch(e){}
    try{if(isPlaying){pausedPosition=audio.currentTime;audio.pause();isPlaying=false;updatePlayPauseBtn()}}catch(e){}
}
function bcPreviewPlay(r){
    bcPreviewStopLocal();
    if(r.off){
        const t=tracks.find(x=>x.id===r.tid);
        if(!t||t._localAvailable===false){toast('File lokal tidak tersedia di perangkat ini');return}
        const gi=tracks.indexOf(t);
        if(r.k==='video'){playVideoTrack(gi);toast('🎬 Preview lokal — file offline hanya ada di PC ini');return}
        playTrack(gi);toast('🎵 Preview lokal — file offline hanya ada di PC ini');return;
    }
    if(r.k==='video'){
        const v=$('videoPlayerEl');
        if(!v){toast('Pemutar video tidak tersedia');return}
        const tt=$('videoPlayerTitle');if(tt)tt.textContent=r.n||'Video';
        try{v.pause()}catch(e){}
        v.src=r.u||'';
        try{v.dataset.tid='';}catch(e){}
        try{v.volume=(settings.volume||70)/100}catch(e){}
        $('videoPlayerModal').classList.add('active');
        v.play().catch(()=>{});
    }else{
        const a=bcPreviewAudioEl();
        a.src=r.u||'';
        try{a.volume=(settings.volume||70)/100}catch(e){}
        a.play().catch(()=>{toast('Gagal memutar preview')});
    }
    toast(![...BC.sel].length?'🔊 Preview lokal (tidak ada host terpilih)':'🔊 Preview lokal');
}
// Muat SELURUH playlist aktif ke host (item offline dilewati), lalu putar serentak
async function bcPlPlayAll(){
    const pl=bcActivePl();
    if(!pl||!pl.items.length){toast('Playlist kosong — tambah dulu musik/video');return}
    if(![...BC.sel].length){toast('Pilih minimal satu Host terlebih dahulu');return}
    const resolved=pl.items.map(it=>bcResolvePlItem(it));
    const sendable=[];
    resolved.forEach((r,i)=>{if(!r.missing&&!r.off&&r.u)sendable.push({r,idx:i})});
    const skipped=resolved.length-sendable.length;
    if(!sendable.length){toast('Semua item offline — hanya bisa preview lokal via tombol ▶ tiap item');return}
    const first=sendable[0];
    await bcSendLoadPlay({t:first.r.t,u:first.r.u},sendable.map(x=>({t:x.r.t,u:x.r.u,n:x.r.n})));
    BC.playing={plId:pl.id,idx:first.idx,target:'hosts',paused:false};
    const now=$('bcQNow');
    if(now)now.textContent='▶ "'+pl.name+'" • '+(first.idx+1)+'/'+pl.items.length+' • '+first.r.n;
    renderBcQueue();
    toast('▶ "'+pl.name+'" diputar ('+sendable.length+' item'+(skipped?' • '+skipped+' offline dilewati':'')+', lanjut otomatis)');
}
window.bcPlPlayAll=bcPlPlayAll;
// Minta host lanjut ke item berikut dalam antriannya
async function bcQueueNext(){
    const pl=bcActivePl();
    if(!pl||!pl.items.length){toast('Playlist masih kosong');return}
    await bcSendCommand('next');
}
window.bcQueueNext=bcQueueNext;
// Isi ulang kartu Multimedia + pulihkan playlist tersimpan
function populateBcSelectors(){
    bcPlState();
    populateBcQTrack();
    renderBcQueue();
}
window.populateBcSelectors=populateBcSelectors;

// =========================== MODE HOST (tanpa login) ===========================
const HS_KEY='broadcastHostDevice';
function hsGetDevKey(){
    let d=LS.get(HS_KEY,null);
    if(d&&d.devKey)return d.devKey;
    d={devKey:(crypto.randomUUID?crypto.randomUUID():'dev-'+Math.random().toString(36).slice(2)+Date.now().toString(36))};
    LS.set(HS_KEY,d);return d.devKey;
}
async function hsAcquireRow(){
    const sb=bcSb();if(!sb)return null;
    const devKey=hsGetDevKey();
    // 1. resume: perangkat ini sudah punya baris host
    let {data:h}=await sb.from('broadcast_hosts').select('*').eq('device_key',devKey).maybeSingle();
    if(h&&h.owner_id)return h; // masih terpasang dengan admin -> pakai apa adanya
    if(h&&!h.owner_id){await sb.from('broadcast_hosts').update({status:'connecting',last_seen:new Date().toISOString()}).eq('id',h.id);return h}
    if(h)return h;
    // 2. buat baru dengan kode unik
    for(let i=0;i<7;i++){
        const code=String(Math.floor(Math.random()*900000)+100000);
        const dup=await sb.from('broadcast_hosts').select('id').eq('host_code',code).maybeSingle();
        if(dup.data)continue;
        const {data:n,error:e}=await sb.from('broadcast_hosts')
            .insert({host_code:code,device_key:devKey,host_name:'',status:'connecting',last_seen:new Date().toISOString()})
            .select().single();
        if(n)return n;
        if(e&&!/duplicate/i.test(e.message||''))break;
    }
    return null;
}
window.openHostScreen=async()=>{
    const sb=bcSb();
    if(!sb){toast('Mode Host membutuhkan konfigurasi Supabase (.env)');return}
    if(HS.active){$('hostScreen').style.display='block';return}
    HS.active=true;
    // hindari dobel audio: musik utama dijeda dulu bila sedang diputar
    try{if(isPlaying||!audio.paused){pausedPosition=audio.currentTime;audio.pause();isPlaying=false;updatePlayPauseBtn()}}catch(e){}
    $('hostScreen').style.display='block';
    $('hsWaiting').style.display='flex';$('hsPlayerWrap').style.display='none';$('hsFsBtn').classList.add('hidden');
    $('hsStatusPill').classList.add('hidden');$('hsStatusPill').classList.remove('flex');
    $('hsCode').textContent='······';$('hsWaitLabel').textContent='Menghubungkan ke server…';$('hsConnState').textContent='';
    const row=await hsAcquireRow();
    if(!row){HS.active=false;$('hostScreen').style.display='none';toast('Gagal mendapatkan kode host. Periksa koneksi/schema.');return}
    HS.row=row;HS.name=row.host_name||'';
    $('hsCode').textContent=row.host_code;
    $('hsWaitLabel').textContent=row.owner_id?'Terpasang ✔ Menunggu perintah dari Admin…':'Menunggu kode ini ditambahkan di halaman Broadcast Admin…';
    hsStartHeartbeat();
    hsSubscribeChannel(false);
    try{localStorage.setItem('musik-pintar-host-open','1')}catch(e){}
};
window.closeHostScreen=()=>{
    hsStopHostSession();
    $('hostScreen').style.display='none';
    try{if(document.fullscreenElement)document.exitFullscreen()}catch(e){}
};
window.resetHostDevice=async()=>{
    if(!confirm('Pasang ulang kode BARU?\nKode lama tidak berlaku lagi dan host akan dilepas dari daftar Admin.'))return;
    try{localStorage.removeItem(HS_KEY)}catch(e){}
    hsStopHostSession();
    $('hostScreen').style.display='none';
    setTimeout(()=>openHostScreen(),350);
};
function hsSetOnline(st){
    const sb=bcSb();if(!sb||!HS.row)return;
    sb.from('broadcast_hosts').update({last_seen:new Date().toISOString(),status:st||'online'}).eq('id',HS.row.id).then();
}
function hsStartHeartbeat(){
    clearInterval(HS.hbT);
    hsSetOnline(HS.row&&HS.row.owner_id?'online':'connecting');
    HS.hbT=setInterval(()=>hsSetOnline(HS.row&&HS.row.owner_id?'online':'connecting'),20000);
}
function hsSubscribeChannel(isRetry){
    const sb=bcSb();if(!sb||!HS.row)return;
    clearTimeout(HS.reT);
    if(HS.cmdPoll) clearInterval(HS.cmdPoll);
    HS.lastCmdAt = new Date(Date.now()-30000).toISOString();
    hsSetOnline('online');
    // replay perintah yang terlewat (max 30 detik ke belakang)
    (async()=>{ try {
        const {data:rows}=await sb.from('broadcast_commands').select('*').eq('host_id',HS.row.id).gte('created_at',HS.lastCmdAt);
        if(rows) for(const c of rows.sort((a,b)=>new Date(a.created_at)-new Date(b.created_at))){ HS.lastCmdAt=c.created_at; await hsExec(c); }
    } catch(e){} })();
    HS.cmdPoll=setInterval(async()=>{
        if(!HS.active||!HS.row)return;
        try {
            const {data:rows}=await sb.from('broadcast_commands').select('*').eq('host_id',HS.row.id).gt('created_at',HS.lastCmdAt).order('created_at');
            if(rows&&rows.length) for(const c of rows){ HS.lastCmdAt=c.created_at; await hsExec(c); }
        } catch(e){}
    },2000);
}
async function hsExec(c){
    if(!c||!c.command||HS.pending.has(c.id)||!HS.active)return;
    HS.pending.set(c.id,true);
    setTimeout(()=>HS.pending.delete(c.id),60000);
    const cmd=c.command;
    if(cmd==='load'){
        // Antrian multimedia (opsional): host menyimpan & lanjut otomatis antar item
        if(Array.isArray(c.queue)&&c.queue.length){
            HS.queue=c.queue.filter(q=>q&&(q.u||q.url));
            HS.qIdx=Math.min(Math.max(+c.queue_index||0,0),HS.queue.length-1);
            const first=HS.queue[HS.qIdx]||{};
            HS.curType=first.t||first.type||c.media_type;HS.curUrl=first.u||first.url||c.media_url;
            try{hsStopMedia()}catch(e){}
        }else{
            HS.queue=null;HS.qIdx=0;
            HS.curType=c.media_type;HS.curUrl=c.media_url;
        }
        HS.qHold=false;
        _hsWantPlay=false;               // 'load' biasa TIDAK otomatis putar; tunggu perintah 'play'
        loadYouTubeAPI().catch(()=>{});           // preload API
        hsPatchRow({media_type:HS.curType,media_url:HS.curUrl});
        // load yang membawa start_at = muat + putar sekaligus (play per item / Muat & Putar).
        // 1 host -> start_at ~sekarang (langsung); >1 host -> +2 detik (serentak).
        if(c.start_at){
            _hsWantPlay=true;
            let delay=0;
            try{const sn=await bcServerNow();delay=new Date(c.start_at).getTime()-sn}catch(e){}
            delay>60?setTimeout(hsPlay,delay):hsPlay();
        }
        return;
    }
    if(cmd==='volume'&&c.volume!==null&&c.volume!==undefined){
        HS.vol=+c.volume;if(HS.player&&HS.player.setVolume)hsApplyVolYT();if(HS.driveEl)hsApplyVolHTML();
        return;
    }
    if(cmd==='mute'){
        HS.muted=!HS.muted;
        if(HS.player&&HS.player.mute)hsApplyVolYT();
        if(HS.driveEl)hsApplyVolHTML();
        return;
    }
    if(cmd==='fullscreen'){hsEnterFs();return}
    if(cmd==='exitfs'){try{if(document.fullscreenElement)document.exitFullscreen()}catch(e){}return}
    if(cmd==='next'){hsAdvanceQueue(1);return}
    if(cmd==='prev'){hsAdvanceQueue(-1);return}
    if(cmd==='play'){
        if(!HS.curUrl){$('hsConnState').textContent='Belum ada media dimuat oleh Admin.';return}
        _hsWantPlay=true;HS.qHold=false; // otomatis play saat menerima perintah 'play'
        let delay=0;
        try{if(c.start_at){const sn=await bcServerNow();delay=new Date(c.start_at).getTime()-sn}}catch(e){}
        delay>60?setTimeout(hsPlay,delay):hsPlay();
        return;
    }
    if(cmd==='pause'){HS.qHold=true;hsPauseMedia();hsMarkStatus('paused');return}
    if(cmd==='stop'){HS.qHold=true;hsStopMedia();$('hsPlayerWrap').style.display='none';$('hsWaiting').style.display='flex';$('hsFsBtn').classList.add('hidden');hsMarkStatus('stopped');return}
}
// Muat item antrian ke-host (dipakai perintah next/prev & auto-lanjut saat item selesai)
function hsLoadQueueItem(i,autoplay){
    if(!HS.queue||!HS.queue.length)return false;
    const n=HS.queue.length;
    const idx=((i%n)+n)%n;
    const it=HS.queue[idx]||{};
    const url=it.u||it.url;
    if(!url)return false;
    HS.qIdx=idx;HS.qHold=!autoplay;
    HS.curType=it.t||it.type||'url';HS.curUrl=url;
    hsPatchRow({media_type:HS.curType,media_url:HS.curUrl});
    if(autoplay){_hsWantPlay=true;hsPlay()}
    return true;
}
// Geser posisi dalam antrian multimedia (manual via perintah next/prev)
function hsAdvanceQueue(dir){
    if(!HS.queue||!HS.queue.length){const el=$('hsConnState');if(el)el.textContent='Tidak ada antrian multimedia dari Admin.';return}
    if(hsLoadQueueItem(HS.qIdx+dir,true)){
        const el=$('hsConnState');
        if(el)el.textContent='▶ Item '+(HS.qIdx+1)+'/'+HS.queue.length+': '+((HS.queue[HS.qIdx]||{}).n||'');
    }
}
// Dipanggil saat item media selesai natural (bukan stop manual): lanjut otomatis bila ada antrian
function hsQueueAutoNext(){
    if(HS.qHold||!HS.queue||!HS.queue.length){hsMarkStatus('stopped');return}
    if(HS.qIdx+1>=HS.queue.length){HS.qHold=true;hsMarkStatus('stopped');return}
    hsLoadQueueItem(HS.qIdx+1,true);
}
function hsPatchRow(patch){const sb=bcSb();if(sb&&HS.row)sb.from('broadcast_hosts').update(patch).eq('id',HS.row.id).then();if(HS.row&&patch.media_status!==undefined)HS.row.media_status=patch.media_status}
function hsMarkStatus(st){
    if(HS.row)HS.row.media_status=st;
    hsPatchRow({media_status:st});
    hsUpdatePill();
}
function hsYTof(url){const m=(url||'').match(/(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{6,})/);return m?m[1]:null}
function hsListIdOf(url){const m=(url||'').match(/[?&]list=([\w-]+)/);return m?m[1]:null}
async function hsPlay(){
    HS.mediaShown=true;
    $('hsPlayerWrap').style.display='block';$('hsWaiting').style.display='none';
    $('hsFsBtn').classList.remove('hidden');
    if(['youtube','youtube_playlist'].includes(HS.curType)){
        await loadYouTubeAPI().catch(()=>{});
        const listId=HS.curType==='youtube_playlist'?hsListIdOf(HS.curUrl):null;
        const vid=HS.curType==='youtube'?hsYTof(HS.curUrl):null;
        const pv={autoplay:1,controls:0,disablekb:1,rel:0,playsinline:1,fs:0,modestbranding:1};
        if(listId){pv.listType='playlist';pv.list=listId}
        // Auto-play yang andal: jalankan playVideo saat video siap (CUED) DAN saat siap diputar,
        // agar video TIDAK tertahan di state pause (harus klik manual).
        const go=()=>{try{hsApplyVolYT();HS.player.playVideo()}catch(e){}};
        const onState=e=>{
            try{
                if(e.data===5&&_hsWantPlay){HS.player.playVideo();}        // CUED -> otomatis main
                else if(e.data===3&&_hsWantPlay){HS.player.playVideo();}   // BUFFERING -> pastikan main
                if(e.data===1)hsMarkStatus('playing');
                else if(e.data===0)hsQueueAutoNext();
                else if(e.data===2)hsMarkStatus('paused');
            }catch(err){}
            hsUpdatePill();
        };
        try{
            if(!HS.player||!HS.player.getPlayerState){
                HS.player=new YT.Player('hsYTPlayer',{width:'100%',height:'100%',playerVars:pv,
                    videoId:listId?undefined:vid,
                    events:{
                        onReady:()=>{try{hsApplyVolYT()}catch(e){};onState({data:5});go()},
                        onStateChange:onState,
                        onError:()=>{hsMarkStatus('stopped');$('hsConnState').textContent='Gagal memutar video (private/regional?)'}
                    }});
                return; // onReady & onStateChange yang menjalankan auto-play
            }
            if(listId)HS.player.loadPlaylist({list:listId,listType:'playlist'});
            else{const v2=vid||HS.playingVid;if(v2)HS.player.loadVideoById(v2)}
            onState({data:5});
            setTimeout(go,250);
            setTimeout(go,1200);   // retry bila video butuh waktu lebih lama untuk siap
        }catch(e){setTimeout(go,250)}
        HS.playingVid=vid;
    }else{ // drive preview / url video langsung
        try{
            if(!HS.driveEl||HS.driveSrc!==HS.curUrl){
                if(HS.driveEl)HS.driveEl.remove();
                HS.driveEl=document.createElement('video');
                HS.driveEl.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;z-index:5';
                HS.driveEl.autoplay=true;HS.driveEl.controls=false;
                HS.driveEl.addEventListener('ended',()=>hsQueueAutoNext());
                $('hsPlayerWrap').appendChild(HS.driveEl);
                HS.driveSrc=HS.curUrl;HS.driveEl.src=HS.curUrl;
                hsApplyVolHTML();
                await HS.driveEl.play().catch(()=>{});
            }else{
                hsApplyVolHTML();
                await HS.driveEl.play().catch(()=>{});
            }
        }catch(e){}
    }
    hsMarkStatus('playing');
}
function hsPauseMedia(){try{if(HS.player&&HS.player.pauseVideo)HS.player.pauseVideo()}catch(e){}if(HS.driveEl)try{HS.driveEl.pause()}catch(e){}}
function hsStopMedia(){try{if(HS.player&&HS.player.stopVideo)HS.player.stopVideo()}catch(e){}if(HS.driveEl)try{HS.driveEl.pause()}catch(e){}}
function hsApplyVolYT(){try{if(!HS.player)return;HS.player.setVolume(HS.vol??70);HS.muted?HS.player.mute():HS.player.unMute()}catch(e){}}
function hsApplyVolHTML(){try{if(!HS.driveEl)return;HS.driveEl.volume=(HS.vol??70)/100;HS.driveEl.muted=!!HS.muted}catch(e){}}
function hsUpdatePill(){
    const p=$('hsStatusPill');
    if(!p||!HS.active)return;
    if(!HS.mediaShown){p.classList.add('hidden');return}
    const st=(HS.row&&HS.row.media_status)||'stopped';
    const map={playing:['▶ PLAYING','#22c55e'],paused:['⏸ PAUSED','#f59e0b'],stopped:['⏹ SIAGA','#ffffff']};
    const [txt,col]=map[st]||map.stopped;
    p.classList.remove('hidden');p.classList.add('flex');p.style.color='#fff';
    p.innerHTML='<span style="color:'+col+'">●</span> '+txt+(HS.name?' • '+bcEsc(HS.name):'');
}
function hsEnterFs(){
    const el=$('hostScreen');
    try{(el.requestFullscreen||el.webkitRequestFullscreen).call(el)}catch(e){}
}
window.hsToggleFullscreen=()=>{try{document.fullscreenElement?document.exitFullscreen():hsEnterFs()}catch(e){}};
function hsStopHostSession(){
    clearInterval(HS.hbT);clearTimeout(HS.reT);if(HS.cmdPoll)clearInterval(HS.cmdPoll);HS.cmdPoll=null;
    try{if(HS.player&&HS.player.destroy)HS.player.destroy()}catch(e){}
    HS.player=null;
    try{if(HS.driveEl)HS.driveEl.remove()}catch(e){}
    HS.driveEl=null;HS.driveSrc=null;HS.curType=null;HS.curUrl=null;HS.playingVid=null;
    HS.queue=null;HS.qIdx=0;HS.qHold=false;
    HS.mediaShown=false;
    if(HS.row&&isNeonConfigured()){
        getNeonClient().from('broadcast_hosts').update({status:'offline',media_status:'stopped'}).eq('id',HS.row.id).catch(()=>{});
    }
    HS.row=null;HS.active=false;
    try{localStorage.removeItem('musik-pintar-host-open')}catch(e){}
}
// --- boot broadcast ---
(function bcBoot(){
    // buka channel realtime admin saat menu Broadcast diklik
    document.addEventListener('click',e=>{
        const a=e.target&&e.target.closest&&e.target.closest('.nav-item[data-page="broadcast"]');
        if(a)setTimeout(()=>{try{if(currentUser)bcEnsureAdminRealtime()}catch(err){}},80);
    },true);
    // pulihkan Mode Host bila halaman di-refresh saat masih jadi host
    try{
        if(localStorage.getItem('musik-pintar-host-open')==='1')
            setTimeout(()=>{try{openHostScreen()}catch(e){}},1200);
    }catch(e){}
})();