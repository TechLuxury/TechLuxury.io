import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
    getFirestore, doc, getDoc, updateDoc, collection, query, where, getDocs, serverTimestamp, limit, deleteField 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { 
    getAuth, onAuthStateChanged, signOut 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

import {
    generateSalt,
    bytesToBase64Url,
    base64UrlToBytes,
    deriveFinalKey,
    encryptText,
    decryptText,
    encryptFile,
    decryptFile
} from "./encryption.js";

// ===== Firebase =====
const firebaseConfig = {
  apiKey: "AIzaSyBZcGZQpBZi6RwMeBnL4UcdrBQyZHXsLWY",
  authDomain: "techluxury-4b854.firebaseapp.com",
  projectId: "techluxury-4b854",
  storageBucket: "techluxury-4b854.firebasestorage.app",
  messagingSenderId: "1043863547919",
  appId: "1:1043863547919:web:46bd7c74f0fbeb2702b37a",
  measurementId: "G-EZJWPY4Q2Z"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ===== Cloudinary =====
const CLOUDINARY_CLOUD_NAME = "c1j4mv6v";
const CLOUDINARY_UPLOAD_PRESET = "memories_secure";

function uploadEncryptedToCloudinary(encryptedBlob, onProgress = null) {
    return new Promise((resolve, reject) => {
        const formData = new FormData();
        const uniqueFilename = `enc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}.enc`;
        formData.append("file", encryptedBlob, uniqueFilename);
        formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
        formData.append("folder", "techluxury/encrypted");
        
        const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/raw/upload`;
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);

        if (onProgress) {
            xhr.upload.addEventListener("progress", (e) => {
                if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
            });
        }

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try { 
                    const response = JSON.parse(xhr.responseText);
                    console.log("✅ تم رفع الملف:", response.secure_url);
                    resolve(response.secure_url);
                } catch { reject(new Error("فشل تحليل الاستجابة")); }
            } else {
                try {
                    const err = JSON.parse(xhr.responseText);
                    reject(new Error(err.error?.message || "فشل الرفع"));
                } catch { reject(new Error("فشل الرفع (كود " + xhr.status + ")")); }
            }
        };
        xhr.onerror = () => reject(new Error("خطأ في الاتصال بـ Cloudinary"));
        xhr.send(formData);
    });
}

function uploadToCloudinary(file, resourceType = "auto", onProgress = null) {
    return new Promise((resolve, reject) => {
        const formData = new FormData();
        const ext = file.name.split(".").pop() || "bin";
        const uniqueFilename = `${resourceType}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}.${ext}`;
        formData.append("file", file, uniqueFilename);
        formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
        formData.append("folder", "techluxury/public");
        
        const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`;
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);

        if (onProgress) {
            xhr.upload.addEventListener("progress", (e) => {
                if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
            });
        }

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try { resolve(JSON.parse(xhr.responseText).secure_url); }
                catch { reject(new Error("فشل تحليل الاستجابة")); }
            } else {
                try {
                    const err = JSON.parse(xhr.responseText);
                    reject(new Error(err.error?.message || "فشل الرفع"));
                } catch { reject(new Error("فشل الرفع (كود " + xhr.status + ")")); }
            }
        };
        xhr.onerror = () => reject(new Error("خطأ في الاتصال بـ Cloudinary"));
        xhr.send(formData);
    });
}

async function compressImage(file, maxWidth = 1920, quality = 0.85) {
    if (!file.type.startsWith("image/")) return file;
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement("canvas");
                let w = img.width, h = img.height;
                if (w > maxWidth) { h = (maxWidth / w) * h; w = maxWidth; }
                canvas.width = w; canvas.height = h;
                canvas.getContext("2d").drawImage(img, 0, 0, w, h);
                canvas.toBlob((blob) => {
                    if (blob) {
                        resolve(new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
                            type: "image/jpeg", lastModified: Date.now()
                        }));
                    } else resolve(file);
                }, "image/jpeg", quality);
            };
            img.onerror = () => resolve(file);
            img.src = e.target.result;
        };
        reader.onerror = () => resolve(file);
        reader.readAsDataURL(file);
    });
}

// ============================================================
// 🎴 أنواع الكروت
// ============================================================
const CARD_TYPES = [
    { id: "gift", label: "كرت هدية", icon: "fa-gift", desc: "صور + فيديو + موسيقى + رسالة", protected: true },
    { id: "memory_book", label: "كتاب ذكريات", icon: "fa-book-open", desc: "صفحات متعددة لكل مناسبة", protected: true },
    { id: "business_card", label: "بطاقة عمل", icon: "fa-id-card", desc: "بياناتك المهنية ووسائل التواصل", protected: false },
    { id: "pet_card", label: "بطاقة حيوانات", icon: "fa-paw", desc: "بطاقة لحيوانك الأليف — عامة", protected: false },
    { id: "restaurant-menu", label: "منيو مطعم", icon: "fa-utensils", desc: "منيو إلكتروني متكامل مع نقاط الولاء", protected: false }
];

// ===== الحالة العامة =====
let currentUser = null;
let currentCard = null;
let selectedType = null;
let eventsState = [];

// ===== كرت الهدية =====
let giftNewImages = [];
let giftCurrentImages = [];
let giftImagesToDelete = [];
let giftNewVideo = null;

