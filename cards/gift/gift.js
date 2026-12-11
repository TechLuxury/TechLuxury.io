// ============================================================
// 🎁 Gift Card — Interactive Digital Gift Experience (Refined)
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
    let bgWasPlaying = false;
    let bgUserPaused = false;
    const foregrounds = new Set();

    return {
        registerBackground(el) { if (el) bgEl = el; },
        async playBackground() {
            if (!bgEl) return false;
            try {
                // إيقاف أي صوت أمامي يعمل حالياً
                for (const f of foregrounds) { if (!f.paused) f.pause(); }
                if (typeof bgEl.volume !== "number") bgEl.volume = 0.5;
                await bgEl.play();
                bgUserPaused = false;
                return true;
            } catch { return false; }
        },
        toggleBackground() {
            if (!bgEl) return;
            if (bgEl.paused) {
                this.playBackground();
            } else {
                bgUserPaused = true;
                bgEl.pause();
            }
        },
        registerForeground(el) {
            if (!el || foregrounds.has(el)) return;
            foregrounds.add(el);
            el._tlOnPlay = () => {
                for (const other of foregrounds) { if (other !== el && !other.paused) other.pause(); }
                if (bgEl && !bgEl.paused) { bgWasPlaying = true; bgEl.pause(); }
            };
            el._tlOnStop = () => {
                setTimeout(() => {
                    if (el._tlSwitching) return;
                    const anyPlaying = Array.from(foregrounds).some(f => !f.paused && !f.ended);
                    if (anyPlaying) return;
                    if (bgEl && bgWasPlaying && !bgUserPaused) { bgEl.play().catch(() => {}); }
                    bgWasPlaying = false;
                }, 150);
            };
            el.addEventListener("play", el._tlOnPlay);
            el.addEventListener("pause", el._tlOnStop);
            el.addEventListener("ended", el._tlOnStop);
        },
        unregisterForeground(el) {
            if (!el || !foregrounds.has(el)) return;
            if (el._tlOnPlay) el.removeEventListener("play", el._tlOnPlay);
            if (el._tlOnStop) {
                el.removeEventListener("pause", el._tlOnStop);
                el.removeEventListener("ended", el._tlOnStop);
            }
            foregrounds.delete(el);
        },
        destroy() {
            for (const el of Array.from(foregrounds)) this.unregisterForeground(el);
            bgEl = null; bgWasPlaying = false; bgUserPaused = false;
        }
    };
})();

let giftImages = [];
let giftImageCaptions = [];
let giftVideos = [];
let audioTracks = [];
let bgMusicUrl = null;
let opened = false;
let cleanupFns = [];
let carouselSuppressClickUntil = 0;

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

    let messageText = "";
    if (typeof card.message === "string") {
        messageText = card.message;
    } else if (card.message?.ciphertext && state.currentEncryptionKey) {
        try { messageText = await decryptText(card.message.ciphertext, card.message.iv, state.currentEncryptionKey); }
        catch { messageText = "⚠️ تعذّر فك تشفير الرسالة"; }
    }

    const imageSrc = Array.isArray(card.images) ? card.images : [];
    const imageResults = await Promise.all(imageSrc.map(img => loadEncryptedImage(img, state.currentEncryptionKey).catch(() => null)));
    giftImages = []; giftImageCaptions = [];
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

    const audioSrc = Array.isArray(card.audioTracks) ? card.audioTracks : [];
    const audioResults = await Promise.all(audioSrc.map(async (a, i) => {
        if (!a) return null;
        const url = await loadEncryptedVideo(a, state.currentEncryptionKey).catch(() => null);
        if (!url) return null;
        let cover = null;
        if (typeof a === "object" && a.cover) cover = await loadEncryptedImage(a.cover, state.currentEncryptionKey).catch(() => null);
        return {
            url,
            title: (typeof a === "object" && a && a.title) || `مقطع ${i + 1}`,
            artist: (typeof a === "object" && a && a.artist) || "",
            message: (typeof a === "object" && a && a.message) || "",
            cover
        };
    }));
    audioTracks = audioResults.filter(Boolean);

    bgMusicUrl = (typeof card.bgMusicUrl === "string" && card.bgMusicUrl) ? card.bgMusicUrl : null;
    startEffect("hearts", typeInfo.color);

    // تحميل خلفية الصفحة
    let bgImageUrl = null;
    if (card.backgroundImage && card.backgroundImage.url) {
        bgImageUrl = await loadEncryptedImage(card.backgroundImage, state.currentEncryptionKey).catch(() => null);
    }

    // حقن الـ HTML
    dom.viewContainer.innerHTML = buildGiftHtml(card, messageText);

    // تطبيق خلفية الصفحة
    if (bgImageUrl) {
        const cardEl = document.querySelector(".tl-gift-card");
        if (cardEl) {
            cardEl.style.setProperty('--tl-bg-image', `url(${bgImageUrl})`);
            cardEl.classList.add("has-bg-image");
        }
    }

    bindOpenExperience();
    bindEnvelope();
    bindBgMusic();
    bindGallery();
    bindVideos();
    bindMusicPlayer();
    bindSectionNav();
    bindFullScreenNavigation(); // الدالة الجديدة للتنقل
    setupScrollReveal();

    document.title = card.title || "🎁 هدية خاصة";
}

