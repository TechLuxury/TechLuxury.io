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

// ===== كرت الهدية =====
const DEFAULT_MESSAGES = [
    "كل لحظة معك تصبح ذكرى جميلة.",
    "أنت تجعل الأيام العادية تبدو مميزة.",
    "بعض الذكريات تستحق أن تدوم للأبد.",
    "جزء صغير من قلبي يبقى معك دائماً.",
    "كل صورة تحكي قصة، وهذه الصورة تذكرني بك.",
    "أجمل اللحظات هي تلك التي نشاركها.",
    "مهما أخذتنا الحياة، تبقى هذه الذكريات معي."
];

let giftImagesState = [];
let giftVideosState = [];
let giftSongState = null;
let giftBgMusicState = null;
let giftBgImageState = null;

const dashboardAudioManager = (() => {
    let currentAudio = null;
    return {
        play(audioEl) {
            if (currentAudio && currentAudio !== audioEl) {
                currentAudio.pause();
            }
            currentAudio = audioEl;
        }
    };
})();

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
// 🎬 دوال كرت الهدية
// ============================================================
function getVideoDuration(file) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            URL.revokeObjectURL(video.src);
            resolve(video.duration);
        };
        video.onerror = () => {
            URL.revokeObjectURL(video.src);
            resolve(0);
        };
        video.src = URL.createObjectURL(file);
    });
}

function updateVideoDuration() {
    let total = 0;
    giftVideosState.forEach(v => total += (v.duration || 0));
    
    const usedEl = document.getElementById("vidUsed");
    const remEl = document.getElementById("vidRemaining");
    const progEl = document.getElementById("vidProgress");
    
    if (usedEl && remEl && progEl) {
        usedEl.textContent = total.toFixed(1);
        const remaining = Math.max(0, 20 - total);
        remEl.textContent = remaining.toFixed(1);
        const pct = Math.min(100, (total / 20) * 100);
        progEl.style.width = pct + "%";
        if (total > 20) progEl.classList.add("bg-danger");
        else progEl.classList.remove("bg-danger");
    }
    return total;
}

function renderGiftPhotos() {
    const container = document.getElementById("giftPhotosContainer");
    if (!container) return;
    container.innerHTML = "";

    giftImagesState.forEach((img, index) => {
        const card = document.createElement("div");
        card.className = "tl-media-card";
        card.innerHTML = `
            <img src="${img.previewUrl}" alt="صورة">
            <div class="tl-media-content">
                <textarea placeholder="رسالة الصورة...">${escapeHtml(img.caption || "")}</textarea>
                <button type="button" class="tl-btn-remove"><i class="fa-solid fa-trash"></i> حذف</button>
            </div>
        `;
        
        card.querySelector("textarea").addEventListener("input", (e) => {
            giftImagesState[index].caption = e.target.value;
        });
        
        card.querySelector(".tl-btn-remove").addEventListener("click", () => {
            giftImagesState.splice(index, 1);
            renderGiftPhotos();
        });
        
        container.appendChild(card);
    });
}

function renderGiftVideos() {
    const container = document.getElementById("giftVideosContainer");
    if (!container) return;
    container.innerHTML = "";

    giftVideosState.forEach((vid, index) => {
        const row = document.createElement("div");
        row.className = "tl-audio-row";
        row.innerHTML = `
            <div style="flex:1; font-size:0.85rem; color:#fff;">${escapeHtml(vid.title || "فيديو")} (${(vid.duration || 0).toFixed(1)} ث)</div>
            <button type="button" class="tl-btn-remove"><i class="fa-solid fa-trash"></i></button>
        `;
        
        row.querySelector(".tl-btn-remove").addEventListener("click", () => {
            giftVideosState.splice(index, 1);
            renderGiftVideos();
            updateVideoDuration();
        });
        
        container.appendChild(row);
    });
}