// مصفوفة الفيديوهات ومقاطع الصوت الجديدة لـ card.videos و card.audioTracks
// كل عنصر فيديو: { existing?: object, file?: File, title: string, mimeType?: string }
let giftVideosState = [];
// كل عنصر صوتي:
// - مشفر جديد: { mode: "encrypted", file: File, coverFile?: File, title: string, artist: string, mimeType?: string }
// - مشفر محفوظ: { mode: "encrypted_existing", data: { url, iv, encrypted: true, mimeType, title, artist, cover } }
// - رابط مباشر غير مشفر: { mode: "url", url: string, title?: string, artist?: string }
let giftAudioTracksState = [];

// ===== بطاقة العمل =====
let bizNewLogo = null;
let bizCurrentLogo = "";
let bizInstagramList = [];
let bizPhoneList = [];
let bizWebsiteList = [];
let bizWhatsappList = [];
let bizFacebookList = [];
let bizLinkedinList = [];

// ===== أخرى =====
let newBgMusicFile = null;
let petNewPhoto = null;
let petCurrentPhoto = "";

// 🔐 المفتاح الحالي
let currentEncryptionKey = null;

// ===== دوال مساعدة =====
function show(el) {
    if (!el) return;
    el.classList.remove("hidden");
    el.style.display = "";
}

function hide(el) {
    if (!el) return;
    el.classList.add("hidden");
    el.style.display = "";
}

function generateId() {
    return "evt_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
}

function toArray(value) {
    if (Array.isArray(value)) return value.filter(v => v && String(v).trim() !== "");
    if (value && typeof value === "string" && value.trim() !== "") return [value];
    return [];
}

function focusLastInput(containerId) {
    const inputs = document.querySelectorAll(`#${containerId} input`);
    if (inputs.length) inputs[inputs.length - 1].focus();
}

function escapeHtml(text) {
    if (text === null || text === undefined) return "";
    const div = document.createElement("div");
    div.textContent = String(text);
    return div.innerHTML;
}

function validateFile(file, type) {
    const limits = {
        image: { maxSize: 15 * 1024 * 1024, mainType: "image" },
        video: { maxSize: 100 * 1024 * 1024, mainType: "video" },
        audio: { maxSize: 10 * 1024 * 1024, mainType: "audio" }
    };

    const config = limits[type];
    if (!config) throw new Error("نوع الملف غير معروف");

    if (!file.type.startsWith(config.mainType + "/")) {
        throw new Error(`نوع الملف غير مدعوم: ${file.type}\nالمسموح: ملفات ${type}`);
    }

    if (file.size > config.maxSize) {
        const maxMB = (config.maxSize / 1024 / 1024).toFixed(0);
        const curMB = (file.size / 1024 / 1024).toFixed(2);
        throw new Error(`الملف كبير جداً (${curMB} MB) — الحد ${maxMB} MB`);
    }

    if (file.size === 0) throw new Error("الملف فارغ أو تالف");

    const fileName = file.name || "";
    const parts = fileName.split(".");
    const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";

    if (ext) {
        const allowedExts = {
            image: ["jpg", "jpeg", "png", "webp", "heic", "heif"],
            video: ["mp4", "webm", "mov", "avi", "m4v"],
            audio: ["mp3", "wav", "ogg", "m4a", "aac", "opus", "flac", "wma"]
        };
        if (!allowedExts[type].includes(ext)) {
            throw new Error(`امتداد الملف غير مدعوم: .${ext}\nالمسموح: ${allowedExts[type].join(", ")}`);
        }
    }
    return true;
}

// ============================================================
// 🎬 إدارة الفيديوهات والمقاطع الصوتية المتعددة في كرت الهدية
// ============================================================
function ensureGiftMediaContainers() {
    const giftFields = document.getElementById("giftFields");
    if (!giftFields) return;

    if (!document.getElementById("giftVideosManager")) {
        const vidSection = document.createElement("div");
        vidSection.id = "giftVideosManager";
        vidSection.style.cssText = "margin-top:16px;padding:14px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.03);";
        vidSection.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
                <strong><i class="fa-solid fa-film"></i> فيديوهات مشفّرة متعددة (card.videos)</strong>
                <button type="button" id="btnAddGiftVideoSlot" class="btn-secondary" style="padding:6px 12px;font-size:0.85rem;">
                    <i class="fa-solid fa-plus"></i> إضافة فيديو
                </button>
            </div>
            <div id="giftVideosList" style="display:flex;flex-direction:column;gap:10px;"></div>
        `;
        giftFields.appendChild(vidSection);

        document.getElementById("btnAddGiftVideoSlot").addEventListener("click", () => {
            giftVideosState.push({
                file: null,
                title: "",
                mimeType: "video/mp4"
            });
            renderGiftVideosList();
        });
    }

    if (!document.getElementById("giftAudioTracksManager")) {
        const audioSection = document.createElement("div");
        audioSection.id = "giftAudioTracksManager";
        audioSection.style.cssText = "margin-top:16px;padding:14px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.03);";
        audioSection.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
                <strong><i class="fa-solid fa-music"></i> مقاطع صوتية مشفّرة أو روابط مباشرة (card.audioTracks)</strong>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" id="btnAddEncryptedAudioTrack" class="btn-secondary" style="padding:6px 12px;font-size:0.85rem;">
                        <i class="fa-solid fa-lock"></i> مقطع مشفّر
                    </button>
                    <button type="button" id="btnAddUrlAudioTrack" class="btn-secondary" style="padding:6px 12px;font-size:0.85rem;">
                        <i class="fa-solid fa-link"></i> رابط مباشر
                    </button>
                </div>
            </div>
            <div id="giftAudioTracksList" style="display:flex;flex-direction:column;gap:10px;"></div>
        `;
        giftFields.appendChild(audioSection);

        document.getElementById("btnAddEncryptedAudioTrack").addEventListener("click", () => {
            giftAudioTracksState.push({
                mode: "encrypted",
                file: null,
                coverFile: null,
                title: "",
                artist: "",
                mimeType: "audio/mpeg"
            });
            renderGiftAudioTracksList();
        });

        document.getElementById("btnAddUrlAudioTrack").addEventListener("click", () => {
            giftAudioTracksState.push({
                mode: "url",
                url: "",
                title: "",
                artist: ""
            });
            renderGiftAudioTracksList();
        });
    }
}

