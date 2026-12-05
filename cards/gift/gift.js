// ============================================================
// 🎁 Gift Card — Simplified Image Display + Manual Resizer
// ============================================================

import {
    state, dom, CARD_TYPES,
    escapeHtml, hideLoading,
    loadEncryptedImage, loadEncryptedVideo,
    openLightbox,
    startEffect
} from "../../js/card-shared.js";

import { decryptText } from "../../js/encryption.js";

const audioManager = (() => {
    let bgEl = null;
    return {
        registerBackground(el) { if (el) bgEl = el; },
        async playBackground() { if (!bgEl) return; try { await bgEl.play(); return true; } catch { return false; } },
        toggleBackground() { if (bgEl) bgEl.paused ? bgEl.play().catch(()=>{}) : bgEl.pause(); },
        destroy() { bgEl = null; }
    };
})();

let giftImages = [];
let giftImageCaptions = [];
let giftVideos = [];
let opened = false;
let cleanupFns = [];

const DEFAULT_CAPTIONS = [
    "لحظات لا تُنسى… محفوظة إلى الأبد.",
    "ابتسامة تبقى في القلب مهما طال الزمن.",
    "هنا كان الحب أوضح ما يكون.",
    "ذكرى صغيرة… أثرها لا يزول.",
    "بين طيّات هذه الصورة، نبض قلب.",
    "لحظة نادرة… تستحق أن تُروى.",
    "كل التفاصيل هنا قالت: كنّا سعداء.",
    "وما زالت الحكاية تُروى من جديد."
];

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function render(card, cardId, key) {
    state.currentCard = card;
    if (key) state.currentEncryptionKey = key;

    hideLoading();
    cleanupPrevious();

    const typeInfo = CARD_TYPES.gift;
    document.documentElement.style.setProperty("--accent", typeInfo.color);

    // 1. فك تشفير الرسالة
    let messageText = "";
    if (typeof card.message === "string") {
        messageText = card.message;
    } else if (card.message?.ciphertext && state.currentEncryptionKey) {
        try { messageText = await decryptText(card.message.ciphertext, card.message.iv, state.currentEncryptionKey); } catch { messageText = "⚠️ تعذّر فك تشفير الرسالة"; }
    }

    // 2. تحميل الصور
    const imageSrc = Array.isArray(card.images) ? card.images : [];
    const imageResults = await Promise.all(
        imageSrc.map(img => loadEncryptedImage(img, state.currentEncryptionKey).catch(() => null))
    );
    giftImages = [];
    giftImageCaptions = [];
    imageResults.forEach((url, i) => {
        if (!url) return;
        giftImages.push(url);
        const raw = imageSrc[i];
        let caption = (raw && typeof raw === "object") ? (raw.caption || raw.message || "") : "";
        if (!caption) caption = DEFAULT_CAPTIONS[(giftImages.length - 1) % DEFAULT_CAPTIONS.length];
        giftImageCaptions.push(caption);
    });

    // 3. تحميل الفيديوهات
    const videoSrc = (Array.isArray(card.videos) && card.videos.length) ? card.videos : (card.video ? [card.video] : []);
    const videoResults = await Promise.all(
        videoSrc.map(async (v, i) => {
            const url = await loadEncryptedVideo(v, state.currentEncryptionKey).catch(() => null);
            if (!url) return null;
            return { url, title: (typeof v === "object" && v && v.title) || `فيديو ${i + 1}` };
        })
    );
    giftVideos = videoResults.filter(Boolean);

    startEffect("hearts", typeInfo.color);

    // 4. بناء الواجهة
    dom.viewContainer.innerHTML = buildGiftHtml(card, messageText);

    bindOpenExperience();
    bindGallery();
    bindVideos();

    document.title = card.title || "🎁 هدية خاصة";
}

function cleanupPrevious() {
    cleanupFns.forEach(fn => { try { fn(); } catch {} });
    cleanupFns = [];
    giftImages = []; giftImageCaptions = []; giftVideos = []; opened = false;
}

function buildGiftHtml(card, message) {
    return `
    <div class="tl-gift-card" data-gift-opened="false">
        <section class="tl-gift-hero">
            <div class="tl-gift-box-stage" id="tlGiftBoxStage">
                <button type="button" class="tl-gift-box" id="tlGiftBox" aria-label="افتح الهدية">
                    <span class="tl-gift-box-shadow" aria-hidden="true"></span>
                    <span class="tl-gift-box-body" aria-hidden="true">
                        <span class="tl-gift-box-ribbon-v"></span>
                        <span class="tl-gift-box-ribbon-h"></span>
                    </span>
                    <span class="tl-gift-box-lid" aria-hidden="true">
                        <span class="tl-gift-box-bow">🎀</span>
                        <span class="tl-gift-box-ribbon-v"></span>
                    </span>
                </button>
            </div>
            <div class="tl-gift-hero-text">
                <span class="tl-gift-label"><i class="fa-solid fa-gift"></i> كرت هدية</span>
                <h1 class="tl-gift-title">${escapeHtml(card.title) || "🎁 هدية خاصة 🎁"}</h1>
                <p class="tl-gift-subtitle">أُهديت إليك بكل الحب — اضغط على الصندوق لبدء التجربة</p>
                <button type="button" class="tl-gift-open-btn" id="tlGiftOpenBtn">
                    <i class="fa-solid fa-wand-magic-sparkles"></i> افتح الهدية
                </button>
            </div>
        </section>

        <div class="tl-gift-content" id="tlGiftContent" aria-hidden="true">
            ${message ? buildMessage(message) : ""}
            ${giftImages.length ? buildGallery() : ""}
            ${giftVideos.length ? buildVideos() : ""}
        </div>
    </div>`;
}