function renderGiftSong() {
    const container = document.getElementById("giftSongContainer");
    const msgGroup = document.getElementById("songMessageGroup");
    const uploadLabel = document.getElementById("songUploadLabel");
    if (!container) return;
    
    container.innerHTML = "";
    
    if (!giftSongState) {
        if (msgGroup) msgGroup.style.display = "none";
        if (uploadLabel) uploadLabel.textContent = "اختيار ملف صوتي";
        return;
    }

    if (msgGroup) msgGroup.style.display = "block";
    if (uploadLabel) uploadLabel.textContent = "استبدال الأغنية";

    const row = document.createElement("div");
    row.className = "tl-audio-row";
    row.innerHTML = `
        <audio controls src="${giftSongState.previewUrl}"></audio>
        <button type="button" class="tl-btn-remove"><i class="fa-solid fa-trash"></i></button>
    `;
    
    const audio = row.querySelector("audio");
    audio.addEventListener("play", () => dashboardAudioManager.play(audio));
    
    row.querySelector(".tl-btn-remove").addEventListener("click", () => {
        giftSongState = null;
        const msgInput = document.getElementById("giftSongMessage");
        if (msgInput) msgInput.value = "هذه الأغنية تذكرني بك";
        renderGiftSong();
    });
    
    container.appendChild(row);
}

function renderGiftBgMusic() {
    const container = document.getElementById("giftBgMusicContainer");
    if (!container) return;
    container.innerHTML = "";
    
    if (!giftBgMusicState) return;

    const row = document.createElement("div");
    row.className = "tl-audio-row";
    row.innerHTML = `
        <audio controls src="${giftBgMusicState.previewUrl}"></audio>
        <button type="button" class="tl-btn-remove"><i class="fa-solid fa-trash"></i></button>
    `;
    
    const audio = row.querySelector("audio");
    audio.addEventListener("play", () => dashboardAudioManager.play(audio));
    
    row.querySelector(".tl-btn-remove").addEventListener("click", () => {
        giftBgMusicState = null;
        renderGiftBgMusic();
    });
    
    container.appendChild(row);
}

// ===== مستمعي أحداث الرفع =====
document.getElementById("giftImages")?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files);
    files.forEach(file => {
        try {
            validateFile(file, "image");
            const previewUrl = URL.createObjectURL(file);
            const randomMsg = DEFAULT_MESSAGES[Math.floor(Math.random() * DEFAULT_MESSAGES.length)];
            giftImagesState.push({ file, previewUrl, caption: randomMsg, existing: null });
        } catch (err) {
            alert(err.message);
        }
    });
    renderGiftPhotos();
    e.target.value = ""; 
});

document.getElementById("giftVideoInput")?.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files);
    
    for (const file of files) {
        try {
            validateFile(file, "video");
            const duration = await getVideoDuration(file);
            const currentTotal = giftVideosState.reduce((acc, v) => acc + (v.duration || 0), 0);
            
            if (currentTotal + duration > 20.05) {
                alert(`عذراً، مدة الفيديو (${duration.toFixed(1)} ث) تتجاوز الحد المتبقي (${Math.max(0, 20 - currentTotal).toFixed(1)} ث).`);
                continue;
            }
            
            giftVideosState.push({
                file,
                title: file.name,
                duration: duration,
                existing: null,
                previewUrl: URL.createObjectURL(file)
            });
        } catch (err) {
            alert(err.message);
        }
    }
    
    renderGiftVideos();
    updateVideoDuration();
    e.target.value = "";
});

document.getElementById("giftSongInput")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        validateFile(file, "audio");
        const msgInput = document.getElementById("giftSongMessage");
        const currentMsg = msgInput ? msgInput.value : "هذه الأغنية تذكرني بك";

        giftSongState = { 
            file, 
            existing: null, 
            previewUrl: URL.createObjectURL(file),
            message: currentMsg
        };
        renderGiftSong();
    } catch (err) { alert(err.message); }
    e.target.value = "";
});

document.getElementById("editBgMusic")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        validateFile(file, "audio");
        giftBgMusicState = { file, existing: null, previewUrl: URL.createObjectURL(file) };
        renderGiftBgMusic();
    } catch (err) { alert(err.message); }
    e.target.value = "";
});