function renderGiftVideosList() {
    ensureGiftMediaContainers();
    const list = document.getElementById("giftVideosList");
    if (!list) return;
    list.innerHTML = "";

    if (giftVideosState.length === 0) {
        list.innerHTML = `<p style="color:#94a3b8;font-size:0.85rem;margin:0;">لا توجد فيديوهات إضافية مضافة بعد.</p>`;
        return;
    }

    giftVideosState.forEach((item, idx) => {
        const cardRow = document.createElement("div");
        cardRow.style.cssText = "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.25);display:flex;flex-direction:column;gap:8px;";

        const statusText = item.existing
            ? `فيديو محفوظ مشفّر (${escapeHtml(item.existing.mimeType || "video/mp4")})`
            : item.file
                ? `ملف جاهز للتشفير: ${escapeHtml(item.file.name)}`
                : "اختر ملف فيديو لتشفيره ورفعه";

        cardRow.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-size:0.85rem;color:#cbd5e1;">${statusText}</span>
                <button type="button" class="btn-remove-vid" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.4);color:#f87171;border-radius:8px;padding:4px 10px;cursor:pointer;">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
            <input type="text" class="vid-title-input" placeholder="عنوان الفيديو" value="${escapeHtml(item.title || "")}" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
            ${!item.existing ? `<input type="file" class="vid-file-input" accept="video/*">` : ""}
        `;

        cardRow.querySelector(".vid-title-input").addEventListener("input", (e) => {
            giftVideosState[idx].title = e.target.value;
            if (giftVideosState[idx].existing) {
                giftVideosState[idx].existing.title = e.target.value;
            }
        });

        const fileInput = cardRow.querySelector(".vid-file-input");
        if (fileInput) {
            fileInput.addEventListener("change", (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                    validateFile(f, "video");
                    giftVideosState[idx].file = f;
                    giftVideosState[idx].mimeType = f.type || "video/mp4";
                    if (!giftVideosState[idx].title) {
                        giftVideosState[idx].title = f.name.replace(/\.[^.]+$/, "");
                    }
                    renderGiftVideosList();
                } catch (err) {
                    alert(err.message);
                    e.target.value = "";
                }
            });
        }

        cardRow.querySelector(".btn-remove-vid").addEventListener("click", () => {
            giftVideosState.splice(idx, 1);
            renderGiftVideosList();
        });

        list.appendChild(cardRow);
    });
}

function renderGiftAudioTracksList() {
    ensureGiftMediaContainers();
    const list = document.getElementById("giftAudioTracksList");
    if (!list) return;
    list.innerHTML = "";

    if (giftAudioTracksState.length === 0) {
        list.innerHTML = `<p style="color:#94a3b8;font-size:0.85rem;margin:0;">لا توجد مقاطع صوتية مضافة بعد.</p>`;
        return;
    }

    giftAudioTracksState.forEach((track, idx) => {
        const row = document.createElement("div");
        row.style.cssText = "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.25);display:flex;flex-direction:column;gap:8px;";

        const isEncryptedMode = track.mode === "encrypted" || track.mode === "encrypted_existing";
        const labelText = isEncryptedMode
            ? (track.mode === "encrypted_existing"
                ? `مقطع مشفّر محفوظ: ${escapeHtml(track.data?.title || "بدون عنوان")}`
                : (track.file ? `مقطع مشفّر جاهز: ${escapeHtml(track.file.name)}` : "مقطع صوتي مشفّر"))
            : "مقطع صوتي عبر رابط مباشر";

        row.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-size:0.85rem;color:#cbd5e1;">${labelText}</span>
                <button type="button" class="btn-remove-track" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.4);color:#f87171;border-radius:8px;padding:4px 10px;cursor:pointer;">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <input type="text" class="track-title" placeholder="اسم الأغنية" value="${escapeHtml(track.mode === "encrypted_existing" ? (track.data?.title || "") : (track.title || ""))}" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
                <input type="text" class="track-artist" placeholder="الفنان (اختياري)" value="${escapeHtml(track.mode === "encrypted_existing" ? (track.data?.artist || "") : (track.artist || ""))}" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
            </div>
            ${track.mode === "url" ? `
                <input type="url" class="track-url" placeholder="https://example.com/song.mp3" value="${escapeHtml(track.url || "")}" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
            ` : ""}
            ${track.mode === "encrypted" ? `
                <label style="font-size:0.8rem;color:#94a3b8;">ملف الصوت (لتشفيره):</label>
                <input type="file" class="track-file" accept="audio/*">
                <label style="font-size:0.8rem;color:#94a3b8;">غلاف المقطع (اختياري — يتم تشفيره):</label>
                <input type="file" class="track-cover" accept="image/*">
            ` : ""}
        `;

        row.querySelector(".track-title").addEventListener("input", (e) => {
            if (track.mode === "encrypted_existing") track.data.title = e.target.value;
            else track.title = e.target.value;
        });

        row.querySelector(".track-artist").addEventListener("input", (e) => {
            if (track.mode === "encrypted_existing") track.data.artist = e.target.value;
            else track.artist = e.target.value;
        });

        const urlInput = row.querySelector(".track-url");
        if (urlInput) {
            urlInput.addEventListener("input", (e) => {
                track.url = e.target.value.trim();
            });
        }

        const audioFileInput = row.querySelector(".track-file");
        if (audioFileInput) {
            audioFileInput.addEventListener("change", (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                    validateFile(f, "audio");
                    track.file = f;
                    track.mimeType = f.type || "audio/mpeg";
                    if (!track.title) track.title = f.name.replace(/\.[^.]+$/, "");
                    renderGiftAudioTracksList();
                } catch (err) {
                    alert(err.message);
                    e.target.value = "";
                }
            });
        }

        const coverFileInput = row.querySelector(".track-cover");
        if (coverFileInput) {
            coverFileInput.addEventListener("change", (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                    validateFile(f, "image");
                    track.coverFile = f;
                } catch (err) {
                    alert(err.message);
                    e.target.value = "";
                }
            });
        }

        row.querySelector(".btn-remove-track").addEventListener("click", () => {
            giftAudioTracksState.splice(idx, 1);
            renderGiftAudioTracksList();
        });

        list.appendChild(row);
    });
}

