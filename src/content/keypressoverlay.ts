/** Overlay banner showing mapped keypresses, e.g. for recording demos. */

import * as config from "@src/lib/config"

const DECAY_MS = 2000
const FADE_MS = 300
const OVERLAY_CLASS = "TridactylKeyOverlay"
const HIDDEN_CLASS = "TridactylKeyOverlayHidden"

let banner: HTMLDivElement | undefined
let fadeTimer: number | undefined
let removeTimer: number | undefined

function clearTimers() {
    if (fadeTimer !== undefined) window.clearTimeout(fadeTimer)
    if (removeTimer !== undefined) window.clearTimeout(removeTimer)
    fadeTimer = undefined
    removeTimer = undefined
}

/** Remove the overlay immediately. */
export function hide() {
    clearTimers()
    banner?.remove()
    banner = undefined
}

function ensureBanner() {
    if (banner?.isConnected) return banner
    banner = document.createElement("div")
    banner.className = `cleanslate ${OVERLAY_CLASS}`
    banner.setAttribute("aria-hidden", "true")
    document.documentElement.appendChild(banner)
    return banner
}

/** Show a formatted key sequence, resetting the decay timer. */
export function showKeys(keys: string) {
    if (config.get("keypressoverlay") !== "true" || keys === "") return

    const element = ensureBanner()
    element.textContent = keys
    element.classList.remove(HIDDEN_CLASS)

    clearTimers()
    fadeTimer = window.setTimeout(() => {
        element.classList.add(HIDDEN_CLASS)
        removeTimer = window.setTimeout(hide, FADE_MS)
    }, DECAY_MS)
}

config.addChangeListener("keypressoverlay", (_, newValue) => {
    if (newValue !== "true") hide()
})