function cleanupPrevious() {
    cleanupFns.forEach(fn => { try { fn(); } catch {} });
    cleanupFns = [];
    audioManager.destroy();
    document.body.style.overflow = "";
    giftImages = []; giftImageCaptions = []; carouselSuppressClickUntil = 0;
    giftVideos = []; audioTracks = []; bgMusicUrl = null; opened = false;
    document.querySelectorAll(".tl-gift-heart-float").forEach(h => h.remove());
}

function buildGiftHtml(card, message) {
    const navItems = [];
    if (message) navItems.push({ id: "tl-gift-section-letter", label: "الرسالة" });
    if (giftImages.length) navItems.push({ id: "tl-gift-section-gallery", label: "الصور" });
    if (giftVideos.length) navItems.push({ id: "tl-gift-section-videos", label: "الفيديوهات" });
    if (audioTracks.length) navItems.push({ id: "tl-gift-section-audio", label: "الموسيقى" });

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
                <h1 class="tl-gift-title">${escapeHtml(card.title) || "🎁 هدية خاصة 🎁"}</h1>
            </div>
        </section>
        <div class="tl-gift-content" id="tlGiftContent" aria-hidden="true">
            ${message ? buildMessage(message) : ""}
            ${giftImages.length ? buildGallery() : ""}
            ${giftVideos.length ? buildVideos() : ""}
            ${audioTracks.length ? buildMusicPlayerHtml() : ""}
        </div>
        ${bgMusicUrl ? buildBgMusicUi() : ""}
        ${buildVideoModal()}
        ${buildMiniPlayer()}
        ${navItems.length > 1 ? buildSectionNav(navItems) : ""}
    </div>`;
}

/* ────────────────────────────────────────────────────────────
   ✉️ Message — Envelope reveal
   ──────────────────────────────────────────────────────────── */
function buildMessage(message) {
    const isArabic = /[\u0600-\u06FF]/.test(message);
    const dir = isArabic ? 'rtl' : 'ltr';
    return `
    <section class="tl-gift-section tl-gift-letter-section" id="tl-gift-section-letter">
        <div class="tl-gift-envelope" data-envelope-opened="false" id="tlGiftEnvelope">
            <div class="tl-gift-envelope-back"></div>
            <div class="tl-gift-envelope-flap"></div>
            <div class="tl-gift-envelope-heart">❤</div>
            <div class="tl-gift-envelope-text">اضغط للفتح</div>
            <div class="tl-gift-letter">
                <div class="tl-gift-letter-content" dir="${dir}">${escapeHtml(message)}</div>
            </div>
        </div>
    </section>`;
}

function bindEnvelope() {
    const envelope = document.getElementById('tlGiftEnvelope');
    if (!envelope) return;

    const openEnvelope = () => {
        if (envelope.dataset.envelopeOpened === 'true') return;
        envelope.dataset.envelopeOpened = 'true';
        envelope.classList.add('is-open');
    };
    envelope.addEventListener("click", openEnvelope);

    // دالة إعادة الضبط عند مغادرة القسم
    window.tlResetEnvelope = () => {
        if (envelope.dataset.envelopeOpened === 'true') {
            envelope.classList.remove('is-open');
            envelope.dataset.envelopeOpened = 'false';
        }
    };

    cleanupFns.push(() => {
        envelope.removeEventListener("click", openEnvelope);
        window.tlResetEnvelope = null;
    });
}

function buildGallery() {
    const n = giftImages.length;
    const cards = giftImages.map((url, i) => {
        const hasCaption = giftImageCaptions[i] && giftImageCaptions[i].trim().length > 0;
        return `
        <article class="tl-gift-flip-card${i === 0 ? " is-active" : ""}"
                 data-index="${i}" data-flipped="false"
                 tabindex="${i === 0 ? "0" : "-1"}"
                 role="button"
                 aria-label="صورة ${i + 1}${hasCaption ? " — انقر لقراءة الرسالة" : ""}">
            <div class="tl-gift-flip-inner">
                <div class="tl-gift-flip-face tl-gift-flip-front">
                    <img src="${url}" alt="صورة ${i + 1}" loading="${i < 3 ? "eager" : "lazy"}" draggable="false">
                    ${hasCaption ? `<span class="tl-gift-flip-hint">اضغط على الصورة لرؤية ما تحمله</span>` : ""}
                </div>
                <div class="tl-gift-flip-face tl-gift-flip-back" aria-hidden="true">
                    <div class="tl-gift-flip-back-inner">
                        <span class="tl-gift-flip-quote">❝</span>
                        <p class="tl-gift-flip-caption">${escapeHtml(giftImageCaptions[i] || "")}</p>
                        <span class="tl-gift-flip-quote tl-gift-flip-quote--close">❞</span>
                    </div>
                </div>
            </div>
        </article>
    `}).join("");

    return `
    <section class="tl-gift-section tl-gift-section--gallery tl-gift-reveal tl-gift-revealed" id="tl-gift-section-gallery">
        <div class="tl-gift-carousel${n > 1 ? "" : " is-single"}" id="tlGiftCarousel">
            <div class="tl-gift-carousel-viewport" id="tlGiftCarouselViewport">
                <div class="tl-gift-carousel-track" id="tlGiftCarouselTrack">${cards}</div>
            </div>
        </div>
    </section>`;
}

function buildVideos() {
    return `
    <section class="tl-gift-section" id="tl-gift-section-videos">
        <div class="tl-gift-videos-grid">
            ${giftVideos.map((v, i) => `
                <div class="tl-gift-video-tile" data-index="${i}" style="--i:${i}" role="button" tabindex="0" aria-label="تشغيل الفيديو">
                    <video class="tl-gift-video-thumb" src="${v.url}#t=0.1" preload="metadata" muted playsinline aria-hidden="true"></video>
                    <span class="tl-gift-video-scrim" aria-hidden="true"></span>
                    <span class="tl-gift-video-play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
                </div>
            `).join("")}
        </div>
    </section>`;
}

function buildMusicPlayerHtml() {
    const track = audioTracks[0]; // نأخذ الأغنية الأولى فقط
    if (!track) return "";

    const message = track.message || "";

    return `
    <section class="tl-gift-section tl-gift-music-section" id="tl-gift-section-audio">
        <div class="tl-gift-music-player">
            ${message ? `<p class="tl-gift-music-message">"${escapeHtml(message)}"</p>` : ""}
            <button type="button" class="tl-gift-music-btn" id="tlGiftMusicBtn" aria-label="تشغيل الأغنية">
                <i class="fa-solid fa-play"></i>
            </button>
            <div class="tl-gift-music-wave" id="tlGiftMusicWave">
                <span></span><span></span><span></span><span></span><span></span>
            </div>
            <audio id="tlGiftAudioEl" src="${track.url}" preload="metadata" playsinline></audio>
        </div>
    </section>`;
}

function buildBgMusicUi() {
    return `
    <div class="tl-gift-bgmusic" id="tlGiftBgMusic" aria-live="polite">
        <audio id="tlGiftBgAudio" loop preload="auto"></audio>
        <div class="tl-gift-bgmusic-bar">
            <button type="button" class="tl-gift-bgmusic-btn" id="tlGiftBgToggle" aria-label="تشغيل/إيقاف الموسيقى"><i class="fa-solid fa-music"></i></button>
            <button type="button" class="tl-gift-bgmusic-expand" id="tlGiftBgExpand" aria-label="لوحة التحكم" aria-expanded="false"><i class="fa-solid fa-sliders"></i></button>
        </div>
        <div class="tl-gift-bgmusic-panel" id="tlGiftBgPanel">
            <span class="tl-gift-bgmusic-label">موسيقى خلفية</span>
            <input type="range" class="tl-gift-bgmusic-vol" id="tlGiftBgVolume" min="0" max="1" step="0.01" value="0.5" aria-label="مستوى الصوت">
        </div>
    </div>`;
}

function buildVideoModal() {
    return `
    <div class="tl-gift-video-modal" id="tlGiftVideoModal" aria-hidden="true" role="dialog" aria-modal="true">
        <div class="tl-gift-cinematic-frame" id="tlGiftCinematicFrame">
            <video id="tlGiftVideoEl" playsinline webkit-playsinline preload="metadata"></video>

            <div class="tl-gift-video-ui">
                <div class="tl-gift-video-top-bar">
                    <button type="button" class="tl-gift-video-close" id="tlGiftVideoClose" aria-label="إغلاق"><i class="fa-solid fa-xmark"></i></button>
                </div>

                <div class="tl-gift-video-center">
                    <button type="button" class="tl-gift-video-big-play" id="tlGiftVideoBigPlay" aria-label="تشغيل"><i class="fa-solid fa-play"></i></button>
                </div>

                <div class="tl-gift-video-bottom-bar">
                    <div class="tl-gift-video-progress" id="tlGiftVideoProgress">
                        <div class="tl-gift-video-progress-fill" id="tlGiftVideoProgressFill"></div>
                    </div>
                    <div class="tl-gift-video-controls">
                        <button type="button" class="tl-gift-video-btn" id="tlGiftVideoPlay" aria-label="تشغيل/إيقاف"><i class="fa-solid fa-play"></i></button>
                        <div class="tl-gift-video-time" id="tlGiftVideoTime">0:00 / 0:00</div>
                        <div class="tl-gift-video-spacer"></div>
                        <div class="tl-gift-video-volume-wrap">
                            <button type="button" class="tl-gift-video-btn" id="tlGiftVideoMute" aria-label="كتم الصوت"><i class="fa-solid fa-volume-high"></i></button>
                            <input type="range" class="tl-gift-video-volume" id="tlGiftVideoVolume" min="0" max="1" step="0.05" value="1" aria-label="مستوى الصوت">
                        </div>
                        <button type="button" class="tl-gift-video-btn" id="tlGiftVideoFullscreen" aria-label="ملء الشاشة"><i class="fa-solid fa-expand"></i></button>
                    </div>
                </div>
            </div>
        </div>
    </div>`;
}

function buildMiniPlayer() {
    return `
    <div class="tl-gift-mini-player" id="tlGiftMiniPlayer" aria-hidden="true">
        <button type="button" class="tl-gift-mini-toggle" id="tlGiftMiniToggle" aria-label="تشغيل/إيقاف">
            <i class="fa-solid fa-play"></i>
        </button>
        <div class="tl-gift-mini-info">
            <span class="tl-gift-mini-title" id="tlGiftMiniTitle"></span>
            <div class="tl-gift-mini-progress"><div class="tl-gift-mini-fill" id="tlGiftMiniFill"></div></div>
        </div>
    </div>`;
}

function buildSectionNav(items) {
    return `
    <nav class="tl-gift-section-nav" id="tlGiftSectionNav" aria-label="التنقل بين الأقسام">
        <ul>
            ${items.map((item, i) => `
                <li><button type="button" class="tl-gift-nav-dot${i === 0 ? " is-active" : ""}" data-target="${item.id}" aria-label="${item.label}" title="${item.label}"></button></li>
            `).join("")}
        </ul>
    </nav>`;
}

/* ────────────────────────────────────────────────────────────
   Gift reveal
   ──────────────────────────────────────────────────────────── */
function bindOpenExperience() {
    const box = document.getElementById("tlGiftBox");
    const cardEl = document.querySelector(".tl-gift-card");
    const content = document.getElementById("tlGiftContent");
    if (!box || !cardEl || !content) return;

    const openGift = async () => {
        if (opened) return;
        opened = true;

        cardEl.dataset.giftOpened = "true";
        content.setAttribute("aria-hidden", "false");

        if (!reduceMotion()) spawnHeartsBurst();
        await tryStartBgMusic();

        // الانتقال المباشر للرسالة
        setTimeout(() => {
            window.dispatchEvent(new CustomEvent("tl-go-to-section", { detail: { index: 0 } }));
        }, 600);
    };

    box.addEventListener("click", openGift);
    cleanupFns.push(() => box.removeEventListener("click", openGift));
}

function spawnHeartsBurst() {
    for (let i = 0; i < 14; i++) {
        setTimeout(() => {
            const h = document.createElement("span");
            h.className = "tl-gift-heart-float";
            h.textContent = "❤";
            h.setAttribute("aria-hidden", "true");
            h.style.left = (20 + Math.random() * 60) + "%";
            h.style.setProperty("--drift", (Math.random() * 140 - 70) + "px");
            h.style.animationDuration = (2 + Math.random() * 1.4) + "s";
            h.style.fontSize = (14 + Math.random() * 14) + "px";
            document.body.appendChild(h);
            setTimeout(() => h.remove(), 4200);
        }, i * 60);
    }
}

/* ────────────────────────────────────────────────────────────
   Background music
   ──────────────────────────────────────────────────────────── */
async function tryStartBgMusic() {
    if (!bgMusicUrl) return;
    const audio = document.getElementById("tlGiftBgAudio");
    if (!audio) return;
    if (audio.src !== bgMusicUrl) audio.src = bgMusicUrl;
    audioManager.registerBackground(audio);
    const ok = await audioManager.playBackground();
    updateBgMusicUi(ok);
}

function bindBgMusic() {
    if (!bgMusicUrl) return;
    const audio = document.getElementById("tlGiftBgAudio");
    const toggle = document.getElementById("tlGiftBgToggle");
    const expand = document.getElementById("tlGiftBgExpand");
    const volume = document.getElementById("tlGiftBgVolume");
    const wrapper = document.getElementById("tlGiftBgMusic");
    if (!audio || !toggle || !wrapper) return;

    const onToggle = () => { audioManager.toggleBackground(); updateBgMusicUi(!audio.paused); };
    const onExpand = () => {
        const isOpen = wrapper.classList.toggle("tl-gift-bgmusic--panel-open");
        expand.setAttribute("aria-expanded", isOpen ? "true" : "false");
    };
    const onVolume = (e) => {
        const v = parseFloat(e.target.value);
        if (Number.isFinite(v)) audio.volume = v;
    };
    const onPlay = () => updateBgMusicUi(true);
    const onPause = () => updateBgMusicUi(false);

    toggle.addEventListener("click", onToggle);
    expand?.addEventListener("click", onExpand);
    volume?.addEventListener("input", onVolume);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);

    cleanupFns.push(() => {
        toggle.removeEventListener("click", onToggle);
        expand?.removeEventListener("click", onExpand);
        volume?.removeEventListener("input", onVolume);
        audio.removeEventListener("play", onPlay);
        audio.removeEventListener("pause", onPause);
        try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch {}
    });
}

function updateBgMusicUi(isPlaying) {
    const wrapper = document.getElementById("tlGiftBgMusic");
    const toggle = document.getElementById("tlGiftBgToggle");
    if (!wrapper) return;
    wrapper.classList.toggle("tl-gift-bgmusic--playing", !!isPlaying);
    toggle?.setAttribute("aria-pressed", isPlaying ? "true" : "false");
}

/* ────────────────────────────────────────────────────────────
   Gallery
   ──────────────────────────────────────────────────────────── */
function bindGallery() {
    if (!giftImages.length) return;
    const cards = document.querySelectorAll(".tl-gift-flip-card");
    const viewport = document.getElementById("tlGiftCarouselViewport");
    if (!viewport || !cards.length) return;

    let activeIndex = 0;

    const updateActiveState = (newIndex) => {
        activeIndex = newIndex;
        cards.forEach((card, i) => {
            card.classList.remove("is-active", "is-prev", "is-next");

            if (i === newIndex) {
                card.classList.add("is-active");
                card.setAttribute("tabindex", "0");
            } else {
                card.setAttribute("tabindex", "-1");
                if (i === newIndex - 1) card.classList.add("is-prev");
                else if (i === newIndex + 1) card.classList.add("is-next");
            }

            if (i !== newIndex && card.dataset.flipped === "true") {
                card.dataset.flipped = "false";
                card.querySelector(".tl-gift-flip-back")?.setAttribute("aria-hidden", "true");
            }
        });
    };

    cards.forEach((card, i) => {
        const onTap = (e) => {
            if (Date.now() < carouselSuppressClickUntil) return;

            if (i !== activeIndex) return;

            const hasCaption = giftImageCaptions[i] && giftImageCaptions[i].trim().length > 0;
            if (!hasCaption) return;

            const willFlip = card.dataset.flipped !== "true";
            card.dataset.flipped = willFlip ? "true" : "false";
            card.querySelector(".tl-gift-flip-back")?.setAttribute("aria-hidden", willFlip ? "false" : "true");
        };

        const onKey = (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTap(e);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                const delta = e.key === "ArrowLeft" ? -1 : 1;
                const target = Math.max(0, Math.min(giftImages.length - 1, activeIndex + delta));
                if (target === activeIndex) return;
                const targetCard = document.querySelector(`.tl-gift-flip-card[data-index="${target}"]`);
                if (targetCard) {
                    targetCard.focus({ preventScroll: true });
                    targetCard.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest", inline: "center" });
                }
            }
        };

        card.addEventListener("click", onTap);
        card.addEventListener("keydown", onKey);
        cleanupFns.push(() => {
            card.removeEventListener("click", onTap);
            card.removeEventListener("keydown", onKey);
        });
    });

    const onScroll = () => { carouselSuppressClickUntil = Date.now() + 220; };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    cleanupFns.push(() => viewport.removeEventListener("scroll", onScroll));

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                const idx = parseInt(entry.target.dataset.index, 10);
                if (idx !== activeIndex) {
                    updateActiveState(idx);
                }
            }
        });
    }, { root: viewport, rootMargin: "0px -45% 0px -45%", threshold: 0 }); // Tightened rootMargin

    cards.forEach(card => observer.observe(card));
    cleanupFns.push(() => observer.disconnect());

    updateActiveState(0);
}

/* ────────────────────────────────────────────────────────────
   Videos — Cinematic Player
   ──────────────────────────────────────────────────────────── */
function bindVideos() {
    if (!giftVideos.length) return;
    const modal = document.getElementById("tlGiftVideoModal");
    const frame = document.getElementById("tlGiftCinematicFrame");
    const video = document.getElementById("tlGiftVideoEl");
    const closeBtn = document.getElementById("tlGiftVideoClose");
    const playBtn = document.getElementById("tlGiftVideoPlay");
    const bigPlayBtn = document.getElementById("tlGiftVideoBigPlay");
    const progressBar = document.getElementById("tlGiftVideoProgress");
    const progressFill = document.getElementById("tlGiftVideoProgressFill");
    const timeDisplay = document.getElementById("tlGiftVideoTime");
    const muteBtn = document.getElementById("tlGiftVideoMute");
    const volumeSlider = document.getElementById("tlGiftVideoVolume");
    const fullscreenBtn = document.getElementById("tlGiftVideoFullscreen");

    if (!modal || !video || !frame) return;

    audioManager.registerForeground(video);

    let lastFocused = null;
    let idleTimeout = null;

    const formatTime = (s) => {
        if (!Number.isFinite(s) || s < 0) return "0:00";
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, "0")}`;
    };

    const resetIdleTimer = () => {
        if (idleTimeout) clearTimeout(idleTimeout);
        frame.classList.remove("is-idle");
        if (!video.paused) {
            idleTimeout = setTimeout(() => {
                frame.classList.add("is-idle");
            }, 2500);
        }
    };

    const updatePlayState = () => {
        const isPaused = video.paused;
        playBtn.innerHTML = isPaused ? '<i class="fa-solid fa-play"></i>' : '<i class="fa-solid fa-pause"></i>';
        bigPlayBtn.innerHTML = isPaused ? '<i class="fa-solid fa-play"></i>' : '<i class="fa-solid fa-pause"></i>';

        if (isPaused) {
            bigPlayBtn.classList.remove("is-playing");
            frame.classList.remove("is-idle");
            if (idleTimeout) clearTimeout(idleTimeout);
        } else {
            bigPlayBtn.classList.add("is-playing");
            resetIdleTimer();
        }
    };

    const openVideo = (idx) => {
        const data = giftVideos[idx];
        if (!data) return;
        lastFocused = document.activeElement;
        video.src = data.url;
        video.volume = volumeSlider ? parseFloat(volumeSlider.value) : 1;
        video.muted = false;

        modal.classList.add("tl-gift-active");
        modal.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";

        video.play().catch(() => {});
        closeBtn?.focus({ preventScroll: true });
        updatePlayState();
    };

    const closeVideo = () => {
        try { video.pause(); video.removeAttribute("src"); video.load(); } catch {}
        modal.classList.remove("tl-gift-active");
        modal.setAttribute("aria-hidden", "true");
        document.body.style.overflow = "";

        if (idleTimeout) clearTimeout(idleTimeout);
        frame.classList.remove("is-idle");

        if (lastFocused && typeof lastFocused.focus === "function") {
            try { lastFocused.focus({ preventScroll: true }); } catch {}
        }
        lastFocused = null;
    };

    const togglePlay = () => {
        if (video.paused) video.play().catch(() => {});
        else video.pause();
    };

    const onTimeUpdate = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
            const pct = (video.currentTime / video.duration) * 100;
            progressFill.style.width = pct + "%";
        }
        timeDisplay.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
    };

    const onProgressClick = (e) => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        const rect = progressBar.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        video.currentTime = ratio * video.duration;
    };

    const onVolumeChange = () => {
        muteBtn.innerHTML = video.muted || video.volume === 0
            ? '<i class="fa-solid fa-volume-xmark"></i>'
            : '<i class="fa-solid fa-volume-high"></i>';
        if (volumeSlider && !video.muted) {
            volumeSlider.value = video.volume;
        }
    };

    const onMuteToggle = () => {
        video.muted = !video.muted;
        if (!video.muted && video.volume === 0) {
            video.volume = 1;
        }
    };

    const onVolumeInput = (e) => {
        video.volume = parseFloat(e.target.value);
        video.muted = video.volume === 0;
    };

    const onFullscreen = () => {
        if (!document.fullscreenElement) {
            if (frame.requestFullscreen) frame.requestFullscreen();
            else if (frame.webkitRequestFullscreen) frame.webkitRequestFullscreen();
        } else {
            if (document.exitFullscreen) document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
    };

    const tiles = document.querySelectorAll(".tl-gift-video-tile");
    tiles.forEach(tile => {
        const handler = () => openVideo(parseInt(tile.dataset.index, 10) || 0);
        tile.addEventListener("click", handler);
        cleanupFns.push(() => tile.removeEventListener("click", handler));
    });

    const onBackdrop = (e) => { if (e.target === modal) closeVideo(); };
    const onKey = (e) => {
        if (e.key === "Escape" && modal.classList.contains("tl-gift-active")) closeVideo();
    };

    closeBtn?.addEventListener("click", closeVideo);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);

    bigPlayBtn.addEventListener("click", togglePlay);
    playBtn.addEventListener("click", togglePlay);
    video.addEventListener("click", togglePlay);

    progressBar.addEventListener("click", onProgressClick);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("play", updatePlayState);
    video.addEventListener("pause", updatePlayState);

    muteBtn.addEventListener("click", onMuteToggle);
    volumeSlider?.addEventListener("input", onVolumeInput);
    video.addEventListener("volumechange", onVolumeChange);

    fullscreenBtn.addEventListener("click", onFullscreen);

    frame.addEventListener("mousemove", resetIdleTimer);
    frame.addEventListener("touchstart", resetIdleTimer, {passive: true});
    video.addEventListener("ended", () => {
        frame.classList.remove("is-idle");
        updatePlayState();
    });

    cleanupFns.push(() => {
        closeVideo();
        closeBtn?.removeEventListener("click", closeVideo);
        modal.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);

        bigPlayBtn.removeEventListener("click", togglePlay);
        playBtn.removeEventListener("click", togglePlay);
        video.removeEventListener("click", togglePlay);

        progressBar.removeEventListener("click", onProgressClick);
        video.removeEventListener("timeupdate", onTimeUpdate);
        video.removeEventListener("play", updatePlayState);
        video.removeEventListener("pause", updatePlayState);

        muteBtn.removeEventListener("click", onMuteToggle);
        volumeSlider?.removeEventListener("input", onVolumeInput);
        video.removeEventListener("volumechange", onVolumeChange);

        fullscreenBtn.removeEventListener("click", onFullscreen);
        frame.removeEventListener("mousemove", resetIdleTimer);
        frame.removeEventListener("touchstart", resetIdleTimer);

        audioManager.unregisterForeground(video);
    });
}