function hydrateGiftMediaFromCard(card) {
    giftVideosState = [];
    giftAudioTracksState = [];

    if (Array.isArray(card.videos) && card.videos.length > 0) {
        card.videos.forEach((v, i) => {
            if (v && typeof v === "object" && v.url) {
                giftVideosState.push({
                    existing: { ...v },
                    title: v.title || `فيديو ${i + 1}`,
                    mimeType: v.mimeType || "video/mp4"
                });
            }
        });
    } else if (card.video && typeof card.video === "object" && card.video.url) {
        giftVideosState.push({
            existing: { ...card.video },
            title: card.video.title || "فيديو 1",
            mimeType: card.video.mimeType || "video/mp4"
        });
    }

    if (Array.isArray(card.audioTracks) && card.audioTracks.length > 0) {
        card.audioTracks.forEach((t, i) => {
            if (typeof t === "string" && t.trim()) {
                giftAudioTracksState.push({
                    mode: "url",
                    url: t.trim(),
                    title: `مقطع ${i + 1}`,
                    artist: ""
                });
            } else if (t && typeof t === "object") {
                if (t.encrypted && t.url && t.iv) {
                    giftAudioTracksState.push({
                        mode: "encrypted_existing",
                        data: { ...t }
                    });
                } else if (t.url) {
                    giftAudioTracksState.push({
                        mode: "url",
                        url: t.url,
                        title: t.title || `مقطع ${i + 1}`,
                        artist: t.artist || ""
                    });
                }
            }
        });
    }

    renderGiftVideosList();
    renderGiftAudioTracksList();
}

async function buildGiftMediaPayloads(key) {
    const finalVideos = [];
    for (let i = 0; i < giftVideosState.length; i++) {
        const item = giftVideosState[i];
        if (item.existing && item.existing.url && item.existing.iv) {
            finalVideos.push({
                url: item.existing.url,
                iv: item.existing.iv,
                encrypted: true,
                mimeType: item.existing.mimeType || item.mimeType || "video/mp4",
                title: (item.title || item.existing.title || `فيديو ${i + 1}`).trim()
            });
        } else if (item.file) {
            if (!key) {
                throw new Error("يجب تفعيل التشفير أو إدخال إجابة الأمان لتشفير الفيديوهات");
            }
            const encResult = await encryptFile(item.file, key);
            const url = await uploadEncryptedToCloudinary(encResult.encryptedBlob);
            finalVideos.push({
                url,
                iv: bytesToBase64Url(encResult.iv),
                encrypted: true,
                mimeType: item.file.type || item.mimeType || "video/mp4",
                title: (item.title || item.file.name.replace(/\.[^.]+$/, "") || `فيديو ${i + 1}`).trim()
            });
        }
    }

    const finalAudioTracks = [];
    for (let i = 0; i < giftAudioTracksState.length; i++) {
        const track = giftAudioTracksState[i];
        if (track.mode === "encrypted_existing" && track.data) {
            const trackObj = {
                url: track.data.url,
                iv: track.data.iv,
                encrypted: true,
                mimeType: track.data.mimeType || "audio/mpeg",
                title: (track.data.title || `مقطع ${i + 1}`).trim()
            };
            if (track.data.artist && track.data.artist.trim()) {
                trackObj.artist = track.data.artist.trim();
            }
            if (track.data.cover) {
                trackObj.cover = track.data.cover;
            }
            finalAudioTracks.push(trackObj);
        } else if (track.mode === "encrypted" && track.file) {
            if (!key) {
                throw new Error("يجب تفعيل التشفير أو إدخال إجابة الأمان لتشفير المقاطع الصوتية");
            }
            const encAudio = await encryptFile(track.file, key);
            const audioUrl = await uploadEncryptedToCloudinary(encAudio.encryptedBlob);

            const trackObj = {
                url: audioUrl,
                iv: bytesToBase64Url(encAudio.iv),
                encrypted: true,
                mimeType: track.file.type || track.mimeType || "audio/mpeg",
                title: (track.title || track.file.name.replace(/\.[^.]+$/, "") || `مقطع ${i + 1}`).trim()
            };

            if (track.artist && track.artist.trim()) {
                trackObj.artist = track.artist.trim();
            }

            if (track.coverFile) {
                const compressedCover = await compressImage(track.coverFile, 1024, 0.85);
                const encCover = await encryptFile(compressedCover, key);
                const coverUrl = await uploadEncryptedToCloudinary(encCover.encryptedBlob);
                trackObj.cover = {
                    url: coverUrl,
                    iv: bytesToBase64Url(encCover.iv),
                    encrypted: true,
                    mimeType: compressedCover.type || "image/jpeg"
                };
            }

            finalAudioTracks.push(trackObj);
        } else if (track.mode === "url" && track.url && track.url.trim()) {
            const hasMeta = (track.title && track.title.trim()) || (track.artist && track.artist.trim());
            if (hasMeta) {
                const urlTrack = { url: track.url.trim() };
                if (track.title && track.title.trim()) urlTrack.title = track.title.trim();
                if (track.artist && track.artist.trim()) urlTrack.artist = track.artist.trim();
                finalAudioTracks.push(urlTrack);
            } else {
                finalAudioTracks.push(track.url.trim());
            }
        }
    }

    return { finalVideos, finalAudioTracks };
}