function buildMessage(message) {
    return `
    <section class="tl-gift-section">
        <div class="tl-gift-section-head"><h3 class="tl-gift-section-title"><i class="fa-solid fa-envelope-open-text"></i> رسالة خاصة</h3></div>
        <div class="tl-gift-message-card"><div class="tl-gift-message-inner"><span class="tl-gift-message-icon">💌</span><p class="tl-gift-message-text">${escapeHtml(message)}</p></div></div>
    </section>`;
}

function buildGallery() {
    const cards = giftImages.map((url, i) => `
        <article class="tl-gift-flip-card" data-index="${i}">
            <div class="tl-gift-flip-inner">
                <div class="tl-gift-flip-face tl-gift-flip-front">
                    <img src="${url}" alt="صورة ${i + 1}" loading="eager" draggable="false">
                </div>
                <div class="tl-gift-flip-face tl-gift-flip-back">
                    <div class="tl-gift-flip-back-inner">
                        <span class="tl-gift-flip-quote">❝</span>
                        <p class="tl-gift-flip-caption">${escapeHtml(giftImageCaptions[i] || "")}</p>
                        <span class="tl-gift-flip-quote tl-gift-flip-quote--close">❞</span>
                    </div>
                </div>
            </div>
        </article>
    `).join("");

    return `
    <section class="tl-gift-section tl-gift-section--gallery tl-gift-revealed">
        <!-- أداة التحكم بالحجم (الشريط) -->
        <div class="tl-gift-resizer-tool">
            <div style="font-weight: bold; margin-bottom: 10px; color: #C9617A;">أداة ضبط حجم الصور (للمعاينة فقط)</div>
            <div style="display: flex; flex-direction: column; gap: 10px;">
                <label>العرض (Width): <input type="range" id="imgWidthSlider" min="150" max="600" value="300"> <span id="widthVal">300</span>px</label>
                <label>الطول (Height): <input type="range" id="imgHeightSlider" min="150" max="800" value="400"> <span id="heightVal">400</span>px</label>
            </div>
        </div>

        <!-- حاوية الصور (بدون أكواد معقدة) -->
        <div class="tl-gift-simple-gallery">
            ${cards}
        </div>
    </section>`;
}

function buildVideos() {
    return `
    <section class="tl-gift-section">
        <div class="tl-gift-section-head"><h3 class="tl-gift-section-title"><i class="fa-solid fa-video"></i> الفيديوهات</h3></div>
        <div class="tl-gift-videos-grid">
            ${giftVideos.map((v, i) => `
                <button type="button" class="tl-gift-video-tile" data-index="${i}">
                    <video class="tl-gift-video-thumb" src="${v.url}#t=0.1" preload="metadata" muted playsinline></video>
                    <span class="tl-gift-video-play"><i class="fa-solid fa-play"></i></span>
                    <span class="tl-gift-video-title">${escapeHtml(v.title)}</span>
                </button>
            `).join("")}
        </div>
    </section>`;
}

function bindOpenExperience() {
    const box = document.getElementById("tlGiftBox");
    const btn = document.getElementById("tlGiftOpenBtn");
    const cardEl = document.querySelector(".tl-gift-card");
    const content = document.getElementById("tlGiftContent");
    if (!box || !cardEl || !content) return;

    const openGift = async () => {
        if (opened) return;
        opened = true;
        cardEl.dataset.giftOpened = "true";
        content.setAttribute("aria-hidden", "false");
        setTimeout(() => { content.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" }); }, 100);
    };

    box.addEventListener("click", openGift);
    btn?.addEventListener("click", openGift);
    cleanupFns.push(() => { box.removeEventListener("click", openGift); btn?.removeEventListener("click", openGift); });
}

function bindGallery() {
    if (!giftImages.length) return;

    // ربط أداة تغيير الحجم
    const wSlider = document.getElementById('imgWidthSlider');
    const hSlider = document.getElementById('imgHeightSlider');
    const wVal = document.getElementById('widthVal');
    const hVal = document.getElementById('heightVal');
    const gallery = document.querySelector('.tl-gift-simple-gallery');

    const updateSize = () => {
        if (!gallery) return;
        gallery.style.setProperty('--demo-w', wSlider.value + 'px');
        gallery.style.setProperty('--demo-h', hSlider.value + 'px');
        wVal.textContent = wSlider.value;
        hVal.textContent = hSlider.value;
    };

    if (wSlider && hSlider) {
        wSlider.addEventListener('input', updateSize);
        hSlider.addEventListener('input', updateSize);
        updateSize(); // تطبيق الحجم الافتراضي
    }

    // تفعيل النقر لقلب الصورة
    const cards = document.querySelectorAll(".tl-gift-flip-card");
    cards.forEach(card => {
        card.addEventListener("click", () => {
            const willFlip = card.dataset.flipped !== "true";
            card.dataset.flipped = willFlip ? "true" : "false";
        });
    });
}

function bindVideos() {
    const tiles = document.querySelectorAll('.tl-gift-video-tile');
    const modal = document.getElementById('tlGiftVideoModal');
    const videoEl = document.getElementById('tlGiftVideoEl');
    const closeBtn = document.getElementById('tlGiftVideoClose');
    if (!tiles.length || !modal || !videoEl) return;

    const closeModal = () => {
        modal.classList.remove('tl-gift-active');
        videoEl.pause(); videoEl.removeAttribute('src');
    };

    tiles.forEach(tile => {
        tile.addEventListener('click', () => {
            videoEl.src = giftVideos[tile.dataset.index].url;
            modal.classList.add('tl-gift-active');
            videoEl.play().catch(()=>{});
        });
    });
    closeBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
}