document.getElementById("giftBgImageInput")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
        validateFile(file, "image");
        giftBgImageState = { file, existing: null, previewUrl: URL.createObjectURL(file) };
        
        const container = document.getElementById("giftBgImageContainer");
        container.innerHTML = `
            <div class="tl-audio-row" style="padding:10px;">
                <img src="${giftBgImageState.previewUrl}" style="width:60px;height:60px;object-fit:cover;border-radius:8px;">
                <div style="flex:1;color:#fff;font-size:0.85rem;">صورة الخلفية مرفقة</div>
                <button type="button" class="tl-btn-remove" id="btnRemoveBgImage"><i class="fa-solid fa-trash"></i></button>
            </div>
        `;
        document.getElementById("btnRemoveBgImage").onclick = () => {
            giftBgImageState = null;
            container.innerHTML = "";
        };
    } catch (err) { alert(err.message); }
    e.target.value = "";
});

// ===== تحميل البيانات من كرت موجود (تمت إضافتها الآن) =====
function hydrateGiftMediaFromCard(card) {
    giftImagesState = [];
    giftVideosState = [];
    giftSongState = null;
    giftBgMusicState = null;
    giftBgImageState = null;

    if (card.backgroundImage && card.backgroundImage.url) {
        giftBgImageState = { existing: card.backgroundImage, previewUrl: card.backgroundImage.url };
        const container = document.getElementById("giftBgImageContainer");
        if (container) {
            container.innerHTML = `
                <div class="tl-audio-row" style="padding:10px;">
                    <img src="${giftBgImageState.previewUrl}" style="width:60px;height:60px;object-fit:cover;border-radius:8px;">
                    <div style="flex:1;color:#fff;font-size:0.85rem;">صورة الخلفية الحالية</div>
                    <button type="button" class="tl-btn-remove" id="btnRemoveBgImageHyd"><i class="fa-solid fa-trash"></i></button>
                </div>
            `;
            document.getElementById("btnRemoveBgImageHyd").onclick = () => {
                giftBgImageState = null;
                container.innerHTML = "";
            };
        }
    }

    if (Array.isArray(card.images)) {
        card.images.forEach(img => {
            if (typeof img === 'string') {
                giftImagesState.push({ previewUrl: img, caption: "", existing: { url: img } });
            } else if (img && img.url) {
                giftImagesState.push({ previewUrl: img.url, caption: img.caption || "", existing: img });
            }
        });
    }

    const vids = card.videos || (card.video ? [card.video] : []);
    vids.forEach(v => {
        if (v && v.url) {
            giftVideosState.push({ existing: v, title: v.title || "فيديو", duration: v.duration || 0, previewUrl: v.url });
        }
    });

    if (Array.isArray(card.audioTracks) && card.audioTracks.length > 0) {
        const t = card.audioTracks[0];
        if (t && t.url) {
            giftSongState = { existing: t, previewUrl: t.url, message: t.message || "هذه الأغنية تذكرني بك" };
            const msgInput = document.getElementById("giftSongMessage");
            if (msgInput) msgInput.value = giftSongState.message;
        }
    }

    if (card.bgMusicUrl) {
        giftBgMusicState = { existing: { url: card.bgMusicUrl }, previewUrl: card.bgMusicUrl };
    }

    renderGiftPhotos();
    renderGiftVideos();
    updateVideoDuration();
    renderGiftSong();
    renderGiftBgMusic();
}

