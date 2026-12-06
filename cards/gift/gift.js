// ============================================================
// 🎁 Gift Card — Premium Coverflow Gallery
// ============================================================

import {
    state, dom, CARD_TYPES,
    escapeHtml, hideLoading,
    loadEncryptedImage, loadEncryptedVideo,
    startEffect
} from "../../js/card-shared.js";

import { decryptText } from "../../js/encryption.js";

let giftImages = [];
let giftImageCaptions = [];
let giftVideos = [];
let opened = false;
let cleanupFns = [];

const DEFAULT_CAPTIONS = ["لحظات لا تُنسى… محفوظة إلى الأبد.", "ابتسامة تبقى في القلب مهما طال الزمن.", "هنا كان الحب أوضح ما يكون.", "ذكرى صغيرة… أثرها لا يزول."];
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function render(card, cardId, key) {
    state.currentCard = card;
    if (key) state.currentEncryptionKey = key;

    hideLoading();
    cleanupPrevious();

    const typeInfo = CARD_TYPES.gift;
    document.documentElement.style.setProperty("--accent", typeInfo.color);

    let messageText = "";
    if (typeof card.message === "string") {
        messageText = card.message;
    } else if (card.message?.ciphertext && state.currentEncryptionKey) {
        try { messageText = await decryptText(card.message.ciphertext, card.message.iv, state.currentEncryptionKey); } catch { messageText = "⚠️ تعذّر فك تشفير الرسالة"; }
    }

    const imageSrc = Array.isArray(card.images) ? card.images : [];
    const imageResults = await Promise.all(imageSrc.map(img => loadEncryptedImage(img, state.currentEncryptionKey).catch(() => null)));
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

    const videoSrc = (Array.isArray(card.videos) && card.videos.length) ? card.videos : (card.video ? [card.video] : []);
    const videoResults = await Promise.all(videoSrc.map(async (v, i) => {
        const url = await loadEncryptedVideo(v, state.currentEncryptionKey).catch(() => null);
        if (!url) return null;
        return { url, title: (typeof v === "object" && v && v.title) || `فيديو ${i + 1}` };
    }));
    giftVideos = videoResults.filter(Boolean);

    startEffect("hearts", typeInfo.color);
    dom.viewContainer.innerHTML = buildGiftHtml(card, messageText);

    bindOpenExperience();
    bindGallery();
    bindVideos();
    document.title = card.title || "🎁 هدية خاصة";
}

function cleanupPrevious() {
    cleanupFns.forEach(fn => { try { fn(); } catch {} });
    cleanupFns = []; giftImages = []; giftImageCaptions = []; giftVideos = []; opened = false;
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
        <article class="tl-gift-flip-card ${i === 0 ? 'is-active' : ''}" data-index="${i}">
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
        <div class="tl-gift-coverflow-container">
            <div class="tl-gift-coverflow-track" id="coverflowTrack">
                ${cards}
            </div>
        </div>
        
        ${giftImages.length > 1 ? `
        <div class="tl-gift-coverflow-nav">
            <button class="tl-nav-btn prev" id="navPrev"><i class="fa-solid fa-arrow-right"></i></button>
            <div class="tl-nav-dots" id="navDots">
                ${giftImages.map((_, i) => `<div class="tl-dot ${i === 0 ? 'active' : ''}" data-index="${i}"></div>`).join("")}
            </div>
            <button class="tl-nav-btn next" id="navNext"><i class="fa-solid fa-arrow-left"></i></button>
        </div>` : ''}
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
        
        // تفعيل السلايدر بعد فتح الهدية
        setTimeout(() => {
            if (window._initCoverflow) window._initCoverflow();
        }, 200);
    };

    box.addEventListener("click", openGift);
    btn?.addEventListener("click", openGift);
    cleanupFns.push(() => { box.removeEventListener("click", openGift); btn?.removeEventListener("click", openGift); });
}

function bindGallery() {
    if (!giftImages.length) return;

    window._initCoverflow = () => {
        const track = document.getElementById('coverflowTrack');
        const prevBtn = document.getElementById('navPrev');
        const nextBtn = document.getElementById('navNext');
        const dots = document.querySelectorAll('.tl-dot');
        const cards = document.querySelectorAll('.tl-gift-flip-card');
        
        if (!track || !cards.length) return;
        let currentIndex = 0;

        // دالة تحديد الصورة النشطة
        const setActive = (index) => {
            if (index < 0 || index >= cards.length) return;
            currentIndex = index;

            // إزالة التنشيط من الكل
            cards.forEach(c => c.classList.remove('is-active'));
            dots.forEach(d => d.classList.remove('active'));

            // إضافة التنشيط للصورة والنقطة المحددة
            cards[index].classList.add('is-active');
            if (dots[index]) dots[index].classList.add('active');

            // تحريك الشاشة لجعل الصورة في المنتصف تلقائياً
            cards[index].scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        };

        // أزرار التنقل
        if (prevBtn) prevBtn.addEventListener('click', () => setActive(currentIndex - 1));
        if (nextBtn) nextBtn.addEventListener('click', () => setActive(currentIndex + 1));

        // النقاط
        dots.forEach(dot => {
            dot.addEventListener('click', () => setActive(parseInt(dot.dataset.index)));
        });

        // عند الضغط على الصورة، تنشط وتنقلب
        cards.forEach((card, i) => {
            card.addEventListener('click', () => {
                if (currentIndex !== i) {
                    setActive(i); // إذا كانت غير نشطة، اجعلها نشطة
                } else {
                    // إذا كانت نشطة، اقلبها
                    const willFlip = card.dataset.flipped !== "true";
                    card.dataset.flipped = willFlip ? "true" : "false";
                }
            });
        });
        
        // ضبط الحالة الأولية
        setActive(0);
    };

    // إذا كانت الصفحة مفتوحة مسبقاً (للنظام)
    if (document.querySelector('.tl-gift-card').dataset.giftOpened === 'true') {
        setTimeout(window._initCoverflow, 100);
    }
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