/* ────────────────────────────────────────────────────────────
   Music player (single track)
   ──────────────────────────────────────────────────────────── */
function bindMusicPlayer() {
    const audio = document.getElementById("tlGiftAudioEl");
    const btn = document.getElementById("tlGiftMusicBtn");
    const wave = document.getElementById("tlGiftMusicWave");
    if (!audio || !btn) return;

    audioManager.registerForeground(audio);

    const togglePlay = () => {
        if (audio.paused) {
            audio.play().catch(() => {});
        } else {
            audio.pause();
        }
    };

    const updateUI = () => {
        if (audio.paused) {
            btn.innerHTML = '<i class="fa-solid fa-play"></i>';
            btn.classList.remove("is-playing");
            wave?.classList.remove("is-playing");
        } else {
            btn.innerHTML = '<i class="fa-solid fa-pause"></i>';
            btn.classList.add("is-playing");
            wave?.classList.add("is-playing");
        }
    };

    btn.addEventListener("click", togglePlay);
    audio.addEventListener("play", updateUI);
    audio.addEventListener("pause", updateUI);
    audio.addEventListener("ended", updateUI);

    cleanupFns.push(() => {
        btn.removeEventListener("click", togglePlay);
        audio.removeEventListener("play", updateUI);
        audio.removeEventListener("pause", updateUI);
        audio.removeEventListener("ended", updateUI);
        audioManager.unregisterForeground(audio);
        try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch {}
    });
}