// ===== بناء الحمولات للحفظ (تمت إضافتها الآن) =====
async function buildGiftMediaPayloads(key) {
    const finalImages = [];
    for (const img of giftImagesState) {
        if (img.existing && !img.file) {
            finalImages.push({ ...img.existing, caption: img.caption });
        } else if (img.file) {
            if (!key) throw new Error("التشفير مطلوب");
            const compressed = await compressImage(img.file, 1920, 0.85);
            const enc = await encryptFile(compressed, key);
            const url = await uploadEncryptedToCloudinary(enc.encryptedBlob);
            finalImages.push({
                url,
                iv: bytesToBase64Url(enc.iv),
                encrypted: true,
                mimeType: "image/jpeg",
                caption: img.caption
            });
        }
    }

    const finalVideos = [];
    for (const vid of giftVideosState) {
        if (vid.existing && !vid.file) {
            finalVideos.push({ ...vid.existing, title: vid.title });
        } else if (vid.file) {
            if (!key) throw new Error("التشفير مطلوب");
            const enc = await encryptFile(vid.file, key);
            const url = await uploadEncryptedToCloudinary(enc.encryptedBlob);
            finalVideos.push({
                url,
                iv: bytesToBase64Url(enc.iv),
                encrypted: true,
                mimeType: vid.file.type || "video/mp4",
                title: vid.title,
                duration: vid.duration
            });
        }
    }

    let finalAudioTracks = [];
    if (giftSongState) {
        const msgInput = document.getElementById("giftSongMessage");
        const messageToSave = msgInput ? msgInput.value.trim() : "هذه الأغنية تذكرني بك";

        if (giftSongState.existing && !giftSongState.file) {
            finalAudioTracks.push({ ...giftSongState.existing, message: messageToSave });
        } else if (giftSongState.file) {
            if (!key) throw new Error("التشفير مطلوب");
            const enc = await encryptFile(giftSongState.file, key);
            const url = await uploadEncryptedToCloudinary(enc.encryptedBlob);
            finalAudioTracks.push({
                url,
                iv: bytesToBase64Url(enc.iv),
                encrypted: true,
                mimeType: giftSongState.file.type || "audio/mpeg",
                title: "أغنية",
                message: messageToSave
            });
        }
    }

    let finalBgMusicUrl = null;
    if (giftBgMusicState) {
        if (giftBgMusicState.existing && !giftBgMusicState.file) {
            finalBgMusicUrl = giftBgMusicState.existing.url;
        } else if (giftBgMusicState.file) {
            const url = await uploadToCloudinary(giftBgMusicState.file, "auto");
            finalBgMusicUrl = url;
        }
    }

    let finalBgImage = null;
    if (giftBgImageState) {
        if (giftBgImageState.existing && !giftBgImageState.file) {
            finalBgImage = giftBgImageState.existing;
        } else if (giftBgImageState.file) {
            if (!key) throw new Error("التشفير مطلوب");
            const compressed = await compressImage(giftBgImageState.file, 1920, 0.8);
            const enc = await encryptFile(compressed, key);
            const url = await uploadEncryptedToCloudinary(enc.encryptedBlob);
            finalBgImage = {
                url,
                iv: bytesToBase64Url(enc.iv),
                encrypted: true,
                mimeType: "image/jpeg"
            };
        }
    }

    return { finalImages, finalVideos, finalAudioTracks, finalBgMusicUrl, finalBgImage };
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
            <input type="text" value="${escapeHtml(value)}" placeholder="${placeholder}" style="flex:1;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(0,0,0,0.3);color:#fff;">
            <button type="button" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.4);color:#f87171;border-radius:8px;padding:8px 12px;cursor:pointer;">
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

function renderInstagramList() { renderSocialList("instagramList", bizInstagramList, "@username", "fa-brands fa-instagram", "#e1306c"); }
function renderPhoneList() { renderSocialList("phoneList", bizPhoneList, "+962 7XXXXXXXX", "fa-solid fa-phone", "#22c55e"); }
function renderWhatsappList() { renderSocialList("whatsappList", bizWhatsappList, "+962 7XXXXXXXX", "fa-brands fa-whatsapp", "#25D366"); }
function renderWebsiteList() { renderSocialList("websiteList", bizWebsiteList, "https://example.com", "fa-solid fa-globe", "#3b82f6"); }
function renderFacebookList() { renderSocialList("facebookList", bizFacebookList, "facebook.com/page", "fa-brands fa-facebook", "#1877f2"); }
function renderLinkedinList() { renderSocialList("linkedinList", bizLinkedinList, "linkedin.com/in/...", "fa-brands fa-linkedin", "#0a66c2"); }