// ============================================================
// 🎨 دالة عرض القوائم الاجتماعية
// ============================================================
function renderSocialList(containerId, list, placeholder, iconClass, color) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = "";

    list.forEach((value, index) => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:8px;margin-bottom:8px;align-items:center;";
        row.innerHTML = `
            <i class="${iconClass}" style="color:${color};font-size:1.1rem;min-width:24px;text-align:center;"></i>
            <input type="text"
                value="${escapeHtml(value)}"
                placeholder="${placeholder}"
                style="flex:1;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
            <button type="button"
                style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.4);color:#f87171;border-radius:8px;padding:8px 12px;cursor:pointer;">
                <i class="fa-solid fa-trash"></i>
            </button>
        `;

        const input = row.querySelector("input");
        const removeBtn = row.querySelector("button");

        input.addEventListener("input", (e) => { list[index] = e.target.value; });

        removeBtn.addEventListener("click", () => {
            list.splice(index, 1);
            renderSocialList(containerId, list, placeholder, iconClass, color);
        });

        container.appendChild(row);
    });
}

function renderInstagramList() {
    renderSocialList("instagramList", bizInstagramList, "@username", "fa-brands fa-instagram", "#e1306c");
}
function renderPhoneList() {
    renderSocialList("phoneList", bizPhoneList, "+962 7XXXXXXXX", "fa-solid fa-phone", "#22c55e");
}
function renderWhatsappList() {
    renderSocialList("whatsappList", bizWhatsappList, "+962 7XXXXXXXX", "fa-brands fa-whatsapp", "#25D366");
}
function renderWebsiteList() {
    renderSocialList("websiteList", bizWebsiteList, "https://example.com", "fa-solid fa-globe", "#3b82f6");
}
function renderFacebookList() {
    renderSocialList("facebookList", bizFacebookList, "facebook.com/page", "fa-brands fa-facebook", "#1877f2");
}
function renderLinkedinList() {
    renderSocialList("linkedinList", bizLinkedinList, "linkedin.com/in/...", "fa-brands fa-linkedin", "#0a66c2");
}

document.getElementById("btnAddPhone")?.addEventListener("click", () => {
    bizPhoneList.push("");
    renderPhoneList();
    focusLastInput("phoneList");
});
document.getElementById("btnAddInstagram")?.addEventListener("click", () => {
    bizInstagramList.push("");
    renderInstagramList();
    focusLastInput("instagramList");
});
document.getElementById("btnAddWebsite")?.addEventListener("click", () => {
    bizWebsiteList.push("");
    renderWebsiteList();
    focusLastInput("websiteList");
});
document.getElementById("btnAddWhatsapp")?.addEventListener("click", () => {
    bizWhatsappList.push("");
    renderWhatsappList();
    focusLastInput("whatsappList");
});
document.getElementById("btnAddFacebook")?.addEventListener("click", () => {
    bizFacebookList.push("");
    renderFacebookList();
    focusLastInput("facebookList");
});
document.getElementById("btnAddLinkedin")?.addEventListener("click", () => {
    bizLinkedinList.push("");
    renderLinkedinList();
    focusLastInput("linkedinList");
});

// ============================================================
// 🔐 Modal فك التشفير
// ============================================================
function showUnlockModal(cardId, card, onSuccess) {
    const modal = document.getElementById("unlockModal");
    const questionText = document.getElementById("unlockQuestionText");
    const input = document.getElementById("unlockAnswerInput");
    const errorMsg = document.getElementById("unlockError");
    const btn = document.getElementById("btnUnlockConfirm");
    const btnClose = document.getElementById("btnCloseUnlockModal");

    questionText.textContent = card.securityQuestion || "غير محدد";
    input.value = "";
    errorMsg.style.display = "none";
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-unlock"></i> فتح الكرت';

    modal.classList.add("active");

    const handleConfirm = async () => {
        const answer = input.value.trim();
        if (!answer) {
            errorMsg.textContent = "الرجاء إدخال الإجابة";
            errorMsg.style.display = "block";
            return;
        }

        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري التحقق...';

        try {
            const salt = base64UrlToBytes(card.salt);
            const key = await deriveFinalKey(answer, null, salt);

            let testPassed = false;

            if (card.message && typeof card.message === "object" && card.message.ciphertext) {
                try { await decryptText(card.message.ciphertext, card.message.iv, key); testPassed = true; } catch (e) {}
            }

            if (!testPassed && card.images && card.images.length > 0 && typeof card.images[0] === "object") {
                try {
                    const imgData = card.images[0];
                    const res = await fetch(imgData.url);
                    const blob = await res.blob();
                    await decryptFile(blob, base64UrlToBytes(imgData.iv), key);
                    testPassed = true;
                } catch (e) {}
            }

            if (!testPassed && card.events && card.events.length > 0 && card.events[0].message && typeof card.events[0].message === "object") {
                try {
                    await decryptText(card.events[0].message.ciphertext, card.events[0].message.iv, key);
                    testPassed = true;
                } catch (e) {}
            }

            if (!testPassed && (!card.message || typeof card.message === "string")) {
                testPassed = true;
            }

            if (testPassed) {
                currentEncryptionKey = key;
                sessionStorage.setItem(`enc_key_${cardId}`, "cached");
                modal.classList.remove("active");
                onSuccess(key);
            } else {
                errorMsg.textContent = "❌ الإجابة غير صحيحة";
                errorMsg.style.display = "block";
                input.value = "";
                input.focus();
            }
        } catch (err) {
            console.error(err);
            errorMsg.textContent = "❌ الإجابة غير صحيحة";
            errorMsg.style.display = "block";
            input.value = "";
            input.focus();
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-unlock"></i> فتح الكرت';
        }
    };

    btn.onclick = handleConfirm;
    btnClose.onclick = () => modal.classList.remove("active");
    input.onkeypress = (e) => { if (e.key === "Enter") handleConfirm(); };
    setTimeout(() => input.focus(), 100);
}