/* ────────────────────────────────────────────────────────────
   Section navigation
   ──────────────────────────────────────────────────────────── */
function bindSectionNav() {
    const nav = document.getElementById("tlGiftSectionNav");
    if (!nav) return;
    const dots = nav.querySelectorAll(".tl-gift-nav-dot");
    if (!dots.length) return;

    const onClick = (e) => {
        const btn = e.target.closest(".tl-gift-nav-dot");
        if (!btn) return;
        const index = Array.from(dots).indexOf(btn);
        window.dispatchEvent(new CustomEvent("tl-go-to-section", { detail: { index } }));
    };

    nav.addEventListener("click", onClick);
    cleanupFns.push(() => nav.removeEventListener("click", onClick));
}

/* ────────────────────────────────────────────────────────────
   Full-Screen Navigation (wheel + touch + dots)
   ──────────────────────────────────────────────────────────── */
function bindFullScreenNavigation() {
    const sections = Array.from(document.querySelectorAll(".tl-gift-section"));
    if (sections.length === 0) return;

    let currentIndex = 0;
    let isTransitioning = false;

    const goToSection = (index) => {
        if (index < 0 || index >= sections.length || isTransitioning || index === currentIndex) return;

        isTransitioning = true;
        const prevIndex = currentIndex;
        currentIndex = index;

        if (sections[prevIndex]?.id === "tl-gift-section-letter" && window.tlResetEnvelope) {
            window.tlResetEnvelope();
        }

        const videoModal = document.getElementById("tlGiftVideoModal");
        if (videoModal && videoModal.classList.contains("tl-gift-active")) {
            document.getElementById("tlGiftVideoClose")?.click();
        }

        sections.forEach((sec, i) => {
            sec.classList.remove("is-active", "is-prev", "is-next");
            if (i === index) {
                sec.classList.add("is-active");
                sec.scrollTop = 0;
            } else if (i < index) {
                sec.classList.add("is-prev");
            } else {
                sec.classList.add("is-next");
            }
        });

        document.querySelectorAll(".tl-gift-nav-dot").forEach((dot, i) => {
            dot.classList.toggle("is-active", i === index);
        });

        setTimeout(() => { isTransitioning = false; }, 850);
    };

    window.addEventListener("tl-go-to-section", (e) => goToSection(e.detail.index));

    // --- Desktop Wheel ---
    const onWheel = (e) => {
        if (isTransitioning) return;
        if (e.target.closest(".tl-gift-carousel-viewport, .tl-gift-video-modal, .tl-gift-playlist")) return;

        const activeSection = sections[currentIndex];
        const isScrollable = activeSection.scrollHeight > activeSection.clientHeight;

        if (isScrollable) {
            const isAtBottom = activeSection.scrollTop + activeSection.clientHeight >= activeSection.scrollHeight - 10;
            const isAtTop = activeSection.scrollTop <= 10;
            if ((e.deltaY > 0 && !isAtBottom) || (e.deltaY < 0 && !isAtTop)) return;
        }

        e.preventDefault();
        if (e.deltaY > 30) goToSection(currentIndex + 1);
        else if (e.deltaY < -30) goToSection(currentIndex - 1);
    };

    // --- Mobile Touch ---
    let touchStartY = 0;
    let touchStartX = 0;

    const onTouchStart = (e) => {
        touchStartY = e.touches[0].clientY;
        touchStartX = e.touches[0].clientX;
    };

    const onTouchMove = (e) => {
        if (isTransitioning) {
            e.preventDefault();
            return;
        }
        // تجاهل السحب داخل العناصر التفاعلية
        if (e.target.closest(".tl-gift-carousel-viewport, .tl-gift-video-modal, .tl-gift-playlist")) return;

        const deltaY = touchStartY - e.touches[0].clientY;
        const deltaX = touchStartX - e.touches[0].clientX;

        // إذا كانت الحركة عمودية ومقصودة، امنع تمرير الشاشة الافتراضي
        if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 20) {
            e.preventDefault();
        }
    };

    const onTouchEnd = (e) => {
        if (isTransitioning) return;
        if (e.target.closest(".tl-gift-carousel-viewport, .tl-gift-video-modal, .tl-gift-playlist")) return;

        const deltaY = touchStartY - e.changedTouches[0].clientY;
        const deltaX = touchStartX - e.changedTouches[0].clientX;

        if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 60) {
            const activeSection = sections[currentIndex];
            const isScrollable = activeSection.scrollHeight > activeSection.clientHeight;

            if (isScrollable) {
                const isAtBottom = activeSection.scrollTop + activeSection.clientHeight >= activeSection.scrollHeight - 10;
                const isAtTop = activeSection.scrollTop <= 10;
                if ((deltaY > 0 && !isAtBottom) || (deltaY < 0 && !isAtTop)) return;
            }

            if (deltaY > 0) goToSection(currentIndex + 1); // سحب لأعلى = القسم التالي
            else goToSection(currentIndex - 1); // سحب لأسفل = القسم السابق
        }
    };

    const contentEl = document.getElementById("tlGiftContent");
    contentEl.addEventListener("wheel", onWheel, { passive: false });
    contentEl.addEventListener("touchstart", onTouchStart, { passive: true });
    contentEl.addEventListener("touchmove", onTouchMove, { passive: false });
    contentEl.addEventListener("touchend", onTouchEnd, { passive: true });

    cleanupFns.push(() => {
        contentEl.removeEventListener("wheel", onWheel);
        contentEl.removeEventListener("touchstart", onTouchStart);
        contentEl.removeEventListener("touchmove", onTouchMove);
        contentEl.removeEventListener("touchend", onTouchEnd);
        window.removeEventListener("tl-go-to-section", goToSection);
    });

    goToSection(0);
}

/* ────────────────────────────────────────────────────────────
   Scroll reveals (legacy — kept for backwards compat)
   ──────────────────────────────────────────────────────────── */
function setupScrollReveal() {
    if (reduceMotion() || typeof IntersectionObserver === "undefined") {
        document.querySelectorAll(".tl-gift-section").forEach(s => s.classList.add("tl-gift-revealed"));
        return;
    }
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add("tl-gift-revealed");
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    document.querySelectorAll(".tl-gift-section").forEach(s => observer.observe(s));
    cleanupFns.push(() => observer.disconnect());
}