document.getElementById("btnAddPhone")?.addEventListener("click", () => { bizPhoneList.push(""); renderPhoneList(); focusLastInput("phoneList"); });
document.getElementById("btnAddInstagram")?.addEventListener("click", () => { bizInstagramList.push(""); renderInstagramList(); focusLastInput("instagramList"); });
document.getElementById("btnAddWebsite")?.addEventListener("click", () => { bizWebsiteList.push(""); renderWebsiteList(); focusLastInput("websiteList"); });
document.getElementById("btnAddWhatsapp")?.addEventListener("click", () => { bizWhatsappList.push(""); renderWhatsappList(); focusLastInput("whatsappList"); });
document.getElementById("btnAddFacebook")?.addEventListener("click", () => { bizFacebookList.push(""); renderFacebookList(); focusLastInput("facebookList"); });
document.getElementById("btnAddLinkedin")?.addEventListener("click", () => { bizLinkedinList.push(""); renderLinkedinList(); focusLastInput("linkedinList"); });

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
                try { await decryptText(card.events[0].message.ciphertext, card.events[0].message.iv, key); testPassed = true; } catch (e) {}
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
    giftImagesState = [];
    giftVideosState = [];
    giftSongState = null;
    giftBgMusicState = null;
    giftBgImageState = null;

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

    const fileIds = ["restLogo", "giftImages", "giftVideoInput", "giftSongInput", "bizLogo", "editBgMusic", "petPhoto"];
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

    // تصفير واجهة كرت الهدية
    if (typeof renderGiftPhotos === "function") renderGiftPhotos();
    if (typeof renderGiftVideos === "function") renderGiftVideos();
    if (typeof updateVideoDuration === "function") updateVideoDuration();
    if (typeof renderGiftSong === "function") renderGiftSong();
    if (typeof renderGiftBgMusic === "function") renderGiftBgMusic();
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
    hide(document.getElementById("restaurantFields"));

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
// 💾 حفظ التعديلات
// ============================================================
async function handleSaveCard(e) {
    if (e) e.preventDefault();
    if (!currentCard || !selectedType) return;

    const btnSave = document.getElementById("btnSaveCard") || document.getElementById("btnSaveData");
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
            } else {
                updatePayload.message = deleteField();
            }

            const payloads = await buildGiftMediaPayloads(keyToUse);
            
            updatePayload.images = payloads.finalImages;
            updatePayload.videos = payloads.finalVideos;
            updatePayload.video = payloads.finalVideos.length > 0 ? payloads.finalVideos[0] : deleteField();
            updatePayload.audioTracks = payloads.finalAudioTracks;
            updatePayload.bgMusicUrl = payloads.finalBgMusicUrl || deleteField();
            updatePayload.backgroundImage = payloads.finalBgImage || deleteField();
        }

        await updateDoc(doc(db, "cards", currentCard.id), updatePayload);
        alert("✅ تم حفظ التعديلات بنجاح!");
        document.getElementById("editModal").classList.remove("active");
        await loadUserCards(currentUser.uid);
    } catch (error) {
        console.error(error);
        alert("❌ حدث خطأ أثناء الحفظ: " + error.message);
    } finally {
        if (btnSave) {
            btnSave.disabled = false;
            btnSave.innerHTML = '<i class="fa-solid fa-save"></i> حفظ الكرت';
        }
    }
}

// ربط أزرار الحفظ (لدعم كلا المعرفين في حال اختلاف الـ HTML)
document.getElementById("btnSaveCard")?.addEventListener("click", handleSaveCard);
document.getElementById("btnSaveData")?.addEventListener("click", handleSaveCard);
document.getElementById("editCardForm")?.addEventListener("submit", handleSaveCard);

// إغلاق نافذة التعديل
document.getElementById("btnCloseModal")?.addEventListener("click", () => {
    document.getElementById("editModal").classList.remove("active");
});