// ============================================================
// 🔐 التحقق من تسجيل الدخول
// ============================================================
onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.href = "login.html"; return; }
    currentUser = user;

    try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        const userNameEl = document.getElementById("userName");
        if (userSnap.exists()) {
            const userData = userSnap.data();
            const displayName = userData.name || user.email.split("@")[0];
            if (userNameEl) userNameEl.textContent = displayName;
        } else {
            if (userNameEl) userNameEl.textContent = user.email.split("@")[0];
        }
    } catch (error) {
        console.error("خطأ:", error);
        const userNameEl = document.getElementById("userName");
        if (userNameEl) userNameEl.textContent = user.email.split("@")[0];
    }

    await loadUserCards(user.uid);
});

document.getElementById("btnLogout")?.addEventListener("click", async () => {
    sessionStorage.clear();
    await signOut(auth);
    window.location.href = "login.html";
});

// ============================================================
// 🔗 ربط الكرت
// ============================================================
document.getElementById("btnClaimCard")?.addEventListener("click", async (e) => {
    e.preventDefault();
    const btn = e.currentTarget;
    const cardIdInput = document.getElementById("cardIdInput");
    const cardId = cardIdInput.value.trim().toUpperCase();

    if (!cardId) { alert("الرجاء إدخال رمز الكرت"); return; }
    if (!currentUser) { alert("يجب تسجيل الدخول أولاً"); return; }

    btn.disabled = true;
    btn.innerText = "جاري الربط...";

    try {
        const cardRef = doc(db, "cards", cardId);
        const cardSnap = await getDoc(cardRef);
        if (!cardSnap.exists()) { alert("❌ هذا الكرت غير موجود"); return; }

        const data = cardSnap.data();
        if (data.ownerId && data.ownerId !== currentUser.uid) {
            alert("❌ هذا الكرت مربوط بحساب آخر"); return;
        }
        if (data.ownerId === currentUser.uid) {
            alert("⚠️ هذا الكرت مربوط بحسابك بالفعل"); return;
        }

        await updateDoc(cardRef, {
            ownerId: currentUser.uid,
            ownerEmail: currentUser.email,
            claimedAt: serverTimestamp(),
            type: data.type || null,
            updatedAt: serverTimestamp()
        });

        alert("✅ تم ربط الكرت بنجاح!");
        cardIdInput.value = "";
        await loadUserCards(currentUser.uid);
        openEditModal(cardId, { ...data, ownerId: currentUser.uid });
    } catch (error) {
        console.error(error);
        alert("حدث خطأ: " + error.message);
    } finally {
        btn.disabled = false;
        btn.innerText = "ربط الكرت";
    }
});

// ============================================================
// 📋 تحميل الكروت
// ============================================================
async function loadUserCards(uid) {
    const myCardsList = document.getElementById("myCardsList");
    if (!myCardsList) return;
    myCardsList.innerHTML = "<p style='color:#94a3b8;'>جاري التحميل...</p>";

    try {
        const q = query(
            collection(db, "cards"), 
            where("ownerId", "==", uid),
            limit(50)
        );
        const snapshot = await getDocs(q);

        if (snapshot.empty) {
            myCardsList.innerHTML = "<p style='color:#94a3b8;'>لا توجد منتجات مربوطة بحسابك بعد.</p>";
            return;
        }

        myCardsList.innerHTML = "";
        snapshot.forEach((docSnap) => {
            const card = docSnap.data();
            const cardId = docSnap.id;
            const type = CARD_TYPES.find(t => t.id === card.type);

            const badge = type
                ? `<div class="card-type-badge"><i class="fa-solid ${type.icon}"></i> ${type.label}</div>`
                : `<div class="card-type-badge" style="color:#f87171;border-color:rgba(239,68,68,0.4);background:rgba(239,68,68,0.1);">
                    <i class="fa-solid fa-exclamation-triangle"></i> لم يتم تحديد النوع
                   </div>`;

            const lockIcon = card.salt 
                ? `<i class="fa-solid fa-lock" style="color:#22c55e;font-size:0.85rem;" title="محمي"></i>` 
                : `<i class="fa-solid fa-lock-open" style="color:#f59e0b;font-size:0.85rem;" title="عام"></i>`;

            const cardEl = document.createElement("div");
            cardEl.className = "my-card";
            cardEl.innerHTML = `
                ${badge}
                <div>
                    <h3>${escapeHtml(card.title) || "بدون عنوان"}</h3>
                    <p>رمز الكرت: <strong>${cardId}</strong> ${lockIcon}</p>
                </div>
                <button class="btn-edit-memory" data-id="${cardId}">
                    <i class="fa-solid fa-pen"></i> ${type ? "تعديل الكرت" : "اختر النوع الآن"}
                </button>
            `;

            cardEl.querySelector(".btn-edit-memory").addEventListener("click", () => {
                requestEditWithPassword(cardId, card);
            });
            myCardsList.appendChild(cardEl);
        });
    } catch (error) {
        console.error(error);
        myCardsList.innerHTML = "<p style='color:#f87171;'>فشل تحميل المنتجات</p>";
    }
}

