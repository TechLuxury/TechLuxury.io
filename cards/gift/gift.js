// ============================================================
// 🎁 Gift Card — Interactive Digital Gift Experience
// Self-contained (no external media-controller dependency)
// Isolated (.tl-gift-*) — does not affect other card types.
// ============================================================

import {
    state, dom, CARD_TYPES,
    escapeHtml, hideLoading,
    loadEncryptedImage, loadEncryptedVideo,
    openLightbox,
    startEffect
} from "../../js/card-shared.js";

import { decryptText } from "../../js/encryption.js";

// ──────────────────────────────────────────────────────────
// 🎛️ Audio Manager (inline — no extra file needed)
// Ensures only one audio source plays at a time.
// ──────────────────────────────────────────────────────────
const audioManager = (() => {
    let bgEl = null;
    let bgWasPlaying = false;
    let bgUserPaused = false;
    const foregrounds = new Set();

    return {
        registerBackground(el) {
            if (el) bgEl = el;
        },

        async playBackground() {
            if (!bgEl) return false;
            try {
                if (typeof bgEl.volume !== "number") bgEl.volume = 0.5;
                await bgEl.play();
                return true;
            } catch {
                return false;
            }
        },

        toggleBackground() {
            if (!bgEl) return;
            if (bgEl.paused) {
                bgUserPaused = false;
                bgEl.play().catch(() => {});
            } else {
                bgUserPaused = true;
                bgEl.pause();
            }
        },

        registerForeground(el) {
            if (!el || foregrounds.has(el)) return;
            foregrounds.add(el);

            el._tlOnPlay = () => {
                for (const other of foregrounds) {
                    if (other !== el && !other.paused) {
                        try { other.pause(); } catch {}
                    }
                }
                if (bgEl && !bgEl.paused) {
                    bgWasPlaying = true;
                    bgEl.pause();
                }
            };

            el._tlOnStop = () => {
                setTimeout(() => {
                    if (el._tlSwitching) return;
                    const anyPlaying = Array.from(foregrounds).some(
                        f => f !== el && !f.paused && !f.ended
                    );
                    if (anyPlaying) return;
                    if (bgEl && bgWasPlaying && !bgUserPaused) {
                        bgEl.play().catch(() => {});
                    }
                    bgWasPlaying = false;
                }, 120);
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
            bgEl = null;
            bgWasPlaying = false;
            bgUserPaused = false;
        }
    };
})();

// ──────────────────────────────────────────────────────────
// Local state
// ──────────────────────────────────────────────────────────
let giftImages = [];
let giftImageCaptions = [];
let giftVideos = [];
let audioTracks = [];
let bgMusicUrl = null;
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

// علم مشترك بين الكاروسيل والبطاقات لتفادي تعارض السحب مع النقر
let carouselSuppressClickUntil = 0;

const reduceMotion = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ──────────────────────────────────────────────────────────
// Public entry
// ──────────────────────────────────────────────────────────
export async function render(card, cardId, key) {
    state.currentCard = card;
    if (key) state.currentEncryptionKey = key;

    hideLoading();
    cleanupPrevious();

    const typeInfo = CARD_TYPES.gift;
    document.documentElement.style.setProperty("--accent", typeInfo.color);

    // ── Message ──
    let messageText = "";
    if (typeof card.message === "string") {
        messageText = card.message;
    } else if (card.message?.ciphertext && state.currentEncryptionKey) {
        try {
            messageText = await decryptText(
                card.message.ciphertext,
                card.message.iv,
                state.currentEncryptionKey
            );
        } catch {
            messageText = "⚠️ تعذّر فك تشفير الرسالة";
        }
    }

    // ── Images (parallel) ──
    const imageSrc = Array.isArray(card.images) ? card.images : [];
    const imageResults = await Promise.all(
        imageSrc.map(img =>
            loadEncryptedImage(img, state.currentEncryptionKey).catch(() => null)
        )
    );
    giftImages = [];
    giftImageCaptions = [];
    imageResults.forEach((url, i) => {
        if (!url) return;
        giftImages.push(url);
        const raw = imageSrc[i];
        let caption = "";
        if (raw && typeof raw === "object") {
            caption = raw.caption || raw.message || "";
        }
        if (!caption) {
            const idx = giftImages.length - 1;
            caption = DEFAULT_CAPTIONS[idx % DEFAULT_CAPTIONS.length];
        }
        giftImageCaptions.push(caption);
    });

    // ── Videos: new array (card.videos) + legacy single (card.video) ──
    const videoSrc = (Array.isArray(card.videos) && card.videos.length)
        ? card.videos
        : (card.video ? [card.video] : []);

    const videoResults = await Promise.all(
        videoSrc.map(async (v, i) => {
            const url = await loadEncryptedVideo(v, state.currentEncryptionKey).catch(() => null);
            if (!url) return null;
            return {
                url,
                title: (typeof v === "object" && v && v.title) || `فيديو ${i + 1}`
            };
        })
    );
    giftVideos = videoResults.filter(Boolean);

    // ── Audio tracks (optional new field card.audioTracks) ──
    const audioSrc = Array.isArray(card.audioTracks) ? card.audioTracks : [];
    const audioResults = await Promise.all(
        audioSrc.map(async (a, i) => {
            if (!a) return null;
            const url = await loadEncryptedVideo(a, state.currentEncryptionKey).catch(() => null);
            if (!url) return null;

            let cover = null;
            if (typeof a === "object" && a.cover) {
                cover = await loadEncryptedImage(a.cover, state.currentEncryptionKey).catch(() => null);
            }

            return {
                url,
                title: (typeof a === "object" && a && a.title) || `مقطع ${i + 1}`,
                artist: (typeof a === "object" && a && a.artist) || "",
                cover
            };
        })
    );
    audioTracks = audioResults.filter(Boolean);

    // ── Background music (public URL, legacy field) ──
    bgMusicUrl = (typeof card.bgMusicUrl === "string" && card.bgMusicUrl)
        ? card.bgMusicUrl : null;

    startEffect("hearts", typeInfo.color);

    // ── Render ──
    dom.viewContainer.innerHTML = buildGiftHtml(card, messageText);

    // ── Bindings ──
    bindOpenExperience();
    bindBgMusic();
    bindGallery();
    bindVideos();
    bindAudioList();
    setupScrollReveal();

    document.title = card.title || "🎁 هدية خاصة";
}

// ──────────────────────────────────────────────────────────
// Cleanup
// ──────────────────────────────────────────────────────────
function cleanupPrevious() {
    cleanupFns.forEach(fn => { try { fn(); } catch {} });
    cleanupFns = [];
    audioManager.destroy();
    document.body.style.overflow = "";
    giftImages = [];
    giftImageCaptions = [];
    carouselSuppressClickUntil = 0;
    giftVideos = [];
    audioTracks = [];
    bgMusicUrl = null;
    opened = false;
}

// ──────────────────────────────────────────────────────────
// HTML builders
// ──────────────────────────────────────────────────────────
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
                    <i class="fa-solid fa-wand-magic-sparkles"></i>
                    افتح الهدية
                </button>
            </div>
        </section>

        <div class="tl-gift-content" id="tlGiftContent" aria-hidden="true">
            ${message ? buildMessage(message) : ""}
            ${giftImages.length ? buildGallery() : ""}
            ${giftVideos.length ? buildVideos() : ""}
            ${audioTracks.length ? buildAudioList() : ""}
            ${buildFooter()}
        </div>

        ${bgMusicUrl ? buildBgMusicUi() : ""}
        ${buildVideoModal()}
    </div>`;
}

function buildMessage(message) {
    return `
    <section class="tl-gift-section">
        <div class="tl-gift-section-head">
            <h3 class="tl-gift-section-title">
                <i class="fa-solid fa-envelope-open-text"></i> رسالة خاصة
            </h3>
        </div>
        <div class="tl-gift-message-card">
            <div class="tl-gift-message-inner">
                <span class="tl-gift-message-icon">💌</span>
                <p class="tl-gift-message-text">${escapeHtml(message)}</p>
            </div>
        </div>
    </section>`;
}

function buildGallery() {
    const n = giftImages.length;

    const cards = giftImages.map((url, i) => `
        <article class="tl-gift-flip-card${i === 0 ? " is-active" : ""}"
                 data-index="${i}"
                 data-flipped="false"
                 tabindex="${i === 0 ? "0" : "-1"}"
                 role="button"
                 aria-pressed="false"
                 aria-label="صورة ${i + 1} من ${n} — اضغط لعرض الذكرى">
            <div class="tl-gift-flip-inner">
                <div class="tl-gift-flip-face tl-gift-flip-front">
                    <img src="${url}" alt="صورة ${i + 1}"
                         loading="${i < 3 ? "eager" : "lazy"}"
                         draggable="false">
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
    `).join("");

    return `
    <section class="tl-gift-section tl-gift-section--gallery">
        <div class="tl-gift-carousel${n > 1 ? "" : " is-single"}" id="tlGiftCarousel">
            <div class="tl-gift-carousel-viewport" id="tlGiftCarouselViewport">
                <div class="tl-gift-carousel-track" id="tlGiftCarouselTrack">
                    ${cards}
                </div>
            </div>
        </div>
    </section>`;
}

function buildVideos() {
    return `
    <section class="tl-gift-section">
        <div class="tl-gift-section-head">
            <h3 class="tl-gift-section-title">
                <i class="fa-solid fa-video"></i> الفيديوهات (${giftVideos.length})
            </h3>
        </div>
        <div class="tl-gift-videos-grid">
            ${giftVideos.map((v, i) => `
                <button type="button" class="tl-gift-video-tile" data-index="${i}" style="--i:${i}">
                    <video class="tl-gift-video-thumb"
                           src="${v.url}#t=0.1"
                           preload="metadata" muted playsinline
                           aria-hidden="true"></video>
                    <span class="tl-gift-video-scrim" aria-hidden="true"></span>
                    <span class="tl-gift-video-play" aria-hidden="true">
                        <i class="fa-solid fa-play"></i>
                    </span>
                    <span class="tl-gift-video-title">${escapeHtml(v.title)}</span>
                </button>
            `).join("")}
        </div>
    </section>`;
}

function buildAudioList() {
    return `
    <section class="tl-gift-section">
        <div class="tl-gift-section-head">
            <h3 class="tl-gift-section-title">
                <i class="fa-solid fa-music"></i> قائمة التشغيل (${audioTracks.length})
            </h3>
        </div>
        <div class="tl-gift-playlist">
            <div class="tl-gift-playlist-controls">
                <button type="button" class="tl-gift-ctrl" data-audio-ctrl="prev" aria-label="السابق">
                    <i class="fa-solid fa-backward-step"></i>
                </button>
                <button type="button" class="tl-gift-ctrl tl-gift-ctrl-play" data-audio-ctrl="play" aria-label="تشغيل">
                    <i class="fa-solid fa-play"></i>
                </button>
                <button type="button" class="tl-gift-ctrl" data-audio-ctrl="next" aria-label="التالي">
                    <i class="fa-solid fa-forward-step"></i>
                </button>
                <div class="tl-gift-playlist-progress">
                    <div class="tl-gift-playlist-bar" id="tlGiftAudioBar">
                        <div class="tl-gift-playlist-fill" id="tlGiftAudioFill"></div>
                    </div>
                    <div class="tl-gift-playlist-times">
                        <span id="tlGiftAudioCurrent">0:00</span>
                        <span id="tlGiftAudioDuration">0:00</span>
                    </div>
                </div>
            </div>
            <ul class="tl-gift-playlist-items">
                ${audioTracks.map((t, i) => `
                    <li class="tl-gift-playlist-item" data-index="${i}" role="button" tabindex="0">
                        <span class="tl-gift-track-cover">
                            ${t.cover
                                ? `<img src="${t.cover}" alt="">`
                                : `<i class="fa-solid fa-music"></i>`}
                        </span>
                        <span class="tl-gift-track-meta">
                            <span class="tl-gift-track-title">${escapeHtml(t.title)}</span>
                            ${t.artist ? `<span class="tl-gift-track-artist">${escapeHtml(t.artist)}</span>` : ""}
                        </span>
                        <span class="tl-gift-track-play"><i class="fa-solid fa-play"></i></span>
                    </li>
                `).join("")}
            </ul>
            <audio id="tlGiftAudioEl" preload="metadata" playsinline></audio>
        </div>
    </section>`;
}

function buildFooter() {
    return `
    <section class="tl-gift-section tl-gift-footer">
        <div class="tl-gift-footer-inner">
            <span class="tl-gift-footer-heart">♥</span>
            <span class="tl-gift-footer-text">من أجلك، بكل الحب</span>
        </div>
    </section>`;
}

function buildBgMusicUi() {
    return `
    <div class="tl-gift-bgmusic" id="tlGiftBgMusic" aria-live="polite">
        <audio id="tlGiftBgAudio" loop preload="auto"></audio>
        <div class="tl-gift-bgmusic-bar">
            <button type="button" class="tl-gift-bgmusic-btn" id="tlGiftBgToggle"
                    aria-label="تشغيل/إيقاف موسيقى الخلفية" aria-pressed="false">
                <i class="fa-solid fa-music"></i>
                <span class="tl-gift-bgmusic-pulse" aria-hidden="true"></span>
            </button>
            <button type="button" class="tl-gift-bgmusic-expand" id="tlGiftBgExpand"
                    aria-label="لوحة التحكم بالموسيقى" aria-expanded="false">
                <i class="fa-solid fa-sliders"></i>
            </button>
        </div>
        <div class="tl-gift-bgmusic-panel" id="tlGiftBgPanel">
            <span class="tl-gift-bgmusic-label">موسيقى خلفية</span>
            <input type="range" class="tl-gift-bgmusic-vol" id="tlGiftBgVolume"
                   min="0" max="1" step="0.01" value="0.5" aria-label="مستوى الصوت">
        </div>
    </div>`;
}

function buildVideoModal() {
    return `
    <div class="tl-gift-video-modal" id="tlGiftVideoModal" aria-hidden="true">
        <div class="tl-gift-video-modal-inner">
            <button type="button" class="tl-gift-video-modal-close" id="tlGiftVideoClose" aria-label="إغلاق">
                <i class="fa-solid fa-xmark"></i>
            </button>
            <video id="tlGiftVideoEl" controls playsinline preload="metadata"></video>
        </div>
    </div>`;
}

// ──────────────────────────────────────────────────────────
// Open experience
// ──────────────────────────────────────────────────────────
function bindOpenExperience() {
    const box = document.getElementById("tlGiftBox");
    const btn = document.getElementById("tlGiftOpenBtn");
    const cardEl = document.querySelector(".tl-gift-card");
    const content = document.getElementById("tlGiftContent");
    const stage = document.getElementById("tlGiftBoxStage");
    if (!box || !cardEl || !content) return;

    const openGift = async () => {
        if (opened) return;
        opened = true;

        cardEl.dataset.giftOpened = "true";
        content.setAttribute("aria-hidden", "false");

        if (!reduceMotion()) spawnHeartsBurst(stage || cardEl);

        await tryStartBgMusic();

        // Stagger-reveal sections currently near viewport
        const sections = content.querySelectorAll(".tl-gift-section");
        sections.forEach((s, i) => {
            if (s.getBoundingClientRect().top < window.innerHeight + 120) {
                setTimeout(() => s.classList.add("tl-gift-revealed"), 120 + i * 90);
            }
        });

        setTimeout(() => {
            content.scrollIntoView({
                behavior: reduceMotion() ? "auto" : "smooth",
                block: "start"
            });
        }, 500);
    };

    box.addEventListener("click", openGift);
    btn?.addEventListener("click", openGift);

    cleanupFns.push(() => {
        box.removeEventListener("click", openGift);
        btn?.removeEventListener("click", openGift);
    });
}

function spawnHeartsBurst(container) {
    for (let i = 0; i < 14; i++) {
        setTimeout(() => {
            const h = document.createElement("span");
            h.className = "tl-gift-heart-float";
            h.textContent = "❤";
            h.style.left = (20 + Math.random() * 60) + "%";
            h.style.setProperty("--drift", (Math.random() * 140 - 70) + "px");
            h.style.animationDuration = (2 + Math.random() * 1.4) + "s";
            h.style.fontSize = (14 + Math.random() * 14) + "px";
            container.appendChild(h);
            setTimeout(() => h.remove(), 4200);
        }, i * 60);
    }
}

// ──────────────────────────────────────────────────────────
// Background music
// ──────────────────────────────────────────────────────────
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

    const onToggle = () => {
        audioManager.toggleBackground();
        updateBgMusicUi(!audio.paused);
    };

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
        try {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        } catch {}
    });
}

function updateBgMusicUi(isPlaying) {
    const wrapper = document.getElementById("tlGiftBgMusic");
    const toggle = document.getElementById("tlGiftBgToggle");
    if (!wrapper) return;
    wrapper.classList.toggle("tl-gift-bgmusic--playing", !!isPlaying);
    toggle?.setAttribute("aria-pressed", isPlaying ? "true" : "false");
}

// ──────────────────────────────────────────────────────────
// Gallery & Carousel
// ──────────────────────────────────────────────────────────
function bindGallery() {
    if (!giftImages.length) return;

    const carouselCtl = setupCarousel();
    if (carouselCtl) cleanupFns.push(() => carouselCtl.destroy());

    const cards = document.querySelectorAll(".tl-gift-flip-card");
    cards.forEach((card) => {
        const onTap = () => {
            if (Date.now() < carouselSuppressClickUntil) return;
            if (!card.classList.contains("is-active")) return;

            const willFlip = card.dataset.flipped !== "true";
            card.dataset.flipped = willFlip ? "true" : "false";
            card.setAttribute("aria-pressed", willFlip ? "true" : "false");
            card.querySelector(".tl-gift-flip-back")
                ?.setAttribute("aria-hidden", willFlip ? "false" : "true");
        };

        const onKey = (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTap();
            }
        };

        card.addEventListener("click", onTap);
        card.addEventListener("keydown", onKey);

        cleanupFns.push(() => {
            card.removeEventListener("click", onTap);
            card.removeEventListener("keydown", onKey);
        });
    });
}

function setupCarousel() {
    const viewport = document.getElementById("tlGiftCarouselViewport");
    const track = document.getElementById("tlGiftCarouselTrack");
    if (!viewport || !track) return null;

    const cards = Array.from(track.querySelectorAll(".tl-gift-flip-card"));
    if (!cards.length) return null;

    const isSingle = cards.length === 1;

    let activeIndex = 0;
    let cardWidth = 0;
    let step = 0;
    let centerOffset = 0;
    let ready = false;

    // ── Measure ───────────────────────────────────────────
    function measure() {
        const rect = viewport.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;

        const r0 = cards[0].getBoundingClientRect();
        if (r0.width === 0) return false;

        cardWidth = r0.width;

        if (cards[1]) {
            const r1 = cards[1].getBoundingClientRect();
            step = Math.abs(r1.left - r0.left);
        } else {
            step = cardWidth;
        }

        centerOffset = (rect.width - cardWidth) / 2;
        return true;
    }

    function applyTransform(immediate) {
        const target = centerOffset - activeIndex * step;
        if (immediate) {
            track.style.transition = "none";
            track.style.transform = `translate3d(${target}px, 0, 0)`;
            requestAnimationFrame(() => { track.style.transition = ""; });
        } else {
            track.style.transform = `translate3d(${target}px, 0, 0)`;
        }
    }

    function updateUI() {
        cards.forEach((c, i) => {
            const active = i === activeIndex;
            c.classList.toggle("is-active", active);
            c.classList.toggle("is-adjacent", Math.abs(i - activeIndex) === 1);
            c.setAttribute("tabindex", active ? "0" : "-1");
        });
    }

    function goTo(index, immediate = false) {
        const clamped = Math.max(0, Math.min(cards.length - 1, index));
        if (clamped === activeIndex && ready) return;

        // إعادة كل البطاقات إلى الوجه الأمامي عند الانتقال
        cards.forEach((c) => {
            c.dataset.flipped = "false";
            c.setAttribute("aria-pressed", "false");
            c.querySelector(".tl-gift-flip-back")?.setAttribute("aria-hidden", "true");
        });

        activeIndex = clamped;
        updateUI();
        applyTransform(immediate);
    }

    function tryInit() {
        if (!measure()) return;
        ready = true;
        applyTransform(true);
        updateUI();
        track.classList.add("is-ready");
    }

    // ── Drag / Swipe (Pointer Events) ─────────────────────
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let startTranslate = 0;
    let pointerId = null;

    function readTranslate() {
        const m = getComputedStyle(track).transform;
        if (!m || m === "none") return 0;
        const m3 = m.match(/matrix3d\(([^)]+)\)/);
        if (m3) return parseFloat(m3[1].split(",")[12]);
        const m2 = m.match(/matrix\(([^)]+)\)/);
        if (m2) return parseFloat(m2[1].split(",")[4]);
        return 0;
    }

    function onPointerDown(e) {
        if (isSingle || !ready) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.isPrimary === false) return;

        dragging = true;
        moved = false;
        pointerId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        startTime = Date.now();
        startTranslate = readTranslate();
        track.classList.add("is-dragging");
    }

    function onPointerMove(e) {
        if (!dragging) return;
        if (pointerId !== null && e.pointerId !== pointerId) return;

        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        // إن كان الاتجاه رأسياً في البداية → اترك تمرير الصفحة
        if (!moved && Math.abs(dy) > Math.abs(dx) * 1.4 && Math.abs(dy) > 10) {
            dragging = false;
            pointerId = null;
            track.classList.remove("is-dragging");
            track.style.transition = "";
            applyTransform(false);
            return;
        }

        if (!moved && Math.abs(dx) > 6) moved = true;

        if (moved) {
            track.style.transition = "none";
            track.style.transform = `translate3d(${startTranslate + dx}px, 0, 0)`;
        }
    }

    function onPointerUp(e) {
        if (!dragging) return;
        if (pointerId !== null && e.pointerId !== pointerId) return;

        const wasMoved = moved;
        const dx = e.clientX - startX;
        const elapsed = Math.max(1, Date.now() - startTime);

        dragging = false;
        moved = false;
        pointerId = null;
        track.classList.remove("is-dragging");
        track.style.transition = "";

        if (!wasMoved) {
            // نقرة بسيطة → اترك click handler يقلب البطاقة
            return;
        }

        // كان سحباً → منع click التالي
        carouselSuppressClickUntil = Date.now() + 220;

        const velocity = Math.abs(dx) / elapsed; // px / ms
        const threshold = Math.max(50, cardWidth * 0.16);
        const strongEnough = Math.abs(dx) > threshold || velocity > 0.45;

        let targetIndex = activeIndex;
        if (strongEnough) {
            // سحب يمين (dx>0) = السابق | سحب يسار (dx<0) = التالي
            targetIndex += dx > 0 ? -1 : 1;
        }
        targetIndex = Math.max(0, Math.min(cards.length - 1, targetIndex));
        goTo(targetIndex);
    }

    function onPointerCancel(e) {
        if (!dragging) return;
        if (pointerId !== null && e.pointerId !== pointerId) return;
        dragging = false;
        moved = false;
        pointerId = null;
        track.classList.remove("is-dragging");
        track.style.transition = "";
        applyTransform(false);
    }

    if (!isSingle) {
        viewport.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", onPointerUp);
        document.addEventListener("pointercancel", onPointerCancel);
    }

    // ── Resize & init ─────────────────────────────────────
    function onResize() {
        if (!measure()) return;
        ready = true;
        applyTransform(true);
    }
    window.addEventListener("resize", onResize);

    const ro = new ResizeObserver(() => {
        const r = viewport.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
            if (!ready) tryInit();
            else { measure(); applyTransform(true); }
        }
    });
    ro.observe(viewport);

    requestAnimationFrame(tryInit);

    return {
        goTo,
        destroy: () => {
            viewport.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("pointerup", onPointerUp);
            document.removeEventListener("pointercancel", onPointerCancel);
            window.removeEventListener("resize", onResize);
            ro.disconnect();
        }
    };
}

// ──────────────────────────────────────────────────────────
// Video modal player
// ──────────────────────────────────────────────────────────
function bindVideos() {
    if (!giftVideos.length) return;
    const modal = document.getElementById("tlGiftVideoModal");
    const video = document.getElementById("tlGiftVideoEl");
    const closeBtn = document.getElementById("tlGiftVideoClose");
    if (!modal || !video) return;

    audioManager.registerForeground(video);

    const openVideo = (idx) => {
        const data = giftVideos[idx];
        if (!data) return;
        video.src = data.url;
        modal.classList.add("tl-gift-active");
        modal.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";
        video.play().catch(() => {});
    };

    const closeVideo = () => {
        try {
            video.pause();
            video.removeAttribute("src");
            video.load();
        } catch {}
        modal.classList.remove("tl-gift-active");
        modal.setAttribute("aria-hidden", "true");
        document.body.style.overflow = "";
    };

    const tiles = document.querySelectorAll(".tl-gift-video-tile");
    tiles.forEach(tile => {
        const handler = () => openVideo(parseInt(tile.dataset.index, 10) || 0);
        tile.addEventListener("click", handler);
        cleanupFns.push(() => tile.removeEventListener("click", handler));
    });

    const onBackdrop = (e) => { if (e.target === modal) closeVideo(); };
    const onKey = (e) => { if (e.key === "Escape" && modal.classList.contains("tl-gift-active")) closeVideo(); };

    closeBtn?.addEventListener("click", closeVideo);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);

    cleanupFns.push(() => {
        closeVideo();
        closeBtn?.removeEventListener("click", closeVideo);
        modal.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        audioManager.unregisterForeground(video);
    });
}

// ──────────────────────────────────────────────────────────
// Audio playlist
// ──────────────────────────────────────────────────────────
function bindAudioList() {
    if (!audioTracks.length) return;

    const audio = document.getElementById("tlGiftAudioEl");
    const items = document.querySelectorAll(".tl-gift-playlist-item");
    const playBtn = document.querySelector('[data-audio-ctrl="play"]');
    const prevBtn = document.querySelector('[data-audio-ctrl="prev"]');
    const nextBtn = document.querySelector('[data-audio-ctrl="next"]');
    const bar = document.getElementById("tlGiftAudioBar");
    const fill = document.getElementById("tlGiftAudioFill");
    const curEl = document.getElementById("tlGiftAudioCurrent");
    const durEl = document.getElementById("tlGiftAudioDuration");
    if (!audio) return;

    let currentIndex = -1;

    const fmt = (s) => {
        if (!Number.isFinite(s) || s < 0) return "0:00";
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, "0")}`;
    };

    const setActive = (idx) => {
        currentIndex = idx;
        items.forEach((el, i) => el.classList.toggle("tl-gift-track-active", i === idx));
    };

    const updatePlayIcon = () => {
        if (!playBtn) return;
        playBtn.innerHTML = audio.paused
            ? '<i class="fa-solid fa-play"></i>'
            : '<i class="fa-solid fa-pause"></i>';
    };

    const loadTrack = async (idx, autoplay = true) => {
        if (idx < 0) idx = audioTracks.length - 1;
        if (idx >= audioTracks.length) idx = 0;
        const track = audioTracks[idx];
        if (!track) return;

        audio._tlSwitching = true;
        audio.src = track.url;
        setActive(idx);

        if (autoplay) {
            try { await audio.play(); } catch {}
        }
        setTimeout(() => { audio._tlSwitching = false; }, 300);
    };

    audioManager.registerForeground(audio);

    const onTimeUpdate = () => {
        if (fill && Number.isFinite(audio.duration) && audio.duration > 0) {
            fill.style.width = ((audio.currentTime / audio.duration) * 100) + "%";
        }
        if (curEl) curEl.textContent = fmt(audio.currentTime);
    };
    const onLoadedMeta = () => {
        if (durEl) durEl.textContent = fmt(audio.duration);
    };
    const onPlay = updatePlayIcon;
    const onPause = updatePlayIcon;
    const onEnded = () => {
        if (currentIndex < audioTracks.length - 1) {
            audio._tlSwitching = true;
            loadTrack(currentIndex + 1, true);
        }
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("loadedmetadata", onLoadedMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);

    const onPlayClick = () => {
        if (currentIndex === -1 && audioTracks.length) {
            loadTrack(0, true);
            return;
        }
        if (audio.paused) audio.play().catch(() => {});
        else audio.pause();
    };
    const onPrevClick = () => loadTrack(currentIndex <= 0 ? audioTracks.length - 1 : currentIndex - 1, true);
    const onNextClick = () => loadTrack(currentIndex >= audioTracks.length - 1 ? 0 : currentIndex + 1, true);

    playBtn?.addEventListener("click", onPlayClick);
    prevBtn?.addEventListener("click", onPrevClick);
    nextBtn?.addEventListener("click", onNextClick);

    const onSeek = (e) => {
        if (!bar || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const rect = bar.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        audio.currentTime = ratio * audio.duration;
    };
    bar?.addEventListener("click", onSeek);

    items.forEach((item, idx) => {
        const onItemSelect = () => {
            if (currentIndex === idx && !audio.paused) {
                audio.pause();
            } else {
                loadTrack(idx, true);
            }
        };
        const onItemKey = (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onItemSelect();
            }
        };
        item.addEventListener("click", onItemSelect);
        item.addEventListener("keydown", onItemKey);
        cleanupFns.push(() => {
            item.removeEventListener("click", onItemSelect);
            item.removeEventListener("keydown", onItemKey);
        });
    });

    cleanupFns.push(() => {
        audio.removeEventListener("timeupdate", onTimeUpdate);
        audio.removeEventListener("loadedmetadata", onLoadedMeta);
        audio.removeEventListener("play", onPlay);
        audio.removeEventListener("pause", onPause);
        audio.removeEventListener("ended", onEnded);
        playBtn?.removeEventListener("click", onPlayClick);
        prevBtn?.removeEventListener("click", onPrevClick);
        nextBtn?.removeEventListener("click", onNextClick);
        bar?.removeEventListener("click", onSeek);
        audioManager.unregisterForeground(audio);
        try {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        } catch {}
    });
}

// ──────────────────────────────────────────────────────────
// Scroll reveal
// ──────────────────────────────────────────────────────────
function setupScrollReveal() {
    if (reduceMotion() || typeof IntersectionObserver === "undefined") {
        document.querySelectorAll(".tl-gift-section").forEach(s => s.classList.add("tl-gift-revealed"));
        return;
    }

    const observer = new IntersectionObserver(
        (entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("tl-gift-revealed");
                    observer.unobserve(entry.target);
                }
            });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    document.querySelectorAll(".tl-gift-section").forEach(s => observer.observe(s));

    cleanupFns.push(() => observer.disconnect());
}
