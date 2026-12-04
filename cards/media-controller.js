// ============================================================
// 🎛️ TechLuxury — Media Controller (Audio Manager)
// Ensures only one audio source plays at a time on the Gift page.
// Isolated — does not touch card-shared.js or encryption.
// ============================================================

class AudioManager {
    constructor() {
        this._bg = null;              // background music element
        this._bgWasPlaying = false;   // bg was playing right before foreground started
        this._bgUserPaused = false;   // user explicitly paused bg via our UI
        this._foregrounds = new Set();
    }

    // ── Background music ────────────────────────────────────
    registerBackground(el) {
        if (!el) return;
        this._bg = el;
    }

    async playBackground() {
        if (!this._bg) return false;
        try {
            if (typeof this._bg.volume !== "number") this._bg.volume = 0.5;
            await this._bg.play();
            return true;
        } catch {
            return false;
        }
    }

    toggleBackground() {
        if (!this._bg) return;
        if (this._bg.paused) {
            this._bgUserPaused = false;
            this._bg.play().catch(() => {});
        } else {
            this._bgUserPaused = true;
            this._bg.pause();
        }
    }

    isBackgroundPlaying() {
        return !!this._bg && !this._bg.paused;
    }

    // ── Foreground media (videos + audio tracks) ────────────
    registerForeground(el) {
        if (!el || this._foregrounds.has(el)) return;
        this._foregrounds.add(el);

        const onPlay = () => {
            // Pause any other foreground
            for (const other of this._foregrounds) {
                if (other !== el && !other.paused) {
                    try { other.pause(); } catch {}
                }
            }
            // Pause background if it was playing
            if (this._bg && !this._bg.paused) {
                this._bgWasPlaying = true;
                this._bg.pause();
            }
        };

        const onStop = () => {
            // Small delay lets a subsequent play() (track switch) win the race
            setTimeout(() => {
                if (el._tlSwitching) return;
                const anyPlaying = Array.from(this._foregrounds).some(
                    f => f !== el && !f.paused && !f.ended
                );
                if (anyPlaying) return;
                if (this._bg && this._bgWasPlaying && !this._bgUserPaused) {
                    this._bg.play().catch(() => {});
                }
                this._bgWasPlaying = false;
            }, 120);
        };

        el._tlOnPlay = onPlay;
        el._tlOnStop = onStop;
        el.addEventListener("play", onPlay);
        el.addEventListener("pause", onStop);
        el.addEventListener("ended", onStop);
    }

    unregisterForeground(el) {
        if (!el || !this._foregrounds.has(el)) return;
        if (el._tlOnPlay) el.removeEventListener("play", el._tlOnPlay);
        if (el._tlOnStop) {
            el.removeEventListener("pause", el._tlOnStop);
            el.removeEventListener("ended", el._tlOnStop);
        }
        this._foregrounds.delete(el);
    }

    destroy() {
        for (const el of Array.from(this._foregrounds)) {
            this.unregisterForeground(el);
        }
        this._bg = null;
        this._bgWasPlaying = false;
        this._bgUserPaused = false;
    }
}

export const audioManager = new AudioManager();