// ============================================================
// 🔐 طلب الإجابة قبل التعديل
// ============================================================
async function requestEditWithPassword(cardId, card) {
    if (!card.salt || !card.protected) {
        currentEncryptionKey = null;
        openEditModal(cardId, card);
        return;
    }

    if (currentEncryptionKey && sessionStorage.getItem(`enc_key_${cardId}`)) {
        openEditModal(cardId, card);
        return;
    }

    showUnlockModal(cardId, card, () => {
        openEditModal(cardId, card);
    });
}

// ============================================================
// 🖼️ عرض أنواع الكروت
// ============================================================
function renderTypeSelector() {
    const typeSelector = document.getElementById("typeSelector");
    if (!typeSelector) return;

    typeSelector.innerHTML = "";

    CARD_TYPES.forEach(t => {
        const option = document.createElement("div");
        option.className = "type-option";
        option.dataset.typeId = t.id;

        const badgeHtml = t.protected
            ? `<div class="type-badge protected">🔒 محمي</div>`
            : `<div class="type-badge public">🌐 عام</div>`;

        option.innerHTML = `
            ${badgeHtml}
            <i class="fa-solid ${t.icon}"></i>
            <span>${t.label}</span>
            <small>${t.desc}</small>
        `;

        option.addEventListener("click", () => {
            document.querySelectorAll(".type-option").forEach(el => el.classList.remove("selected"));
            option.classList.add("selected");
            selectedType = t;
            const btnConfirmType = document.getElementById("btnConfirmType");
            if (btnConfirmType) btnConfirmType.disabled = false;
        });

        typeSelector.appendChild(option);
    });
}

// ============================================================
// 📝 فتح نافذة التعديل
// ============================================================
async function openEditModal(cardId, card) {
    currentCard = { ...card, id: cardId };

    const editCardIdEl = document.getElementById("editCardId");
    const stepTypeSelect = document.getElementById("stepTypeSelect");
    const stepCardFields = document.getElementById("stepCardFields");
    const modalTitle = document.getElementById("modalTitle");
    const editModal = document.getElementById("editModal");

    if (editCardIdEl) editCardIdEl.value = cardId;

    resetFormState();

    const existingType = card.type ? CARD_TYPES.find(t => t.id === card.type) : null;

    if (existingType) {
        selectedType = existingType;
        hide(stepTypeSelect);
        show(stepCardFields);
        await showCardFields(card);
    } else {
        selectedType = null;
        renderTypeSelector();
        const btnConfirmType = document.getElementById("btnConfirmType");
        if (btnConfirmType) btnConfirmType.disabled = true;
        show(stepTypeSelect);
        hide(stepCardFields);
        if (modalTitle) {
            modalTitle.innerHTML = `<i class="fa-solid fa-list"></i> اختر نوع الكرت`;
        }
    }

    editModal.classList.add("active");
}

// ============================================================
// 🔄 إعادة تعيين الحالة
// ============================================================
function resetFormState() {
    giftNewImages = [];
    giftCurrentImages = [];
    giftImagesToDelete = [];
    giftNewVideo = null;
    giftVideosState = [];
    giftAudioTracksState = [];

    bizNewLogo = null;
    bizCurrentLogo = "";
    bizInstagramList = [];
    bizPhoneList = [];
    bizWebsiteList = [];
    bizWhatsappList = [];
    bizFacebookList = [];
    bizLinkedinList = [];

    newBgMusicFile = null;
    petNewPhoto = null;
    petCurrentPhoto = "";
    eventsState = [];

    const ids = [
        "restName", "restDesc", "restPhone",
        "giftTitle", "giftMessage", "bookTitle",
        "bizName", "bizJobTitle", "bizCompany", "bizBio", "bizServices",
        "bizEmail", "bizAddress", "bizGoogleReview",
        "petName", "petType", "petBreed", "petAge", "petWeight",
        "petColor", "petNotes", "petVaccinations",
        "petOwnerName", "petOwnerPhone", "petAddress",
        "securityQuestionInput", "securityAnswerInput", "securityAnswerConfirm"
    ];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });

    const fileIds = ["restLogo", "giftImages", "giftVideo", "bizLogo", "editBgMusic", "petPhoto"];
    fileIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });

    const statusIds = ["restLogoStatus", "giftImagesStatus", "giftVideoStatus", "bizLogoStatus", "bgMusicStatus", "petPhotoStatus"];
    statusIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = "";
    });

    const restLogoContainerEl = document.getElementById("restLogoContainer");
    if (restLogoContainerEl) restLogoContainerEl.innerHTML = "";
    
    const giftCurrentImagesEl = document.getElementById("giftCurrentImages");
    if (giftCurrentImagesEl) giftCurrentImagesEl.innerHTML = "";

    const giftImagesCountEl = document.getElementById("giftImagesCount");
    if (giftImagesCountEl) giftImagesCountEl.textContent = "0";

    const bizLogoContainerEl = document.getElementById("bizLogoContainer");
    if (bizLogoContainerEl) bizLogoContainerEl.innerHTML = "";

    const petPhotoContainerEl = document.getElementById("petPhotoContainer");
    if (petPhotoContainerEl) petPhotoContainerEl.innerHTML = "";

    const eventsListEl = document.getElementById("eventsList");
    if (eventsListEl) eventsListEl.innerHTML = "";

    ["instagramList", "phoneList", "websiteList", "whatsappList", "facebookList", "linkedinList"]
        .forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = "";
        });

    renderGiftVideosList();
    renderGiftAudioTracksList();
}

// ============================================================
// ✅ تأكيد النوع
// ============================================================
document.getElementById("btnConfirmType")?.addEventListener("click", async () => {
    if (!selectedType) {
        alert("يرجى اختيار نوع الكرت أولاً");
        return;
    }
    await showCardFields(currentCard || {});
});

// ============================================================
// 📋 عرض الحقول حسب النوع
// ============================================================
async function showCardFields(card) {
    if (!selectedType) return;

    hide(document.getElementById("stepTypeSelect"));
    show(document.getElementById("stepCardFields"));

    const modalTitle = document.getElementById("modalTitle");
    if (modalTitle) modalTitle.innerHTML = `<i class="fa-solid ${selectedType.icon}"></i> ${selectedType.label}`;

    hide(document.getElementById("giftFields"));
    hide(document.getElementById("bookFields"));
    hide(document.getElementById("businessFields"));
    hide(document.getElementById("petFields"));

    const protectionSection = document.getElementById("protectionSection");
    if (selectedType.protected) {
        show(protectionSection);
        if (card.securityQuestion) {
            document.getElementById("securityQuestionInput").value = card.securityQuestion;
        }
    } else {
        hide(protectionSection);
    }

    // ========== كرت هدية ==========
    if (selectedType.id === "gift") {
        show(document.getElementById("giftFields"));
        document.getElementById("giftTitle").value = card.title || "";

        if (card.message && typeof card.message === "object" && card.message.ciphertext) {
            try {
                if (currentEncryptionKey) {
                    const decrypted = await decryptText(card.message.ciphertext, card.message.iv, currentEncryptionKey);
                    document.getElementById("giftMessage").value = decrypted;
                } else {
                    document.getElementById("giftMessage").value = "";
                    document.getElementById("giftMessage").placeholder = "🔒 الرسالة مشفرة";
                }
            } catch (e) {
                document.getElementById("giftMessage").value = "";
                document.getElementById("giftMessage").placeholder = "⚠️ الإجابة خاطئة";
            }
        } else {
            document.getElementById("giftMessage").value = card.message || "";
        }

        hydrateGiftMediaFromCard(card);
    }
}

// ============================================================
// 💾 حفظ التعديلات (مع دعم card.videos و card.audioTracks)
// ============================================================
async function handleSaveCard(e) {
    if (e) e.preventDefault();
    if (!currentCard || !selectedType) return;

    const btnSave = document.getElementById("btnSaveCard");
    if (btnSave) {
        btnSave.disabled = true;
        btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';
    }

    try {
        let keyToUse = currentEncryptionKey;

        if (selectedType.protected) {
            const answerInput = document.getElementById("securityAnswerInput")?.value?.trim();
            if (answerInput) {
                const saltBytes = currentCard.salt
                    ? base64UrlToBytes(currentCard.salt)
                    : generateSalt();
                keyToUse = await deriveFinalKey(answerInput, null, saltBytes);
                currentEncryptionKey = keyToUse;
            }
        }

        const updatePayload = {
            type: selectedType.id,
            updatedAt: serverTimestamp()
        };

        if (selectedType.id === "gift") {
            const titleVal = document.getElementById("giftTitle")?.value?.trim() || "";
            const msgVal = document.getElementById("giftMessage")?.value || "";
            updatePayload.title = titleVal;

            if (msgVal) {
                if (keyToUse) {
                    const encryptedMsg = await encryptText(msgVal, keyToUse);
                    updatePayload.message = {
                        ciphertext: encryptedMsg.ciphertext,
                        iv: encryptedMsg.iv,
                        encrypted: true
                    };
                } else {
                    updatePayload.message = msgVal;
                }
            }

            const { finalVideos, finalAudioTracks } = await buildGiftMediaPayloads(keyToUse);
            updatePayload.videos = finalVideos;
            if (finalVideos.length > 0) {
                updatePayload.video = finalVideos[0];
            }
            updatePayload.audioTracks = finalAudioTracks;
        }

        await updateDoc(doc(db, "cards", currentCard.id), updatePayload);
        alert("✅ تم حفظ التعديلات بنجاح!");
        await loadUserCards(currentUser.uid);
    } catch (error) {
        console.error(error);
        alert("❌ حدث خطأ أثناء الحفظ: " + error.message);
    } finally {
        if (btnSave) {
            btnSave.disabled = false;
            btnSave.innerHTML = '<i class="fa-solid fa-save"></i> حفظ التعديلات';
        }
    }
}

document.getElementById("btnSaveCard")?.addEventListener("click", handleSaveCard);
document.getElementById("editCardForm")?.addEventListener("submit", handleSaveCard);
